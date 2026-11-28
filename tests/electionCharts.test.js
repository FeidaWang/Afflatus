// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { PARTIES } from '../src/lib/electionRules.js';
import { hemicycleSvg } from '../src/lib/electionCharts/hemicycle.js';
import { seatStripSvg } from '../src/lib/electionCharts/seatStrip.js';
import { seatFlowSvg } from '../src/lib/electionCharts/seatFlow.js';
import { dumbbellSvg } from '../src/lib/electionCharts/dumbbell.js';
import { scatterSvg } from '../src/lib/electionCharts/scatter.js';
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
    expect(doc.documentElement.getAttribute('viewBox')).toBe('0 0 720 358');
    expect(svg).toContain('45 for a majority');
  });
  it('greens leftmost, coalition rightmost', () => {
    const marks = [...parse(svg).querySelectorAll('.el-v2-mark')].sort((a, b) => +a.getAttribute('data-x') - +b.getAttribute('data-x'));
    expect(byId[marks[0].getAttribute('data-seat')].party).toBe('greens');
    expect(byId[marks.at(-1).getAttribute('data-seat')].party).toBe('coalition');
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
});

describe('seat flow', () => {
  const linksOf = (rows, o = opts) => [...parse(seatFlowSvg(rows, o)).querySelectorAll('.el-v2-flow-link')];
  const sum = (links) => links.reduce((n, l) => n + +l.getAttribute('data-count'), 0);
  it('link counts add up to every seat and match the fixture flows', () => {
    const links = linksOf(rows88);
    expect(sum(links)).toBe(88);
    expect(links.find((l) => l.getAttribute('data-from') === 'labor' && l.getAttribute('data-to') === 'coalition').getAttribute('data-count')).toBe('32');
    // fixture has 5 seats without a 2022 winner (real snapshot value)
    expect(sum(links.filter((l) => l.getAttribute('data-from') === 'na'))).toBe(rows88.filter((r) => !r.prior.winner).length);
  });
  it('puts seats with an unknown 2022 winner in na and no leader in none', () => {
    const rows = rows88.map((r, i) => (i < 3 ? { ...r, prior: { ...r.prior, winner: null } } : i < 5 ? noLead(r) : r));
    const links = linksOf(rows);
    expect(sum(links)).toBe(88);
    expect(sum(links.filter((l) => l.getAttribute('data-to') === 'none'))).toBe(2);
    expect(sum(links.filter((l) => l.getAttribute('data-from') === 'na'))).toBeGreaterThanOrEqual(3);
    const text = parse(seatFlowSvg(rows, opts)).documentElement.textContent;
    expect(text).toContain('No 2022 baseline');
    expect(seatFlowSvg(rows, { ...opts, lang: 'zh' })).toContain('无 2022 对比');
  });
  it('labels nodes with name and seats, is accessible, no NaN', () => {
    const svg = seatFlowSvg(rows88, opts);
    const doc = parse(svg);
    expect(doc.documentElement.getAttribute('class')).toBe('el-v2-flow');
    expect(doc.documentElement.getAttribute('role')).toBe('img');
    expect(doc.documentElement.textContent).toMatch(/Labor\s+\d+/);
    expect(svg).not.toContain('NaN');
    expect(seatFlowSvg([], opts)).not.toContain('NaN');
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
});
