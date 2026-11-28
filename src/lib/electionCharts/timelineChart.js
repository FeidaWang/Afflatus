/* ============================================================
   Count timeline: seats led by each party over time, as a stepped stack.
   Reads the compact timeline file only; "who leads" was decided when the file
   was written, from seatStates(). Time is shown in Melbourne time.
   ============================================================ */
import { scaleLinear } from 'd3-scale';
import { area, curveStepAfter, stack } from 'd3-shape';
import { NEUTRAL, fitWidth, esc, num, partyOf, pick } from './shared.js';

const M = { l: 34, r: 14, t: 14, b: 30 };
const TOTAL = 88;
// Bottom to top. 'other' is a real leader on the page, so it gets its own band above Labor.
const ORDER = ['coalition', 'onenation', 'teal', 'greens', 'labor', 'other', 'none'];
const STEPS_MIN = [10, 30, 60, 120, 240];

const clock = new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Melbourne', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const hhmm = (ms) => clock.format(ms);

export function timelineSvg(doc, { parties, lang, majority, index, width }) {
  const W = fitWidth(width, 720);
  const H = W < 500 ? 220 : 260;
  const entries = doc.entries;
  const times = entries.map((entry) => Date.parse(entry.publishedAt));
  const t0 = times[0] ?? 0;
  const t1 = times.length > 1 ? times.at(-1) : t0 + 1;
  const x = scaleLinear([t0, t1], [M.l, W - M.r]);
  const y = scaleLinear([0, TOTAL], [H - M.b, M.t]);
  const colour = (id) => (id === 'none' ? NEUTRAL : partyOf(parties, id)?.color ?? NEUTRAL);

  const layers = stack().keys(ORDER).value((entry, key) => entry.seats[key] ?? 0)(entries);
  const shape = area().x((_, i) => num(x(times[i]))).y0((point) => num(y(point[0]))).y1((point) => num(y(point[1]))).curve(curveStepAfter);
  const areas = layers.map((layer) => `<path class="el-v2-timeline-area" data-party="${layer.key}" fill="${colour(layer.key)}" d="${shape(layer) ?? ''}"/>`).join('');

  const step = (STEPS_MIN.find((minutes) => (t1 - t0) / (minutes * 60000) <= 6) ?? STEPS_MIN.at(-1)) * 60000;
  const axis = [];
  for (let t = Math.ceil(t0 / step) * step; t <= t1; t += step) {
    axis.push(`<line x1="${num(x(t))}" x2="${num(x(t))}" y1="${H - M.b}" y2="${H - M.b + 4}" stroke="#7a7a74"/><text x="${num(x(t))}" y="${H - M.b + 17}" text-anchor="middle" font-size="11">${hhmm(t)}</text>`);
  }
  const rows = [0, 22, 44, 66, 88].map((v) => `<text x="${M.l - 6}" y="${num(y(v)) + 4}" text-anchor="end" font-size="11">${v}</text>`).join('');

  const line = `<line class="el-v2-timeline-majority" x1="${M.l}" x2="${W - M.r}" y1="${num(y(majority))}" y2="${num(y(majority))}" stroke="#1a1a18" stroke-dasharray="4 3"/>`
    + `<text x="${W - M.r - 4}" y="${num(y(majority)) - 5}" text-anchor="end" font-size="12" font-weight="700">${esc(pick(lang, `${majority} for a majority`, `过半需 ${majority} 席`))}</text>`;
  const now = times.length ? Math.min(Math.max(index, 0), times.length - 1) : -1;
  const nowLine = now < 0 ? '' : `<line class="el-v2-timeline-now" x1="${num(x(times[now]))}" x2="${num(x(times[now]))}" y1="${M.t}" y2="${H - M.b}" stroke="#1a1a18" stroke-width="2"/>`;

  const label = times.length
    ? pick(lang, `Count timeline: seats led by each party in ${times.length} snapshots from ${hhmm(t0)} to ${hhmm(times.at(-1))} Melbourne time; ${majority} seats make a majority`,
      `开票时间轴：${times.length} 个快照，墨尔本时间 ${hhmm(t0)} 到 ${hhmm(times.at(-1))}，各党领先席位数；过半需 ${majority} 席`)
    : pick(lang, `Count timeline: no snapshots yet; ${majority} seats make a majority`, `开票时间轴：暂无快照；过半需 ${majority} 席`);
  return `<svg class="el-v2-timeline" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}">${areas}${line}${rows}${axis.join('')}${nowLine}</svg>`;
}
