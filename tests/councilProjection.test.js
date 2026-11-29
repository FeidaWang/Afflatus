// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { sourceById } from '../src/config/electionSources.js';
import { snapshotErrors } from '../src/lib/electionResults.js';
import { parseVecFeed } from '../scripts/elections/vec-adapter.mjs';
import { feedXml, regionXml } from './helpers/electionFixtures.js';

// The contract an RSI AI Council projection must meet (validCouncilProjection in electionResults.js).
const source = sourceById('vec-sample');
const [region] = parseVecFeed(feedXml({ category: 'UpperHouse', contests: [regionXml({ name: 'Eastern Victoria' })] }), {
  feed: source.feeds[1], source, fetchedAt: '2026-11-28T10:00:00.000Z', payloadHash: null, fileName: 'x.zip',
}).races;
const live = (projection, overrides = {}) => ({
  schemaVersion: 1, eventId: 'vic-2026', snapshotId: 'x', mode: 'live', isSynthetic: false, sourceIds: ['vec-2026'], publishedAt: '2026-11-28T10:00:00.000Z',
  races: [{ ...region, provenance: { ...region.provenance, sourceId: 'vec-2026' }, projection, ...overrides }],
});
const projected = (seats) => ({ version: 'vic-council-test-v1', status: 'projected', seats, decidedAt: '2026-11-28T10:00:00.000Z' });

describe('RSI AI Council projection', () => {
  it('accepts seats projected for some of the region’s groups, at most five in all', () => {
    expect(snapshotErrors(live(projected([{ candidateId: 'vec-group-50', count: 2 }, { candidateId: 'vec-group-51', count: 1 }])))).toEqual([]);
    expect(snapshotErrors(live(projected([{ candidateId: 'vec-group-50', count: 3 }, { candidateId: 'vec-group-51', count: 2 }])))).toEqual([]);
    expect(snapshotErrors(live({ version: 'v', status: 'pending' }))).toEqual([]);
    expect(snapshotErrors(live({ version: 'v', status: 'withdrawn', decidedAt: '2026-11-28T10:00:00.000Z' }))).toEqual([]);
  });

  it('rejects more seats than positions, unknown or repeated groups, empty lists, or a decided region', () => {
    const bad = [
      projected([{ candidateId: 'vec-group-50', count: 4 }, { candidateId: 'vec-group-51', count: 2 }]),
      projected([{ candidateId: 'vec-group-99', count: 1 }]),
      projected([{ candidateId: 'vec-group-50', count: 1 }, { candidateId: 'vec-group-50', count: 1 }]),
      projected([{ candidateId: 'vec-group-50', count: 0 }]),
      projected([]),
      { ...projected([{ candidateId: 'vec-group-50', count: 1 }]), decidedAt: null },
      { version: 'v', status: 'withdrawn' },
      { status: 'pending' },
    ];
    for (const projection of bad) expect(snapshotErrors(live(projection)), JSON.stringify(projection)).toContain('vic-2026/council/eastern-victoria: projection');
    const declared = { status: 'certified', candidateIds: ['vec-group-50'], authority: 'VEC', evidenceUrl: null, decidedAt: '2026-12-10T00:00:00.000Z', firstObservedAt: '2026-12-10T00:00:00.000Z' };
    expect(snapshotErrors(live(projected([{ candidateId: 'vec-group-50', count: 1 }]), { decision: declared }))).toContain('vic-2026/council/eastern-victoria: projection');
  });

  it('is VEC only', () => {
    const snapshot = live(projected([{ candidateId: 'vec-group-50', count: 1 }]));
    snapshot.races[0].provenance.sourceId = 'vec-sample';
    expect(snapshotErrors(snapshot)).toContain('vic-2026/council/eastern-victoria: projection');
  });
});
