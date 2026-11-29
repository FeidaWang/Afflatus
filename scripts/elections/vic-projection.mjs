import { createHash } from 'node:crypto';
import baseline from './data/vic-2022-comparison.json' with { type: 'json' };

export const VIC_PROJECTION_VERSION = 'vic-assembly-scenarios-v1';

const TYPE_STRESS = {
  Ordinary: 0.14,
  EVCEarly: 0.16,
  MobileVotingEarly: 0.23,
  Postal: 0.20,
  Early: 0.24,
  MarkedAsVoted: 0.25,
  Provisional: 0.28,
  Absent: 0.26,
};
const CORRECTION_VOTES = 100;
const sum = (values) => values.reduce((total, value) => total + value, 0);
const ordered = (candidates) => [...candidates].sort((a, b) => b.votes - a.votes);
const isCount = (value) => Number.isInteger(value) && value >= 0;
const fraction = (a, b) => b > 0 ? a / b : 0;
const margin = (shares) => 2 * shares - 1;

function pending(reason, fields = {}) {
  return { version: VIC_PROJECTION_VERSION, status: 'pending', reason, ...fields };
}

function typeRows(evidence, pair, totals) {
  if (!evidence?.formal || pair.some(({ candidateId }) => !evidence.tcp?.[candidateId])) return null;
  const [winner, opponent] = pair.map(({ candidateId }) => evidence.tcp[candidateId]);
  const providedTypes = [...Object.keys(evidence.formal), ...Object.keys(winner), ...Object.keys(opponent)];
  if (providedTypes.some((type) => !Object.hasOwn(TYPE_STRESS, type))) return null;
  const rows = Object.keys(TYPE_STRESS).map((type) => ({
    type, formal: evidence.formal[type] ?? 0, winner: winner[type] ?? 0, opponent: opponent[type] ?? 0,
  }));
  if (rows.some((row) => row.winner + row.opponent > row.formal) ||
      sum(rows.map((row) => row.formal)) !== totals.formal ||
      sum(rows.map((row) => row.winner)) !== pair[0].votes ||
      sum(rows.map((row) => row.opponent)) !== pair[1].votes) return null;
  return rows;
}

function turnoutScenarios(race) {
  // District history supplies a different fit for each district. The high case allows
  // unusually high turnout, while the hard limit is the current VEC enrolment.
  const prior = race.boundaryVersion === baseline.boundaryVersion ? baseline.races[race.raceId]?.formal : null;
  const { enrolment, totals } = race;
  const base = Math.round(Math.min(enrolment, Math.max(totals.formal, enrolment * 0.81, (prior ?? 0) * 1.06)));
  const high = Math.ceil(Math.min(enrolment, Math.max(base, enrolment * 0.90, (prior ?? 0) * 1.13)));
  return { base, high };
}

function centreWeights(evidence, rows) {
  const weights = Object.fromEntries(rows.map(({ type }) => [type, 0]));
  for (const type of ['Ordinary', 'EVCEarly', 'MobileVotingEarly']) {
    const centres = evidence.centres?.[type];
    if (!centres) continue;
    // Bigger centres can report later. Allow for that in the residual mix.
    const average = centres.reporting ? centres.formal / centres.reporting : 900;
    weights[type] = Math.max(0, centres.total - centres.reporting) * average * 1.35;
  }
  const formal = sum(rows.map((row) => row.formal));
  weights.Postal = formal * 0.026;
  weights.Absent = formal * 0.055;
  weights.Early = formal * 0.014;
  weights.MarkedAsVoted = formal * 0.004;
  weights.Provisional = formal * 0.006;
  return weights;
}

function projectedMargins(rows, evidence, turnout, formal, tcp, currentMargin) {
  const weights = centreWeights(evidence, rows);
  const weight = sum(Object.values(weights));
  const seatShare = (tcp + currentMargin) / (2 * tcp);
  const uncounted = Math.max(0, turnout.base - formal);
  const high = Math.max(0, turnout.high - formal);
  let central = currentMargin;
  let downside = currentMargin - 2 * CORRECTION_VOTES;
  let centralTail = 0;
  let stressedTail = 0;
  let worst = 1;
  for (const row of rows) {
    const counted = row.winner + row.opponent;
    // Shrink small vote-type samples toward the observed district 2CP.
    const share = (row.winner + seatShare * 600) / (counted + 600);
    const low = counted ? Math.max(0, share - TYPE_STRESS[row.type] - 0.08 * (600 / (counted + 600))) : 0.24;
    const gap = row.formal - counted;
    central += gap * margin(share);
    downside += gap * margin(low);
    const mix = fraction(weights[row.type] ?? 0, weight);
    centralTail += mix * margin(share);
    stressedTail += mix * margin(low);
    if (mix) worst = Math.min(worst, margin(low));
  }
  // Also move one fifth of the future parcels into the most adverse outstanding type.
  central += uncounted * centralTail;
  downside += high * Math.min(0, stressedTail * 0.80 + worst * 0.20);
  return { central: Math.round(central), downside: Math.floor(downside) };
}

function evidenceKey(race, rows) {
  return createHash('sha256').update(JSON.stringify([
    race.candidates.map(({ candidateId, votes }) => [candidateId, votes]).sort(),
    race.twoCandidate?.candidates?.map(({ candidateId, votes }) => [candidateId, votes]).sort(),
    rows,
  ])).digest('hex').slice(0, 24);
}

/** Scenario assessment; the thresholds are deliberately expressed in votes, not uncalibrated probabilities. */
export function assessVicDistrict(race, evidence) {
  if (race.decision.status !== 'uncalled' || race.coverage !== 'available' || race.counting.status !== 'counting') {
    return pending('count-status');
  }
  const { enrolment, totals, progress, twoCandidate } = race;
  if (!Number.isInteger(enrolment) || !totals.formal || totals.formal > enrolment ||
      race.candidates.some(({ votes }) => !isCount(votes))) return pending('coverage');
  const leaders = ordered(race.candidates);
  const turnout = turnoutScenarios(race);
  const lead = leaders[0];
  const hardMargin = 2 * (lead.votes - CORRECTION_VOTES) - enrolment;
  if (hardMargin > 0) {
    return pending('primary-majority', {
      candidateId: lead.candidateId, key: evidenceKey(race, null), pairIds: [],
      estimatedMargin: 2 * lead.votes - turnout.base, stressMargin: hardMargin, hardBound: true,
    });
  }
  const pair = twoCandidate?.status === 'available' ? ordered(twoCandidate.candidates) : [];
  if (pair.length !== 2 || pair.some(({ votes }) => !isCount(votes)) || pair[0].votes === pair[1].votes) {
    return pending('no-pair');
  }
  const rows = typeRows(evidence, pair, totals);
  const tcp = pair[0].votes + pair[1].votes;
  if (!rows || tcp < turnout.high * 0.55 || fraction(progress.reported, progress.total) < 0.75) {
    return pending('coverage');
  }
  const pairIds = pair.map(({ candidateId }) => candidateId).sort();
  const outsiders = leaders.filter(({ candidateId }) => !pairIds.includes(candidateId));
  const weakerFinalist = Math.min(...leaders.filter(({ candidateId }) => pairIds.includes(candidateId)).map(({ votes }) => votes));
  const challenger = outsiders[0]?.votes ?? 0;
  const remaining = turnout.high - totals.formal;
  // If a third candidate still has a plausible route to the final pair, withhold a call.
  // The allowance covers a different mix of remaining primaries and early transfers.
  const contenderAllowance = Math.max(1000, turnout.high * 0.040, remaining * 0.24)
    + sum(outsiders.slice(1).map(({ votes }) => votes)) * 0.18;
  if (challenger && weakerFinalist - challenger <= contenderAllowance) return pending('open-final-pair');
  const currentMargin = pair[0].votes - pair[1].votes;
  const margins = projectedMargins(rows, evidence, turnout, totals.formal, tcp, currentMargin);
  const fields = {
    candidateId: pair[0].candidateId, pairIds, key: evidenceKey(race, rows), estimatedMargin: margins.central,
    stressMargin: margins.downside, remainingTcpEstimate: turnout.base - tcp,
  };
  return pending(margins.downside > Math.max(500, turnout.high * 0.012) ? 'stable-pair' : 'close-under-stress', fields);
}

const qualified = (assessment) => ['stable-pair', 'primary-majority'].includes(assessment?.reason);

export function updateVicProjection(race, evidence, previous, earlier = null) {
  const assessment = { ...assessVicDistrict(race, evidence), evidenceAt: race.provenance.publishedAt };
  const prior = previous?.version === VIC_PROJECTION_VERSION ? previous : earlier;
  const sameCandidateAndPair = prior?.candidateId === assessment.candidateId &&
    prior?.pairIds?.join('|') === assessment.pairIds?.join('|');
  const newBatch = prior?.key !== assessment.key && Date.parse(prior?.evidenceAt) < Date.parse(assessment.evidenceAt);
  const confirmed = assessment.hardBound || (qualified(prior) && sameCandidateAndPair &&
    (newBatch || prior.status === 'projected'));
  const previousCall = previous?.status === 'projected' || previous?.status === 'withdrawn';
  if (qualified(assessment) && confirmed) {
    return {
      ...assessment, status: 'projected',
      decidedAt: previous?.status === 'projected' && sameCandidateAndPair
        ? previous.decidedAt : race.provenance.publishedAt,
    };
  }
  if (previousCall && race.decision.status !== 'certified') {
    return {
      ...assessment, status: 'withdrawn', previousCandidateId: previous.previousCandidateId ?? previous.candidateId,
      decidedAt: previous.status === 'withdrawn' ? previous.decidedAt : race.provenance.publishedAt,
    };
  }
  return assessment;
}
