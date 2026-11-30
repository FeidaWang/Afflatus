/* ============================================================
   Count timeline: seats (or Council regions) led by each party over time, as a stepped stack.
   Reads the compact timeline file only; "who leads" was decided when the file
   was written, from seatStates(). Time is shown in Melbourne time.
   ============================================================ */
import { scaleLinear } from 'd3-scale';
import { area, curveStepAfter, stack } from 'd3-shape';
import { NEUTRAL, fitWidth, esc, num, partyOf, pick } from './shared.js';

const M = { l: 34, r: 14, t: 14, b: 30 };
// Bottom to top. 'other' is a real leader on the page, so it gets its own band above Labor.
const ORDER = ['coalition', 'onenation', 'teal', 'greens', 'labor', 'other', 'none'];
const MINUTE = 60000;
const DAY = 1440 * MINUTE;
// During the count, a long interval with no snapshots is a pause, not news: it is cut out of the time axis.
const SNAPSHOT_GAP = 90 * MINUTE;
// What is left of each cut, so the last snapshot before a pause still shows for a moment.
const KEEP = 10 * MINUTE;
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

// A pause is an interval of SNAPSHOT_GAP or more that is also far longer than the usual one, so a count that is
// simply sampled sparsely (every few hours) keeps its true time axis.
export function timelineGaps(entries) {
  const steps = entries.slice(1).map((entry, i) => Date.parse(entry.publishedAt) - Date.parse(entries[i].publishedAt)).sort((a, b) => a - b);
  const usual = steps[Math.floor(steps.length / 2)] ?? 0;
  return entries.flatMap((entry, index) => {
    const start = Date.parse(entries[index - 1]?.publishedAt);
    const end = Date.parse(entry.publishedAt);
    return end - start >= Math.max(SNAPSHOT_GAP, usual * 6) ? [{ index, start, end }] : [];
  });
}

// `total` is how many places each entry counts (88 Assembly seats, or 8 Council regions); `majority` is null when
// the places are regions, which have no majority line.
export function timelineSvg(doc, { parties, lang, majority, index, width, total = 88 }) {
  const W = fitWidth(width, 1400);
  const H = W < 500 ? 220 : 260;
  const entries = doc.entries;
  const times = entries.map((entry) => Date.parse(entry.publishedAt));
  const t0 = times[0] ?? 0;
  const t1 = times.length > 1 ? times.at(-1) : t0 + 1;
  // Each pause is cut down to KEEP, so the areas join; a thin seam marks the cut.
  const gaps = timelineGaps(entries);
  const cut = (t) => gaps.reduce((sum, { start, end }) => sum + Math.max(0, Math.min(t, end) - start - KEEP), 0);
  const squeeze = scaleLinear([t0, t1 - cut(t1)], [M.l, W - M.r]);
  const x = (t) => squeeze(t - cut(t));
  const y = scaleLinear([0, total], [H - M.b, M.t]);
  const colour = (id) => (id === 'none' ? NEUTRAL : partyOf(parties, id)?.color ?? NEUTRAL);

  const layers = stack().keys(ORDER).value((entry, key) => entry.seats[key] ?? 0)(entries);
  const shape = area().defined((point) => point !== null).x((point) => num(x(Date.parse(point.data.publishedAt))))
    .y0((point) => num(y(point[0]))).y1((point) => num(y(point[1]))).curve(curveStepAfter);
  const areas = layers.map((layer) => `<path class="el-v2-timeline-area" data-party="${layer.key}" fill="${colour(layer.key)}" d="${shape(layer) ?? ''}"/>`).join('');
  const seams = gaps.map(({ start, end }) => `<line class="el-v2-timeline-seam" x1="${num(x(end))}" x2="${num(x(end))}" y1="${M.t}" y2="${H - M.b}" stroke="#FAF8F4" stroke-width="1.5"><title>${esc(`${timelineMoment(start, lang)} → ${timelineMoment(end, lang)}`)}</title></line>`).join('');

  // A count longer than a day gets dates: at Melbourne midnight a tick shows the date, otherwise the time.
  const days = t1 - t0 > DAY;
  const date = dates[lang === 'zh' ? 'zh' : 'en'];
  const tickLabel = (t) => (days && (t + offsetAt(t)) % DAY === 0 ? date.format(t) : hhmm(t));
  const widest = Math.max(labelWidth(hhmm(t0), 11), days ? labelWidth(date.format(t0), 11) : 0);
  const plot = W - M.l - M.r;
  const span = t1 - t0 - cut(t1);
  const step = (STEPS_MIN.find((minutes) => {
    const ms = minutes * MINUTE;
    return span / ms <= MAX_TICKS && (ms / span) * plot >= widest + 8;
  }) ?? STEPS_MIN.at(-1)) * MINUTE;
  // Ticks fall only where there are snapshots (between the cuts), and never on top of each other.
  const spans = [t0, ...gaps.flatMap(({ start, end }) => [start, end]), t1];
  const axis = [];
  let right = -Infinity;
  let shownDay = null;
  for (let s = 0; s < spans.length; s += 2) {
    const [from, to] = [spans[s], spans[s + 1]];
    const offset = offsetAt(from);
    for (let local = Math.ceil((from + offset) / step) * step; local - offset <= to; local += step) {
      const t = local - offsetAt(local - offset);
      // After a cut the first tick of a new Melbourne day says which day it is.
      const day = Math.floor((t + offsetAt(t)) / DAY);
      const text = days && shownDay !== null && day !== shownDay && (t + offsetAt(t)) % DAY !== 0 ? `${date.format(t)} ${hhmm(t)}` : tickLabel(t);
      const at = x(t);
      const half = labelWidth(text, 11) / 2;
      if (at - half < right + 6 || at - half < 0 || at + half > W) continue;
      right = at + half;
      shownDay = day;
      axis.push(`<line x1="${num(at)}" x2="${num(at)}" y1="${H - M.b}" y2="${H - M.b + 4}" stroke="#7a7a74"/><text x="${num(at)}" y="${H - M.b + 17}" text-anchor="middle" font-size="11">${esc(text)}</text>`);
    }
  }
  const rows = [0, 1, 2, 3, 4].map((k) => Math.round((total * k) / 4)).map((v) => `<text x="${M.l - 6}" y="${num(y(v)) + 4}" text-anchor="end" font-size="11">${v}</text>`).join('');

  // Light, over the areas, so the leading party's colour never hides it.
  const line = majority === null ? '' : `<line class="el-v2-timeline-majority" x1="${M.l}" x2="${W - M.r}" y1="${num(y(majority))}" y2="${num(y(majority))}" stroke="#FFFFFF" stroke-opacity=".85" stroke-width="1.5" stroke-dasharray="5 4"/>`
    + `<text class="el-v2-timeline-majority-label" x="${W - M.r - 6}" y="${num(y(majority)) - 6}" text-anchor="end" font-size="12" font-weight="700" fill="#FFFFFF" stroke="#1a1a18" stroke-opacity=".2" stroke-width="2.5" paint-order="stroke">${esc(pick(lang, `${majority} for a majority`, `过半需 ${majority} 席`))}</text>`;
  const now = times.length ? Math.min(Math.max(index, 0), times.length - 1) : -1;
  const nowX = now < 0 ? 0 : x(times[now]);
  // The moment under the line is named while looking back; at the latest snapshot the line needs no label.
  const nowLine = now < 0 ? '' : `<line class="el-v2-timeline-now" x1="${num(nowX)}" x2="${num(nowX)}" y1="${M.t}" y2="${H - M.b}" stroke="#1a1a18" stroke-width="2"/>`
    + `<text class="el-v2-timeline-when" x="${num(nowX + (nowX > W / 2 ? -6 : 6))}" y="${M.t + 13}" text-anchor="${nowX > W / 2 ? 'end' : 'start'}" font-size="12" font-weight="700" fill="#1a1a18" stroke="#FAF8F4" stroke-width="3.5" stroke-linejoin="round" paint-order="stroke"${now === times.length - 1 ? ' visibility="hidden"' : ''}>${esc(timelineMoment(times[now], lang))}</text>`;
  // One clickable column per snapshot, from halfway to the one before to halfway to the one after.
  const mid = (i) => (i <= 0 ? M.l : i >= times.length ? W - M.r : (x(times[i - 1]) + x(times[i])) / 2);
  const hits = times.map((t, i) => `<rect class="el-v2-timeline-hit" data-replay-at="${i}" data-when="${esc(timelineMoment(t, lang))}" x="${num(mid(i))}" y="${M.t}" width="${num(Math.max(1, mid(i + 1) - mid(i)))}" height="${H - M.b - M.t}" fill="transparent"><title>${esc(timelineMoment(t, lang))}</title></rect>`).join('');

  const when = (ms) => (days ? timelineMoment(ms, lang) : hhmm(ms));
  const what = majority === null ? pick(lang, `the first-preference leader of each of ${total} regions`, `${total} 个大区各自的第一优先票领先方`)
    : pick(lang, 'seats led by each party', '各党领先席位数');
  const goal = majority === null ? '' : pick(lang, `; ${majority} seats make a majority`, `；过半需 ${majority} 席`);
  const label = times.length
    ? pick(lang, `Count timeline: ${what} in ${times.length} snapshots from ${when(t0)} to ${when(times.at(-1))} Melbourne time${goal}`,
      `开票时间轴：${times.length} 个快照，墨尔本时间 ${when(t0)} 到 ${when(times.at(-1))}，${what}${goal}`)
    : pick(lang, `Count timeline: no snapshots yet${goal}`, `开票时间轴：暂无快照${goal}`);
  const gapDescription = gaps.length ? pick(lang, '. Pauses with no snapshots are cut out of the time axis.', '。没有快照的时段已从时间轴上略去。') : '';
  const reveal = `<clipPath id="el-v2-timeline-reveal"><rect class="el-v2-timeline-reveal" x="0" y="0" width="${W}" height="${H}"/></clipPath>`;
  return `<svg class="el-v2-timeline" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label + gapDescription)}">${reveal}<g clip-path="url(#el-v2-timeline-reveal)">${areas}${seams}${line}</g>${rows}${axis.join('')}${nowLine}${hits}</svg>`;
}
