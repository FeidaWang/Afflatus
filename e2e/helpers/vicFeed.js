/* A Victorian 2026 Assembly feed for browser tests, served by a test route.
   The seats, shares and two-candidate counts come from a real snapshot, copied to
   e2e/fixtures/vic-2026-assembly.json; they are turned into VEC-shaped
   files and run through the real collector, then served the way the official
   route serves them (copied from serveOfficial in e2e/elections.spec.js, which
   stays unchanged). Nothing here leaves the test run. */
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { sourceById } from '../../src/config/electionSources.js';
import { seatCatalogue } from '../../src/lib/electionCatalogue.js';
import { collectOnce, directoryTransport } from '../../scripts/elections/collector.mjs';
import { timelineDocument, timelineEntry } from '../../scripts/elections/timeline.mjs';
import { withVicSwing } from '../../scripts/elections/vic-swing.mjs';
import { candidateXml, feedXml, lowerName, zipOf } from '../../tests/helpers/electionFixtures.js';

export const VIC_CHECKED = '2026-11-28T10:30:00.000Z';
const FEED = '/elections-feed/';
const SOURCE_ID = 'vec-2026';

const vic = JSON.parse(readFileSync(resolve(process.cwd(), 'e2e/fixtures/vic-2026-assembly.json'), 'utf8'));

const REGISTERED = {
  labor: 'Australian Labor Party - Victorian Branch',
  coalition: 'Liberal Party of Australia - Victorian Division',
  greens: 'Australian Greens - Victoria',
  onenation: "Pauline Hanson's One Nation",
  teal: null,
  other: 'Family First Victoria',
};
const PARTY_ORDER = Object.keys(REGISTERED);

function contestXml(seat, index, { counted, withTcp, share, declared = false }) {
  const updated = '2026-11-28T20:55:00+11:00';
  const formal = counted ? Math.round(seat.formal * share) : 0;
  const names = Object.fromEntries((seat.tcp || []).map(([party, , name]) => [party, name]));
  const people = PARTY_ORDER.filter((party) => seat.prim[party] > 0).map((party, k) => ({
    party,
    person: { id: index * 10 + k + 1, name: names[party] || `SYNTHETIC, ${party}`, party: REGISTERED[party], independent: REGISTERED[party] === null },
    votes: counted ? Math.round(formal * seat.prim[party] / 100) : 0,
  }));
  const total = people.reduce((sum, item) => sum + item.votes, 0);
  const [returned, expected] = counted ? [share < 1 ? 1 : seat.pr[0], seat.pr[1]] : [0, seat.pr[1]];
  const candidates = people.map(({ party, person, votes }, k) => candidateXml(person, votes, { position: k + 1, elected: declared && party === seat.lead })).join('');
  // A share rounded to 50.0 / 50.0 (Mill Park) still had a leader; one vote keeps it.
  const pair = counted && withTcp && seat.tcp ? seat.tcp.map(([party, pct]) => [people.find((item) => item.party === party).person, Math.round(total * pct / 100) + (party === seat.lead && pct === 50 ? 1 : 0)]) : null;
  const tcp = pair ? `<TwoCandidatePreferred PollingPlacesReturned="${returned}" PollingPlacesExpected="${expected}" Updated="${updated}">${pair.map(([person, votes]) => `<Candidate><eml:CandidateIdentifier Id="${person.id}"><eml:CandidateName>${person.name}</eml:CandidateName></eml:CandidateIdentifier><Votes>${votes}</Votes></Candidate>`).join('')}</TwoCandidatePreferred>` : '';
  const id = 100 + index;
  return `<Contest Updated="${updated}"><eml:ContestIdentifier Id="${id}"><eml:ContestName>${seat.n} District</eml:ContestName></eml:ContestIdentifier><PollingDistrictIdentifier Id="${id}"><Name>${seat.n} District</Name></PollingDistrictIdentifier><Declared>${declared}</Declared><NumberOfPositions>1</NumberOfPositions><Enrolment>${seat.enr}</Enrolment><FirstPreferences PollingPlacesReturned="${returned}" PollingPlacesExpected="${expected}" Updated="${updated}">${candidates}<Formal><Votes>${total}</Votes></Formal><Informal><Votes>${counted ? 10 : 0}</Votes></Informal><Total><Votes>${total + (counted ? 10 : 0)}</Votes></Total></FirstPreferences>${tcp}</Contest>`;
}

// early: eight seats have a first batch, three of them a two-candidate count. counting: every seat as recorded.
// declared: as counting, with the first seat (Albert Park) declared for its leader.
const STAGES = [
  ['early', '193000', (seat, index) => contestXml(seat, index, { counted: index < 8, withTcp: index < 3, share: 0.1 })],
  ['counting', '210000', (seat, index) => contestXml(seat, index, { counted: true, withTcp: true, share: 1 })],
  ['declared', '213000', (seat, index) => contestXml(seat, index, { counted: true, withTcp: true, share: 1, declared: index === 0 })],
];

const official = (snapshot) => withVicSwing({
  ...snapshot,
  races: snapshot.races.map((race) => ({ ...race, provenance: { ...race.provenance, sourceId: SOURCE_ID } })),
  isSynthetic: false,
  mode: 'live',
  sourceIds: [SOURCE_ID],
});

let built;

/** Builds every stage once per worker: { pointers: { early, counting, declared }, snapshots: Map<path, snapshot>, timeline }. */
export function vicFeedFixture() {
  built ??= (async () => {
    const root = mkdtempSync(join(tmpdir(), 'el-v2-e2e-'));
    try {
      const feedDir = join(root, 'feed');
      mkdirSync(feedDir);
      const sample = sourceById('vec-sample');
      const collectorSource = { ...sample, feeds: [sample.feeds[0]] };
      const pointers = {};
      for (const [stage, time, contest] of STAGES) {
        const stamp = `20261128_${time}`;
        const created = `2026-11-28T${time.slice(0, 2)}:${time.slice(2, 4)}:00`;
        writeFileSync(join(feedDir, lowerName(stamp)), zipOf('x.xml', feedXml({ contests: vic.seats.map(contest), created })));
        await collectOnce({ source: collectorSource, store: join(root, 'store'), force: true, now: Date.parse(`${created}+11:00`), transport: directoryTransport(feedDir) });
        pointers[stage] = JSON.parse(readFileSync(join(root, 'store', 'vic-2026', 'latest.json'), 'utf8'));
      }
      const dir = join(root, 'store', 'vic-2026', 'snapshots');
      const snapshots = new Map(readdirSync(dir).map((file) => [`vic-2026/snapshots/${file}`, official(JSON.parse(readFileSync(join(dir, file), 'utf8')))]));
      const seats = seatCatalogue('vic-2026', 'assembly');
      const byId = new Map([...snapshots.values()].map((snapshot) => [snapshot.snapshotId, snapshot]));
      const timeline = timelineDocument(pointers.counting.history.map((entry) => timelineEntry(byId.get(entry.snapshotId), 'assembly', seats)));
      return { pointers, snapshots, timeline };
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  })();
  return built;
}

// An RSI AI projection for the two-candidate leader of each listed seat, shaped as the publisher writes it.
const withProjections = (snapshot, seatIds) => (seatIds.length ? {
  ...snapshot,
  races: snapshot.races.map((race) => {
    if (!seatIds.includes(race.seatIds[0]) || race.twoCandidate?.status !== 'available') return race;
    const [leader] = [...race.twoCandidate.candidates].sort((a, b) => b.votes - a.votes);
    return { ...race, projection: { version: 'vic-assembly-scenarios-v1', status: 'projected', reason: 'stable-pair', candidateId: leader.candidateId, stressMargin: 1500, decidedAt: VIC_CHECKED } };
  }),
} : snapshot);

/** Serves the feed at one stage. timeline: undefined = the fixture timeline, null = 404, or a document to serve.
    projected: seat ids whose leader RSI AI projects. */
export async function serveVicFeed(page, { stage = 'counting', timeline, projected = [] } = {}) {
  const { pointers, snapshots, timeline: fixtureTimeline } = await vicFeedFixture();
  const doc = timeline === undefined ? fixtureTimeline : timeline;
  await page.clock.setFixedTime(new Date(VIC_CHECKED));
  await page.route('**/elections-feed/vic-2026/**', (route) => {
    const path = new URL(route.request().url()).pathname.slice(FEED.length);
    if (path === 'vic-2026/latest.json') {
      const pointer = pointers[stage];
      const sources = pointer.sources.map((item) => ({
        ...item,
        sourceId: SOURCE_ID,
        lastCheckedAt: VIC_CHECKED,
        feeds: item.feeds.map((feed) => ({ ...feed, status: 'ok' })),
      }));
      return route.fulfill({ json: { ...pointer, publishedAt: VIC_CHECKED, isSynthetic: false, sourceIds: [SOURCE_ID], sources } });
    }
    if (path === 'vic-2026/timeline.json') return doc ? route.fulfill({ json: doc }) : route.fulfill({ status: 404 });
    const snapshot = snapshots.get(path);
    return snapshot ? route.fulfill({ json: withProjections(snapshot, projected) }) : route.fulfill({ status: 404 });
  });
}
