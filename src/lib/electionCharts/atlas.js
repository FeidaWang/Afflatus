/* ============================================================
   Shaded atlas: one path per seat. Fills come from shadeFill(); this file
   only joins map features to rows and draws.
   ============================================================ */
import { bindFeatures } from '../electionGeography.js';
import { shadeFill } from '../electionVisual.js';
import { esc, seatLabel } from './shared.js';

const PAD = 30;

const boxOf = (features) => {
  const x0 = Math.min(...features.map((f) => f.b[0]));
  const y0 = Math.min(...features.map((f) => f.b[1]));
  const x1 = Math.max(...features.map((f) => f.b[2]));
  const y1 = Math.max(...features.map((f) => f.b[3]));
  return [x0 - PAD, y0 - PAD, x1 - x0 + 2 * PAD, y1 - y0 + 2 * PAD];
};

/** Whole-state and metropolitan-Melbourne view boxes. */
export function atlasBoxes(map, rows) {
  const metro = new Set(rows.filter((row) => String(row.areaId).includes('metropolitan')).map((row) => row.feature ?? row.seatId));
  return {
    state: boxOf(map.features),
    metro: boxOf(map.features.filter((feature) => metro.has(feature.id))),
  };
}

export function atlasSvg(map, rows, { shade, parties, lang, box, label }) {
  const { bound } = bindFeatures(map.features, rows);
  // A feature is bound to its rows: one district, or one Council region keyed by its first seat.
  const marks = bound.map(({ feature, seats: [row] }, i) => {
    const { fill, ring, projected } = shadeFill(row, shade, parties);
    const cls = `el-v2-mark${ring ? ' is-declared' : projected ? ' is-projected' : ''}${row.stale ? ' is-stale' : ''}`;
    return `<path class="${cls}" data-seat="${esc(row.seatId)}" tabindex="${i === 0 ? 0 : -1}" role="graphics-symbol" aria-label="${esc(seatLabel(row, parties, lang))}" d="${esc(feature.d)}" fill="${fill}"/>`;
  }).join('');
  return `<svg class="el-v2-atlas" viewBox="${box.join(' ')}" role="img" aria-label="${esc(label)}">${marks}</svg>`;
}
