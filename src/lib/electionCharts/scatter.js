/* ============================================================
   Swing scatter: x = Labor first-preference change, y = One Nation
   first-preference share, dot = seat coloured by the current leader.
   ============================================================ */
import { extent, max } from 'd3-array';
import { scaleLinear } from 'd3-scale';
import { shadeFill } from '../electionVisual.js';
import { NEUTRAL, fitWidth, esc, num, partyOf, pick, seatLabel } from './shared.js';
import { signed } from './dumbbell.js';

const M = { l: 44, r: 14, t: 12, b: 40 };

export function scatterSvg(rows, { parties, lang, width }) {
  const W = fitWidth(width, 560);
  const [H, ticks] = W < 450 ? [300, 4] : [380, 5];
  const seats = rows.filter((row) => row.laborDelta !== null && row.laborDelta !== undefined);
  const [lo, hi] = extent(seats, (row) => row.laborDelta);
  const x = scaleLinear(seats.length ? [lo, hi] : [-1, 1], [M.l, W - M.r]).nice();
  const y = scaleLinear([0, max(seats, (row) => row.primary?.onenation) || 1], [H - M.b, M.t]).nice();
  const lead = (row) => Boolean(row.party) && row.status !== 'none' && row.status !== 'unavailable';

  const grid = x.ticks(ticks).map((v) => `<line x1="${num(x(v))}" x2="${num(x(v))}" y1="${M.t}" y2="${H - M.b}" stroke="#C7C8C4" stroke-opacity="0.6"/><text x="${num(x(v))}" y="${H - M.b + 16}" text-anchor="middle" font-size="11">${signed(v)}</text>`).join('')
    + y.ticks(4).map((v) => `<line x1="${M.l}" x2="${W - M.r}" y1="${num(y(v))}" y2="${num(y(v))}" stroke="#C7C8C4" stroke-opacity="0.6"/><text x="${M.l - 8}" y="${num(y(v)) + 4}" text-anchor="end" font-size="11">${v}%</text>`).join('');
  const axes = `<text x="${W - M.r}" y="${H - 4}" text-anchor="end" font-size="12">${pick(lang, 'Labor first-preference change, points →', '工党首选票变化（百分点）→')}</text>`
    + `<text x="${M.l}" y="${M.t + 2}" font-size="12">${pick(lang, '↑ One Nation first preferences', '↑ 一国党首选票')}</text>`;
  const cls = (row) => {
    const { ring, projected } = shadeFill(row, 'result', parties);
    return `el-v2-mark${ring ? ' is-declared' : projected ? ' is-projected' : ''}${row.stale ? ' is-stale' : ''}`;
  };
  const dots = seats.map((row, i) => `<circle class="${cls(row)}" data-seat="${esc(row.seatId)}" tabindex="${i === 0 ? 0 : -1}" role="graphics-symbol" aria-label="${esc(seatLabel(row, parties, lang))}" cx="${num(x(row.laborDelta))}" cy="${num(y(row.primary?.onenation ?? 0))}" r="6.5" fill="${lead(row) ? (partyOf(parties, row.party)?.color ?? NEUTRAL) : NEUTRAL}" stroke="#fff" stroke-width="1.5"/>`).join('');
  const label = pick(lang, `Scatter: ${seats.length} seats, Labor first-preference change against One Nation first-preference vote`, `散点图：${seats.length} 个选区，工党首选票变化对比一国党首选票`);
  return `<svg class="el-v2-scatter" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}">${grid}${axes}${dots}</svg>`;
}
