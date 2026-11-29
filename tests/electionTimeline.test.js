// @vitest-environment node
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import handler from '../api/election-feed.js';
import { sourceById } from '../src/config/electionSources.js';
import { seatCatalogue } from '../src/lib/electionCatalogue.js';
import { seatStates } from '../src/lib/electionResults.js';
import { PARTIES } from '../src/lib/electionRules.js';
import { collectOnce, directoryTransport } from '../scripts/elections/collector.mjs';
import { publishVecLatest } from '../scripts/elections/publish.mjs';
import { timelineDocument, timelineEntry, timelineFile, validTimeline } from '../scripts/elections/timeline.mjs';
import { publicFile, validPublicDocument } from '../scripts/elections/vec-public-store.mjs';
import { contestXml, feedXml, zipOf } from './helpers/electionFixtures.js';

const seats = seatCatalogue('vic-2026', 'assembly');
const PARTY_CYCLE = ['labor', 'coalition', 'greens', 'onenation', 'teal'];
const candidate = (id, party, votes) => ({ candidateId: id, name: id, party, partyId: party, votes });
const race = (seat, i) => ({
  raceId: `vic-2026/assembly/${seat.seatId}`, eventId: 'vic-2026', electionDate: '2026-11-28', office: 'assembly',
  seatIds: [seat.seatId], positions: 1,
  candidates: [candidate('a', PARTY_CYCLE[i % 5], 600), candidate('b', 'labor', 400)],
  totals: { formal: 1000, informal: null, total: null },
  twoCandidate: { status: 'available', candidates: [{ candidateId: 'a', votes: 600 }, { candidateId: 'b', votes: 400 }] },
  leaderBasis: 'tcp', coverage: 'available',
  counting: { method: 'preferential', status: 'counting', round: null },
  decision: { status: 'uncalled', candidateIds: [], authority: null, evidenceUrl: null, decidedAt: null, firstObservedAt: null },
  progress: { unit: 'booths', reported: 1, total: 2, isEstimate: false },
  provenance: { sourceId: 'vec-2026', sourceUrl: null, sourceUpdatedAt: '2026-11-28T10:00:00.000Z', fetchedAt: '2026-11-28T10:01:00.000Z', publishedAt: null },
});
// Seats 0..9 have no race, 10..19 are unavailable, the rest lead.
const snapshot = {
  snapshotId: 'vic-2026-20261128T093000000Z-aaaaaaaa', eventId: 'vic-2026', mode: 'live',
  publishedAt: '2026-11-28T09:30:00.000Z',
  races: seats.slice(10).map((seat, i) => (i < 10 ? { ...race(seat, i), coverage: 'source_error' } : race(seat, i))),
};
const entry = (publishedAt, label = 'a') => ({ ...timelineEntry(snapshot, 'assembly', seats), snapshotId: `id-${label}`, publishedAt });

describe('timelineEntry', () => {
  it('条目的席数之和为总席数，领先方与页面一致', () => {
    const e = timelineEntry(snapshot, 'assembly', seats);
    expect(Object.values(e.seats).reduce((a, b) => a + b, 0)).toBe(seats.length);
    expect(e.lead).toHaveLength(seats.length);
    expect(e).toMatchObject({ snapshotId: snapshot.snapshotId, publishedAt: snapshot.publishedAt, formal: 68000 });
    const states = seatStates(snapshot);
    seats.forEach((s, i) => expect(e.lead[i]).toBe(states[s.seatId]?.party ? PARTIES.au.findIndex((p) => p.id === states[s.seatId].party) : -1));
    expect(e.seats.none).toBe(20);
    expect(e.seats.labor + e.seats.coalition + e.seats.greens + e.seats.onenation + e.seats.teal).toBe(68);
  });
});

describe('Council timeline', () => {
  const councilSeats = seatCatalogue('vic-2026', 'council');
  const group = (id, name, votes) => ({ candidateId: id, name, party: null, partyId: null, votes });
  const region = (id, candidates) => ({
    ...race({ seatId: `${id}-1` }, 0), raceId: `vic-2026/council/${id}`, office: 'council', seatIds: [1, 2, 3, 4, 5].map((n) => `${id}-${n}`), positions: 5,
    candidates, twoCandidate: null, leaderBasis: null, counting: { method: 'stv', status: 'counting', round: null },
  });
  const councilSnapshot = {
    ...snapshot,
    races: [
      region('northern-victoria', [group('vec-group-1', 'One Nation Victoria', 520), group('vec-group-2', 'Liberal / The Nationals', 400)]),
      region('northern-metropolitan', [group('vec-group-3', 'The Greens', 300), group('vec-group-4', 'Australian Labor Party', 200)]),
    ],
  };
  it('每个快照记下 8 个大区的第一优先票领先方', () => {
    const e = timelineEntry(councilSnapshot, 'council', councilSeats);
    expect(e.lead).toHaveLength(8);
    const index = (id) => PARTIES.au.findIndex((party) => party.id === id);
    const regions = [...new Set(councilSeats.map((seat) => seat.area))];
    expect(e.lead[regions.indexOf('northern-victoria')]).toBe(index('onenation'));
    expect(e.lead[regions.indexOf('northern-metropolitan')]).toBe(index('greens'));
    expect(e.seats).toMatchObject({ onenation: 1, greens: 1, none: 6 });
    expect(e.formal).toBe(2000);
    const doc = timelineDocument([e], 'council');
    expect(doc.office).toBe('council');
    expect(validTimeline(doc, 'council')).toBe(true);
    // An Assembly file is not a Council file, and the other way round.
    expect(validTimeline(doc)).toBe(false);
    expect(validTimeline(timelineDocument([entry('2026-11-28T09:00:00.000Z')]), 'council')).toBe(false);
  });
  it('is a public file of its own, timeline-council.json', () => {
    expect(timelineFile('council')).toBe('timeline-council.json');
    expect(timelineFile('assembly')).toBe('timeline.json');
    expect(timelineFile('senate')).toBe(null);
    const doc = timelineDocument([timelineEntry(councilSnapshot, 'council', councilSeats)], 'council');
    expect(publicFile('timeline-council.json')).toBe(true);
    expect(validPublicDocument('timeline-council.json', doc)).toBe(true);
    expect(validPublicDocument('timeline.json', doc)).toBe(false);
  });
});

describe('validTimeline', () => {
  const a = entry('2026-11-28T09:00:00.000Z', 'a');
  const b = entry('2026-11-28T09:10:00.000Z', 'b');
  it('校验拒绝乱序和长度不对的文件', () => {
    expect(validTimeline(timelineDocument([a, b]))).toBe(true);
    expect(validTimeline(timelineDocument([b, a]))).toBe(false);
    expect(validTimeline({ ...timelineDocument([a]), entries: [{ ...a, lead: [0] }] })).toBe(false);
    expect(validTimeline({ ...timelineDocument([a]), entries: [{ ...a, seats: { ...a.seats, none: 0 } }] })).toBe(false);
    expect(validTimeline({ ...timelineDocument([a]), schemaVersion: 2 })).toBe(false);
    expect(validTimeline(null)).toBe(false);
  });
  it('is a public file, checked by validTimeline', () => {
    expect(publicFile('timeline.json')).toBe(true);
    expect(validPublicDocument('timeline.json', timelineDocument([a, b]))).toBe(true);
    expect(validPublicDocument('timeline.json', timelineDocument([b, a]))).toBe(false);
  });
});

describe('publishing the timeline', () => {
  const sourceConfig = { ...sourceById('vec-2026'), enabled: true, expectedEventName: 'Fixture Victorian election', expectedEventId: '1', feeds: [sourceById('vec-2026').feeds[0]] };
  const SNAPSHOTS = 'https://example.blob.core.windows.net/afflatus-elections?sig=fixture';
  const env = { VEC_PUBLIC_RESULTS: '1', ELECTION_SNAPSHOT_WRITER_URL: SNAPSHOTS };
  const NOW = new Date('2026-11-28T09:10:00Z');
  const xml = (votes) => feedXml({ eventName: 'Fixture Victorian election', contests: [contestXml({ name: 'Albert Park', votes })] });
  let temporary;
  afterEach(async () => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    if (temporary) await rm(temporary, { recursive: true, force: true });
    temporary = null;
  });

  async function localStore(stamps) {
    vi.useFakeTimers({ toFake: ['Date'] });
    temporary = await mkdtemp(join(tmpdir(), 'vec-tl-'));
    const store = join(temporary, 'store');
    const feed = join(temporary, 'feed');
    await (await import('node:fs/promises')).mkdir(feed);
    for (const [i, stamp] of stamps.entries()) {
      vi.setSystemTime(new Date(NOW.getTime() + i * 60000));
      const name = `State2026mediafileverboselhv2_20261128_${stamp}.zip`;
      await writeFile(join(feed, name), zipOf('result.xml', xml({ a: 10 + i, b: 5 })));
      const result = await collectOnce({ source: sourceConfig, store, transport: directoryTransport(feed), force: true });
      expect(result.outcome).toBe('published');
    }
    return store;
  }
  const fakeBlob = ({ failTimeline = false } = {}) => {
    const blobs = new Map();
    const puts = [];
    const fetchImpl = vi.fn(async (url, options) => {
      const path = url.pathname;
      const record = blobs.get(path);
      if (options.method === 'PUT') {
        if (failTimeline && path.endsWith('/timeline.json')) return new Response(null, { status: 503 });
        if (options.headers['If-None-Match'] === '*' && record) return new Response(null, { status: 412 });
        if (options.headers['If-Match'] && options.headers['If-Match'] !== record?.etag) return new Response(null, { status: 412 });
        puts.push(path);
        blobs.set(path, { body: options.body, etag: `"${puts.length}"` });
        return new Response(null, { status: 201 });
      }
      return record ? new Response(record.body, { headers: { etag: record.etag } }) : new Response(null, { status: 404 });
    });
    return { blobs, puts, fetchImpl };
  };
  const timelineOf = (blobs) => JSON.parse(blobs.get('/afflatus-elections/vic-2026/timeline.json').body);

  it('发布器在已有文件上只追加新快照', async () => {
    const store = await localStore(['200500', '200600']);
    const history = JSON.parse(await readFile(join(store, 'vic-2026', 'latest.json'), 'utf8')).history;
    expect(history).toHaveLength(2);
    const { blobs, fetchImpl } = fakeBlob();
    // seed the public timeline with the first snapshot only
    const first = await readFile(join(store, 'vic-2026', 'snapshots', `${history[0].snapshotId}.json`), 'utf8');
    const seed = timelineDocument([timelineEntry(JSON.parse(first), 'assembly', seats)]);
    blobs.set('/afflatus-elections/vic-2026/timeline.json', { body: JSON.stringify(seed), etag: '"seed"' });
    expect(await publishVecLatest(store, { env, fetchImpl })).toBe('published');
    const doc = timelineOf(blobs);
    expect(doc.entries.map((e) => e.snapshotId)).toEqual(history.map((h) => h.snapshotId));
    expect(validTimeline(doc)).toBe(true);
    expect(doc.entries[0]).toEqual(seed.entries[0]);
  });

  it('没有线上文件时从历史建立一份完整的', async () => {
    const store = await localStore(['200500', '200600']);
    const { blobs, fetchImpl } = fakeBlob();
    expect(await publishVecLatest(store, { env, fetchImpl })).toBe('published');
    expect(timelineOf(blobs).entries).toHaveLength(2);
  });

  it('时间轴写入失败不影响发布结果', async () => {
    const store = await localStore(['200500']);
    const { blobs, fetchImpl } = fakeBlob({ failTimeline: true });
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await publishVecLatest(store, { env, fetchImpl })).toBe('published');
    expect(blobs.has('/afflatus-elections/vic-2026/latest.json')).toBe(true);
    expect(blobs.has('/afflatus-elections/vic-2026/timeline.json')).toBe(false);
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });

  it('API 与 vercel.json 放行 timeline.json', async () => {
    const vercel = JSON.parse(await readFile('vercel.json', 'utf8'));
    expect(vercel.rewrites).toContainEqual({ source: '/elections-feed/vic-2026/timeline.json', destination: '/api/election-feed?event=vic-2026&file=timeline.json' });
    const store = await localStore(['200500']);
    const { fetchImpl } = fakeBlob();
    await publishVecLatest(store, { env, fetchImpl });
    vi.stubGlobal('fetch', fetchImpl);
    vi.stubEnv('VEC_PUBLIC_RESULTS', '1');
    vi.stubEnv('ELECTION_SNAPSHOT_READER_URL', SNAPSHOTS);
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn(), setHeader: vi.fn() };
    await handler({ method: 'GET', query: { event: 'vic-2026', file: 'timeline.json' } }, res);
    expect(res.status).toHaveBeenLastCalledWith(200);
    expect(res.json).toHaveBeenLastCalledWith(expect.objectContaining({ eventId: 'vic-2026', office: 'assembly', entries: [expect.any(Object)] }));
    vi.unstubAllGlobals();
  });
});
