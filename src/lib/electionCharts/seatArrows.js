/* ============================================================
   Where the seats went, as an arrow map (roadmap R4, design C). Every seat whose
   current leader differs from its 2022 winner gets one arrow: coloured by the
   current leader, as long as the fall in the 2022 winner's first-preference share.
   Seats held keep a plain grey. Who leads comes from each row (seatStates()
   upstream) and the 2022 winner from the row's prior; this file only draws.
   ============================================================ */
import { interpolateRgb } from 'd3-interpolate';
import { bindFeatures } from '../electionGeography.js';
import { esc, num, partyOf, pick } from './shared.js';

const HELD = '#E3E0D8';
const PAPER = '#FAF8F4';
// Screen pixels per point of first-preference fall, and the shortest arrow drawn.
const PX_PER_PT = 1.5;
const MIN_PX = 8;
const HEAD_PX = 6;
const ANGLE = (-35 * Math.PI) / 180;

const leads = (row) => Boolean(row.party) && row.status !== 'none' && row.status !== 'unavailable';
/** Whether a seat's current leader is not its 2022 winner. */
export const changedHands = (row) => leads(row) && Boolean(row.prior.winner) && row.prior.winner !== row.party;
const changed = changedHands;

/** Points the 2022 winner's first-preference share fell by (0 when it rose or is unknown). */
export const winnerFall = (row) => Math.max(0, (row.prior.primary[row.prior.winner] ?? 0) - (row.primary[row.prior.winner] ?? 0));

/** Seats that changed hands, grouped by 2022 winner and current leader, largest group first, and the seats held. */
export function seatFlows(rows) {
  const groups = new Map();
  for (const row of rows.filter(changed)) {
    const key = `${row.prior.winner}>${row.party}`;
    if (!groups.has(key)) groups.set(key, { from: row.prior.winner, to: row.party, seats: [] });
    groups.get(key).seats.push(row);
  }
  const flows = [...groups.values()].sort((a, b) => b.seats.length - a.seats.length || a.from.localeCompare(b.from) || a.to.localeCompare(b.to));
  return { flows, held: rows.filter((row) => leads(row) && row.prior.winner === row.party).length };
}

function seatWords(row, parties, lang) {
  const name = pick(lang, row.name.en, row.name.zh);
  const party = (id) => {
    const found = partyOf(parties, id);
    return found ? pick(lang, found.en, found.zh) : id;
  };
  if (!leads(row)) return `${name} · ${pick(lang, 'no leader', '未领先')}`;
  if (!row.prior.winner) return `${name} · ${party(row.party)} · ${pick(lang, 'no 2022 comparison', '无 2022 对比')}`;
  if (!changed(row)) return `${name} · ${party(row.party)} · ${pick(lang, 'held', '守住')}`;
  const fall = winnerFall(row).toFixed(1);
  return `${name} · 2022 ${party(row.prior.winner)} → ${party(row.party)} · ${pick(lang, `${party(row.prior.winner)} first preferences −${fall} pts`, `${party(row.prior.winner)}首选票 −${fall} 点`)}`;
}

/**
 * One map view. `box` is the view box in map units, `width` the width it is drawn at in px (so arrows keep
 * the same screen length in both views), `arrowsFor(feature)` picks the seats whose arrows this view draws,
 * and `frame` (a box) outlines the area another view enlarges.
 */
export function seatArrowsSvg(map, rows, { parties, lang, box, width, label, arrowsFor = () => true, frame = null }) {
  const unit = box[2] / Math.max(1, width);
  const { bound } = bindFeatures(map.features, rows);
  const colour = (id) => partyOf(parties, id)?.color ?? HELD;
  const fill = (row) => (changed(row) ? interpolateRgb(PAPER, colour(row.party))(0.28) : HELD);
  const marks = bound.map(({ feature, seats: [row] }, i) => `<path class="el-v2-mark" data-seat="${esc(row.seatId)}" tabindex="${i === 0 ? 0 : -1}" role="graphics-symbol" aria-label="${esc(seatWords(row, parties, lang))}" d="${esc(feature.d)}" fill="${fill(row)}"/>`).join('');

  // Lower arrows drawn last, so they sit over the ones behind them.
  const arrows = bound.filter(({ feature, seats: [row] }) => changed(row) && Array.isArray(feature.c) && arrowsFor(feature))
    .sort((a, b) => a.feature.c[1] - b.feature.c[1])
    .map(({ feature, seats: [row] }) => {
      const [x, y] = feature.c;
      const length = Math.max(MIN_PX, winnerFall(row) * PX_PER_PT) * unit;
      const [ex, ey] = [x + Math.cos(ANGLE) * length, y + Math.sin(ANGLE) * length];
      const wing = (turn) => `${num(ex + Math.cos(ANGLE + Math.PI + turn) * HEAD_PX * unit)},${num(ey + Math.sin(ANGLE + Math.PI + turn) * HEAD_PX * unit)}`;
      const head = `M${num(ex)},${num(ey)}L${wing(0.5)}L${wing(-0.5)}Z`;
      const shaft = `M${num(x)},${num(y)}L${num(ex)},${num(ey)}`;
      const c = colour(row.party);
      return `<g class="el-v2-arrow" data-seat="${esc(row.seatId)}" aria-hidden="true">`
        + `<path class="el-v2-arrow-halo" d="${shaft}" vector-effect="non-scaling-stroke"/>`
        + `<circle cx="${num(x)}" cy="${num(y)}" r="${num(2.2 * unit)}" fill="${c}"/>`
        + `<path d="${shaft}" stroke="${c}" stroke-width="2.4" stroke-linecap="round" fill="none" vector-effect="non-scaling-stroke"/>`
        + `<path d="${head}" fill="${c}"/></g>`;
    }).join('');

  const outline = frame ? `<rect class="el-v2-arrow-frame" x="${num(frame[0])}" y="${num(frame[1])}" width="${num(frame[2])}" height="${num(frame[3])}" vector-effect="non-scaling-stroke"/>` : '';
  return `<svg class="el-v2-arrows" viewBox="${box.map(num).join(' ')}" role="img" aria-label="${esc(label)}">${marks}${outline}${arrows}</svg>`;
}

/** Whether a feature's centre lies in a box [x, y, w, h]. */
export const inBox = (box) => (feature) => Array.isArray(feature.c)
  && feature.c[0] >= box[0] && feature.c[0] <= box[0] + box[2] && feature.c[1] >= box[1] && feature.c[1] <= box[1] + box[3];
