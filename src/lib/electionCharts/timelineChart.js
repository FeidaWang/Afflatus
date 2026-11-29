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
const MINUTE = 60000;
const DAY = 1440 * MINUTE;
// Tick steps in minutes, counted from Melbourne midnight; from a day up they are whole Melbourne days.
const STEPS_MIN = [10, 30, 60, 120, 180, 360, 720, 1440, 2880, 4320, 10080];
const MAX_TICKS = 6;
const ZONE = 'Australia/Melbourne';

const clock = new Intl.DateTimeFormat('en-AU', { timeZone: ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const hhmm = (ms) => clock.format(ms);
const dates = {
  en: new Intl.DateTimeFormat('en-AU', { timeZone: ZONE, day: 'numeric', month: 'short' }),
  zh: new Intl.DateTimeFormat('zh-CN', { timeZone: ZONE, day: 'numeric', month: 'short' }),
};
const moments = {
  en: new Intl.DateTimeFormat('en-AU', { timeZone: ZONE, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }),
  zh: new Intl.DateTimeFormat('zh-CN', { timeZone: ZONE, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }),
};
const parts = new Intl.DateTimeFormat('en-AU', { timeZone: ZONE, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' });

/** A snapshot's date and Melbourne time, e.g. "28 Nov, 19:00" / "11月28日 19:00". */
export const timelineMoment = (ms, lang) => moments[lang === 'zh' ? 'zh' : 'en'].format(ms);

// Melbourne wall-clock time minus UTC at `ms`, in ms.
function offsetAt(ms) {
  const p = Object.fromEntries(parts.formatToParts(ms).map(({ type, value }) => [type, Number(value)]));
  const minute = ms - (((ms % MINUTE) + MINUTE) % MINUTE);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute) - minute;
}

// Rough label width in px: CJK characters are square, the rest about 0.62 em.
export const labelWidth = (text, size) => [...text].reduce((sum, ch) => sum + (/[\u2E80-\uFFFF]/.test(ch) ? size : 0.62 * size), 0);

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

  // A count longer than a day gets dates: at Melbourne midnight a tick shows the date, otherwise the time.
  const days = t1 - t0 > DAY;
  const date = dates[lang === 'zh' ? 'zh' : 'en'];
  const tickLabel = (t) => (days && (t + offsetAt(t)) % DAY === 0 ? date.format(t) : hhmm(t));
  const widest = Math.max(labelWidth(hhmm(t0), 11), days ? labelWidth(date.format(t0), 11) : 0);
  const plot = W - M.l - M.r;
  const step = (STEPS_MIN.find((minutes) => {
    const ms = minutes * MINUTE;
    return (t1 - t0) / ms <= MAX_TICKS && (ms / (t1 - t0)) * plot >= widest + 8;
  }) ?? STEPS_MIN.at(-1)) * MINUTE;
  const axis = [];
  const offset = offsetAt(t0);
  for (let local = Math.ceil((t0 + offset) / step) * step; local - offset <= t1; local += step) {
    const t = local - offsetAt(local - offset);
    const text = tickLabel(t);
    const at = x(t);
    const half = labelWidth(text, 11) / 2;
    axis.push(`<line x1="${num(at)}" x2="${num(at)}" y1="${H - M.b}" y2="${H - M.b + 4}" stroke="#7a7a74"/>`
      + (at - half >= 0 && at + half <= W ? `<text x="${num(at)}" y="${H - M.b + 17}" text-anchor="middle" font-size="11">${esc(text)}</text>` : ''));
  }
  const rows = [0, 22, 44, 66, 88].map((v) => `<text x="${M.l - 6}" y="${num(y(v)) + 4}" text-anchor="end" font-size="11">${v}</text>`).join('');

  const line = `<line class="el-v2-timeline-majority" x1="${M.l}" x2="${W - M.r}" y1="${num(y(majority))}" y2="${num(y(majority))}" stroke="#1a1a18" stroke-dasharray="4 3"/>`
    + `<text x="${W - M.r - 4}" y="${num(y(majority)) - 5}" text-anchor="end" font-size="12" font-weight="700">${esc(pick(lang, `${majority} for a majority`, `过半需 ${majority} 席`))}</text>`;
  const now = times.length ? Math.min(Math.max(index, 0), times.length - 1) : -1;
  const nowLine = now < 0 ? '' : `<line class="el-v2-timeline-now" x1="${num(x(times[now]))}" x2="${num(x(times[now]))}" y1="${M.t}" y2="${H - M.b}" stroke="#1a1a18" stroke-width="2"/>`;

  const when = (ms) => (days ? timelineMoment(ms, lang) : hhmm(ms));
  const label = times.length
    ? pick(lang, `Count timeline: seats led by each party in ${times.length} snapshots from ${when(t0)} to ${when(times.at(-1))} Melbourne time; ${majority} seats make a majority`,
      `开票时间轴：${times.length} 个快照，墨尔本时间 ${when(t0)} 到 ${when(times.at(-1))}，各党领先席位数；过半需 ${majority} 席`)
    : pick(lang, `Count timeline: no snapshots yet; ${majority} seats make a majority`, `开票时间轴：暂无快照；过半需 ${majority} 席`);
  return `<svg class="el-v2-timeline" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}">${areas}${line}${rows}${axis.join('')}${nowLine}</svg>`;
}
