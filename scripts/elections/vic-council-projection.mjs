import { createHash } from 'node:crypto';
import baseline from './data/vic-2022-comparison.json' with { type: 'json' };

export const VIC_COUNCIL_PROJECTION_VERSION = 'vic-council-quota-v1';

// Victoria removed group voting tickets for the 2026 Council election. ATL voters
// pick their own groups, and preferences follow each chosen group's list order.
// https://www.vec.vic.gov.au/voting/2026-state-election/how-votes-are-counted
// Electoral Act 2002 ss 114 and 114A: candidate quota and surplus transfer.
// https://www.legislation.vic.gov.au/in-force/acts/electoral-act-2002/071

// The eight VEC 2022 regional result pages report enrolment alongside the formal
// counts already in the comparison baseline. Only use these at the same boundary.
// https://www.vec.vic.gov.au/results/state-election-results/2022-state-election-results/
const ENROLMENT_2022 = {
  'eastern-victoria': 546122,
  'north-eastern-metropolitan': 546503,
  'northern-metropolitan': 552071,
  'northern-victoria': 542768,
  'south-eastern-metropolitan': 555544,
  'southern-metropolitan': 542200,
  'western-metropolitan': 538136,
  'western-victoria': 571121,
};

// Assumed shares of the final formal count and absolute downside shocks.
const VOTE_MODES = [
  { types: ['Ordinary'], share: 0.36, stress: 0.07 },
  { types: ['EVCEarly', 'MobileVotingEarly', 'Early'], share: 0.48, stress: 0.10 },
  { types: ['Postal'], share: 0.13, stress: 0.10 },
  { types: ['MarkedAsVoted', 'Provisional', 'Absent'], share: 0.03, stress: 0.14 },
];
const ALL_TYPES = new Set(VOTE_MODES.flatMap(({ types }) => types));
const GROUP_ID = /^vec-group-\d+$/;
const sum = (values) => values.reduce((total, value) => total + value, 0);
const isCount = (n) => Number.isSafeInteger(n) && n >= 0;
const isTime = (at) => typeof at === 'string' && Number.isFinite(Date.parse(at));
const projection = (status, reason, fields = {}) => ({ version: VIC_COUNCIL_PROJECTION_VERSION, status, reason, ...fields });

export const vicCouncilQuota = (formal, positions) => Math.floor(formal / (positions + 1)) + 1;

function validTypeTotals(breakdown, total) {
  if (!breakdown || Object.entries(breakdown).some(([type, count]) => !ALL_TYPES.has(type) || !isCount(count))) return null;
  return sum(Object.values(breakdown)) === total;
}

const byMode = (counts) => VOTE_MODES.map(({ types }) => sum(types.map((type) => counts[type] ?? 0)));

function readCouncilEvidence(race, evidence) {
  const { candidates, enrolment } = race;
  const formal = race.totals?.formal;
  if (!isCount(enrolment) || !isCount(formal) || !formal || formal > enrolment ||
      !Array.isArray(candidates) || !candidates.length || race.positions !== 5 ||
      candidates.some(({ candidateId, votes }) => typeof candidateId !== 'string' || !candidateId || !isCount(votes)) ||
      new Set(candidates.map(({ candidateId }) => candidateId)).size !== candidates.length ||
      sum(candidates.map(({ votes }) => votes)) !== formal) return null;

  if (!validTypeTotals(evidence?.formal, formal) || !evidence?.firstPreferences) return null;
  const typeCounts = candidates.map(({ candidateId }) => evidence.firstPreferences[candidateId]?.byType);
  if (typeCounts.some((counts, i) => !validTypeTotals(counts, candidates[i].votes)) ||
      [...ALL_TYPES].some((type) => sum(typeCounts.map((counts) => counts[type] ?? 0)) !== (evidence.formal[type] ?? 0))) return null;
  const modes = byMode(evidence.formal);
  const rows = candidates.map(({ candidateId, votes }) => {
    const count = evidence.firstPreferences[candidateId];
    if (!GROUP_ID.test(candidateId)) return { candidateId, atl: null };
    if (!isCount(count.atl) || count.atl > votes) return null;
    return { candidateId, types: byMode(count.byType), atl: count.atl, btl: votes - count.atl };
  });
  if (rows.some((row) => !row)) return null;
  return { formal, modes, groups: rows.filter(({ atl }) => atl !== null).sort((a, b) => a.candidateId.localeCompare(b.candidateId)) };
}

function turnoutScenarios(race, formal) {
  const prior = race.boundaryVersion === baseline.boundaryVersion ? baseline.races[race.raceId] : null;
  const oldEnrolment = ENROLMENT_2022[race.raceId.split('/').at(-1)];
  if (!prior?.formal || !oldEnrolment) return null;
  // The historical formal vote rate incorporates both turnout and informality.
  const rate = prior.formal / oldEnrolment;
  const scale = (share) => Math.min(race.enrolment, Math.max(formal, Math.ceil(race.enrolment * share)));
  return { central: scale(rate), high: scale(rate + 0.045) };
}

function remainingVotes(final, modes, formal) {
  const weights = modes.map((count, i) => Math.max(0, VOTE_MODES[i].share * final - count));
  const gap = sum(weights);
  return weights.map((weight) => gap ? weight * (final - formal) / gap : 0);
}

function quotaSeats(atl, quota) {
  // The verbose feed omits the slate roster; VEC requires at least two candidates
  // to register a group. A second quota is safe on ATL support: after the first
  // candidate's surplus, these ballots retain at least their original value minus
  // one quota for the next continuing group candidate (s 114A(7)).
  // https://www.vec.vic.gov.au/candidates-and-parties/become-a-state-election-candidate/upper-house-groups
  return Math.min(2, Math.floor(Math.max(0, atl) / quota));
}

function stressedTail(group, modes, remaining) {
  const lowerShares = modes.map((count, i) => {
    if (!count) return 0;
    // TicketVotes supplies the region-wide ATL total. Put all of the group's
    // BTL votes in this mode when estimating its ATL share, then apply the shock.
    const atl = Math.max(0, group.types[i] - group.btl);
    const thinParcel = 0.04 * (800 / (count + 800));
    return Math.max(0, atl / count - VOTE_MODES[i].stress - thinParcel);
  });
  const outstanding = lowerShares.filter((_, i) => remaining[i] > 0);
  if (!outstanding.length) return 0;
  const byMode = sum(remaining.map((count, i) => count * lowerShares[i]));
  // Move a quarter of the uncounted ballots into the least favourable open mode.
  return Math.floor(0.75 * byMode + 0.25 * sum(remaining) * Math.min(...outstanding));
}

/** Use complete group quotas only. Open seats would require cross-group preferences. */
export function assessVicCouncil(race, evidence) {
  const input = readCouncilEvidence(race, evidence);
  if (!input) return null;
  const { formal, modes, groups } = input;
  const turnout = turnoutScenarios(race, formal);
  const hardQuota = vicCouncilQuota(race.enrolment, race.positions);
  const correction = Math.max(10, Math.ceil(formal * 0.001));
  const modelReady = turnout && formal >= turnout.high * 0.70;
  const scenarios = modelReady ? [...new Set(Object.values(turnout))].map((final) => ({
    quota: vicCouncilQuota(final, race.positions),
    remaining: remainingVotes(final, modes, formal),
  })) : [];
  const enterMargin = modelReady ? Math.max(100, Math.ceil(turnout.high * 0.006)) : 0;
  const limits = groups.map((group) => {
    const hard = quotaSeats(group.atl - correction, hardQuota);
    const bounds = scenarios.map(({ quota, remaining }) => ({
      votes: group.atl - correction + stressedTail(group, modes, remaining), quota,
    }));
    const guaranteed = (margin) => Math.min(...bounds.map(({ votes, quota }) => quotaSeats(votes - margin, quota)));
    return {
      candidateId: group.candidateId,
      hard,
      enter: bounds.length ? Math.max(hard, guaranteed(enterMargin)) : hard,
      retain: bounds.length ? Math.max(hard, guaranteed(0)) : hard,
    };
  });
  const key = createHash('sha256').update(JSON.stringify([
    race.enrolment, race.positions, race.boundaryVersion, formal, modes, groups,
  ])).digest('hex');
  return { limits, key, pendingReason: modelReady ? 'open-quotas' : 'limited-coverage' };
}

function withdraw(previous, reason, at) {
  return previous?.status === 'withdrawn' ? previous
    : projection('withdrawn', reason, { decidedAt: at, evidenceAt: at });
}

/** Assessment state stays private. The snapshot only contains the public projection contract. */
export function updateVicCouncilProjection(race, evidence, previous, previousState) {
  if (race.eventId !== 'vic-2026' || race.office !== 'council' ||
      race.provenance?.sourceId !== 'vec-2026' || race.decision?.status !== 'uncalled') return {};
  const at = race.provenance.publishedAt;
  const old = previous?.version === VIC_COUNCIL_PROJECTION_VERSION ? previous : null;
  const state = previousState?.version === VIC_COUNCIL_PROJECTION_VERSION ? previousState : null;
  const oldSeats = new Map((old?.seats ?? []).map(({ candidateId, count }) => [candidateId, count]));
  const canKeep = [...oldSeats.keys()].every((id) => race.candidates?.some(({ candidateId }) => id === candidateId));
  const usable = isTime(at) && race.coverage === 'available' && race.counting?.status === 'counting';
  const assessment = usable ? assessVicCouncil(race, evidence) : null;

  if (!assessment) {
    if (isTime(at) && oldSeats.size && (!canKeep || race.counting?.status === 'recount')) {
      return { projection: withdraw(old, canKeep ? 'count-restated' : 'group-removed', at) };
    }
    if (canKeep && old && old.status !== 'pending') return { projection: old, state: state ?? undefined };
    return { projection: projection('pending', 'insufficient-evidence') };
  }

  const { limits, key, pendingReason } = assessment;
  if (key === state?.key && old) return { projection: old, state };
  const independent = state && Date.parse(state.at) < Date.parse(at);
  const earlier = new Map((state?.qualified ?? []).map(({ candidateId, count }) => [candidateId, count]));
  const qualified = limits.filter(({ enter }) => enter > 0).map(({ candidateId, enter }) => ({ candidateId, count: enter }));
  const nextState = { version: VIC_COUNCIL_PROJECTION_VERSION, key, at, qualified };
  const seats = limits.map(({ candidateId, hard, enter, retain }) => ({
    candidateId,
    count: Math.max(hard,
      Math.min(oldSeats.get(candidateId) ?? 0, retain),
      independent ? Math.min(earlier.get(candidateId) ?? 0, enter) : 0),
  })).filter(({ count }) => count > 0);

  if (sum(seats.map(({ count }) => count)) > race.positions) {
    // Candidate-specific stress scenarios may overlap. Never emit an impossible
    // chamber allocation when the evidence does not support all claims together.
    return { projection: oldSeats.size ? withdraw(old, 'conflicting-quotas', at) : projection('pending', 'conflicting-quotas') };
  }
  if (!seats.length) {
    const result = oldSeats.size || old?.status === 'withdrawn' ? withdraw(old, 'quota-lost', at)
      : projection('pending', qualified.length ? 'awaiting-confirmation' : pendingReason);
    return { projection: result, state: nextState };
  }
  const unchanged = seats.length === oldSeats.size && seats.every(({ candidateId, count }) => oldSeats.get(candidateId) === count);
  const reduced = [...oldSeats].some(([id, count]) => count > (seats.find(({ candidateId }) => id === candidateId)?.count ?? 0));
  const allHard = seats.every(({ candidateId, count }) => limits.some((row) => row.candidateId === candidateId && row.hard >= count));
  const reason = reduced ? 'quota-reduced' : allHard ? 'enrolment-quota' : 'stable-quotas';
  const result = unchanged ? old : projection('projected', reason, {
    seats, decidedAt: at, evidenceAt: at,
  });
  return { projection: result, state: nextState };
}
