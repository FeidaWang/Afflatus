// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { PARTIES } from '../src/lib/electionRules.js';
import { hemicycleSvg } from '../src/lib/electionCharts/hemicycle.js';
import { seatStripSvg } from '../src/lib/electionCharts/seatStrip.js';
import { rows88 } from './helpers/vicVisualFixture.js';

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
