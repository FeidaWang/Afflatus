/* ============================================================
   Seat strip: one bar per seat, ascending by the leader's two-candidate share,
   with the 2022 winner's colour in a small block underneath.
   ============================================================ */
import { shadeFill } from '../electionVisual.js';
import { NEUTRAL, fitWidth, esc, num, partyOf, pick, seatLabel } from './shared.js';

const LEFT = 40;
const BASE = 140;
const MAX_H = 110;
const TICKS = [50, 55, 60, 70];
const SCALE_MAX = 70;

const height = (pct) => Math.max(2, num(((Math.min(pct, SCALE_MAX) - 50) / (SCALE_MAX - 50)) * MAX_H));
const hasLead = (row) => Boolean(row.party) && row.leadPct !== null && row.status !== 'none' && row.status !== 'unavailable';

export function seatStripSvg(rows, { parties, lang, width }) {
  const W = fitWidth(width, 1200);
  const narrow = W < 560;
  const gap = W < 500 ? 0.6 : 2;
  const sorted = rows.map((row) => ({ row, lead: hasLead(row) }))
    .sort((a, b) => (a.lead ? a.row.leadPct : -Infinity) - (b.lead ? b.row.leadPct : -Infinity) || a.row.index - b.row.index);
  const step = (W - LEFT) / Math.max(sorted.length, 1);
  const colour = (id) => partyOf(parties, id)?.color ?? NEUTRAL;

  const grid = TICKS.map((tick) => {
    const y = num(BASE - height(tick) + (tick === 50 ? 2 : 0));
    return `<line x1="${LEFT}" x2="${W}" y1="${y}" y2="${y}" stroke="#C7C8C4" stroke-opacity="0.6"/><text x="${LEFT - 6}" y="${y + 4}" text-anchor="end" font-size="11">${tick}</text>`;
  }).join('');

  const bars = sorted.map(({ row, lead }, i) => {
    const x = num(LEFT + i * step + gap / 2);
    const w = num(step - gap);
    const h = lead ? height(row.leadPct) : 2;
    const { ring, projected } = shadeFill(row, 'result', parties);
    const cls = `el-v2-mark${ring ? ' is-declared' : projected ? ' is-projected' : ''}${row.stale ? ' is-stale' : ''}`;
    return `<rect class="${cls}" data-seat="${esc(row.seatId)}" tabindex="${i === 0 ? 0 : -1}" role="graphics-symbol" aria-label="${esc(seatLabel(row, parties, lang))}" x="${x}" y="${BASE - h}" width="${w}" height="${h}" rx="2" fill="${lead ? colour(row.party) : NEUTRAL}"/>`
      + `<rect class="el-v2-prior" data-seat="${esc(row.seatId)}" x="${x}" y="${BASE + 5}" width="${w}" height="9" rx="2" fill="${row.prior?.winner ? colour(row.prior.winner) : NEUTRAL}"/>`;
  }).join('');

  const led = sorted.filter(({ lead }) => lead).map(({ row }) => row);
  const nameOf = (row) => esc(pick(lang, row.name.en, row.name.zh));
  const pct = (row) => `${row.leadPct.toFixed(1)}%`;
  const ends = led.length
    ? `<text x="${LEFT}" y="${BASE + 32}" font-size="13">← ${nameOf(led[0])} ${pct(led[0])}</text>`
      + `<text x="${W}" y="${BASE + (narrow ? 50 : 32)}" text-anchor="end" font-size="13">${nameOf(led.at(-1))} ${pct(led.at(-1))} →</text>`
    : '';
  const label = led.length
    ? pick(lang, `Seat strip: ${led.length} seats ranked by the leader's two-candidate share, from ${nameOf(led[0])} ${pct(led[0])} to ${nameOf(led.at(-1))} ${pct(led.at(-1))}`, `席位带：${led.length} 个选区按领先方两党对比得票排序，从 ${nameOf(led[0])} ${pct(led[0])} 到 ${nameOf(led.at(-1))} ${pct(led.at(-1))}`)
    : pick(lang, 'Seat strip: no seat has a leader yet', '席位带：暂无选区出现领先者');

  return `<svg class="el-v2-strip" viewBox="0 0 ${W} 210" role="img" aria-label="${label}">${grid}${bars}${ends}</svg>`;
}
