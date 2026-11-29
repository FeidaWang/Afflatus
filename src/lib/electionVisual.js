/* ============================================================
   Per-seat view data and shading for the chart layout. Who leads and whether a
   seat is called come only from seatStates(), and whether RSI AI projects it only
   from activeVicProjection() (activeCouncilProjection() for a Council region);
   nothing here compares votes to decide that. Party colours come only from PARTIES.
   ============================================================ */
import { interpolateRgb } from 'd3-interpolate';
import { firstSeatPerArea } from './electionCatalogue.js';
import { displayPartyId, groupAsCandidate } from './electionRules.js';
import { activeCouncilProjection, activeVicProjection, raceFreshness, raceIndex, regionLeaderParty } from './electionResults.js';

export { VIC_2022_WINNERS } from '../config/vicPriorWinners.generated.js';
export { visualEnabled } from './electionState.js';

const NEUTRAL = '#C7C8C4';
const PAPER = '#FAF8F4';

const clamp = (value) => Math.min(1, Math.max(0, value));
const byParty = (rows) => Object.fromEntries((rows || []).map(({ party, ...rest }) => [party, rest]));

/** Both finalists, larger first, with their share of the two-candidate-preferred count. */
function twoCandidateRows(race) {
  const pair = race?.twoCandidate;
  if (pair?.status !== 'available' || pair.candidates.length !== 2 || pair.candidates.some(({ votes }) => votes === null)) return null;
  const total = pair.candidates[0].votes + pair.candidates[1].votes;
  if (!total) return null;
  return pair.candidates
    .map(({ candidateId, votes }) => {
      const found = race.candidates.find((candidate) => candidate.candidateId === candidateId);
      return { party: displayPartyId(found), pct: votes * 100 / total, name: found?.name ?? candidateId };
    })
    .sort((a, b) => b.pct - a.pct);
}

function leaderShare(tcp, party) {
  const shares = party && tcp ? tcp.filter((entry) => entry.party === party).map((entry) => entry.pct) : [];
  return shares.length ? Math.max(...shares) : null;
}

export function visualRows(seats, snapshot, states, priorWinners, pointer = null) {
  const races = raceIndex(snapshot);
  return seats.map((seat, index) => {
    const race = races.get(seat.seatId);
    const state = states[seat.seatId];
    const compared = snapshot?.comparison?.races?.[race?.raceId]?.primary;
    const primary = byParty(compared);
    const tcp = twoCandidateRows(race);
    const party = state?.party ?? null;
    const winner = priorWinners?.[seat.seatId] ?? null;
    const projection = state?.status === 'leading' ? activeVicProjection(race, pointer) : null;
    const projected = projection ? race.candidates.find(({ candidateId }) => candidateId === projection.candidateId) : null;
    return {
      seatId: seat.seatId,
      name: seat.label,
      areaId: seat.area ?? null,
      index,
      status: state?.status ?? 'none',
      stale: Boolean(state?.stale),
      party,
      projected: projected ? { name: projected.name } : null,
      leadPct: leaderShare(tcp, party),
      tcp,
      primary: Object.fromEntries(Object.entries(primary).map(([id, row]) => [id, row.currentPct])),
      prior: { winner, primary: Object.fromEntries(Object.entries(primary).map(([id, row]) => [id, row.priorPct])) },
      laborDelta: primary.labor ? primary.labor.deltaPp : null,
      changed: Boolean(winner && party && winner !== party),
      progress: { reported: race?.progress?.reported ?? 0, total: race?.progress?.total ?? 0 },
    };
  });
}

/** One row per Council region, keyed by the region's first seat. The region is shaded by its first-preference
    leader (regionLeaderParty()); `projectedSeats` is the RSI AI projection of how many seats each group wins. */
export function regionRows(seats, snapshot, pointer = null) {
  const races = raceIndex(snapshot);
  const regions = firstSeatPerArea(seats);
  return regions.map((seat, index) => {
    const race = races.get(seat.seatId);
    const primary = byParty(snapshot?.comparison?.races?.[race?.raceId]?.primary);
    const party = regionLeaderParty(race);
    const unavailable = race?.coverage === 'not_covered' || race?.coverage === 'source_error';
    const projection = activeCouncilProjection(race, pointer);
    const projectedSeats = projection ? projection.seats.map(({ candidateId, count }) => {
      const group = groupAsCandidate(race.candidates.find((candidate) => candidate.candidateId === candidateId));
      return { party: displayPartyId(group), name: group.name, count };
    }) : null;
    return {
      seatId: seat.seatId,
      name: { en: seat.group, zh: seat.group },
      areaId: seat.area ?? null,
      feature: seat.feature,
      index,
      byRegion: true,
      positions: seats.filter((item) => item.area === seat.area).length,
      status: unavailable ? 'unavailable' : party ? 'leading' : 'none',
      stale: Boolean(race) && raceFreshness(race, pointer) === 'stale',
      party,
      projected: null,
      projectedSeats,
      leadPct: null,
      tcp: null,
      primary: Object.fromEntries(Object.entries(primary).map(([id, row]) => [id, row.currentPct])),
      prior: { winner: null, primary: Object.fromEntries(Object.entries(primary).map(([id, row]) => [id, row.priorPct])) },
      laborDelta: primary.labor ? primary.labor.deltaPp : null,
      changed: false,
      progress: { reported: race?.progress?.reported ?? 0, total: race?.progress?.total ?? 0 },
    };
  });
}

/** The chamber's seats for regionRows(): a seat is coloured only by an RSI AI projection (VEC does not allocate
    Council seats while counting); the others stay open. Every seat points at its region. */
export function regionSeatRows(rows) {
  return rows.flatMap((row) => {
    const projected = (row.projectedSeats ?? []).flatMap(({ party, name, count }) => Array.from({ length: count }, () => ({ party, name })));
    return Array.from({ length: row.positions }, (_, i) => ({
      seatId: row.seatId,
      name: { en: `${row.name.en} · seat ${i + 1} of ${row.positions}`, zh: `${row.name.zh} · ${row.positions} 席之 ${i + 1}` },
      areaId: row.areaId,
      status: projected[i] ? 'leading' : 'none',
      stale: row.stale,
      party: projected[i]?.party ?? null,
      projected: projected[i] ? { name: projected[i].name } : null,
      leadPct: null,
    }));
  });
}

const toHex = (rgb) => `#${rgb.match(/\d+/g).slice(0, 3).map((part) => Number(part).toString(16).padStart(2, '0')).join('').toUpperCase()}`;
const ramp = (color, t) => (t >= 1 ? color : toHex(interpolateRgb(PAPER, color)(t)));
const colorOf = (parties, id) => parties.find((party) => party.id === id)?.color ?? null;

export function shadeFill(row, shade, parties) {
  if (shade === 'labor') {
    const labor = colorOf(parties, 'labor');
    return { fill: row.laborDelta === null || !labor ? NEUTRAL : ramp(labor, clamp(-row.laborDelta / 36)), ring: false };
  }
  if (shade === 'onenation') {
    const color = colorOf(parties, 'onenation');
    return { fill: color ? ramp(color, clamp((row.primary.onenation ?? 0) / 40)) : NEUTRAL, ring: false };
  }
  const color = row.party && row.status !== 'none' && row.status !== 'unavailable' ? colorOf(parties, row.party) : null;
  if (!color) return { fill: NEUTRAL, ring: false };
  if (row.status === 'called' || row.status === 'final') return { fill: color, ring: true };
  // An RSI AI projection is drawn at full colour like a result, with its own (dashed) outline.
  if (row.projected) return { fill: color, ring: false, projected: true };
  // A Council region is shaded by its first-preference leader, at full colour: there is no two-candidate share.
  if (row.byRegion) return { fill: color, ring: false };
  return { fill: ramp(color, 0.42 + 0.58 * clamp(((row.leadPct ?? 50) - 50) / 12)), ring: false };
}

export function visualTally(rows) {
  const tally = {};
  for (const row of rows) tally[row.party ?? 'none'] = (tally[row.party ?? 'none'] || 0) + 1;
  return tally;
}
