import { describe, expect, it } from 'vitest';
import { assessVicDistrict, updateVicProjection } from '../scripts/elections/vic-projection.mjs';
import { activeVicProjection, raceChanges, seatStates, vicAssemblySeatTally } from '../src/lib/electionResults.js';
import { PARTIES } from '../src/lib/electionRules.js';

const time = '2026-11-29T03:50:01Z';
const nextTime = '2026-11-29T03:55:01Z';
const candidate = (candidateId, votes, partyId) => ({ candidateId, votes, partyId });
function district(votes = 22000) {
  return {
    raceId: 'vic-2026/assembly/test', eventId: 'vic-2026', office: 'assembly', seatIds: ['test'],
    coverage: 'available', decision: { status: 'uncalled', candidateIds: [] },
    counting: { status: 'counting', method: 'preferential' }, enrolment: 50000,
    totals: { formal: 34000, total: 35000 }, progress: { reported: 21, total: 22 },
    leaderBasis: 'tcp', twoCandidate: { status: 'available', candidates: [candidate('a', votes), candidate('b', 33000 - votes)] },
    candidates: [candidate('a', 17000, 'coalition'), candidate('b', 13000, 'labor'), candidate('c', 4000, 'greens')],
    provenance: { sourceId: 'vec-2026', publishedAt: votes === 22000 ? time : nextTime },
  };
}

function evidence(votes = 22000) {
  return {
    formal: { Ordinary: 12000, EVCEarly: 18000, Postal: 4000, Absent: 0 },
    tcp: {
      a: { Ordinary: 7900 + votes - 22000, EVCEarly: 12100, Postal: 2000, Absent: 0 },
      b: { Ordinary: 3800 - votes + 22000, EVCEarly: 5400, Postal: 1800, Absent: 0 },
    },
  };
}

describe('Victorian Assembly projections', () => {
  it('requires changed evidence in a second batch, then keeps the original call time', () => {
    const old = updateVicProjection(district(), evidence());
    expect(old).toMatchObject({ status: 'pending', reason: 'stable-pair' });
    expect(updateVicProjection(district(), evidence(), old).status).toBe('pending');
    const call = updateVicProjection(district(22001), evidence(22001), old);
    expect(call).toMatchObject({ status: 'projected', candidateId: 'a', decidedAt: nextTime });
    expect(updateVicProjection(district(22001), evidence(22001), call).decidedAt).toBe(nextTime);
  });

  it('withholds a call for a contested pair and for an inconsistent vote-type subtotal', () => {
    const race = district();
    race.candidates[1].votes = 8700;
    race.candidates[2].votes = 8300;
    expect(assessVicDistrict(race, evidence()).reason).toBe('open-final-pair');
    const wrong = evidence();
    wrong.tcp.a.Postal += 1;
    expect(assessVicDistrict(district(), wrong).reason).toBe('coverage');
  });

  it('withdraws a call when the source changes the pair or withholds it, and records the change', () => {
    const old = updateVicProjection(district(), evidence());
    const previous = { ...district(22001), projection: updateVicProjection(district(22001), evidence(22001), old) };
    const next = { ...district(), twoCandidate: { status: 'withheld', candidates: [] } };
    next.projection = updateVicProjection(next, null, previous.projection);
    expect(next.projection).toMatchObject({ status: 'withdrawn', reason: 'no-pair', previousCandidateId: 'a' });
    expect(raceChanges(previous, next, time)).toContainEqual({
      raceId: next.raceId, at: time, type: 'projection_withdrawn', reason: 'no-pair',
    });
  });

  it('uses the first-preference majority bound without a 2CP count', () => {
    const race = district();
    race.candidates[0].votes = 25300;
    race.candidates[1].votes = 4700;
    race.twoCandidate = { status: 'absent', candidates: [] };
    expect(updateVicProjection(race, null)).toMatchObject({
      status: 'projected', candidateId: 'a', reason: 'primary-majority', hardBound: true,
    });
  });

  it('keeps leads out of the tally and lets VEC declarations and stale status override projections', () => {
    const race = district(22001);
    const old = updateVicProjection(district(), evidence());
    race.projection = updateVicProjection(race, evidence(22001), old);
    const later = { ...district(), seatIds: ['test-2'] };
    const races = [race, later];
    const seats = ['test', 'test-2'].map((seatId) => ({ seatId, onBallot: true }));
    const snapshot = { mode: 'live', isSynthetic: false, races };
    expect(vicAssemblySeatTally(seats, seatStates(snapshot), PARTIES.au)).toMatchObject({
      counts: { coalition: { projected: 1, declared: 0 } }, pending: 1,
    });
    expect(activeVicProjection({ ...race, coverage: 'stale' })).toBeNull();
    const certified = { ...race, decision: { status: 'certified', candidateIds: ['b'] } };
    expect(seatStates({ ...snapshot, races: [certified] }).test).toMatchObject({ status: 'final', party: 'labor' });
  });
});
