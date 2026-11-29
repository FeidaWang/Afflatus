/* ============================================================
   Equal-size seat map: every seat is the same circle, placed near its
   geography but pushed apart so none overlap. Deterministic: initial
   positions are set and d3-force's jiggle uses its own seeded generator.
   ============================================================ */
import { forceCollide, forceSimulation, forceX, forceY } from 'd3-force';
import { shadeFill } from '../electionVisual.js';
import { esc, num, pick, seatLabel } from './shared.js';

const STEPS = 400;
// The canvas the page draws the equal-size map on (also the precomputed layout's canvas).
export const EQUAL_SIZE = Object.freeze({ width: 520, height: 400, r: 12.5 });

const clamp = (value, lo, hi) => Math.min(hi, Math.max(lo, value));

export function equalSeatLayout(map, rows, { width, height, r }) {
  const centres = new Map(map.features.map((feature) => [feature.id, feature.c]));
  const items = rows.filter((row) => centres.has(row.seatId)).map((row) => ({ seatId: row.seatId, c: centres.get(row.seatId) }));
  const n = items.length;
  const xs = items.map((item) => item.c[0]);
  const ys = items.map((item) => item.c[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const rank = (axis) => {
    const order = items.map((_, i) => i).sort((a, b) => items[a].c[axis] - items[b].c[axis] || a - b);
    const out = [];
    order.forEach((i, k) => { out[i] = n > 1 ? k / (n - 1) : 0.5; });
    return out;
  };
  const rx = rank(0);
  const ry = rank(1);
  const spanX = width - 2 * r;
  const spanY = height - 2 * r;
  const nodes = items.map((item, i) => {
    const gx = x1 > x0 ? (item.c[0] - x0) / (x1 - x0) : 0.5;
    const gy = y1 > y0 ? (item.c[1] - y0) / (y1 - y0) : 0.5;
    const tx = r + spanX * (0.5 * gx + 0.5 * rx[i]);
    const ty = r + spanY * (0.5 * gy + 0.5 * ry[i]);
    return { seatId: item.seatId, tx, ty, x: tx, y: ty };
  });
  const sim = forceSimulation(nodes)
    .force('x', forceX((d) => d.tx).strength(0.1))
    .force('y', forceY((d) => d.ty).strength(0.1))
    .force('collide', forceCollide(r + 1.5).iterations(4))
    .stop();
  for (let step = 0; step < STEPS; step += 1) {
    sim.tick();
    for (const d of nodes) {
      d.x = clamp(d.x, r, width - r);
      d.y = clamp(d.y, r, height - r);
    }
  }
  return nodes.map(({ seatId, x, y }) => ({ seatId, x: num(x), y: num(y) }));
}

export function equalSeatsSvg(layout, rows, { shade, parties, lang, r }) {
  const rowById = new Map(rows.map((row) => [row.seatId, row]));
  const w = Math.max(...layout.map((p) => p.x)) + r;
  const h = Math.max(...layout.map((p) => p.y)) + r;
  const marks = layout.map(({ seatId, x, y }, i) => {
    const row = rowById.get(seatId);
    const { fill, ring, projected } = shadeFill(row, shade, parties);
    const cls = `el-v2-mark${ring ? ' is-declared' : projected ? ' is-projected' : ''}${row.stale ? ' is-stale' : ''}`;
    return `<circle class="${cls}" data-seat="${esc(seatId)}" tabindex="${i === 0 ? 0 : -1}" role="graphics-symbol" aria-label="${esc(seatLabel(row, parties, lang))}" cx="${x}" cy="${y}" r="${r}" fill="${fill}"/>`;
  }).join('');
  const label = pick(lang, `Equal-size seat map of ${layout.length} seats`, `等大席位图（共 ${layout.length} 席）`);
  return `<svg class="el-v2-equal" viewBox="0 0 ${num(w)} ${num(h)}" role="img" aria-label="${esc(label)}">${marks}</svg>`;
}
