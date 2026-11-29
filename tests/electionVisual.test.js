import { describe, expect, it } from 'vitest';
import { PARTIES } from '../src/lib/electionRules.js';
import { seatCatalogue } from '../src/lib/electionCatalogue.js';
import { seatStates } from '../src/lib/electionResults.js';
import { VIC_2022_WINNERS } from '../src/config/vicPriorWinners.generated.js';
import { shadeFill, visualEnabled, visualRows, visualTally } from '../src/lib/electionVisual.js';
import { visualPossible } from '../src/lib/electionState.js';

const candidate = (id, party, votes) => ({ candidateId: id, name: id, party, partyId: party, votes });
const race = (overrides = {}) => ({
  raceId: 'vic-2026/assembly/albert-park',
  eventId: 'vic-2026',
  electionDate: '2026-11-28',
  office: 'assembly',
  seatIds: ['albert-park'],
  positions: 1,
  candidates: [candidate('a', 'coalition', 5230), candidate('b', 'labor', 4770), candidate('c', 'greens', 100)],
  totals: { formal: 10100, informal: null, total: null },
  twoCandidate: { status: 'available', candidates: [{ candidateId: 'a', votes: 5230 }, { candidateId: 'b', votes: 4770 }] },
  leaderBasis: 'tcp',
  coverage: 'available',
  counting: { method: 'preferential', status: 'counting', round: null },
  decision: { status: 'uncalled', candidateIds: [], authority: null, evidenceUrl: null, decidedAt: null, firstObservedAt: null },
  progress: { unit: 'booths', reported: 12, total: 30, isEstimate: false },
  provenance: { sourceId: 'vec-2026', sourceUrl: null, sourceUpdatedAt: '2026-11-28T10:00:00.000Z', fetchedAt: '2026-11-28T10:01:00.000Z', publishedAt: null },
  ...overrides,
});
const primaryRow = (party, priorPct, currentPct) => ({ party, priorPct, currentPct, deltaPp: currentPct - priorPct, currentVotes: 1 });
const comparison = {
  offices: { assembly: { matchedContests: 1 } },
  races: {
    'vic-2026/assembly/albert-park': { primary: [primaryRow('coalition', 29.8, 51.8), primaryRow('labor', 36.4, 47.2), primaryRow('greens', 20.9, 1)] },
  },
};
const snapshot = { eventId: 'vic-2026', mode: 'live', races: [race()], comparison };
const noTcpSnapshot = { ...snapshot, races: [race({ twoCandidate: null, leaderBasis: 'tcp' })] };
const seats = [{ seatId: 'albert-park', label: { en: 'Albert Park', zh: 'Albert Park' }, area: 'southern-metropolitan', onBallot: true }];

describe('visualRows', () => {
  it('一行一席，领先方与 seatStates 一致', () => {
    const rows = visualRows(seats, snapshot, seatStates(snapshot), { 'albert-park': 'labor' });
    expect(rows).toHaveLength(seats.length);
    expect(rows[0]).toMatchObject({
      seatId: 'albert-park', index: 0, areaId: 'southern-metropolitan', status: 'leading', party: 'coalition', leadPct: 52.3, changed: true,
      prior: { winner: 'labor', primary: { coalition: 29.8, labor: 36.4 } },
      primary: { coalition: 51.8, labor: 47.2 },
      progress: { reported: 12, total: 30 },
    });
    expect(rows[0].laborDelta).toBeCloseTo(10.8);
    expect(rows[0].tcp.map(({ party }) => party)).toEqual(['coalition', 'labor']);
  });

  it('没有两党对比的选区没有领先者，也没有 NaN', () => {
    const row = visualRows(seats, noTcpSnapshot, seatStates(noTcpSnapshot), {})[0];
    expect(row).toMatchObject({ status: 'none', party: null, leadPct: null, tcp: null, changed: false });
  });

  it('已宣布的席位取 seatStates 的方，不自己比票数', () => {
    const decided = { ...snapshot, races: [race({ decision: { status: 'certified', candidateIds: ['b'], authority: 'VEC', evidenceUrl: null, decidedAt: null, firstObservedAt: '2026-12-01T00:00:00Z' } })] };
    const row = visualRows(seats, decided, seatStates(decided), { 'albert-park': 'labor' })[0];
    expect(row).toMatchObject({ status: 'final', party: 'labor', leadPct: 47.7, changed: false });
  });
});

describe('RSI AI projections', () => {
  const projection = { version: 'vic-assembly-scenarios-v1', status: 'projected', reason: 'stable-pair', candidateId: 'a', stressMargin: 2380, decidedAt: '2026-11-29T04:25:00.000Z' };
  const projectedSnapshot = { ...snapshot, races: [race({ projection })] };
  const rowOf = (snap, pointer = null) => visualRows(seats, snap, seatStates(snap, pointer), {}, pointer)[0];

  it('只有在计票中的预测席位带上 projected，领先方仍取 seatStates', () => {
    const row = rowOf(projectedSnapshot);
    expect(row).toMatchObject({ status: 'leading', party: 'coalition', projected: { name: 'a' } });
    expect(shadeFill(row, 'result', PARTIES.au)).toEqual({ fill: PARTIES.au.find((p) => p.id === 'coalition').color, ring: false, projected: true });
    expect(shadeFill(row, 'labor', PARTIES.au).projected).toBeUndefined();
  });

  it('待定、撤回、已宣布或数据过期时不显示预测', () => {
    expect(rowOf({ ...snapshot, races: [race({ projection: { ...projection, status: 'pending' } })] }).projected).toBeNull();
    expect(rowOf({ ...snapshot, races: [race({ projection: { ...projection, status: 'withdrawn' } })] }).projected).toBeNull();
    const declared = { ...snapshot, races: [race({ projection, decision: { status: 'certified', candidateIds: ['a'], authority: 'VEC', evidenceUrl: null, decidedAt: null, firstObservedAt: '2026-12-01T00:00:00Z' } })] };
    expect(rowOf(declared)).toMatchObject({ status: 'final', projected: null });
    const delayed = { sources: [{ sourceId: 'vec-2026', status: 'delayed', feeds: [] }] };
    expect(rowOf(projectedSnapshot, delayed).projected).toBeNull();
  });
});

describe('shadeFill', () => {
  const lead = { status: 'leading', party: 'coalition', leadPct: 55, laborDelta: -10, primary: {}, tcp: null };
  const noLabor = { ...lead, laborDelta: null };
  it('两届都没有工党候选人时 laborDelta 为空，摆动着色为灰', () => {
    const [row] = visualRows(seats, { ...snapshot, comparison: { ...comparison, races: { 'vic-2026/assembly/albert-park': { primary: [primaryRow('coalition', 50, 50)] } } } }, seatStates(snapshot), {});
    expect(row.laborDelta).toBeNull();
    expect(shadeFill(noLabor, 'labor', PARTIES.au).fill).toBe('#C7C8C4');
  });
  it('领先按幅度变浅，已宣布为全色加描边', () => {
    expect(shadeFill({ ...lead, leadPct: 62 }, 'result', PARTIES.au)).toEqual({ fill: '#1F4E9C', ring: false });
    expect(shadeFill({ ...lead, leadPct: 50 }, 'result', PARTIES.au).fill).not.toBe('#1F4E9C');
    expect(shadeFill({ ...lead, status: 'final', leadPct: 50 }, 'result', PARTIES.au)).toEqual({ fill: '#1F4E9C', ring: true });
    expect(shadeFill({ ...lead, status: 'none', party: null }, 'result', PARTIES.au)).toEqual({ fill: '#C7C8C4', ring: false });
  });
  it('色阶在范围两端截断', () => {
    expect(shadeFill({ ...lead, laborDelta: -50 }, 'labor', PARTIES.au).fill).toBe('#C8302E');
    expect(shadeFill({ ...lead, laborDelta: 4 }, 'labor', PARTIES.au).fill).toBe(shadeFill({ ...lead, laborDelta: 0 }, 'labor', PARTIES.au).fill);
    expect(shadeFill({ ...lead, primary: { onenation: 55 } }, 'onenation', PARTIES.au).fill).toBe('#F36C21');
  });
});

describe('visualEnabled', () => {
  const withComparison = { ...snapshot, races: [race(), race({ raceId: 'vic-2026/council/x', office: 'council', seatIds: ['a', 'b', 'c', 'd', 'e'], positions: 5 })], comparison: { ...comparison, offices: { assembly: {}, council: {} } } };
  it('开关三个条件缺一不可', () => {
    expect(visualEnabled({ layout: 'v2', event: 'vic-2026', office: 'assembly' }, withComparison)).toBe(true);
    expect(visualEnabled({ layout: null, event: 'vic-2026', office: 'assembly' }, withComparison)).toBe(false);
    expect(visualEnabled({ layout: 'v2', event: 'vic-2026', office: 'council' }, withComparison)).toBe(false);
    expect(visualEnabled({ layout: 'v2', event: 'vic-2026', office: 'assembly' }, { ...withComparison, comparison: null })).toBe(false);
  });
  it('只有单席选区的议院才可能用新版面（不看快照）', () => {
    expect(visualPossible({ layout: 'v2', event: 'vic-2026', office: 'assembly' })).toBe(true);
    expect(visualPossible({ layout: null, event: 'vic-2026', office: 'assembly' })).toBe(false);
    expect(visualPossible({ layout: 'v2', event: 'vic-2026', office: 'council' })).toBe(false);
    expect(visualPossible({ layout: 'v2', event: 'us-2026', office: 'senate' })).toBe(false);
    expect(visualPossible({ layout: 'v2', event: 'nsw-2027', office: 'council' })).toBe(false);
  });
});

describe('visualTally', () => {
  it('按领先或已宣布的政党计数，其余为 none', () => {
    expect(visualTally([{ party: 'labor' }, { party: 'labor' }, { party: null }, { party: 'coalition' }])).toEqual({ labor: 2, coalition: 1, none: 1 });
  });
});

describe('VIC_2022_WINNERS', () => {
  it('2022 当选方覆盖全部 88 席', () => {
    expect(Object.keys(VIC_2022_WINNERS)).toHaveLength(88);
    expect(Object.keys(VIC_2022_WINNERS).sort()).toEqual(seatCatalogue('vic-2026', 'assembly').map(({ seatId }) => seatId).sort());
    expect(Object.values(VIC_2022_WINNERS).every((party) => typeof party === 'string')).toBe(true);
  });
});
