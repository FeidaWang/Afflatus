// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PARTIES } from '../src/lib/electionRules.js';
import { hemicycleSvg } from '../src/lib/electionCharts/hemicycle.js';
import { seatStripSvg } from '../src/lib/electionCharts/seatStrip.js';
import { dumbbellSvg } from '../src/lib/electionCharts/dumbbell.js';
import { scatterSvg } from '../src/lib/electionCharts/scatter.js';
import { atlasSvg, atlasBoxes } from '../src/lib/electionCharts/atlas.js';
import { changedHands, inBox, seatArrowsSvg, seatFlows, winnerFall } from '../src/lib/electionCharts/seatArrows.js';
import { EQUAL_SIZE, equalSeatLayout, equalSeatsSvg } from '../src/lib/electionCharts/equalSeats.js';
import { seatCatalogue } from '../src/lib/electionCatalogue.js';
import { GEOGRAPHY_VERSION } from '../src/lib/electionGeography.js';
import { VIC_EQUAL_SEATS } from '../src/config/vicEqualSeats.generated.js';
import { labelWidth, timelineSvg } from '../src/lib/electionCharts/timelineChart.js';
import { rows88, statewide } from './helpers/vicVisualFixture.js';

const parse = (svg) => new DOMParser().parseFromString(svg, 'image/svg+xml');
const opts = { parties: PARTIES.au, majority: 45, lang: 'en' };
const byId = Object.fromEntries(rows88.map((row) => [row.seatId, row]));
const noLead = (row) => ({ ...row, status: 'none', party: null, leadPct: null });

describe('hemicycle', () => {
  const svg = hemicycleSvg(rows88, opts);
  it('draws 88 marks; centre is the largest party seat count', () => {
    const doc = parse(svg);
    expect(doc.querySelectorAll('.el-v2-mark')).toHaveLength(88);
    expect(doc.querySelector('.el-v2-hemi-n').textContent).toBe('59');
    expect(doc.querySelectorAll('.el-v2-mark[tabindex="0"]')).toHaveLength(1);
    expect(doc.documentElement.getAttribute('aria-label')).toContain('59');
    expect(doc.documentElement.getAttribute('role')).toBe('img');
    expect(doc.documentElement.getAttribute('viewBox')).toBe('0 0 640 614');
    expect(svg).toContain('45 for a majority');
  });
  it('seats the parties as the room does: government on the Speaker\'s right, opposition left, crossbench at the far end', () => {
    const doc = parse(svg);
    const marks = [...doc.querySelectorAll('.el-v2-mark')].map((mark) => {
      const circle = mark.querySelector('circle');
      return { party: byId[mark.getAttribute('data-seat')].party, x: +circle.getAttribute('cx'), y: +circle.getAttribute('cy') };
    });
    const mean = (party, key) => marks.filter((mark) => mark.party === party).reduce((sum, mark, _, all) => sum + mark[key] / all.length, 0);
    // The Coalition leads 59 seats here, so it is the government; the Speaker is at the bottom, facing up.
    expect(mean('coalition', 'x')).toBeGreaterThan(320);
    expect(mean('labor', 'x')).toBeLessThan(320);
    expect(mean('greens', 'y')).toBeLessThan(mean('labor', 'y'));
    expect(doc.querySelector('.el-v2-room').textContent).toBe('Speaker');
    const sides = [...doc.querySelectorAll('.el-v2-hemi-side')].map((text) => [text.textContent, +text.getAttribute('x')]);
    expect(sides).toEqual([['Government · Coalition', expect.any(Number)], ['Opposition · Labor', expect.any(Number)]]);
    expect(sides[0][1]).toBeGreaterThan(sides[1][1]);
  });
  it('seats the Council by party side even though each region\'s five seats share its id', () => {
    const region = (id, parties) => parties.map((party) => ({ seatId: `${id}-1`, name: { en: id, zh: id }, status: party ? 'leading' : 'none', party, projected: party ? { name: party } : null, leadPct: null, prior: { primary: {} }, primary: {} }));
    const rows = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].flatMap((id) => region(id, ['coalition', 'coalition', 'labor', 'onenation', null]));
    const doc = parse(hemicycleSvg(rows, { ...opts, majority: 21, officeId: 'council' }));
    const marks = [...doc.querySelectorAll('.el-v2-mark')].map((mark) => ({ x: +mark.querySelector('circle').getAttribute('cx'), label: mark.getAttribute('aria-label') }));
    const [, , width] = doc.documentElement.getAttribute('viewBox').split(' ').map(Number);
    const mean = (party) => marks.filter((mark) => mark.label.includes(` · ${party} · `)).reduce((sum, mark, _, all) => sum + mark.x / all.length, 0);
    // 16 Coalition seats against 8 Labor: the Coalition is the government, on the President's right.
    expect(mean('Coalition')).toBeGreaterThan(width / 2);
    expect(mean('Labor')).toBeLessThan(width / 2);
  });
  it('handles no leaders without NaN', () => {
    const empty = hemicycleSvg(rows88.map(noLead), opts);
    expect(empty).not.toContain('NaN');
    expect(parse(empty).querySelector('.el-v2-hemi-n').textContent).toBe('0');
  });
  it('speaks Chinese', () => {
    expect(hemicycleSvg(rows88, { ...opts, lang: 'zh' })).toContain('过半需 45 席');
  });
});

describe('seat strip', () => {
  const none = noLead(rows88[0]);
  const mixed = [none, ...rows88.slice(1)];
  const doc = parse(seatStripSvg(mixed, opts));
  it('ascending by margin, no-leader first and shortest', () => {
    const bars = [...doc.querySelectorAll('rect.el-v2-mark')];
    expect(bars).toHaveLength(88);
    expect(bars[0].getAttribute('data-seat')).toBe(none.seatId);
    expect(bars[0].getAttribute('height')).toBe('2');
    const expected = rows88.slice(1).sort((a, b) => a.leadPct - b.leadPct).map((row) => row.seatId);
    expect(bars.map((bar) => bar.getAttribute('data-seat')).slice(1)).toEqual(expected);
    expect(doc.querySelectorAll('rect.el-v2-prior')).toHaveLength(88);
    expect(doc.querySelector('rect.el-v2-prior').getAttribute('height')).toBe('9');
  });
  it('has axis ticks and end labels, no NaN', () => {
    const svg = seatStripSvg(rows88.map(noLead), opts);
    expect(svg).not.toContain('NaN');
    const text = doc.documentElement.textContent;
    for (const tick of ['50', '55', '60', '70']) expect(text).toContain(tick);
    expect(doc.documentElement.getAttribute('viewBox')).toBe('0 0 1200 210');
  });
  it('marks declared and stale seats like the maps do', () => {
    const rows = rows88.map((row, i) => (i === 0 ? { ...row, status: 'called', stale: true } : i === 1 ? { ...row, status: 'final' } : row));
    const strip = parse(seatStripSvg(rows, opts));
    expect(strip.querySelector(`rect.el-v2-mark[data-seat="${rows[0].seatId}"]`).getAttribute('class')).toBe('el-v2-mark is-declared is-stale');
    expect(strip.querySelector(`rect.el-v2-mark[data-seat="${rows[1].seatId}"]`).getAttribute('class')).toBe('el-v2-mark is-declared');
    expect(strip.querySelectorAll('.is-declared')).toHaveLength(2);
    expect(strip.querySelectorAll('.is-stale')).toHaveLength(1);
  });
});

describe('dumbbell', () => {
  const doc = parse(dumbbellSvg(statewide, opts));
  it('one row per party in descending current share, fixed number format', () => {
    const text = doc.documentElement.textContent;
    // real snapshot: labor 17.7% (-18.9), coalition 35.6% (+1.1)
    expect(text).toContain('35.6%');
    expect(text).toContain('+1.1');
    expect(text).toContain('−18.9');
    expect(doc.querySelectorAll('.el-v2-dumb-row')).toHaveLength(statewide.length);
    const order = [...doc.querySelectorAll('.el-v2-dumb-row')].map((row) => row.getAttribute('data-party'));
    expect(order[0]).toBe('coalition');
    expect(doc.querySelectorAll('circle.el-v2-dumb-now')).toHaveLength(statewide.length);
    expect(doc.querySelectorAll('circle.el-v2-dumb-prior')).toHaveLength(statewide.length);
    expect(doc.documentElement.getAttribute('role')).toBe('img');
    expect(dumbbellSvg(statewide, opts)).not.toContain('NaN');
  });
});

describe('scatter', () => {
  it('skips seats with no Labor comparison', () => {
    const noLabor = { ...rows88[10], seatId: 'x-nolabor', laborDelta: null };
    const doc = parse(scatterSvg([...rows88.slice(0, 10), noLabor], opts));
    expect(doc.querySelectorAll('circle.el-v2-mark')).toHaveLength(10);
    expect(doc.querySelectorAll('circle.el-v2-mark[tabindex="0"]')).toHaveLength(1);
  });
  it('colours by leader, grey without one, no NaN', () => {
    const doc = parse(scatterSvg([rows88[0], noLead(rows88[1])], opts));
    const marks = [...doc.querySelectorAll('circle.el-v2-mark')];
    expect(marks[1].getAttribute('fill')).toBe('#C7C8C4');
    expect(marks[0].getAttribute('fill')).not.toBe('#C7C8C4');
    expect(scatterSvg(rows88, opts)).not.toContain('NaN');
    expect(scatterSvg([], opts)).not.toContain('NaN');
  });
  it('marks declared and stale seats like the maps do', () => {
    const rows = rows88.map((row, i) => (i === 0 ? { ...row, status: 'final', stale: true } : i === 1 ? { ...row, stale: true } : row));
    const doc = parse(scatterSvg(rows, opts));
    expect(doc.querySelector(`[data-seat="${rows[0].seatId}"]`).getAttribute('class')).toBe('el-v2-mark is-declared is-stale');
    expect(doc.querySelector(`[data-seat="${rows[1].seatId}"]`).getAttribute('class')).toBe('el-v2-mark is-stale');
    expect(doc.querySelectorAll('.is-declared')).toHaveLength(1);
  });
});

describe('seat marks name the seat, its leader, status and share', () => {
  const map = JSON.parse(readFileSync('public/assets/elections/maps/2026-11-04/vic-assembly.json', 'utf8'));
  const brunswick = byId.brunswick;
  const rows = rows88.map((row) => (row.seatId === 'albert-park' ? { ...row, status: 'called' } : row.seatId === 'brunswick' ? noLead(row) : row));
  const charts = {
    hemicycle: (lang) => hemicycleSvg(rows, { ...opts, lang }),
    strip: (lang) => seatStripSvg(rows, { ...opts, lang }),
    scatter: (lang) => scatterSvg(rows, { ...opts, lang }),
    atlas: (lang) => atlasSvg(map, rows, { ...opts, lang, shade: 'result', label: 'Map', box: atlasBoxes(map, rows).state }),
    equal: (lang) => equalSeatsSvg(VIC_EQUAL_SEATS.layout, rows, { ...opts, lang, shade: 'result', r: EQUAL_SIZE.r }),
  };
  const ashwood = byId.ashwood;
  const party = PARTIES.au.find((item) => item.id === ashwood.party);
  it.each(Object.keys(charts))('%s', (name) => {
    const label = (lang, seat) => parse(charts[name](lang)).querySelector(`.el-v2-mark[data-seat="${seat}"]`).getAttribute('aria-label');
    expect(label('en', 'ashwood')).toBe(`Ashwood · ${party.en} · ahead · ${ashwood.leadPct.toFixed(1)}%`);
    expect(label('zh', 'ashwood')).toBe(`Ashwood · ${party.zh} · 领先 · ${ashwood.leadPct.toFixed(1)}%`);
    expect(label('en', 'albert-park')).toMatch(/^Albert Park · .+ · declared · \d+\.\d%$/);
    expect(label('zh', 'albert-park')).toContain('已宣布');
    if (name !== 'scatter' || brunswick.laborDelta !== null) {
      expect(label('en', 'brunswick')).toBe('Brunswick · no leader');
      expect(label('zh', 'brunswick')).toBe('Brunswick · 未领先');
    }
    expect(parse(charts[name]('en')).querySelector('.el-v2-mark').getAttribute('role')).toBe('graphics-symbol');
  });
});

describe('RSI AI projections show in every seat chart, apart from declarations', () => {
  const map = JSON.parse(readFileSync('public/assets/elections/maps/2026-11-04/vic-assembly.json', 'utf8'));
  const rows = rows88.map((row) => (row.seatId === 'ashwood' ? { ...row, projected: { name: 'A. Candidate' } } : row.seatId === 'albert-park' ? { ...row, status: 'called' } : row));
  const colour = PARTIES.au.find((item) => item.id === byId.ashwood.party).color;
  const charts = {
    strip: () => seatStripSvg(rows, opts),
    scatter: () => scatterSvg(rows, opts),
    atlas: () => atlasSvg(map, rows, { ...opts, shade: 'result', label: 'Map', box: atlasBoxes(map, rows).state }),
    equal: () => equalSeatsSvg(VIC_EQUAL_SEATS.layout, rows, { ...opts, shade: 'result', r: EQUAL_SIZE.r }),
  };
  it.each(Object.keys(charts))('%s', (name) => {
    const doc = parse(charts[name]());
    const mark = doc.querySelector('.el-v2-mark[data-seat="ashwood"]');
    expect(mark.getAttribute('class')).toBe('el-v2-mark is-projected');
    expect(mark.getAttribute('aria-label')).toContain('Projected by RSI AI');
    expect(doc.querySelectorAll('.is-projected')).toHaveLength(1);
    expect(doc.querySelector('.el-v2-mark[data-seat="albert-park"]').getAttribute('class')).toBe('el-v2-mark is-declared');
    if (name !== 'strip') expect(mark.getAttribute('fill')).toBe(colour);
  });
  it('hemicycle: full colour and a hollow dot, the solid dot stays for declared seats', () => {
    const doc = parse(hemicycleSvg(rows, opts));
    const mark = doc.querySelector('.el-v2-mark[data-seat="ashwood"]');
    expect(mark.querySelector('circle').getAttribute('fill')).toBe(colour);
    expect(mark.querySelectorAll('.el-v2-proj-dot')).toHaveLength(1);
    expect(doc.querySelectorAll('.el-v2-proj-dot')).toHaveLength(1);
    expect(mark.getAttribute('aria-label')).toContain('Projected by RSI AI');
  });
  it('shading by swing or One Nation ignores projections', () => {
    const doc = parse(atlasSvg(map, rows, { ...opts, shade: 'labor', label: 'Map', box: atlasBoxes(map, rows).state }));
    expect(doc.querySelectorAll('.is-projected')).toHaveLength(0);
  });
});

describe('atlas and equal-size seat map', () => {
  const map = JSON.parse(readFileSync('public/assets/elections/maps/2026-11-04/vic-assembly.json', 'utf8'));
  const aopts = { ...opts, label: 'Map' };
  it('atlas draws one path per seat and shading follows the shade', () => {
    const box = atlasBoxes(map, rows88).state;
    const a = parse(atlasSvg(map, rows88, { ...aopts, shade: 'result', box }));
    expect(a.querySelectorAll('path.el-v2-mark')).toHaveLength(88);
    expect(a.documentElement.getAttribute('role')).toBe('img');
    expect(a.documentElement.getAttribute('viewBox')).toBe(box.join(' '));
    expect(a.querySelectorAll('.el-v2-mark[tabindex="0"]')).toHaveLength(1);
    const b = parse(atlasSvg(map, rows88, { ...aopts, shade: 'onenation', box }));
    expect(b.querySelector('[data-seat="brunswick"]').getAttribute('fill')).not.toBe(a.querySelector('[data-seat="brunswick"]').getAttribute('fill'));
  });
  it('atlas marks declared seats and stale seats', () => {
    const rows = rows88.map((row, i) => (i === 0 ? { ...row, status: 'called', stale: true } : row));
    const a = parse(atlasSvg(map, rows, { ...aopts, shade: 'result', box: atlasBoxes(map, rows).state }));
    expect(a.querySelector(`[data-seat="${rows[0].seatId}"]`).getAttribute('class')).toBe('el-v2-mark is-declared is-stale');
    expect(a.querySelectorAll('.is-declared')).toHaveLength(1);
  });
  it('metro box sits inside the state box', () => {
    const { state, metro } = atlasBoxes(map, rows88);
    expect(metro[2]).toBeLessThan(state[2]);
    expect(metro[0]).toBeGreaterThan(state[0]);
  });
  it('equal-size layout does not overlap, stays inside, and repeats', () => {
    const o = { width: 560, height: 380, r: 13.5 };
    const l = equalSeatLayout(map, rows88, o);
    expect(l).toHaveLength(88);
    expect(l).toEqual(equalSeatLayout(map, rows88, o));
    for (const p of l) {
      expect(p.x).toBeGreaterThanOrEqual(13.5);
      expect(p.x).toBeLessThanOrEqual(546.5);
      expect(p.y).toBeGreaterThanOrEqual(13.5);
      expect(p.y).toBeLessThanOrEqual(366.5);
    }
    const close = l.flatMap((p, i) => l.slice(i + 1).map((q) => Math.hypot(p.x - q.x, p.y - q.y))).filter((d) => d < 24);
    expect(close).toHaveLength(0);
  });
  it('equal-size svg draws one circle per seat', () => {
    const o = { width: 560, height: 380, r: 13.5 };
    const doc = parse(equalSeatsSvg(equalSeatLayout(map, rows88, o), rows88, { ...opts, shade: 'result', r: 13.5 }));
    expect(doc.querySelectorAll('circle.el-v2-mark')).toHaveLength(88);
    expect(doc.documentElement.getAttribute('role')).toBe('img');
    expect(doc.querySelectorAll('.el-v2-mark[tabindex="0"]')).toHaveLength(1);
  });
  it('the precomputed layout is what equalSeatLayout gives for the current map (rerun build-equal-seats.mjs if not)', () => {
    expect(GEOGRAPHY_VERSION).toBe(map.version);
    expect({ mapId: VIC_EQUAL_SEATS.mapId, version: VIC_EQUAL_SEATS.version, width: VIC_EQUAL_SEATS.width, height: VIC_EQUAL_SEATS.height, r: VIC_EQUAL_SEATS.r })
      .toEqual({ mapId: map.id, version: map.version, ...EQUAL_SIZE });
    expect(VIC_EQUAL_SEATS.layout).toEqual(equalSeatLayout(map, seatCatalogue('vic-2026', 'assembly'), EQUAL_SIZE));
  });
});

describe('timeline chart', () => {
  // 51 snapshots, one every 10 minutes from 19:00 Melbourne time; labor climbs from 0 to 50 seats.
  const lead = (labor) => Array.from({ length: 88 }, (_, i) => (i < labor ? 4 : i < labor + 20 ? 1 : -1));
  const entries = Array.from({ length: 51 }, (_, i) => {
    const labor = Math.round((i * 50) / 50);
    const coalition = i < 20 ? 0 : 20;
    const seats = { labor, coalition, greens: 0, onenation: 0, teal: 0, other: 0, none: 88 - labor - coalition };
    return { snapshotId: `s${i}`, publishedAt: new Date(Date.UTC(2026, 10, 28, 8, 0) + i * 600000).toISOString(), formal: i * 1000, seats, lead: lead(labor) };
  });
  const doc = { schemaVersion: 1, eventId: 'vic-2026', office: 'assembly', entries };
  const svg = timelineSvg(doc, { parties: PARTIES.au, lang: 'en', majority: 45, index: 10 });
  const xml = parse(svg);
  it('has the majority line, the current-position line and a Melbourne-time axis', () => {
    expect(xml.documentElement.getAttribute('class')).toBe('el-v2-timeline');
    expect(xml.documentElement.getAttribute('role')).toBe('img');
    expect(xml.documentElement.getAttribute('aria-label')).toContain('45');
    expect(xml.querySelector('.el-v2-timeline-now')).not.toBeNull();
    expect(xml.querySelector('.el-v2-timeline-majority')).not.toBeNull();
    expect(xml.documentElement.textContent).toContain('45');
    // 08:00 UTC on 28 Nov is 19:00 AEDT; two-hour ticks fall on even Melbourne hours.
    expect(xml.documentElement.getAttribute('aria-label')).toContain('19:00');
    expect([...xml.querySelectorAll('text')].map((text) => text.textContent).filter((text) => /^\d\d:\d\d$/.test(text))).toEqual(['20:00', '22:00', '00:00', '02:00']);
    expect(svg).not.toContain('NaN');
  });
  it('stacks the six areas in the given order, bottom to top', () => {
    const order = [...xml.querySelectorAll('.el-v2-timeline-area')].map((area) => area.getAttribute('data-party'));
    expect(order).toEqual(['coalition', 'onenation', 'teal', 'greens', 'labor', 'other', 'none']);
    expect(xml.querySelector('.el-v2-timeline-area[data-party="labor"]').getAttribute('fill')).toBe('#C8302E');
  });
  it('speaks Chinese and survives one entry or an index outside the range', () => {
    expect(timelineSvg(doc, { parties: PARTIES.au, lang: 'zh', majority: 45, index: 10 })).toContain('过半');
    const one = timelineSvg({ ...doc, entries: entries.slice(0, 1) }, { parties: PARTIES.au, lang: 'en', majority: 45, index: 0 });
    expect(one).not.toContain('NaN');
    expect(timelineSvg(doc, { parties: PARTIES.au, lang: 'en', majority: 45, index: 99 })).not.toContain('NaN');
  });
  it('cuts a pause with no snapshots out of the time axis and marks the join with a seam', () => {
    // The 51 ten-minute snapshots, then the same again after a 12-hour pause.
    const later = entries.map((entry, i) => ({ ...entry, snapshotId: `p${i}`, publishedAt: new Date(Date.parse(entries[50].publishedAt) + 12 * 3600000 + i * 600000).toISOString() }));
    const paused = parse(timelineSvg({ ...doc, entries: [...entries, ...later] }, { parties: PARTIES.au, lang: 'en', majority: 45, index: 101, width: 720 }));
    expect(paused.querySelectorAll('.el-v2-timeline-seam')).toHaveLength(1);
    // One unbroken outline per party: no move-to inside the path.
    expect(paused.querySelector('.el-v2-timeline-area[data-party="labor"]').getAttribute('d').match(/M/g)).toHaveLength(1);
    // Both halves get about the same width, the pause only the width of one more snapshot.
    const hits = [...paused.querySelectorAll('.el-v2-timeline-hit')];
    const at = (i) => Number(hits[i].getAttribute('x'));
    expect(Math.abs((at(51) - at(0)) - (at(101) - at(51)))).toBeLessThan(20);
    expect(paused.querySelector('.el-v2-timeline-majority').getAttribute('stroke')).toBe('#FFFFFF');
  });
  it('a two-week count gets dated ticks at Melbourne midnight that do not overlap', () => {
    // Every 6 hours from 19:00 AEDT 28 Nov to 19:00 AEDT 12 Dec.
    const t0 = Date.UTC(2026, 10, 28, 8, 0);
    const long = { ...doc, entries: Array.from({ length: 57 }, (_, i) => ({ ...entries[50], snapshotId: `d${i}`, publishedAt: new Date(t0 + i * 6 * 3600000).toISOString() })) };
    const t1 = t0 + 56 * 6 * 3600000;
    for (const lang of ['en', 'zh']) {
      for (const width of [360, 720]) {
        const svg = parse(timelineSvg(long, { parties: PARTIES.au, lang, majority: 45, index: 56, width }));
        const ticks = [...svg.querySelectorAll('text[text-anchor="middle"]')].map((text) => ({ x: Number(text.getAttribute('x')), label: text.textContent }));
        expect(ticks.length).toBeGreaterThanOrEqual(2);
        for (const { label } of ticks) expect(label).toMatch(lang === 'zh' ? /^\d+月\d+日$/ : /^\d+ [A-Z][a-z]{2}$/);
        for (let i = 1; i < ticks.length; i += 1) {
          expect(ticks[i].x - ticks[i - 1].x).toBeGreaterThan((labelWidth(ticks[i].label, 11) + labelWidth(ticks[i - 1].label, 11)) / 2);
        }
        for (const { x: at } of ticks) {
          // Each tick is a Melbourne midnight: 13:00 UTC the day before, in AEDT.
          const t = t0 + ((at - 34) / (width - 48)) * (t1 - t0);
          const local = new Date(t + 11 * 3600000);
          const minutes = local.getUTCHours() * 60 + local.getUTCMinutes();
          expect(Math.min(minutes, 1440 - minutes)).toBeLessThanOrEqual(1);
        }
        expect(svg.documentElement.getAttribute('aria-label')).toContain(lang === 'zh' ? '12月12日' : '12 Dec');
      }
    }
  });
});

describe('charts drawn for their rendered width', () => {
  // A chart narrower than its default viewBox uses a viewBox as wide as it is drawn,
  // so 11-unit text renders at 11 px; at or above the default nothing changes.
  const viewWidth = (svg) => Number(parse(svg).documentElement.getAttribute('viewBox').split(' ')[2]);
  const fonts = (svg) => [...parse(svg).querySelectorAll('text')].map((text) => Number(text.getAttribute('font-size')));
  const doc = {
    entries: [0, 1, 2].map((i) => ({ snapshotId: `s${i}`, publishedAt: new Date(Date.UTC(2026, 10, 28, 8) + i * 3600000).toISOString(), seats: { labor: 10 * i, none: 88 - 10 * i }, lead: [] })),
  };
  const charts = {
    strip: [1200, (width) => seatStripSvg(rows88, { ...opts, width })],
    dumbbell: [1000, (width) => dumbbellSvg(statewide, { ...opts, width })],
    scatter: [560, (width) => scatterSvg(rows88, { ...opts, width })],
    timeline: [1400, (width) => timelineSvg(doc, { ...opts, index: 1, width })],
  };

  it('uses the rendered width (floor 320, cap the default) and never names text under 11 units', () => {
    for (const [name, [max, draw]] of Object.entries(charts)) {
      for (const width of [300, 332, 470, 760, 1170, 1500]) {
        const svg = draw(width);
        expect(viewWidth(svg), `${name} ${width}`).toBe(Math.min(max, Math.max(320, width)));
        expect(Math.min(...fonts(svg)), `${name} ${width}`).toBeGreaterThanOrEqual(11);
        expect(svg, `${name} ${width}`).not.toContain('NaN');
      }
      expect(draw(max), name).toBe(draw(undefined));
    }
  });

  it('keeps every strip bar visible and inside the view box on a phone', () => {
    const bars = [...parse(charts.strip[1](332)).querySelectorAll('.el-v2-mark')];
    expect(bars).toHaveLength(88);
    for (const bar of bars) {
      expect(Number(bar.getAttribute('width'))).toBeGreaterThan(2.5);
      expect(Number(bar.getAttribute('x')) + Number(bar.getAttribute('width'))).toBeLessThanOrEqual(332);
    }
  });

  it('puts dumbbell shares and changes in a right-aligned column below 640', () => {
    const rows = [...parse(charts.dumbbell[1](360)).querySelectorAll('.el-v2-dumb-row')];
    expect(rows).toHaveLength(statewide.length);
    for (const row of rows) {
      const [, share, change] = row.querySelectorAll('text');
      expect(share.getAttribute('text-anchor')).toBe('end');
      expect(Number(change.getAttribute('x'))).toBe(360);
    }
  });

  it('grows hemicycle letters and caption so they render at 10.5 px or more, same marks', () => {
    const rendered = (width) => {
      const xml = parse(hemicycleSvg(rows88, { ...opts, width }));
      return { xml, tag: Number(xml.querySelector('.el-v2-mark text').getAttribute('font-size')), sub: Number(xml.querySelector('.el-v2-hemi-sub').getAttribute('font-size')) };
    };
    const wide = rendered(720);
    expect([wide.tag, wide.sub]).toEqual([12, 15]);
    for (const width of [320, 360, 470]) {
      const { xml, tag, sub } = rendered(width);
      expect((tag * width) / 640).toBeGreaterThanOrEqual(10.5);
      expect((sub * width) / 640).toBeGreaterThanOrEqual(10.5);
      expect(xml.querySelectorAll('.el-v2-mark')).toHaveLength(88);
      expect(xml.querySelector('.el-v2-hemi-n').textContent).toBe(wide.xml.querySelector('.el-v2-hemi-n').textContent);
    }
  });
});

describe('where the seats went: arrow map', () => {
  const map = JSON.parse(readFileSync('public/assets/elections/maps/2026-11-04/vic-assembly.json', 'utf8'));
  const boxes = atlasBoxes(map, rows88);
  const draw = (rows, extra = {}) => parse(seatArrowsSvg(map, rows, { ...opts, box: boxes.state, width: 600, label: 'Map', ...extra }));

  it('counts every change of hands exactly, largest first, and the seats held', () => {
    const { flows, held } = seatFlows(rows88);
    const changed = rows88.filter(changedHands);
    expect(flows.reduce((sum, flow) => sum + flow.seats.length, 0)).toBe(changed.length);
    expect(held).toBe(rows88.filter((row) => row.party && row.prior.winner === row.party).length);
    expect(flows.map((flow) => flow.seats.length)).toEqual([...flows.map((flow) => flow.seats.length)].sort((a, b) => b - a));
    for (const flow of flows) expect(flow.seats.every((row) => row.prior.winner === flow.from && row.party === flow.to)).toBe(true);
    // A seat with no leader or no 2022 winner is neither changed nor held.
    const { flows: none, held: noneHeld } = seatFlows(rows88.map(noLead));
    expect([none, noneHeld]).toEqual([[], 0]);
  });

  it('draws every seat once and one arrow per changed seat, split between the two views', () => {
    const changed = rows88.filter(changedHands);
    const inMetro = inBox(boxes.metro);
    const state = draw(rows88, { arrowsFor: (feature) => !inMetro(feature), frame: boxes.metro });
    const metro = draw(rows88, { box: boxes.metro, width: 400, arrowsFor: inMetro });
    expect(state.querySelectorAll('path.el-v2-mark')).toHaveLength(88);
    const arrows = [...state.querySelectorAll('.el-v2-arrow'), ...metro.querySelectorAll('.el-v2-arrow')].map((arrow) => arrow.getAttribute('data-seat'));
    expect(arrows.sort()).toEqual(changed.map((row) => row.seatId).sort());
    expect(state.querySelectorAll('.el-v2-arrow-frame')).toHaveLength(1);
    expect(state.documentElement.getAttribute('role')).toBe('img');
    expect(seatArrowsSvg(map, rows88.map(noLead), { ...opts, box: boxes.state, width: 600, label: 'Map' })).not.toContain('NaN');
  });

  it('makes an arrow as long on screen as the 2022 winner’s fall, in either view', () => {
    const row = rows88.find((item) => changedHands(item) && winnerFall(item) > 10);
    const length = (doc, box, width) => {
      const [, x0, y0, x1, y1] = doc.querySelector(`.el-v2-arrow[data-seat="${row.seatId}"] path:nth-of-type(2)`).getAttribute('d').match(/M([\d.-]+),([\d.-]+)L([\d.-]+),([\d.-]+)/).map(Number);
      return (Math.hypot(x1 - x0, y1 - y0) * width) / box[2];
    };
    const big = [boxes.state[0], boxes.state[1], boxes.state[2], boxes.state[3]];
    expect(length(draw(rows88, { box: big, width: 600 }), big, 600)).toBeCloseTo(winnerFall(row) * 1.5, 0);
    expect(length(draw(rows88, { box: boxes.metro, width: 300 }), boxes.metro, 300)).toBeCloseTo(winnerFall(row) * 1.5, 0);
  });

  it('names the seat, both parties and the fall, in either language', () => {
    const row = rows88.find(changedHands);
    const label = (lang) => draw(rows88, { lang }).querySelector(`path.el-v2-mark[data-seat="${row.seatId}"]`).getAttribute('aria-label');
    const from = PARTIES.au.find((party) => party.id === row.prior.winner);
    const to = PARTIES.au.find((party) => party.id === row.party);
    expect(label('en')).toBe(`${row.name.en} · 2022 ${from.en} → ${to.en} · ${from.en} first preferences −${winnerFall(row).toFixed(1)} pts`);
    expect(label('zh')).toBe(`${row.name.zh} · 2022 ${from.zh} → ${to.zh} · ${from.zh}首选票 −${winnerFall(row).toFixed(1)} 点`);
    const held = rows88.find((item) => item.party && item.prior.winner === item.party);
    expect(draw(rows88).querySelector(`path[data-seat="${held.seatId}"]`).getAttribute('aria-label')).toMatch(/ · held$/);
  });
});
