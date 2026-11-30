/* Helpers for seatmap.js: easing, a small timeline, colour mixing, boxes.
   Reads the globals from ../elections-seatflow-2026-11-29/shared.js (flows). */
export const HELD = '#E3E0D8';
export const PAPER = '#FAF8F4';
export const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
export const still = new URLSearchParams(location.search).has('still');
// Every seat that changed hands was won by Labor in 2022, so the 2022 winner's fall is the fall in Labor's share.
export const fall = (s) => Math.max(0, -s.dLab);
export const isMetro = (s) => s.area.includes('metropolitan');
export const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const ease = {
  linear: (t) => t,
  out: (t) => 1 - (1 - t) ** 3,
  inOut: (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2),
  back: (t) => 1 + 2.4 * (t - 1) ** 3 + 1.4 * (t - 1) ** 2,
  bounce: (t) => {
    const n = 7.5625, d = 2.75;
    if (t < 1 / d) return n * t * t;
    if (t < 2 / d) return n * (t -= 1.5 / d) * t + 0.75;
    if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + 0.9375;
    return n * (t -= 2.625 / d) * t + 0.984375;
  },
};
/** Mix two hex colours in sRGB (like CSS color-mix), k = share of b. */
export function mixHex(a, b, k) {
  const p = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [x, y] = [p(a), p(b)];
  return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * k).toString(16).padStart(2, '0')).join('');
}
export const bbox = (list) => list.reduce((b, s) => [Math.min(b[0], s.b[0]), Math.min(b[1], s.b[1]), Math.max(b[2], s.b[2]), Math.max(b[3], s.b[3])], [Infinity, Infinity, -Infinity, -Infinity]);
/** Changed seats in legend order (largest flow first), west to east within a flow. */
export const inFlowOrder = (list) => flows.flatMap((f) => f.seats.filter((s) => list.includes(s)).sort((a, b) => a.c[0] - b.c[0]));

/** Items run once their start time is reached (fn gets eased p, then raw p); replay re-runs after a reset. */
export function timeline() {
  let items = [], t0 = null;
  return {
    add(start, dur, fn, { e = ease.out, begin } = {}) { items.push({ start, dur: Math.max(dur, 1e-3), fn, e, begin }); return start + dur; },
    at(start, fn) { items.push({ start, dur: 1e-3, fn: (p) => p === 1 && fn(), e: ease.linear }); return start; },
    clear() { items = []; t0 = null; },
    play() { items.forEach((i) => { i.last = undefined; }); t0 = performance.now(); },
    skip() { items.forEach((i) => { i.last = undefined; }); t0 = performance.now() - 1e7; },
    get end() { return Math.max(0, ...items.map((i) => i.start + i.dur)); },
    tick(now) {
      if (t0 === null) return;
      const t = (now - t0) / 1000;
      for (const it of items) {
        if (t < it.start || it.last === 1) continue;
        const p = clamp01((t - it.start) / it.dur);
        if (it.last === undefined) it.begin?.();
        it.last = p;
        it.fn(it.e(p), p);
      }
    },
  };
}

/* The site's paper look. `tiles` is the Esri canvas basemap; its brightness is recoloured to map = [water, land, roads]
   (range = the two brightness steps). `fill` is the opacity of a seat's fill. Party colours are the site's own. */
export const TH = {
  bg: '#E9E7E2', tiles: 'World_Light_Gray_Base', map: ['#D3CFC6', '#F3F0EA', '#FFFFFF'], range: [0.84, 0.92, 0.95, 1.0], fill: { on: 0.2, held: 0.06, changed: 0.17, sel: 0.42 }, line: '#BDB8AE', region: '#8F8D86',
  party: { labor: '#C8302E', coalition: '#1F4E9C', greens: '#4C8A1F', onenation: '#F36C21', teal: '#0F8FA6', other: '#7B4FB0' },
};
/** Party colour for the current theme. */
export const pc = (id) => TH.party[id] ?? '#8A93A3';
