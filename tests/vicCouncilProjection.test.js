// @vitest-environment node
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { collectOnce, directoryTransport } from '../scripts/elections/collector.mjs';
import {
  assessVicCouncil, updateVicCouncilProjection, vicCouncilQuota, VIC_COUNCIL_PROJECTION_VERSION,
} from '../scripts/elections/vic-council-projection.mjs';
import { sourceById } from '../src/config/electionSources.js';
import { raceChanges, snapshotErrors } from '../src/lib/electionResults.js';
import { feedXml, zipOf } from './helpers/electionFixtures.js';

const firstGroup = 'vec-group-50';
const secondGroup = 'vec-group-51';
const solo = 'vec-77';
const firstTime = '2026-11-29T09:00:00.000Z';
const secondTime = '2026-11-29T09:05:00.000Z';
const thirdTime = '2026-11-29T09:10:00.000Z';
const fourthTime = '2026-11-29T09:15:00.000Z';
const raceId = 'vic-2026/council/eastern-victoria';
const seats = (count) => [{ candidateId: firstGroup, count }];
const voteTypes = ['Ordinary', 'EVCEarly', 'Postal', 'Absent'];
const countByType = (counts) => Object.fromEntries(voteTypes.map((mode, i) => [mode, counts[i]]));
const sum = (counts) => counts.reduce((total, count) => total + count, 0);

function observation(votes, at = firstTime, {
  atl = votes, formal = [2880, 3840, 1040, 240], groupByType = null,
} = {}) {
  const ordinary = Math.round(votes * 0.36);
  const early = Math.round(votes * 0.48);
  const postal = Math.round(votes * 0.13);
  const byType = groupByType ?? [ordinary, early, postal, votes - ordinary - early - postal];
  const race = {
    raceId, eventId: 'vic-2026', office: 'council', boundaryVersion: 'ebc-2021', positions: 5, enrolment: 10000,
    coverage: 'available', counting: { method: 'stv', status: 'counting' },
    decision: { status: 'uncalled', candidateIds: [] }, provenance: { sourceId: 'vec-2026', publishedAt: at },
    totals: { formal: sum(formal) }, candidates: [{ candidateId: firstGroup, votes }, { candidateId: solo, votes: sum(formal) - votes }],
  };
  const evidence = { formal: countByType(formal), firstPreferences: {
    [firstGroup]: { atl, byType: countByType(byType) },
    [solo]: { byType: countByType(formal.map((count, i) => count - byType[i])) },
  } };
  return { race, evidence };
}

function update(input, prior) {
  return updateVicCouncilProjection(input.race, input.evidence, prior?.projection, prior?.state);
}

describe('Victorian Council quota projections', () => {
  it('rounds the Droop quota down before adding one and counts exact full quotas after the correction allowance', () => {
    expect([5999, 6000, 6001].map((formal) => vicCouncilQuota(formal, 5))).toEqual([1000, 1001, 1001]);
    const { race, evidence } = observation(3343);
    expect(assessVicCouncil(race, evidence).limits[0].hard).toBe(1);
    expect(update(observation(3344)).projection).toMatchObject({ status: 'projected', reason: 'enrolment-quota', seats: seats(2), decidedAt: firstTime });
    expect(update(observation(5500)).projection.seats).toEqual(seats(2));
  });

  it('counts ATL rather than treating pooled group first preferences as transferable', () => {
    expect(update(observation(3400, firstTime, { atl: 1200 })).projection).toMatchObject({ status: 'pending', reason: 'open-quotas' });
  });

  it('stresses uncounted vote modes and withholds a scenario call before enough ballots are counted', () => {
    const spread = update(observation(1550));
    expect(spread.projection.reason).toBe('awaiting-confirmation');
    const noEarlyOrPostal = update(observation(1550, firstTime, {
      formal: [8000, 0, 0, 0], groupByType: [1550, 0, 0, 0],
    }));
    expect(noEarlyOrPostal.projection.reason).toBe('open-quotas');
    const small = update(observation(1000, firstTime, { formal: [1000, 1000, 500, 100] }));
    expect(small.projection.reason).toBe('limited-coverage');
  });

  it('requires two different observations and keeps a call through the entry margin', () => {
    const first = update(observation(1550));
    expect(update(observation(1550, secondTime), first).projection.status).toBe('pending');
    expect(update(observation(1580), first).projection.status).toBe('pending');
    const confirmed = update(observation(1580, secondTime), first);
    expect(confirmed.projection).toEqual({
      version: VIC_COUNCIL_PROJECTION_VERSION, status: 'projected', reason: 'stable-quotas',
      seats: seats(1), decidedAt: secondTime, evidenceAt: secondTime,
    });
    const softer = update(observation(1500, thirdTime), confirmed);
    expect(softer.projection).toEqual(confirmed.projection);
    const withdrawn = update(observation(1300, fourthTime), softer);
    expect(withdrawn.projection).toMatchObject({ status: 'withdrawn', reason: 'quota-lost', decidedAt: fourthTime });
    expect(withdrawn.projection).not.toHaveProperty('seats');
    expect(update(observation(1600, '2026-11-29T09:20:00.000Z'), withdrawn).projection).toEqual(withdrawn.projection);
  });

  it('reduces a partial allocation and stops projecting on any official decision', () => {
    const fullQuotas = update(observation(3400));
    const partial = update(observation(1700, secondTime), fullQuotas);
    expect(partial.projection).toMatchObject({ status: 'projected', reason: 'quota-reduced', seats: seats(1), decidedAt: secondTime });
    for (const status of ['certified', 'provider_called', 'call_rescinded']) {
      const current = observation(3400, thirdTime);
      current.race.decision.status = status;
      expect(update(current, partial)).toEqual({});
    }
  });

  it('rejects contradictory or unknown evidence and only withdraws a retained projection when the count basis changes', () => {
    const previous = update(observation(3400));
    const broken = observation(3400, secondTime);
    broken.evidence.firstPreferences[firstGroup].atl = 3401;
    expect(update(broken).projection).toMatchObject({ status: 'pending', reason: 'insufficient-evidence' });
    expect(update(broken, previous).projection).toEqual(previous.projection);
    const wrongMode = observation(3400);
    wrongMode.evidence.formal.Ordinary -= 1;
    wrongMode.evidence.formal.EVCEarly += 1;
    expect(update(wrongMode).projection.status).toBe('pending');
    broken.race.counting.status = 'recount';
    expect(update(broken, previous).projection).toMatchObject({ status: 'withdrawn', reason: 'count-restated' });
    broken.race.provenance.sourceId = 'vec-sample';
    expect(update(broken)).toEqual({});
  });

  it('emits one Council change for seat count or group changes regardless of order', () => {
    const { race } = observation(3400);
    const a = { candidateId: firstGroup, count: 2 };
    const b = { candidateId: secondGroup, count: 1 };
    const withSeats = (allocation) => ({ ...race, projection: { status: 'projected', seats: allocation } });
    expect(raceChanges(withSeats([a, b]), withSeats([b, a]), secondTime)).toEqual([]);
    expect(raceChanges(withSeats([a]), withSeats([a, b]), secondTime)).toEqual([
      { raceId, at: secondTime, type: 'projection', seats: [a, b], reason: undefined },
    ]);
    expect(raceChanges(withSeats([a, b]), withSeats([{ ...a, count: 1 }, { ...b, count: 2 }]), secondTime)).toHaveLength(1);
    expect(raceChanges(withSeats([a, b]), { ...race, projection: { status: 'withdrawn' } }, secondTime))
      .toMatchObject([{ type: 'projection_withdrawn' }]);
  });
});

const xmlVotes = (total, types) =>
  `<Votes>${total}</Votes><VotesByType>${Object.entries(types).map(([type, count]) => `<Votes Type="${type}">${count}</Votes>`).join('')}</VotesByType>`;

async function writeCouncilFile(dir, stamp, votes, { atl = votes, declared = false } = {}) {
  const { race, evidence } = observation(votes, firstTime, { atl });
  const contest = `<Contest><ContestIdentifier Id="9"><ContestName>Eastern Victoria Region</ContestName></ContestIdentifier>
    <Declared>${declared}</Declared><NumberOfPositions>5</NumberOfPositions><Enrolment>${race.enrolment}</Enrolment>
    <FirstPreferences PollingPlacesReturned="9" PollingPlacesExpected="10">
      <Group><GroupIdentifier Id="50"><GroupName>Group Alpha</GroupName></GroupIdentifier>
        <TicketVotes><Votes>${atl}</Votes></TicketVotes><GroupVotes>${xmlVotes(votes, evidence.firstPreferences[firstGroup].byType)}</GroupVotes></Group>
      <UngroupedCandidate><CandidateIdentifier Id="77"><CandidateName>Synthetic Solo</CandidateName></CandidateIdentifier>
        <Elected>false</Elected><BallotPosition>8</BallotPosition>
        ${xmlVotes(race.candidates[1].votes, evidence.firstPreferences[solo].byType)}</UngroupedCandidate>
      <Formal>${xmlVotes(race.totals.formal, evidence.formal)}</Formal><Informal><Votes>0</Votes></Informal>
      <Total><Votes>${race.totals.formal}</Votes></Total>
    </FirstPreferences></Contest>`;
  const hour = stamp.slice(9, 11);
  const minute = stamp.slice(11, 13);
  const xml = feedXml({ contests: [contest], created: `2026-11-29T${hour}:${minute}:00`, category: 'UpperHouse', eventName: 'Fixture Victorian election' });
  await writeFile(join(dir, `State2026mediafileverboseuhv2_${stamp}.zip`), zipOf('result.xml', xml));
}

it('replays the archive, writes only valid public projection fields, and updates on later live batches', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'vec-council-'));
  const store = join(dir, 'store');
  const configured = sourceById('vec-2026');
  const source = { ...configured, enabled: true, expectedEventName: 'Fixture Victorian election', expectedEventId: '1', feeds: [configured.feeds[1]] };
  const read = async (file) => JSON.parse(await readFile(join(store, 'vic-2026', file), 'utf8'));
  const run = async (date) => {
    const result = await collectOnce({ source, store, transport: directoryTransport(dir), now: Date.parse(date) });
    expect(result.outcome).toBe('published');
    const snapshot = await read(`snapshots/${result.snapshotId}.json`);
    expect(snapshotErrors(snapshot)).toEqual([]);
    return snapshot;
  };
  try {
    await writeCouncilFile(dir, '20261129_200000', 1550);
    await writeCouncilFile(dir, '20261129_200500', 1580);
    const replayed = await run(secondTime);
    expect(replayed.races[0].projection).toEqual({
      version: VIC_COUNCIL_PROJECTION_VERSION, status: 'projected', reason: 'stable-quotas',
      seats: seats(1), decidedAt: secondTime, evidenceAt: secondTime,
    });
    const state = await read('private/vec-2026.json');
    expect(state.feeds.council.projectionState[raceId]).toMatchObject({ at: secondTime, qualified: seats(1) });
    await writeCouncilFile(dir, '20261129_201000', 3400, { atl: 3401 });
    expect((await run(thirdTime)).races[0].projection).toEqual(replayed.races[0].projection);
    await writeCouncilFile(dir, '20261129_201500', 3400);
    const increased = await run(fourthTime);
    expect(increased.races[0].projection.seats).toEqual(seats(2));
    expect(increased.changes).toContainEqual(expect.objectContaining({ type: 'projection', seats: seats(2) }));
    await writeCouncilFile(dir, '20261129_202000', 3400, { declared: true });
    const official = await run('2026-11-29T09:20:00.000Z');
    expect(official.races[0].decision.status).toBe('certified');
    expect(official.races[0]).not.toHaveProperty('projection');
    expect(official.changes.map(({ type }) => type)).toEqual(['certification']);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
