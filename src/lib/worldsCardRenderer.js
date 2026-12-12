/* Worlds 2026 × Sound Atlas physical card renderer (lazy-loaded on demand).
   Ports the five Sound Atlas physical materials (Prism foil, Liquid chrome,
   Lenticular dual-frame, 80s VHS CRT, Clear acrylic slab) + 3D chamfered card
   volume into one shared WebGL context, extended with clash VFX uniforms:
   - uImpact (0..1): shockwave collision flash
   - uWin    (0..1): golden-prism victory sheen + radiant inner bevel
   - uElim   (0..1): cold monochrome grayscale drain + crack hairline + dark vignette */

import { finishThickness } from './worldsDuel.js';

const W = 640;
const H = 896;
const U = W / 100;
const DISP = '"Worlds Tungsten", "Cinzel", "Noto Sans SC", system-ui, sans-serif';
const SANS = '"Riot Sans", "Fira Sans", "PingFang SC", system-ui, sans-serif';
const MONO = '"JetBrains Mono", ui-monospace, "SF Mono", Menlo, monospace';

const PAL = {
  gold: '#e6c67a',
  cobalt: '#4f74e8',
  cyan: '#4be8ff',
  coral: '#f2788a',
  lime: '#c9eb7a',
  amber: '#f4c063',
  red: '#d64550',
};

const motion = () => typeof window !== 'undefined'
  && window.matchMedia
  && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ------------------------------------------------------------------ image & 2D helpers */
const imgCache = new Map();
function loadImage(src) {
  if (!src) return Promise.resolve(null);
  if (imgCache.has(src)) return imgCache.get(src);
  const p = new Promise((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
  imgCache.set(src, p);
  return p;
}

let fontReadyPromise = null;
function fontsReady() {
  if (fontReadyPromise) return fontReadyPromise;
  fontReadyPromise = document.fonts?.load
    ? Promise.all([
      document.fonts.load('700 48px "Worlds Tungsten"').catch(() => {}),
      document.fonts.load('700 24px "JetBrains Mono"').catch(() => {}),
    ])
    : Promise.resolve();
  return fontReadyPromise;
}

function sheet(w = W, h = H) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function hex3(hex) {
  const clean = String(hex || '#6ea8ff').replace('#', '');
  const n = parseInt(clean.length === 3
    ? clean.split('').map((ch) => ch + ch).join('')
    : clean.padEnd(6, '0').slice(0, 6), 16);
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function rgba(hex, a) {
  const [r, g, b] = hex3(hex);
  return `rgba(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)},${a})`;
}

function rr(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function measure(ctx, s, ls) {
  return ctx.measureText(s).width + (ls ? ls * (Math.max(0, [...s].length - 1)) : 0);
}

function text(ctx, str, x, y, {
  font,
  color = '#fff',
  ls = 0,
  align = 'left',
  fit = 0,
  stroke = 0,
  strokeColor = '#000',
} = {}) {
  const s = String(str ?? '');
  if (!s) return;
  ctx.save();
  ctx.font = font;
  if (fit) {
    let cur = measure(ctx, s, ls);
    let size = parseFloat(font.match(/(\d+(?:\.\d+)?)px/)?.[1] || '40');
    while (cur > fit && size > 13) {
      size -= 2;
      ctx.font = font.replace(/\d+(?:\.\d+)?px/, `${size}px`);
      cur = measure(ctx, s, ls);
    }
  }
  const w = measure(ctx, s, ls);
  let ox = align === 'center' ? x - w / 2 : align === 'right' ? x - w : x;
  ctx.fillStyle = color;
  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = stroke;
  ctx.lineJoin = 'round';
  if (!ls) {
    if (stroke) ctx.strokeText(s, ox, y);
    ctx.fillText(s, ox, y);
  } else {
    for (const ch of [...s]) {
      if (stroke) ctx.strokeText(ch, ox, y);
      ctx.fillText(ch, ox, y);
      ox += ctx.measureText(ch).width + ls;
    }
  }
  ctx.restore();
}

function fadeRect(ctx, y0, y1, color, a0, a1, x0 = 0, x1 = W) {
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  g.addColorStop(0, rgba(color, a0));
  g.addColorStop(1, rgba(color, a1));
  ctx.fillStyle = g;
  ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
}

function channels() {
  return [sheet(), sheet(), sheet()].map((c) => c.getContext('2d'));
}

function packMask(r, g, b) {
  const out = sheet();
  const ox = out.getContext('2d');
  const d = ox.createImageData(W, H);
  const rd = r.getImageData(0, 0, W, H).data;
  const gd = g.getImageData(0, 0, W, H).data;
  const bd = b.getImageData(0, 0, W, H).data;
  const o = d.data;
  for (let i = 0; i < o.length; i += 4) {
    o[i] = rd[i + 3];
    o[i + 1] = gd[i + 3];
    o[i + 2] = bd[i + 3];
    o[i + 3] = 255;
  }
  ox.putImageData(d, 0, 0);
  return out;
}

function knock(ctx, draw, pad = 12) {
  const k = sheet();
  const kx = k.getContext('2d');
  draw(kx);
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  if (pad) ctx.filter = `blur(${pad}px)`;
  ctx.drawImage(k, 0, 0);
  if (pad) {
    ctx.filter = 'none';
    ctx.drawImage(k, 0, 0);
  }
  ctx.restore();
}

function statRow(ctx, items, y, {
  x0 = 11 * U,
  x1 = 93 * U,
  value,
  label,
  vColor = '#fff',
  lColor = '#fff',
  ls = 3,
  align = 'left',
  lGap = 30,
} = {}) {
  const n = items.length;
  items.forEach(([v, l], i) => {
    const t = align === 'center' ? (i + 0.5) / n : i / Math.max(1, n - 1);
    const xx = x0 + (x1 - x0) * (align === 'center' ? t : t * 0.82);
    text(ctx, v, xx, y, { font: value, color: vColor, align });
    text(ctx, l, xx, y + lGap, { font: label, color: lColor, ls, align });
  });
}

function wrap(ctx, str, x, y, maxW, lh, opts) {
  const s = String(str || '').trim();
  if (!s) return;
  ctx.save();
  ctx.font = opts.font;
  const words = /\s/.test(s) ? s.split(/\s+/) : [...s];
  const sep = /\s/.test(s) ? ' ' : '';
  let line = '';
  let yy = y;
  let lines = 0;
  for (const w of words) {
    const next = line ? line + sep + w : w;
    if (line && ctx.measureText(next).width > maxW) {
      text(ctx, line, x, yy, opts);
      line = w;
      yy += lh;
      lines += 1;
      if (lines >= 3) break;
    } else {
      line = next;
    }
  }
  if (line && lines < 3) text(ctx, line, x, yy, opts);
  ctx.restore();
}

/**
 * Renders a studio-lit esports portrait backdrop + transparent Riot player
 * cutout (or bespoke iconic crest portrait if no cutout exists, e.g. Shad0w).
 * Returns a full-bleed opaque studio canvas usable by all 5 Sound Atlas finishes.
 */
function buildStudioArt(d, portraitImg, logoImg) {
  const c = sheet(W, H);
  const x = c.getContext('2d');

  // Deep obsidian arena stage gradient
  const bg = x.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#070b15');
  bg.addColorStop(0.55, '#0c1324');
  bg.addColorStop(1, '#05070e');
  x.fillStyle = bg;
  x.fillRect(0, 0, W, H);

  // Team signature spotlight behind shoulders
  const rad1 = x.createRadialGradient(W * 0.5, H * 0.34, 18, W * 0.5, H * 0.36, W * 0.72);
  rad1.addColorStop(0, rgba(d.accent, 0.54));
  rad1.addColorStop(0.45, rgba(d.accent2 || d.accent, 0.24));
  rad1.addColorStop(1, rgba('#070b15', 0));
  x.fillStyle = rad1;
  x.fillRect(0, 0, W, H);

  // Diagonal architectural light beam
  x.save();
  x.translate(W * 0.5, H * 0.3);
  x.rotate(-0.42);
  const beam = x.createLinearGradient(-W * 0.4, 0, W * 0.4, 0);
  beam.addColorStop(0, 'rgba(255,255,255,0)');
  beam.addColorStop(0.5, rgba(d.accent, 0.16));
  beam.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = beam;
  x.fillRect(-W * 0.45, -H * 0.6, W * 0.9, H * 1.2);
  x.restore();

  // Giant subtle team crest watermark in background
  if (logoImg) {
    x.save();
    x.globalAlpha = 0.16;
    const lw = W * 0.78;
    const lh = (logoImg.height / Math.max(1, logoImg.width)) * lw;
    x.drawImage(logoImg, (W - lw) / 2, H * 0.08, lw, lh);
    x.restore();
  }

  // Fine editorial grid ticks
  x.strokeStyle = rgba(d.accent, 0.11);
  x.lineWidth = 1;
  for (let i = 1; i < 6; i += 1) {
    x.beginPath();
    x.moveTo(0, H * 0.14 * i);
    x.lineTo(W, H * 0.14 * i);
    x.stroke();
  }

  if (portraitImg) {
    // Frame Riot transparent cutout cleanly with generous headroom above hair & shoulders seated cleanly
    const targetH = H * 0.63;
    const scale = Math.max((W * 0.96) / portraitImg.width, targetH / portraitImg.height);
    const dw = portraitImg.width * scale;
    const dh = portraitImg.height * scale;
    const dx = (W - dw) * 0.5;
    const dy = H * 0.085 + Math.max(0, targetH - dh);
    x.save();
    x.shadowColor = rgba(d.accent, 0.35);
    x.shadowBlur = 36;
    x.drawImage(portraitImg, dx, dy, dw, dh);
    x.restore();
  } else {
    // Bespoke iconic emblem portrait fallback (e.g. CFO Shad0w)
    x.save();
    x.strokeStyle = rgba(d.accent, 0.35);
    x.lineWidth = 2;
    for (const r of [120, 175, 230]) {
      x.beginPath();
      x.arc(W * 0.5, H * 0.34, r, 0, Math.PI * 2);
      x.stroke();
    }
    if (logoImg) {
      const lw = W * 0.44;
      const lh = (logoImg.height / Math.max(1, logoImg.width)) * lw;
      x.shadowColor = rgba(d.accent, 0.6);
      x.shadowBlur = 32;
      x.drawImage(logoImg, (W - lw) / 2, H * 0.34 - lh / 2, lw, lh);
    } else {
      text(x, d.team, W * 0.5, H * 0.40, { font: `700 180px ${DISP}`, color: d.accent, align: 'center' });
    }
    x.restore();
  }

  return c;
}

function cover(ctx, img, x, y, w, h, fx = 0.5, fy = 0.25) {
  if (!img) return;
  const s = Math.max(w / img.width, h / img.height);
  const dw = img.width * s;
  const dh = img.height * s;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.drawImage(img, x + (w - dw) * fx, y + (h - dh) * fy, dw, dh);
  ctx.restore();
}

function drawTeamBadge(ctx, logoImg, cx, cy, rad, accent) {
  ctx.save();
  ctx.fillStyle = 'rgba(10, 16, 28, 0.86)';
  ctx.strokeStyle = rgba(accent, 0.72);
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, cy, rad, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  if (logoImg) {
    const pad = rad * 0.34;
    const maxD = (rad - pad) * 2;
    const s = Math.min(maxD / logoImg.width, maxD / logoImg.height);
    const dw = logoImg.width * s;
    const dh = logoImg.height * s;
    ctx.drawImage(logoImg, cx - dw / 2, cy - dh / 2, dw, dh);
  }
  ctx.restore();
}

function luminanceGrid(img, cols, rows, x0 = 0, y0 = 0, w = W, h = H, fy = 0.28) {
  const s = sheet(cols, rows);
  const sx = s.getContext('2d');
  const sc = Math.max(w / img.width, h / img.height);
  const dw = img.width * sc;
  const dh = img.height * sc;
  sx.drawImage(
    img,
    (x0 + (w - dw) * 0.5) * cols / W,
    (y0 + (h - dh) * fy) * rows / H,
    dw * cols / W,
    dh * rows / H,
  );
  const d = sx.getImageData(0, 0, cols, rows).data;
  const out = new Float32Array(cols * rows);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = (d[i * 4] * 0.299 + d[i * 4 + 1] * 0.587 + d[i * 4 + 2] * 0.114) / 255;
  }
  return out;
}

function contourLines(ctx, img, levels = 8, cols = 72, rows = 100, fy = 0.2) {
  const lum = luminanceGrid(img, cols, rows, 0, 0, W, H, fy);
  const blur = new Float32Array(lum.length);
  for (let pass = 0; pass < 3; pass += 1) {
    const src = pass ? blur : lum;
    const tmp = new Float32Array(lum.length);
    for (let y = 0; y < rows; y += 1) {
      for (let x = 0; x < cols; x += 1) {
        let sum = 0;
        let n = 0;
        for (let dy = -1; dy <= 1; dy += 1) {
          for (let dx = -1; dx <= 1; dx += 1) {
            const xx = x + dx;
            const yy = y + dy;
            if (xx >= 0 && xx < cols && yy >= 0 && yy < rows) {
              sum += src[yy * cols + xx];
              n += 1;
            }
          }
        }
        tmp[y * cols + x] = sum / n;
      }
    }
    blur.set(tmp);
  }
  const sorted = Float32Array.from(blur).sort();
  const lo = sorted[Math.floor(sorted.length * 0.08)];
  const hi = sorted[Math.floor(sorted.length * 0.94)];
  const cw = W / (cols - 1);
  const ch = H / (rows - 1);
  const seg = [
    [], [[3, 2]], [[1, 2]], [[3, 1]], [[0, 1]], [[3, 0], [1, 2]], [[0, 2]], [[3, 0]],
    [[3, 0]], [[0, 2]], [[0, 1], [3, 2]], [[0, 1]], [[3, 1]], [[1, 2]], [[3, 2]], [],
  ];
  const pt = (e, x, y, a, b, c, d, t) => {
    const f = (u, v) => Math.min(1, Math.max(0, (t - u) / (v - u || 1e-6)));
    if (e === 0) return [(x + f(a, b)) * cw, y * ch];
    if (e === 1) return [(x + 1) * cw, (y + f(b, c)) * ch];
    if (e === 2) return [(x + f(d, c)) * cw, (y + 1) * ch];
    return [x * cw, (y + f(a, d)) * ch];
  };
  ctx.beginPath();
  for (let l = 0; l < levels; l += 1) {
    const t = lo + (hi - lo) * ((l + 0.5) / levels);
    for (let y = 0; y < rows - 1; y += 1) {
      for (let x = 0; x < cols - 1; x += 1) {
        const a = blur[y * cols + x];
        const b = blur[y * cols + x + 1];
        const c = blur[(y + 1) * cols + x + 1];
        const d = blur[(y + 1) * cols + x];
        const k = (a > t ? 8 : 0) | (b > t ? 4 : 0) | (c > t ? 2 : 0) | (d > t ? 1 : 0);
        for (const [e1, e2] of seg[k]) {
          const p1 = pt(e1, x, y, a, b, c, d, t);
          const p2 = pt(e2, x, y, a, b, c, d, t);
          ctx.moveTo(p1[0], p1[1]);
          ctx.lineTo(p2[0], p2[1]);
        }
      }
    }
  }
  ctx.stroke();
}

/* ------------------------------------------------------------------ 5 Sound Atlas Print Bakers */
const BAKE = {};

/* A · Prism Foil (全息棱镜箔) */
BAKE.holo = {
  front(d, studio, logoImg, portraitImg) {
    const c = sheet();
    const x = c.getContext('2d');
    x.fillStyle = '#080b12';
    x.fillRect(0, 0, W, H);
    cover(x, studio, 0, 0, W, H * 0.80, 0.5, 0.16);
    fadeRect(x, 0, H * 0.14, '#080b12', 0.72, 0);
    fadeRect(x, H * 0.46, H * 0.72, '#080b12', 0, 1);
    x.fillStyle = '#080b12';
    x.fillRect(0, H * 0.72, W, H * 0.28);

    // Metallic team-accent spine
    const spine = x.createLinearGradient(0, 0, 0, H);
    spine.addColorStop(0, d.accent);
    spine.addColorStop(1, PAL.gold);
    x.fillStyle = spine;
    x.fillRect(0, 0, 6.4 * U, H);
    x.save();
    x.translate(4.5 * U, H * 0.5);
    x.rotate(-Math.PI / 2);
    text(x, `${d.tier} · WORLDS 2026`, 0, 0, { font: `700 20px ${DISP}`, color: '#0d1018', ls: 4, align: 'center' });
    x.restore();

    text(x, d.mark, 11.5 * U, 7.6 * U, { font: `700 32px ${DISP}`, color: d.accent, ls: 2 });
    drawTeamBadge(x, logoImg, 88 * U, 8.2 * U, 34, d.accent);
    text(x, d.tier, 11.5 * U, H * 0.695, { font: `700 22px ${MONO}`, color: d.accent, ls: 3 });
    text(x, d.name.toUpperCase(), 11.2 * U, H * 0.798, { font: `700 118px ${DISP}`, color: '#f3f5fc', fit: 82 * U });
    statRow(x, d.stats, H * 0.905, {
      x0: 11.5 * U,
      x1: 93 * U,
      value: `700 50px ${DISP}`,
      label: `700 17px ${MONO}`,
      vColor: '#f5f7ff',
      lColor: d.accent,
      lGap: 28,
    });

    const [r, g, b] = channels();
    r.fillStyle = '#fff';
    r.fillRect(6.4 * U, 0, W, H);
    knock(r, (k) => {
      k.fillStyle = '#000';
      // Knock out the player's head/torso silhouette so prism shards frame them instead of spotting dark hair
      if (portraitImg) {
        const targetH = H * 0.63;
        const scale = Math.max((W * 0.96) / portraitImg.width, targetH / portraitImg.height);
        const dw = portraitImg.width * scale;
        const dh = portraitImg.height * scale;
        const dx = (W - dw) * 0.5;
        const dy = H * 0.085 + Math.max(0, targetH - dh);
        // Scale down to cover(studio, 0, 0, W, H * 0.80, 0.5, 0.16) mapping
        const cs = Math.max(W / W, (H * 0.80) / H);
        const oy = (H * 0.80 - H * cs) * 0.16;
        k.save();
        k.beginPath();
        k.rect(0, 0, W, H * 0.58);
        k.clip();
        k.drawImage(portraitImg, dx * cs, oy + dy * cs, dw * cs, dh * cs);
        k.restore();
      }
      text(k, d.tier, 11.5 * U, H * 0.695, { font: `700 22px ${MONO}`, ls: 3 });
      statRow(k, d.stats, H * 0.905, { x0: 11.5 * U, x1: 93 * U, value: `700 50px ${DISP}`, label: `700 17px ${MONO}`, lGap: 28 });
      text(k, d.mark, 11.5 * U, 7.6 * U, { font: `700 32px ${DISP}`, ls: 2 });
    }, 14);
    text(g, d.name.toUpperCase(), 11.2 * U, H * 0.798, { font: `700 118px ${DISP}`, color: '#fff', fit: 82 * U });
    b.strokeStyle = '#fff';
    b.lineWidth = 2.5;
    b.beginPath();
    b.moveTo(11.5 * U, H * 0.83);
    b.lineTo(93 * U, H * 0.83);
    b.stroke();
    return { print: c, mask: packMask(r, g, b) };
  },
  back(d, studio) {
    const c = sheet();
    const x = c.getContext('2d');
    x.fillStyle = '#080b12';
    x.fillRect(0, 0, W, H);
    const spine = x.createLinearGradient(0, 0, 0, H);
    spine.addColorStop(0, d.accent);
    spine.addColorStop(1, PAL.gold);
    x.fillStyle = spine;
    x.fillRect(W - 6.4 * U, 0, 6.4 * U, H);
    x.save();
    x.translate(W - 4.5 * U, H * 0.5);
    x.rotate(Math.PI / 2);
    text(x, `${d.mark} · ${d.name.toUpperCase()} · WORLDS 2026`, 0, 0, { font: `700 20px ${DISP}`, color: '#0d1018', ls: 4, align: 'center' });
    x.restore();

    const L = 8 * U;
    const R = W - 11 * U;
    const lay = (k) => {
      k.font = `700 22px ${MONO}`;
      const pill = measure(k, `${d.mark} · ${d.region}`, 2) + 28;
      rr(k, L, 5.4 * U, pill, 38, 19);
      k.fill();
      text(k, d.name.toUpperCase(), L, H * 0.165, { font: `700 72px ${DISP}`, fit: R - L });
      text(k, d.big[0], L - 2, H * 0.39, { font: `700 180px ${DISP}`, fit: R - L });
      text(k, d.big[1], L + 2, H * 0.43, { font: `700 17px ${MONO}`, ls: 3 });
      text(k, d.panel[0], L, H * 0.61, { font: `700 16px ${MONO}`, ls: 3 });
      text(k, d.panel[1], L, H * 0.675, { font: `700 56px ${DISP}`, fit: R - L });
      wrap(k, d.panel[2], L, H * 0.72, R - L, 26, { font: `500 20px ${SANS}` });
      statRow(k, d.facts.map(([l, v]) => [v, l]), H * 0.905, { x0: L, x1: R, value: `700 38px ${DISP}`, label: `700 15px ${MONO}`, lGap: -42 });
    };

    x.fillStyle = d.accent;
    x.font = `700 22px ${MONO}`;
    const pillW = measure(x, `${d.mark} · ${d.region}`, 2) + 28;
    rr(x, L, 5.4 * U, pillW, 38, 19);
    x.fill();
    text(x, `${d.mark} · ${d.region}`, L + 14, 5.4 * U + 26, { font: `700 20px ${MONO}`, color: '#0b0e16', ls: 2 });
    text(x, d.name.toUpperCase(), L, H * 0.165, { font: `700 72px ${DISP}`, color: '#f3f5fc', fit: R - L });
    text(x, d.big[0], L - 2, H * 0.39, { font: `700 180px ${DISP}`, color: '#f3f5fc', fit: R - L });
    text(x, d.big[1], L + 2, H * 0.43, { font: `700 17px ${MONO}`, color: d.accent, ls: 3 });
    text(x, d.panel[0], L, H * 0.61, { font: `700 16px ${MONO}`, color: d.accent, ls: 3 });
    text(x, d.panel[1], L, H * 0.675, { font: `700 56px ${DISP}`, color: '#f3f5fc', fit: R - L });
    wrap(x, d.panel[2], L, H * 0.72, R - L, 26, { font: `500 20px ${SANS}`, color: '#cfd7ea' });
    statRow(x, d.facts.map(([l, v]) => [v, l]), H * 0.905, {
      x0: L, x1: R, value: `700 38px ${DISP}`, label: `700 15px ${MONO}`, vColor: '#f3f5fc', lColor: d.accent, lGap: -42,
    });

    const [r, g, b] = channels();
    const cols = 64;
    const rows = 90;
    const lum = luminanceGrid(studio, cols, rows, 0, H * 0.02, W, H * 0.9, 0.2);
    const cw = W / cols;
    const chh = H / rows;
    const sorted = Float32Array.from(lum).sort();
    const lo = sorted[Math.floor(lum.length * 0.06)];
    const hi = sorted[Math.floor(lum.length * 0.98)];
    r.fillStyle = '#fff';
    for (let j = 0; j < rows; j += 1) {
      for (let i = 0; i < cols; i += 1) {
        const v = Math.min(1, Math.max(0, (lum[j * cols + i] - lo) / (hi - lo || 1)));
        const y = (j + 0.5) * chh;
        const fade = Math.min(1, Math.max(0, 1 - (y / H - 0.48) / 0.30));
        const rad = (v ** 1.15) * cw * 0.54 * fade;
        if (rad < 0.5 || i * cw > W - 6.6 * U) continue;
        r.beginPath();
        r.arc((i + 0.5) * cw + (j % 2) * cw * 0.5, y, rad, 0, Math.PI * 2);
        r.fill();
      }
    }
    knock(r, (k) => { k.fillStyle = '#000'; lay(k); }, 28);
    text(g, d.big[0], L - 2, H * 0.39, { font: `700 180px ${DISP}`, color: '#fff', fit: R - L });
    b.strokeStyle = '#fff';
    b.lineWidth = 2;
    for (const y of [H * 0.56, H * 0.81]) {
      b.beginPath();
      b.moveTo(L, y);
      b.lineTo(R, y);
      b.stroke();
    }
    return { print: c, mask: packMask(r, g, b) };
  },
};

/* B · Liquid Chrome (液态铬) */
BAKE.chrome = {
  front(d, studio, logoImg) {
    const c = sheet();
    const x = c.getContext('2d');
    x.fillStyle = '#18202a';
    x.fillRect(0, 0, W, H);
    cover(x, studio, 0, 0, W, H * 0.74, 0.5, 0.16);
    drawTeamBadge(x, logoImg, 13.5 * U, 12.2 * U, 32, d.accent);
    const [r, g, b] = channels();
    g.fillStyle = '#fff';
    text(g, d.tier, 8 * U, 24, { font: `700 15px ${MONO}`, color: '#fff', ls: 3 });
    text(g, 'WORLDS 26', 92 * U, 24, { font: `700 15px ${MONO}`, color: '#fff', ls: 3, align: 'right' });
    text(g, d.name.toUpperCase(), 50 * U, H * 0.815, { font: `700 94px ${DISP}`, color: '#fff', align: 'center', fit: 78 * U });
    statRow(g, d.stats, H * 0.908, {
      x0: 12 * U, x1: 88 * U, value: `700 44px ${DISP}`, label: `700 16px ${MONO}`, vColor: '#fff', lColor: '#fff', align: 'center', ls: 2, lGap: 26,
    });
    text(g, d.num, W * 0.80, H * 0.668 + 18, { font: `700 50px ${DISP}`, color: '#fff', align: 'center' });
    return { print: c, mask: packMask(r, g, b) };
  },
  back(d, studio) {
    const c = sheet();
    const x = c.getContext('2d');
    x.fillStyle = '#888';
    x.fillRect(0, 0, W, H);
    cover(x, studio, 0, 0, W, H * 0.9, 0.5, 0.2);
    const [r, g, b] = channels();
    const L = 9 * U;
    const R = 91 * U;
    b.fillStyle = '#fff';
    g.font = `700 20px ${MONO}`;
    const pill = measure(g, `${d.mark} · ${d.region}`, 2) + 32;
    rr(b, L, 6 * U, pill, 38, 19);
    b.fill();
    text(g, `${d.mark} · ${d.region}`, L + 16, 6 * U + 26, { font: `700 20px ${MONO}`, color: '#fff', ls: 2 });
    text(g, d.name.toUpperCase(), L, H * 0.17, { font: `700 72px ${DISP}`, color: '#fff', fit: R - L });
    text(g, d.big[0], L - 2, H * 0.69, { font: `700 156px ${DISP}`, color: '#fff', fit: R - L });
    text(g, d.big[1], L + 2, H * 0.728, { font: `700 16px ${MONO}`, color: '#fff', ls: 3 });
    text(g, d.panel[0], L, H * 0.79, { font: `700 15px ${MONO}`, color: '#fff', ls: 3 });
    text(g, d.panel[1], L, H * 0.838, { font: `700 42px ${DISP}`, color: '#fff', fit: 54 * U });
    text(g, d.team, R, H * 0.838, { font: `700 24px ${MONO}`, color: '#fff', align: 'right' });
    statRow(g, d.facts.map(([l, v]) => [v, l]), H * 0.945, {
      x0: L, x1: R, value: `700 34px ${DISP}`, label: `700 14px ${MONO}`, vColor: '#fff', lColor: '#fff', lGap: -34,
    });
    g.fillRect(L, H * 0.755, R - L, 2.5);
    g.fillRect(L, H * 0.865, R - L, 2.5);
    return { print: c, mask: packMask(r, g, b) };
  },
};

/* C · Lenticular Dual-Frame (光栅双图) */
BAKE.lenticular = {
  front(d, studio, logoImg) {
    const A = sheet();
    const a = A.getContext('2d');
    cover(a, studio, 0, 0, W, H, 0.5, 0.16);
    fadeRect(a, H * 0.5, H, '#080a10', 0, 0.96);
    a.fillStyle = 'rgba(10,14,24,.88)';
    rr(a, 6 * U, 5.5 * U, 178, 52, 26);
    a.fill();
    text(a, d.mark, 6 * U + 89, 5.5 * U + 36, { font: `700 30px ${DISP}`, color: d.accent, align: 'center', ls: 2 });
    drawTeamBadge(a, logoImg, 88 * U, 8.6 * U, 34, d.accent);
    text(a, d.tier, 7 * U, H * 0.75, { font: `700 22px ${MONO}`, color: d.accent, ls: 4 });
    text(a, d.name.toUpperCase(), 6.5 * U, H * 0.875, { font: `700 142px ${DISP}`, color: '#fff5de', fit: 87 * U });
    text(a, '◀  TILT FOR TELEMETRY  ▶', 7 * U, H * 0.945, { font: `700 18px ${MONO}`, color: '#e6dcc2', ls: 3 });

    const B = sheet();
    const b = B.getContext('2d');
    cover(b, studio, 0, 0, W, H, 0.5, 0.16);
    b.globalCompositeOperation = 'saturation';
    b.fillStyle = '#808080';
    b.fillRect(0, 0, W, H);
    b.globalCompositeOperation = 'multiply';
    b.fillStyle = d.accent;
    b.fillRect(0, 0, W, H);
    b.globalCompositeOperation = 'multiply';
    b.fillStyle = '#4c5163';
    b.fillRect(0, 0, W, H);
    b.globalCompositeOperation = 'source-over';

    const N = sheet();
    const n = N.getContext('2d');
    n.textAlign = 'center';
    const big = d.team.length >= 4 ? 320 : d.team.length === 3 ? 400 : 520;
    n.font = `700 ${big}px ${DISP}`;
    n.fillStyle = '#fff';
    n.fillText(d.team, W / 2, H * 0.64);
    n.globalCompositeOperation = 'source-in';
    cover(n, studio, 0, 0, W, H, 0.5, 0.16);
    b.save();
    b.shadowColor = 'rgba(0,0,0,.72)';
    b.shadowBlur = 40;
    b.shadowOffsetY = 14;
    b.drawImage(N, 0, 0);
    b.restore();
    b.font = `700 ${big}px ${DISP}`;
    b.textAlign = 'center';
    b.lineWidth = 6;
    b.strokeStyle = '#fff5de';
    b.strokeText(d.team, W / 2, H * 0.64);
    b.lineWidth = 2;
    b.strokeStyle = d.accent;
    b.strokeText(d.team, W / 2 + 6, H * 0.64 + 6);
    b.fillStyle = 'rgba(10,14,22,.88)';
    rr(b, W / 2 - 180, 5.5 * U, 360, 52, 26);
    b.fill();
    text(b, d.tier, W / 2, 5.5 * U + 35, { font: `700 22px ${MONO}`, color: d.accent, ls: 3, align: 'center' });
    fadeRect(b, H * 0.70, H * 0.76, '#0a0d14', 0, 0.94);
    b.fillStyle = 'rgba(10,13,20,.94)';
    b.fillRect(0, H * 0.76, W, H * 0.24);
    text(b, `${d.name.toUpperCase()} · ${d.roleUpper} ACE`, W / 2, H * 0.815, { font: `700 22px ${MONO}`, color: d.accent, ls: 4, align: 'center' });
    statRow(b, d.stats, H * 0.905, {
      x0: 5 * U, x1: 95 * U, value: `700 68px ${DISP}`, label: `700 18px ${MONO}`, vColor: '#fff5de', lColor: d.accent, align: 'center', ls: 3, lGap: 34,
    });
    return { print: A, mask: B };
  },
  back(d, studio) {
    const BG = sheet();
    const b = BG.getContext('2d');
    cover(b, studio, 0, 0, W, H * 0.7, 0.5, 0.14);
    b.globalCompositeOperation = 'saturation';
    b.fillStyle = '#808080';
    b.fillRect(0, 0, W, H);
    b.globalCompositeOperation = 'multiply';
    b.fillStyle = d.accent;
    b.fillRect(0, 0, W, H);
    b.globalCompositeOperation = 'source-over';
    fadeRect(b, H * 0.22, H * 0.62, '#101218', 0, 1);
    b.fillStyle = '#101218';
    b.fillRect(0, H * 0.62, W, H * 0.38);

    const FG = sheet();
    const f = FG.getContext('2d');
    const L = 7 * U;
    const R = 93 * U;
    f.fillStyle = 'rgba(12,15,22,.86)';
    rr(f, L, 6 * U, 152, 44, 22);
    f.fill();
    text(f, d.mark, L + 76, 6 * U + 31, { font: `700 24px ${DISP}`, color: d.accent, align: 'center' });
    text(f, d.tier, R, 6 * U + 30, { font: `700 20px ${MONO}`, color: '#fff5de', ls: 3, align: 'right', stroke: 5, strokeColor: 'rgba(10,12,18,.75)' });
    text(f, d.name.toUpperCase(), L, H * 0.43, { font: `700 84px ${DISP}`, color: '#fff5de', fit: R - L });
    text(f, d.big[0], L - 2, H * 0.585, { font: `700 148px ${DISP}`, color: d.accent, fit: R - L });
    text(f, d.big[1], L, H * 0.625, { font: `700 17px ${MONO}`, color: '#fff5de', ls: 3 });
    f.fillStyle = d.accent;
    f.fillRect(L, H * 0.662, R - L, 3);
    text(f, d.panel[0], L, H * 0.715, { font: `700 16px ${MONO}`, color: d.accent, ls: 3 });
    text(f, d.panel[1], L, H * 0.772, { font: `700 52px ${DISP}`, color: '#fff5de', fit: 58 * U });
    text(f, d.team, R, H * 0.772, { font: `700 24px ${MONO}`, color: '#e8dcc0', align: 'right' });
    f.fillStyle = 'rgba(255,243,214,.3)';
    f.fillRect(L, H * 0.805, R - L, 2);
    statRow(f, d.facts.map(([l, v]) => [v, l]), H * 0.90, {
      x0: L, x1: R, value: `700 38px ${DISP}`, label: `700 15px ${MONO}`, vColor: '#fff5de', lColor: d.accent, lGap: -40,
    });
    text(f, `2-FRAME LENTICULAR · ${d.fx}`, W / 2, H * 0.965, { font: `700 15px ${MONO}`, color: '#cfc4a8', ls: 3, align: 'center' });
    return { print: FG, mask: BG };
  },
};

/* D · 80s VHS Tape (80 年代录像带) */
const SCREEN = [0.06, 0.045, 0.94, 0.80];
BAKE.vhs = {
  front(d, studio, logoImg) {
    const c = sheet();
    const x = c.getContext('2d');
    const sx = SCREEN[0] * W;
    const sy = SCREEN[1] * H;
    const sw = (SCREEN[2] - SCREEN[0]) * W;
    const sh = (SCREEN[3] - SCREEN[1]) * H;
    const hz = H * 0.585;
    x.fillStyle = '#100e17';
    x.fillRect(0, 0, W, H);
    x.save();
    rr(x, sx, sy, sw, sh, 22);
    x.clip();
    let g = x.createLinearGradient(0, sy, 0, hz);
    g.addColorStop(0, '#0d0a24');
    g.addColorStop(0.55, '#2b2b8e');
    g.addColorStop(0.86, '#a94f8f');
    g.addColorStop(1, '#f08c84');
    x.fillStyle = g;
    x.fillRect(sx, sy, sw, hz - sy);

    const R = W * 0.2;
    x.save();
    x.beginPath();
    x.arc(W / 2, hz, R, Math.PI, 0);
    x.clip();
    g = x.createLinearGradient(0, hz - R, 0, hz);
    g.addColorStop(0, '#fbd27a');
    g.addColorStop(1, '#f2667f');
    x.fillStyle = g;
    x.fillRect(W / 2 - R, hz - R, R * 2, R);
    x.fillStyle = '#2b2b8e';
    for (let i = 0; i < 6; i += 1) {
      const yy = hz - R * 0.45 + i * R * 0.09;
      x.fillRect(W / 2 - R, yy, R * 2, 2 + i * 1.6);
    }
    x.restore();

    const P = sheet();
    const pc = P.getContext('2d');
    cover(pc, studio, sx, sy, sw, hz - sy + 24, 0.5, 0.14);
    pc.globalCompositeOperation = 'destination-in';
    g = pc.createLinearGradient(0, sy, 0, hz);
    g.addColorStop(0, '#000');
    g.addColorStop(0.62, '#000');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    pc.fillStyle = g;
    pc.fillRect(0, 0, W, H);
    x.drawImage(P, 0, 0);

    x.fillStyle = '#12061f';
    x.fillRect(sx, hz, sw, sy + sh - hz);
    g = x.createLinearGradient(0, hz, 0, hz + 40);
    g.addColorStop(0, 'rgba(242,102,170,.65)');
    g.addColorStop(1, 'rgba(242,102,170,0)');
    x.fillStyle = g;
    x.fillRect(sx, hz, sw, 40);
    x.strokeStyle = '#ff5cc8';
    x.globalAlpha = 0.9;
    for (let i = 1; i < 12; i += 1) {
      const t = (i / 12) ** 2.1;
      const yy = hz + t * (sy + sh - hz);
      x.lineWidth = 1 + t * 2.5;
      x.beginPath();
      x.moveTo(sx, yy);
      x.lineTo(sx + sw, yy);
      x.stroke();
    }
    x.strokeStyle = '#7cc8fb';
    for (let i = -9; i <= 9; i += 1) {
      x.lineWidth = 1.6;
      x.beginPath();
      x.moveTo(W / 2 + i * 9, hz);
      x.lineTo(W / 2 + i * 120, sy + sh);
      x.stroke();
    }
    x.globalAlpha = 1;
    x.fillStyle = 'rgba(242,148,138,.9)';
    x.fillRect(sx, hz - 1, sw, 3);

    x.save();
    x.translate(W / 2, hz + 68);
    x.transform(1, 0, -0.18, 1, 0, 0);
    x.font = `700 94px ${DISP}`;
    x.textAlign = 'center';
    const label = d.name.toUpperCase();
    let size = 94;
    while (x.measureText(label).width > sw * 0.86 && size > 30) {
      size -= 2;
      x.font = `700 ${size}px ${DISP}`;
    }
    x.lineWidth = 10;
    x.strokeStyle = '#1a0b2e';
    x.lineJoin = 'round';
    x.strokeText(label, 0, 0);
    g = x.createLinearGradient(0, -size * 0.78, 0, 4);
    g.addColorStop(0, '#fff7ff');
    g.addColorStop(0.48, '#9fd6ff');
    g.addColorStop(0.5, '#3b2a8a');
    g.addColorStop(0.62, '#ff7fc8');
    g.addColorStop(1, '#ffd5f0');
    x.fillStyle = g;
    x.fillText(label, 0, 0);
    x.restore();

    const osd = (s, xx, yy, align = 'left', color = '#f4fbff', size = 20) => text(x, s, xx, yy, {
      font: `700 ${size}px ${MONO}`, color, align, stroke: 5, strokeColor: 'rgba(8,4,20,.88)',
    });
    osd('▶ PLAY', sx + 24, sy + 42);
    osd(d.mark, sx + sw - 24, sy + 42, 'right', d.accent);
    if (logoImg) drawTeamBadge(x, logoImg, sx + sw - 48, sy + 96, 26, d.accent);
    x.fillStyle = 'rgba(8,4,20,.64)';
    rr(x, sx + 16, sy + sh - 96, sw - 32, 80, 12);
    x.fill();
    d.stats.forEach(([v, l], i) => {
      const xx = sx + 34 + i * (sw - 52) / 3;
      osd(v, xx, sy + sh - 52, 'left', '#f4fbff', 30);
      osd(l, xx + 2, sy + sh - 26, 'left', '#7cefff', 14);
    });
    x.restore();

    const ly = H * 0.83;
    const lh = H * 0.125;
    x.fillStyle = '#efe6d2';
    rr(x, 6 * U, ly, 88 * U, lh, 8);
    x.fill();
    const bands = [PAL.red, PAL.coral, PAL.amber, PAL.lime, PAL.cyan, PAL.cobalt];
    bands.forEach((col, i) => {
      x.fillStyle = col;
      x.fillRect(6 * U + i * 12, ly, 12, lh);
    });
    text(x, 'WORLDS 2026', 6 * U + 90, ly + 44, { font: `700 36px ${DISP}`, color: '#1b1630' });
    text(x, `${d.mark} · ${d.region}`, 6 * U + 90, ly + 76, { font: `700 17px ${MONO}`, color: '#3a2f6a' });
    text(x, 'T-120', 92 * U, ly + 44, { font: `700 32px ${DISP}`, color: '#1b1630', align: 'right' });
    text(x, 'SP · HI-FI', 92 * U, ly + 76, { font: `700 15px ${MONO}`, color: '#3a2f6a', align: 'right' });

    const [r, gch, b] = channels();
    r.fillStyle = '#fff';
    rr(r, sx, sy, sw, sh, 22);
    r.fill();
    b.fillStyle = '#fff';
    rr(b, 6 * U, ly, 88 * U, lh, 8);
    b.fill();
    return { print: c, mask: packMask(r, gch, b) };
  },
  back(d, studio) {
    const c = sheet();
    const x = c.getContext('2d');
    x.fillStyle = '#efe6d2';
    x.fillRect(0, 0, W, H);
    const L = 17 * U;
    const R = 94 * U;
    x.fillStyle = '#1b1630';
    x.fillRect(0, 0, 11 * U, H);
    x.save();
    x.translate(5.5 * U + 6, H / 2);
    x.rotate(-Math.PI / 2);
    text(x, `${d.name.toUpperCase()} · ${d.mark} · C-90`, 0, 0, { font: `700 17px ${MONO}`, color: PAL.amber, ls: 3, align: 'center' });
    x.restore();

    const top = 5 * U;
    const ph = H * 0.40;
    x.save();
    rr(x, L, top, R - L, ph, 10);
    x.clip();
    x.fillStyle = PAL.coral;
    x.fillRect(L, top, R - L, ph);
    const cols = 64;
    const rows = 60;
    const lum = luminanceGrid(studio, cols, rows, L, top, R - L, ph, 0.2);
    const cw = (R - L) / cols;
    const chh = ph / rows;
    const sorted = Float32Array.from(lum).sort();
    const lo = sorted[Math.floor(lum.length * 0.04)];
    const hi = sorted[Math.floor(lum.length * 0.97)];
    x.fillStyle = '#25216f';
    for (let j = 0; j < rows; j += 1) {
      for (let i = 0; i < cols; i += 1) {
        const v = Math.min(1, Math.max(0, 1 - (lum[j * cols + i] - lo) / (hi - lo || 1)));
        const rad = (v ** 1.35) * cw * 0.72;
        if (rad < 0.4) continue;
        x.beginPath();
        x.arc(L + (i + 0.5) * cw, top + (j + 0.5) * chh, rad, 0, Math.PI * 2);
        x.fill();
      }
    }
    const bands = [PAL.red, PAL.coral, PAL.amber, PAL.lime, PAL.cyan, PAL.cobalt];
    x.translate(R, top);
    x.rotate(0.62);
    bands.forEach((col, i) => {
      x.fillStyle = col;
      x.globalAlpha = 0.9;
      x.fillRect(-60 + i * 22, -40, 22, ph * 2);
    });
    x.restore();
    x.globalAlpha = 1;

    let y = top + ph + 52;
    text(x, 'WORLDS 2026', L, y, { font: `700 48px ${DISP}`, color: '#1b1630' });
    text(x, 'HIGH BIAS · TYPE II', R, y - 4, { font: `700 15px ${MONO}`, color: '#3a2f6a', align: 'right' });
    y += 44;
    x.fillStyle = '#1b1630';
    x.beginPath();
    x.arc(L + 16, y - 9, 17, 0, Math.PI * 2);
    x.fill();
    text(x, d.tape.slice(-1), L + 16, y, { font: `700 24px ${DISP}`, color: '#efe6d2', align: 'center' });
    text(x, `${d.tape} · ${d.mark} · ${d.name.toUpperCase()}`, L + 44, y - 1, { font: `700 17px ${MONO}`, color: '#1b1630', fit: R - L - 44 });
    y += 28;
    const lines = [
      [d.panel[0].slice(0, 12), d.panel[1], d.team],
      ['WIN PROB', d.big[0], ''],
      ...d.facts.map(([l, v]) => [l, v, '']),
    ];
    for (const [l, v, sub] of lines) {
      y += 50;
      x.fillStyle = 'rgba(27,22,48,.35)';
      x.fillRect(L, y + 12, R - L, 1.5);
      text(x, l, L, y, { font: `700 15px ${MONO}`, color: '#4a3f7a' });
      text(x, v, L + 150, y, { font: `700 24px ${MONO}`, color: '#1b1630', fit: R - L - 210 });
      if (sub) text(x, sub, R, y, { font: `700 15px ${MONO}`, color: '#4a3f7a', align: 'right' });
    }
    text(x, 'NR ☐ ON  ☒ OFF', L, H * 0.96, { font: `700 15px ${MONO}`, color: '#4a3f7a' });
    text(x, d.fx, R, H * 0.96, { font: `700 15px ${MONO}`, color: '#4a3f7a', align: 'right' });
    return { print: c, mask: sheet() };
  },
};

/* E · Clear Acrylic Slab (透明亚克力) */
BAKE.acrylic = {
  front(d, studio, logoImg) {
    const c = sheet();
    const x = c.getContext('2d');
    const px = 7 * U;
    const py = 5 * U;
    const pw = 86 * U;
    const ph = H * 0.70;
    x.save();
    rr(x, px, py, pw, ph, 18);
    x.clip();
    cover(x, studio, px, py, pw, ph, 0.5, 0.16);
    x.restore();
    drawTeamBadge(x, logoImg, 84 * U, 12 * U, 32, d.accent);
    x.globalCompositeOperation = 'destination-in';
    const g = x.createLinearGradient(0, py, 0, py + ph);
    g.addColorStop(0, '#000');
    g.addColorStop(0.65, '#000');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = g;
    x.fillRect(0, 0, W, H);
    x.globalCompositeOperation = 'source-over';

    const [r, gc, b] = channels();
    r.fillStyle = '#fff';
    gc.fillStyle = '#fff';
    text(r, d.num, 10 * U, 24 * U, { font: `700 152px ${DISP}`, color: '#fff' });
    text(r, d.name.toUpperCase(), 9 * U, H * 0.74, { font: `700 112px ${DISP}`, color: '#fff', fit: 82 * U });
    text(r, `${d.mark} · ${d.region}`, 9.6 * U, H * 0.80, { font: `700 19px ${MONO}`, color: '#fff', ls: 3 });
    statRow(r, d.stats, H * 0.892, {
      x0: 9.6 * U, x1: 92 * U, value: `700 48px ${DISP}`, label: `700 16px ${MONO}`, vColor: '#fff', lColor: '#fff', lGap: 26,
    });
    r.strokeStyle = '#fff';
    r.lineWidth = 2;
    rr(r, 3.4 * U, 3.4 * U, 93.2 * U, H - 6.8 * U, 20);
    r.stroke();
    r.fillRect(9.6 * U, H * 0.823, 82 * U, 2);

    text(gc, d.num, 10 * U, 24 * U, { font: `700 152px ${DISP}`, color: '#fff' });
    gc.fillRect(9.6 * U, H * 0.823, 82 * U, 2);
    return { print: c, mask: packMask(r, gc, b) };
  },
  back(d, studio) {
    const c = sheet();
    const [r, gc, b] = channels();
    const L = 9.6 * U;
    const R = 90.4 * U;
    const hx = 15 * U;
    const hX = 85 * U;
    const lay = (k) => {
      text(k, d.mark, hx, 12.6 * U, { font: `700 28px ${DISP}`, ls: 2 });
      text(k, d.region, hX, 12.6 * U, { font: `700 18px ${MONO}`, ls: 4, align: 'right' });
      text(k, d.name.toUpperCase(), L, H * 0.195, { font: `700 76px ${DISP}`, fit: R - L });
      text(k, d.big[0], L - 2, H * 0.575, { font: `700 152px ${DISP}`, fit: R - L });
      text(k, d.big[1], L, H * 0.612, { font: `700 16px ${MONO}`, ls: 3 });
      text(k, d.panel[0], L, H * 0.685, { font: `700 15px ${MONO}`, ls: 3 });
      text(k, d.panel[1], L, H * 0.742, { font: `700 54px ${DISP}`, fit: R - L });
      wrap(k, d.panel[2], L, H * 0.778, R - L, 22, { font: `500 18px ${SANS}` });
      statRow(k, d.facts.map(([l, v]) => [v, l]), H * 0.905, {
        x0: L, x1: R, value: `700 38px ${DISP}`, label: `700 15px ${MONO}`, lGap: -40,
      });
    };
    r.fillStyle = r.strokeStyle = '#fff';
    lay(r);
    r.fillRect(L, H * 0.64, R - L, 2);
    r.fillRect(L, H * 0.82, R - L, 2);
    r.lineWidth = 2;
    rr(r, 3.4 * U, 3.4 * U, 93.2 * U, H - 6.8 * U, 20);
    r.stroke();
    gc.fillStyle = '#fff';
    text(gc, d.big[0], L - 2, H * 0.575, { font: `700 152px ${DISP}`, fit: R - L });
    gc.fillRect(L, H * 0.64, R - L, 2);
    gc.fillRect(L, H * 0.82, R - L, 2);

    b.strokeStyle = '#fff';
    b.lineWidth = 2.4;
    b.lineCap = b.lineJoin = 'round';
    contourLines(b, studio);
    b.globalCompositeOperation = 'destination-in';
    const fade = b.createLinearGradient(0, H * 0.19, 0, H * 0.58);
    fade.addColorStop(0, 'rgba(0,0,0,0)');
    fade.addColorStop(0.14, '#000');
    fade.addColorStop(0.72, '#000');
    fade.addColorStop(1, 'rgba(0,0,0,0)');
    b.fillStyle = fade;
    b.fillRect(0, 0, W, H);
    const halo = b.createRadialGradient(W * 0.5, H * 0.34, W * 0.12, W * 0.5, H * 0.36, W * 0.56);
    halo.addColorStop(0, '#000');
    halo.addColorStop(0.55, 'rgba(0,0,0,.85)');
    halo.addColorStop(1, 'rgba(0,0,0,0)');
    b.fillStyle = halo;
    b.fillRect(0, 0, W, H);
    b.globalCompositeOperation = 'source-over';
    knock(b, (k) => { k.fillStyle = '#000'; lay(k); }, 18);
    return { print: c, mask: packMask(r, gc, b) };
  },
};

/* ------------------------------------------------------------------ WebGL Shaders */
const VERT = 'attribute vec2 p;varying vec2 vUv;void main(){vUv=vec2(p.x*.5+.5,.5-p.y*.5);gl_Position=vec4(p,0.,1.);}';

const HEAD = `precision highp float;
varying vec2 vUv;
uniform vec2 uRes; uniform vec2 uTilt; uniform float uTime; uniform vec3 uAccent; uniform float uSeed;
uniform float uWin; uniform float uElim; uniform float uImpact;
uniform sampler2D uPrint; uniform sampler2D uMask; uniform sampler2D uArt;
#define PI 3.14159265
float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+vec2(1.,1.)),f.x),f.y);}
vec3 hue(float h){return clamp(abs(mod(h*6.+vec3(0.,4.,2.),6.)-3.)-1.,0.,1.);}
float sdRR(vec2 p,vec2 b,float r){vec2 q=abs(p)-b+r;return length(max(q,0.))+min(max(q.x,q.y),0.)-r;}
float luma(vec3 c){return dot(c,vec3(.299,.587,.114));}
vec2 coverArt(vec2 uv,float ta,float ba,vec2 f){
  if(ba>ta){float s=ta/ba;uv.y=clamp(f.y,s*.5,1.-s*.5)+(uv.y-.5)*s;}
  else{float s=ba/ta;uv.x=clamp(f.x,s*.5,1.-s*.5)+(uv.x-.5)*s;}
  return uv;}
// Unified clash resolution post-processing across all 5 materials:
// - uWin: sweeping gold-prism triumph ribbon + radiant edge rim
// - uElim: cold monochrome grayscale drain + subtle stone fracture + dark vignette
// - uImpact: shockwave white-gold collision flash
vec3 applyClashFX(vec3 col, vec2 uv, vec2 p, float a){
  if (uImpact > .001) {
    float wave = exp(-pow(length(p) - (1. - uImpact) * .85, 2.) * 28.);
    vec3 flashCol = mix(vec3(1., .95, .82), uAccent, .25);
    col += flashCol * (uImpact * .48 + wave * uImpact * .65);
  }
  if (uWin > .001) {
    float sweepPos = fract(uTime * .36) * 2.2 - 1.1;
    float diag = dot(p, vec2(.72, .69)) - sweepPos;
    float beam = exp(-diag * diag * 32.) * .42 + exp(-diag * diag * 6.) * .10;
    vec3 gold = mix(vec3(1., .86, .48), mix(uAccent, vec3(1.), .45), .35);
    float dEdge = abs(sdRR(p, vec2(a * .5 - .015, .485), .03));
    float rim = smoothstep(.018, .001, dEdge);
    col += gold * beam * uWin;
    col += vec3(1., .88, .55) * rim * (.55 + .25 * sin(uTime * 3.2)) * uWin;
    col *= 1. + .06 * uWin;
  }
  if (uElim > .001) {
    float g = luma(col);
    // Cold stone monochrome with slightly compressed contrast
    vec3 mono = vec3(pow(clamp(g, 0., 1.), 1.08)) * vec3(.90, .93, .98);
    // Subtle fracture hairline across defeated card
    float crack = abs((uv.x - .52) * .78 + (uv.y - .44) * .62 + (noise(uv * 16.) - .5) * .055);
    float crackLine = smoothstep(.0038, .0006, crack) * smoothstep(.18, .48, uv.y) * smoothstep(.88, .55, uv.y);
    mono = mix(mono, vec3(.06, .07, .09), crackLine * .55);
    mono *= .76 * (1. - .38 * dot(p * vec2(1.2, 1.), p * vec2(1.2, 1.)));
    col = mix(col, mono, uElim);
  }
  return col;
}
`;

const SH = {};

SH.holo = `
void main(){
  vec2 uv=vUv; float a=uRes.x/uRes.y; vec2 p=(uv-.5)*vec2(a,1.); vec2 t=uTilt*.85;
  float gb=dot(p,vec2(.75,.66))-(t.x*.46+t.y*.36);
  float glare=exp(-gb*gb*9.)+.35*exp(-pow(gb+.42,2.)*14.);
  vec2 gp=p*19.+uSeed, gi=floor(gp), gf=fract(gp);
  float md=8., md2=8.; vec2 mid=gi;
  for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){
    vec2 o=vec2(float(i),float(j));
    vec2 rp=o+vec2(hash(gi+o),hash(gi+o+17.3))-gf;
    float dd=dot(rp,rp);
    if(dd<md){md2=md;md=dd;mid=gi+o;} else if(dd<md2){md2=dd;}
  }
  float edge=sqrt(md2)-sqrt(md);
  float h1=hash(mid+3.7), h2=hash(mid+9.1);
  float on=pow(.5+.5*sin(h1*6.283+t.x*4.6-t.y*3.6),4.);
  float fl=.72+.28*sin(dot(p,vec2(cos(h1*6.283),sin(h1*6.283)))*560.);
  vec2 dc=p-vec2(0.,-.1); float ang=atan(dc.y,dc.x);
  float h=length(dc)*1.25+ang*.08-t.x*1.1+t.y*.8+uv.y*.25+h2*.35;
  float rays=pow(abs(sin(ang*60.)),40.)*.25;
  float shard=on*fl*smoothstep(0.,.07,edge)*.95+rays;
  vec3 holo=mix(hue(h),vec3(1.),.26);
  vec4 pr=texture2D(uPrint,uv); vec4 mk=texture2D(uMask,uv);
  vec3 col=pr.rgb; float lum=luma(col);
  vec3 ink=mix(vec3(.96,.95,1.),mix(hue(h*1.3+uv.x*.6),vec3(1.),.42),.5*(.45+glare));
#ifdef FRONT
  float dark=1.-smoothstep(.02,.22,lum);
  float field=mix(.24,1.,smoothstep(.50,.70,uv.y));
  col+=holo*shard*mk.r*dark*field*(.08+1.15*glare);
  col+=mix(hue(h+uv.y*.5),vec3(1.),.5)*mk.r*(1.-field)*glare*.10;
  col=mix(col,ink*(.86+.28*glare),mk.g);
#else
  vec3 dotc=mix(vec3(.50,.50,.58),holo,.30+.70*glare);
  col+=dotc*mk.r*(.30+.95*glare)*(.80+.20*fl);
  col=mix(col,ink*(.86+.28*glare),mk.g);
#endif
  col=mix(col,mix(hue(uv.x*.9+h*.4),vec3(1.),.3)*(.55+.8*glare),mk.b*.9);
  vec2 cell=floor(uv*uRes/3.); float g=hash(cell+uSeed);
  float sp=step(.986,g)*pow(max(0.,sin(g*91.+t.x*8.+t.y*6.)),12.);
  col+=mix(hue(g*3.+h),vec3(1.),.45)*sp*(.4+glare);
  float dB=sdRR(p,vec2(a*.5-.014,.486),.03);
  col+=mix(hue(uv.y*.8+h*.3),vec3(1.),.3)*smoothstep(.003,.0006,abs(dB))*(.3+.8*glare);
  col*=1.-.26*dot(p*vec2(1.3,1.),p*vec2(1.3,1.));
  col=applyClashFX(col,uv,p,a);
  gl_FragColor=vec4(col,1.);
}`;

SH.chrome = `
vec3 envStudio(vec3 r){
  float y=-r.y+.10+.05*sin(r.x*2.4+.4); float x=r.x;
  vec3 sky=mix(vec3(.62,.70,.78),vec3(.98,.99,1.),smoothstep(0.,.45,y));
  vec3 gnd=mix(vec3(.80,.82,.84),vec3(.50,.53,.56),smoothstep(0.,-.55,y));
  vec3 c=mix(gnd,sky,smoothstep(-.015,.015,y));
  c*=1.-.45*exp(-pow((y+.012)/.022,2.));
  c+=vec3(1.)*smoothstep(.035,0.,abs(x-.32+y*.25)-.04)*smoothstep(-.05,.25,y)*.75;
  c+=vec3(.92,1.,1.)*smoothstep(.03,0.,abs(x+.40-y*.1)-.02)*.55;
  c+=vec3(.95)*smoothstep(.02,0.,abs(y+.32+x*.08)-.01)*.35;
  return c;
}
vec3 envArt(vec3 r){
  vec2 q=clamp(vec2(.5+r.x*.55,.42-r.y*.5),0.,1.);
  vec3 s=texture2D(uArt,q).rgb*.4+texture2D(uArt,q+vec2(.06,.03)).rgb*.2+texture2D(uArt,q-vec2(.05,.04)).rgb*.2+texture2D(uArt,q+vec2(-.03,.07)).rgb*.2;
  return s;
}
vec3 env(vec3 r){ vec3 st=envStudio(r); vec3 ar=envArt(r); return mix(st,st*(.35+ar*1.5),.58); }
#ifdef FRONT
float waveY(float x){return .165+.020*sin(x*15.+.7)+.009*sin(x*37.-1.3);}
#endif
float hf(vec2 uv){
  float a=uRes.x/uRes.y; vec2 p=(uv-.5)*vec2(a,1.);
  float dO=sdRR(p,vec2(a*.5,.5),.034);
  float h=.05*sqrt(smoothstep(0.,.022,-dO));
#ifdef FRONT
  vec2 B=vec2(a*.5-.034,.5-.034);
  float dW=max(sdRR(p,B,.022),p.y-waveY(p.x));
  float lip=smoothstep(0.,.05,max(dW,0.));
  h*=sqrt(lip);
  h+=.006*exp(-pow((dW-.012)/.006,2.))*step(0.,p.y-waveY(p.x)+.001);
  vec2 bc=vec2(a*.30,.168); float rb=length(p-bc); float BR=.062;
  float boss=smoothstep(BR+.01,BR-.002,rb);
  h=mix(h,.056+.022*sqrt(max(0.,1.-rb*rb/(BR*BR))),boss);
#endif
  h-=.010*texture2D(uMask,uv).g;
#ifdef BACK
  vec2 au=coverArt(vec2(uv.x,uv.y/.9),.6667,a/.9,vec2(.5,.2)); float bl=.006;
  float lu=luma(texture2D(uArt,au).rgb)*.4+(luma(texture2D(uArt,au+vec2(bl,0.)).rgb)+luma(texture2D(uArt,au-vec2(bl,0.)).rgb)
    +luma(texture2D(uArt,au+vec2(0.,bl)).rgb)+luma(texture2D(uArt,au-vec2(0.,bl)).rgb))*.15;
  float relief=smoothstep(.66,.2,uv.y)*smoothstep(.0,.08,uv.y)*(.45+.55*exp(-pow(length((uv-vec2(.5,.32))*vec2(1.3,1.)),2.)*7.));
  h+=.014*lu*relief;
#endif
  return h;
}
void main(){
  vec2 uv=vUv; float a=uRes.x/uRes.y; vec2 p=(uv-.5)*vec2(a,1.); vec2 t=uTilt*.8;
  float d=1.5/uRes.y;
  float h=hf(uv), hx=hf(uv+vec2(d/a,0.)), hy=hf(uv+vec2(0.,d));
  vec3 n=normalize(vec3(-(hx-h)/d,-(hy-h)/d,1.));
  vec3 v=normalize(vec3(p.x*.85-t.x*.8,p.y*.85-t.y*.8,-1.));
  vec3 rf=reflect(v,n);
  vec3 chrome=env(rf)*vec3(.94,.97,1.);
  float sw=dot(p,vec2(.7,.7))-t.x*.45-t.y*.35;
  chrome+=.18*exp(-sw*sw*60.);
  float dO=sdRR(p,vec2(a*.5,.5),.034);
  vec3 col=chrome;
#ifdef BACK
  float br=noise(vec2(p.x*3.,uv.y*900.))-.5, br2=noise(vec2(p.x*40.,uv.y*360.))-.5;
  float hx2=p.x-t.x*.36+p.y*.12+n.x*.6;
  col=chrome*(.80+.06*br+.04*br2)+.18*exp(-hx2*hx2*20.)*(.8+.4*br);
  vec2 au=coverArt(vec2(uv.x,uv.y/.9),.6667,a/.9,vec2(.5,.2));
  float pat=smoothstep(.66,.2,uv.y)*smoothstep(.0,.08,uv.y);
  col*=1.-.38*pat*(1.-smoothstep(.08,.7,luma(texture2D(uArt,au).rgb)));
#endif
#ifdef FRONT
  vec2 B=vec2(a*.5-.034,.5-.034);
  float dW=max(sdRR(p,B,.022),p.y-waveY(p.x));
  vec2 bc=vec2(a*.30,.168); float rb=length(p-bc);
  if(dW<0.&&rb>.07){
    vec2 rfr=n.xy*.012;
    vec3 img=texture2D(uPrint,uv+rfr).rgb;
    img*=.58+.42*smoothstep(0.,.03,-dW);
    float gg=dot(p,vec2(.6,.8))-t.x*.3-t.y*.3; img+=.06*exp(-gg*gg*40.);
    img+=chrome*.10*smoothstep(.02,0.,-dW);
    col=mix(col,img,smoothstep(0.,-.003,dW));
  }
  col+=uAccent*.55*smoothstep(.0022,.0004,abs(p.y-waveY(p.x)-.013))*step(-B.x+.01,p.x)*step(p.x,B.x-.01)*step(.07,rb);
#endif
  float gm=texture2D(uMask,uv).g;
  vec3 enamel=vec3(.018,.022,.026)+env(reflect(v,vec3(0.,0.,1.)))*.05;
  float bm=texture2D(uMask,uv).b;
  vec3 accentEn=uAccent*(.78+.25*env(reflect(v,vec3(0.,0.,1.))).r);
  col=mix(col,accentEn,smoothstep(.2,.8,bm));
  col=mix(col,enamel,smoothstep(.35,.85,gm));
  col*=.78+.22*smoothstep(0.,.012,-dO);
  col+=.25*exp(-pow((-dO-.004)/.002,2.));
  col=applyClashFX(col,uv,p,a);
  gl_FragColor=vec4(col,1.);
}`;

SH.lenticular = `
void main(){
  vec2 uv=vUv; float a=uRes.x/uRes.y; vec2 t=uTilt;
  float N=62.; float lx=uv.x*N; float s=fract(lx);
  vec2 su=vec2((floor(lx)+.5+(s-.5)*.92)/N,uv.y);
#ifdef FRONT
  float k=.30+t.x*1.35+(uv.x-.5)*.16+t.y*.05;
  float w=smoothstep(.45,.55,k+(s-.5)*.14);
  vec3 A=texture2D(uPrint,su).rgb, B=texture2D(uMask,su).rgb;
  vec3 col=mix(A,B,w); col=mix(col,mix(B,A,w),.045);
#else
  vec3 bg=texture2D(uMask,su+vec2(-t.x*.014,-t.y*.01)).rgb;
  vec4 fg=texture2D(uPrint,uv+vec2(t.x*.004,t.y*.003));
  vec3 col=mix(bg,fg.rgb,fg.a);
#endif
  col*=.86+.14*sin(s*PI);
  col+=vec3(1.,.97,.9)*pow(max(0.,1.-abs(s-(.5+t.x*.85))*4.5),3.)*.16;
  float gl=uv.y-(.5-t.y*.7)+(uv.x-.5)*.35;
  col+=.07*exp(-gl*gl*18.);
  vec2 p=(uv-.5)*vec2(a,1.);
  float dB=sdRR(p,vec2(a*.5-.01,.49),.03);
  col+=.18*smoothstep(.004,.0008,abs(dB));
  col=applyClashFX(col,uv,p,a);
  gl_FragColor=vec4(col,1.);
}`;

SH.vhs = `
const vec4 SCR=vec4(.06,.045,.94,.80);
void main(){
  vec2 uv=vUv; float a=uRes.x/uRes.y; vec2 p=(uv-.5)*vec2(a,1.); vec2 t=uTilt; float T=uTime;
  float stip=noise(uv*uRes*.5)*.5+noise(uv*uRes*.13)*.5;
  float sh=dot(p,vec2(.55,.83))-t.x*.5-t.y*.42;
  vec3 shell=vec3(.055,.052,.062)+(stip-.5)*.018+vec3(.30,.30,.34)*(.20*exp(-sh*sh*10.)+.05);
  float dO=sdRR(p,vec2(a*.5,.5),.034);
  shell+=.10*exp(-pow((-dO-.005)/.003,2.));
  vec3 col=shell;
  vec2 sc=((SCR.xy+SCR.zw)*.5-.5)*vec2(a,1.), shh=(SCR.zw-SCR.xy)*.5*vec2(a,1.);
  float dS=sdRR(p-sc,shh,.034);
  col-=.05*smoothstep(.02,0.,abs(dS-.006));
  col+=.07*smoothstep(.003,0.,abs(dS-.012))*(.5+.5*sign(-(p.y-sc.y)));
#ifdef FRONT
  if(dS<0.){
    vec2 su=(p-(sc-shh))/(2.*shh);
    vec2 cc=su-.5; su=.5+cc*(1.+.06*dot(cc,cc));
    float band=fract(T*.07+.3); float bd=su.y-band; float inB=exp(-bd*bd*900.);
    su.x+=inB*(.010*(hash(vec2(floor(su.y*160.),floor(T*20.)))-.5)+.005);
    su.x+=.0008*sin(su.y*90.+T*6.);
    vec2 q=mix(SCR.xy,SCR.zw,su);
    float off=.0022+.002*abs(t.x);
    vec3 v;
    v.r=texture2D(uPrint,q+vec2(off,0.)).r; v.g=texture2D(uPrint,q).g; v.b=texture2D(uPrint,q-vec2(off,0.)).b;
    v=v*.92+.04;
    v*=.84+.16*sin(su.y*PI*2.*150.);
    v+=(hash(gl_FragCoord.xy+floor(T*30.)*13.)-.5)*.045;
    v+=inB*.16*hash(vec2(floor(gl_FragCoord.x*.25),floor(T*30.)+floor(su.y*200.)));
    v*=1.-.55*pow(length(cc*vec2(1.,1.15))*1.35,3.);
    float gg=su.x*.8+su.y*.55-.32-t.x*.32+t.y*.18;
    v+=vec3(.85,.9,1.)*(.10*smoothstep(.14,0.,abs(gg))+.05*smoothstep(.5,0.,abs(gg+.25)));
    v+=.10*pow(max(0.,1.-length(cc-vec2(-.30-t.x*.12,-.34-t.y*.1))*3.2),3.);
    col=mix(col,v,smoothstep(0.,-.002,dS));
  }
  vec4 mk=texture2D(uMask,uv);
  if(mk.b>.5){
    vec3 lab=texture2D(uPrint,uv).rgb*(.94+.06*noise(uv*uRes*.6));
    float lg=dot(p,vec2(.4,.9))-t.x*.4-t.y*.5-.25;
    lab+=.06*exp(-lg*lg*30.);
    col=mix(col,lab,smoothstep(.5,.9,mk.b));
  }
#else
  vec3 paper=texture2D(uPrint,uv).rgb;
  float fib=noise(vec2(uv.x*uRes.x*.9,uv.y*uRes.y*.12))*.6+noise(uv*uRes*.35)*.4;
  paper*=.95+.06*fib;
  col=paper;
  float g1=dot(p,vec2(.82,.57))-t.x*.6-t.y*.3;
  col+=vec3(.92,.95,1.)*(.16*exp(-g1*g1*30.)+.05*exp(-g1*g1*3.));
  float wr=sin(p.x*22.+sin(p.y*7.)*2.)*sin(p.y*13.+1.);
  col+=.05*smoothstep(.8,1.,wr)*(.5+t.x*.8);
  col*=.86+.14*smoothstep(0.,.02,-dO);
  col+=.18*exp(-pow((-dO-.004)/.002,2.));
#endif
  col=applyClashFX(col,uv,p,a);
  gl_FragColor=vec4(col,1.);
}`;

SH.acrylic = `
vec3 stageBg(vec2 q){
  vec3 c=vec3(.07,.09,.15);
  c+=uAccent*.36*exp(-pow((q.y+.56)*2.2,2.));
  c+=vec3(.24,.44,.90)*.26*exp(-pow((q.x-q.y*.35-.52)*3.0,2.));
  c+=vec3(.82,.70,.42)*.18*exp(-pow((q.x+q.y*.45+.58)*3.0,2.));
  c+=.028*step(.985,fract(q.y*9.))+.028*step(.985,fract(q.x*9.));
  return c;
}
void main(){
  vec2 uv=vUv; float a=uRes.x/uRes.y; vec2 p=(uv-.5)*vec2(a,1.); vec2 t=uTilt;
  vec2 B=vec2(a*.5,.5); float R=.034;
  float dO=sdRR(p,B,R);
  vec2 g=normalize(vec2(sdRR(p+vec2(.002,0.),B,R)-sdRR(p-vec2(.002,0.),B,R),
                        sdRR(p+vec2(0.,.002),B,R)-sdRR(p-vec2(0.,.002),B,R))+1e-6);
  float e=-dO; float bev=.048;
  float k=1.-smoothstep(0.,bev,e); float sl=k*k;
  vec2 q=p*.9-t*.22;
  vec2 rf=g*sl*.22;
  vec3 c=vec3(stageBg(q+rf*1.16).r,stageBg(q+rf).g,stageBg(q+rf*.84).b);
#ifdef BACK
  c*=.44; c+=vec3(.010,.016,.024);
#else
  c=c*vec3(.88,.93,.96)+vec3(.012,.024,.036);
#endif
  vec2 Ld=normalize(vec2(-.55,-.85)-t*1.1);
  float fc=max(0.,dot(g,Ld)), op=max(0.,dot(-g,Ld));
  c*=1.-.28*k*(1.-fc);
  c+=vec3(.82,.96,1.)*exp(-pow(e/.0035,2.))*(.3+1.2*fc*fc);
  c+=vec3(.85,.97,1.)*exp(-pow((e-bev)/.0022,2.))*(.1+.6*op*op);
  c+=vec3(1.,.95,.85)*exp(-pow((e-.012)/.004,2.))*.45*pow(fc,4.);
  c+=vec3(.8,.96,1.)*exp(-pow((e-bev*1.9)/.005,2.))*(.06+.22*op);
  float castS=texture2D(uPrint,uv+t*vec2(.03,.022)+vec2(.012,.018)).a;
  c*=1.-.45*castS;
  vec2 sh=-t*vec2(.020,.015);
  vec4 pr=texture2D(uPrint,uv-sh);
  vec4 mk=texture2D(uMask,uv);
  float shade=texture2D(uMask,uv-sh*1.4+vec2(.004,.006)).r;
#ifdef BACK
  pr.rgb*=.42; pr.a*=.85;
#endif
  vec3 inner=mix(c,pr.rgb*.96,pr.a);
  inner*=1.-.42*shade*(.6+.4*pr.a);
  c=inner;
  float m=mk.r;
  float ex=texture2D(uMask,uv+vec2(1.5/uRes.x,0.)).r-texture2D(uMask,uv-vec2(1.5/uRes.x,0.)).r;
  float ey=texture2D(uMask,uv+vec2(0.,1.5/uRes.y)).r-texture2D(uMask,uv-vec2(0.,1.5/uRes.y)).r;
  float rim=clamp(length(vec2(ex,ey)),0.,1.);
  float lit=.80+.20*dot(normalize(vec2(ex,ey)+1e-4),Ld);
  vec3 frost=vec3(.93,.96,.98)*(.86+.14*noise(uv*uRes*.8))*(.82+.18*lit);
  c=mix(c,frost,m*.95);
  c+=mix(vec3(.9),uAccent,.6+.4*mk.g)*rim*(.35+.5*fc);
  c=mix(c,uAccent*1.05+.05,mk.g*m*.55);
#ifdef BACK
  float led=exp(-(1.-uv.y)*1.6);
  vec2 o3=vec2(3./uRes.x,3./uRes.y);
  float halo=(texture2D(uMask,uv+vec2(o3.x,0.)).b+texture2D(uMask,uv-vec2(o3.x,0.)).b
             +texture2D(uMask,uv+vec2(0.,o3.y)).b+texture2D(uMask,uv-vec2(0.,o3.y)).b)*.25;
  vec3 lc=mix(uAccent,vec3(1.),.22+.5*led);
  c+=lc*(mk.b*(.42+1.1*led)+halo*.30*(.35+led));
  c+=uAccent*m*.28*(.25+led);
  float bar=exp(-pow((p.y-.484)/.005,2.))*smoothstep(a*.5-.03,a*.5-.07,abs(p.x));
  c+=mix(uAccent,vec3(1.),.65)*bar*1.2+uAccent*.15*exp(-(.5-p.y)*7.);
  for(int i=0;i<4;i++){
    vec2 cc=vec2((i<2?-1.:1.)*(a*.5-.062),(mod(float(i),2.)<.5?-1.:1.)*(.5-.062));
    vec2 dq=p-cc; float rq=length(dq)/.027;
    c*=1.-.5*smoothstep(1.55,1.0,length(p-cc+Ld*.010)/.027);
    if(rq<1.04){
      float lam=dot(dq/.027,-Ld);
      vec3 metal=vec3(.50,.53,.56)*(.62+.38*lam);
      metal+=.85*pow(max(0.,1.-length(dq/.027+Ld*.42)*1.6),3.);
      metal*=1.-.35*smoothstep(.78,1.,rq);
      float hx=max(abs(dq.x)*.866+abs(dq.y)*.5,abs(dq.y));
      metal=mix(metal,vec3(.06,.065,.07)+.06*max(0.,lam),smoothstep(.0084,.0074,hx));
      c=mix(c,metal,smoothstep(1.04,.98,rq));
    }
  }
#endif
  float gl=dot(p,normalize(vec2(1.,-.55)))-t.x*.3+t.y*.22;
  c+=.08*exp(-gl*gl*36.)+.035*exp(-gl*gl*4.);
  c=applyClashFX(c,uv,p,a);
  gl_FragColor=vec4(c,1.);
}`;

/* ------------------------------------------------------------------ Shared WebGL Engine */
let GL = null;
let blank = null;

function gl() {
  if (GL !== null) return GL;
  const canvas = document.createElement('canvas');
  canvas.width = 2;
  canvas.height = 2;
  const ctx = canvas.getContext('webgl', {
    alpha: false,
    antialias: false,
    premultipliedAlpha: false,
    preserveDrawingBuffer: true,
  });
  if (!ctx) {
    GL = false;
    return GL;
  }
  const buf = ctx.createBuffer();
  ctx.bindBuffer(ctx.ARRAY_BUFFER, buf);
  ctx.bufferData(ctx.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), ctx.STATIC_DRAW);
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); });
  GL = { canvas, ctx, buf, programs: new Map() };
  return GL;
}

function program(style, mode) {
  const G = gl();
  if (!G) return null;
  const key = `${style}:${mode}`;
  if (G.programs.has(key)) return G.programs.get(key);
  const g = G.ctx;
  const compile = (type, src) => {
    const sh = g.createShader(type);
    g.shaderSource(sh, src);
    g.compileShader(sh);
    if (!g.getShaderParameter(sh, g.COMPILE_STATUS)) {
      console.warn('[worldsCardRenderer] shader', key, g.getShaderInfoLog(sh));
    }
    return sh;
  };
  const prog = g.createProgram();
  g.attachShader(prog, compile(g.VERTEX_SHADER, VERT));
  g.attachShader(prog, compile(g.FRAGMENT_SHADER, `${HEAD}#define ${mode.toUpperCase()}\n${SH[style]}`));
  g.linkProgram(prog);
  let entry = null;
  if (g.getProgramParameter(prog, g.LINK_STATUS)) {
    const Umap = {};
    for (const n of ['uRes', 'uTilt', 'uTime', 'uAccent', 'uSeed', 'uWin', 'uElim', 'uImpact', 'uPrint', 'uMask', 'uArt']) {
      Umap[n] = g.getUniformLocation(prog, n);
    }
    entry = { prog, U: Umap, loc: g.getAttribLocation(prog, 'p') };
  }
  G.programs.set(key, entry);
  return entry;
}

function makeTexture(source) {
  const G = gl();
  if (!G || !source) return null;
  const g = G.ctx;
  const tex = g.createTexture();
  g.bindTexture(g.TEXTURE_2D, tex);
  g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR);
  g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAG_FILTER, g.LINEAR);
  g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE);
  g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE);
  g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, source);
  return tex;
}

function blankTex() {
  if (!blank) blank = makeTexture(sheet(2, 2));
  return blank;
}

function renderFace(target, style, mode, tex, u) {
  if (!target || !target.clientWidth || !target.clientHeight) return false;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.max(2, Math.round(target.clientWidth * dpr));
  const h = Math.max(2, Math.round(target.clientHeight * dpr));
  if (target.width !== w || target.height !== h) {
    target.width = w;
    target.height = h;
  }

  const G = gl();
  const P = G ? program(style, mode) : null;
  if (!G || !P || !tex) {
    // Graceful 2D fallback when WebGL is unavailable
    if (tex?.fallbackCanvas) {
      const c2 = target.getContext('2d');
      c2.clearRect(0, 0, w, h);
      c2.drawImage(tex.fallbackCanvas, 0, 0, w, h);
      return true;
    }
    return false;
  }

  const g = G.ctx;
  if (G.canvas.width < w || G.canvas.height < h) {
    G.canvas.width = Math.max(G.canvas.width, w);
    G.canvas.height = Math.max(G.canvas.height, h);
  }
  g.viewport(0, 0, w, h);
  g.useProgram(P.prog);
  g.bindBuffer(g.ARRAY_BUFFER, G.buf);
  g.enableVertexAttribArray(P.loc);
  g.vertexAttribPointer(P.loc, 2, g.FLOAT, false, 0, 0);

  const binds = [['uPrint', tex.print], ['uMask', tex.mask], ['uArt', tex.art]];
  binds.forEach(([n, t], i) => {
    g.activeTexture(g.TEXTURE0 + i);
    g.bindTexture(g.TEXTURE_2D, t || blankTex());
    if (P.U[n] !== null) g.uniform1i(P.U[n], i);
  });

  if (P.U.uRes) g.uniform2f(P.U.uRes, w, h);
  if (P.U.uTilt) g.uniform2f(P.U.uTilt, u.x, u.y);
  if (P.U.uTime) g.uniform1f(P.U.uTime, u.time);
  if (P.U.uAccent) g.uniform3f(P.U.uAccent, ...u.accent);
  if (P.U.uSeed) g.uniform1f(P.U.uSeed, u.seed);
  if (P.U.uWin) g.uniform1f(P.U.uWin, u.win);
  if (P.U.uElim) g.uniform1f(P.U.uElim, u.elim);
  if (P.U.uImpact) g.uniform1f(P.U.uImpact, u.impact);
  g.drawArrays(g.TRIANGLES, 0, 3);

  const c2 = target.getContext('2d');
  c2.drawImage(G.canvas, 0, G.canvas.height - h, w, h, 0, 0, w, h);
  return true;
}

/* ------------------------------------------------------------------ 3D Card Volume */
function mountCardVolume(shell, cardEl) {
  const sides = cardEl.querySelector('.sa-sides');
  if (!sides) return () => {};
  const profile = { width: 63, radius: 3.1, thickness: 0.9, chamfer: 0.14, shoulder: 0.14 };
  const cornerSteps = 5;

  function outline(width, height, radius, inset) {
    const corners = [
      [width - radius, radius],
      [width - radius, height - radius],
      [radius, height - radius],
      [radius, radius],
    ];
    const points = [];
    for (const [corner, [cx, cy]] of corners.entries()) {
      for (let step = 0; step <= cornerSteps; step += 1) {
        const angle = (corner - 1 + step / cornerSteps) * Math.PI / 2;
        points.push({
          x: cx + Math.cos(angle) * (radius - inset),
          y: cy + Math.sin(angle) * (radius - inset),
        });
      }
    }
    return points;
  }

  function addBand(target, lower, upper, bottom, top, material) {
    for (let i = 0; i < lower.length; i += 1) {
      const j = (i + 1) % lower.length;
      const a = lower[i];
      const b = lower[j];
      const c = upper[i];
      const d = upper[j];
      const lowSpan = Math.hypot(b.x - a.x, b.y - a.y);
      if (lowSpan < 0.01) continue;
      const lowWidth = lowSpan + 0.24;
      const highWidth = Math.hypot(d.x - c.x, d.y - c.y) + 0.24;
      const width = Math.max(lowWidth, highWidth);
      const tangentX = (b.x - a.x) / lowSpan;
      const tangentY = (b.y - a.y) / lowSpan;
      const startX = (a.x + b.x) / 2;
      const startY = (a.y + b.y) / 2;
      const acrossX = (c.x + d.x) / 2 - startX;
      const acrossY = (c.y + d.y) / 2 - startY;
      const height = Math.hypot(acrossX, acrossY, top - bottom);
      if (height < 0.01) continue;
      const vx = acrossX / height;
      const vy = acrossY / height;
      const vz = (top - bottom) / height;
      const matrix = [
        tangentX, tangentY, 0, 0,
        vx, vy, vz, 0,
        tangentY * vz, -tangentX * vz, tangentX * vy - tangentY * vx, 0,
        startX - tangentX * width / 2, startY - tangentY * width / 2, bottom, 1,
      ];
      const edge = document.createElement('span');
      edge.className = 'sa-edge';
      edge.dataset.material = material;
      edge.style.width = `${width}px`;
      edge.style.height = `${height}px`;
      edge.style.transform = `matrix3d(${matrix.map((v) => v.toFixed(5)).join(',')})`;
      edge.style.setProperty('--edge-nx', matrix[8].toFixed(4));
      edge.style.setProperty('--edge-ny', matrix[9].toFixed(4));
      edge.style.setProperty('--edge-nz', matrix[10].toFixed(4));
      target.append(edge);
    }
  }

  function build() {
    const width = cardEl.offsetWidth;
    const height = cardEl.offsetHeight;
    if (!width || !height) return;
    const unit = width / profile.width;
    const radius = profile.radius * unit;
    const thickness = parseFloat(shell.style.getPropertyValue('--cs-thickness')) || profile.thickness;
    const depth = (thickness * unit) / 2;
    const faceInset = profile.chamfer * unit;
    const wall = Math.max(0.2, depth - profile.shoulder * unit);
    const rim = outline(width, height, radius, 0);
    const face = outline(width, height, radius, faceInset);
    const bands = document.createDocumentFragment();
    addBand(bands, face, rim, -depth, -wall, 'bevel');
    addBand(bands, rim, rim, -wall, wall, 'cut');
    addBand(bands, rim, face, wall, depth, 'bevel');
    sides.replaceChildren(bands);
    shell.style.setProperty('--card-radius', `${radius.toFixed(2)}px`);
    shell.style.setProperty('--card-depth', `${depth.toFixed(2)}px`);
    shell.style.setProperty('--face-inset', `${faceInset.toFixed(2)}px`);
    shell.style.setProperty('--face-radius', `${Math.max(2, radius - faceInset).toFixed(2)}px`);
  }

  const ro = new ResizeObserver(build);
  ro.observe(cardEl);
  build();
  return {
    rebuild: build,
    disconnect: () => ro.disconnect(),
  };
}

/* ------------------------------------------------------------------ Mounted Cards Manager */
export function createWorldsCardEngine() {
  const mounted = new Set();
  let rafId = 0;

  function disposeTextures(rec) {
    const G = gl();
    if (!G || !rec.tex) return;
    const g = G.ctx;
    for (const face of [rec.tex.front, rec.tex.back]) {
      if (!face) continue;
      if (face.print) g.deleteTexture(face.print);
      if (face.mask) g.deleteTexture(face.mask);
    }
    if (rec.tex.art) g.deleteTexture(rec.tex.art);
    rec.tex = null;
  }

  function wake() {
    if (!rafId) rafId = requestAnimationFrame(tick);
  }

  function tick(now) {
    rafId = 0;
    let keepGoing = false;
    const reduced = motion();

    for (const rec of [...mounted]) {
      if (!rec.shell.isConnected) {
        disposeTextures(rec);
        rec.volume?.disconnect();
        mounted.delete(rec);
        continue;
      }
      if (!rec.tex) continue;

      // Smoothly interpolate pointer tilt + clash uniforms
      const lerp = reduced ? 1 : 0.16;
      rec.curX += (rec.targetX - rec.curX) * lerp;
      rec.curY += (rec.targetY - rec.curY) * lerp;
      rec.win += (rec.targetWin - rec.win) * (reduced ? 1 : 0.11);
      rec.elim += (rec.targetElim - rec.elim) * (reduced ? 1 : 0.10);
      rec.impact += (rec.targetImpact - rec.impact) * (reduced ? 1 : 0.24);

      if (
        Math.abs(rec.targetX - rec.curX) > 0.002 ||
        Math.abs(rec.targetY - rec.curY) > 0.002 ||
        Math.abs(rec.targetWin - rec.win) > 0.004 ||
        Math.abs(rec.targetElim - rec.elim) > 0.004 ||
        Math.abs(rec.targetImpact - rec.impact) > 0.004
      ) {
        keepGoing = true;
      } else {
        rec.curX = rec.targetX;
        rec.curY = rec.targetY;
        rec.win = rec.targetWin;
        rec.elim = rec.targetElim;
        rec.impact = rec.targetImpact;
      }

      // Apply live CSS tilt transform variables for 3D depth + edge lighting
      rec.shell.style.setProperty('--px', rec.curX.toFixed(4));
      rec.shell.style.setProperty('--py', rec.curY.toFixed(4));

      const isAnimatedFinish = (rec.finish === 'vhs' || rec.win > 0.05) && !reduced && !document.hidden;
      if (isAnimatedFinish) keepGoing = true;

      const time = isAnimatedFinish ? now / 1000 : 3.2 + rec.seed;
      const flipped = rec.shell.classList.contains('is-flipped');
      const facesToDraw = flipped ? ['back', 'front'] : ['front'];

      for (const faceName of facesToDraw) {
        const canvas = faceName === 'front' ? rec.frontCanvas : rec.backCanvas;
        const flipSign = faceName === 'back' ? -1 : 1;
        const u = {
          x: rec.curX * flipSign,
          y: rec.curY,
          time,
          accent: rec.accentRgb,
          seed: rec.seed,
          win: rec.win,
          elim: rec.elim,
          impact: rec.impact,
        };
        const key = [
          rec.finish,
          u.x.toFixed(3),
          u.y.toFixed(3),
          u.win.toFixed(3),
          u.elim.toFixed(3),
          u.impact.toFixed(3),
          canvas.clientWidth,
          canvas.clientHeight,
          isAnimatedFinish ? Math.floor(now / 36) : 0,
        ].join('|');
        if (rec.keys[faceName] === key) continue;
        if (renderFace(canvas, rec.finish, faceName, rec.tex[faceName], u)) {
          rec.keys[faceName] = key;
        }
      }
    }

    if (keepGoing) rafId = requestAnimationFrame(tick);
  }

  async function bake(rec, finish) {
    const token = ++rec.bakeToken;
    rec.finish = finish;
    rec.shell.dataset.cardStyle = finish;
    rec.shell.style.setProperty('--cs-thickness', String(finishThickness(finish)));
    rec.volume?.rebuild();

    await fontsReady();
    const [portraitImg, logoImg] = await Promise.all([
      loadImage(rec.data.portraitUrl),
      loadImage(rec.data.logoUrl),
    ]);
    if (token !== rec.bakeToken || !rec.shell.isConnected) return;

    const studio = buildStudioArt(rec.data, portraitImg, logoImg);
    const baker = BAKE[finish] || BAKE.holo;
    const f = baker.front(rec.data, studio, logoImg, portraitImg);
    const b = baker.back(rec.data, studio, logoImg, portraitImg);

    disposeTextures(rec);
    const art = makeTexture(studio);
    rec.tex = {
      art,
      front: { print: makeTexture(f.print), mask: makeTexture(f.mask), art, fallbackCanvas: f.print },
      back: { print: makeTexture(b.print), mask: makeTexture(b.mask), art, fallbackCanvas: b.print },
    };
    rec.keys = {};
    wake();
  }

  function mount(shell, cardData, { finish = 'holo', win = 0, elim = 0, seed = 1.7 } = {}) {
    const cardEl = shell.querySelector('.sa-card');
    const frontCanvas = shell.querySelector('.sa-face-front canvas');
    const backCanvas = shell.querySelector('.sa-face-back canvas');
    if (!cardEl || !frontCanvas || !backCanvas) return null;

    const rec = {
      shell,
      cardEl,
      frontCanvas,
      backCanvas,
      data: cardData,
      accentRgb: hex3(cardData.accent),
      finish,
      seed,
      tex: null,
      keys: {},
      bakeToken: 0,
      curX: 0,
      curY: 0,
      targetX: 0,
      targetY: 0,
      win,
      targetWin: win,
      elim,
      targetElim: elim,
      impact: 0,
      targetImpact: 0,
      volume: mountCardVolume(shell, cardEl),
    };

    const onMove = (e) => {
      if (motion()) return;
      const r = shell.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const nx = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width) * 2 - 1));
      const ny = Math.max(-1, Math.min(1, ((e.clientY - r.top) / r.height) * 2 - 1));
      rec.targetX = nx * 0.85;
      rec.targetY = ny * 0.85;
      wake();
    };
    const onLeave = () => {
      rec.targetX = 0;
      rec.targetY = 0;
      wake();
    };
    shell.addEventListener('pointermove', onMove);
    shell.addEventListener('pointerleave', onLeave);

    mounted.add(rec);
    bake(rec, finish);

    return {
      setFinish(nextFinish) {
        if (rec.finish !== nextFinish) bake(rec, nextFinish);
      },
      setOutcome({ win: nextWin = 0, elim: nextElim = 0, instant = false } = {}) {
        rec.targetWin = nextWin;
        rec.targetElim = nextElim;
        if (instant || motion()) {
          rec.win = nextWin;
          rec.elim = nextElim;
        }
        rec.keys = {};
        wake();
      },
      pulseImpact() {
        if (motion()) return;
        rec.impact = 1;
        rec.targetImpact = 0;
        rec.keys = {};
        wake();
      },
      nudgeTilt(tx, ty) {
        rec.targetX = tx;
        rec.targetY = ty;
        wake();
      },
      refresh() {
        rec.keys = {};
        wake();
      },
      destroy() {
        shell.removeEventListener('pointermove', onMove);
        shell.removeEventListener('pointerleave', onLeave);
        disposeTextures(rec);
        rec.volume?.disconnect();
        mounted.delete(rec);
      },
    };
  }

  function clear() {
    for (const rec of [...mounted]) {
      disposeTextures(rec);
      rec.volume?.disconnect();
      mounted.delete(rec);
    }
  }

  return { mount, clear, wake };
}
