/* ============================================================
   Chart-first layout for a single-member house, and for the Victorian Council
   region by region (ctx.byRegion: 8 regions of 5 seats, see regionRows()).
   DOM glue only: the chart modules draw, elections.js owns state, feed and
   replay. This file lays the charts out, repaints them in place, links every
   chart to the same seat and moves the keyboard between seats. Who leads comes
   from the rows (seatStates() upstream); colours come from PARTIES.
   ============================================================ */
import { geographyAreas, geographyFor } from '../lib/electionGeography.js';
import { readableInk } from '../lib/electionRules.js';
import { renderPartyBadge } from '../lib/electionPartyMarkup.js';
import { shadeFill, visualTally } from '../lib/electionVisual.js';
import { atlasBoxes, atlasSvg } from '../lib/electionCharts/atlas.js';
import { dumbbellSvg, signed } from '../lib/electionCharts/dumbbell.js';
import { EQUAL_SIZE, equalSeatLayout, equalSeatsSvg } from '../lib/electionCharts/equalSeats.js';
import { hemicycleSvg } from '../lib/electionCharts/hemicycle.js';
import { scatterSvg } from '../lib/electionCharts/scatter.js';
import { changedHands, inBox, seatArrowsSvg, seatFlows, winnerFall } from '../lib/electionCharts/seatArrows.js';
import { seatStripSvg } from '../lib/electionCharts/seatStrip.js';
import { NEUTRAL, esc, num } from '../lib/electionCharts/shared.js';
import { timelineMoment, timelineSvg } from '../lib/electionCharts/timelineChart.js';
import { VIC_EQUAL_SEATS } from '../config/vicEqualSeats.generated.js';

export { VIC_2022_WINNERS, regionRows, regionSeatRows, visualRows } from '../lib/electionVisual.js';

const SHADES = ['result', 'labor', 'onenation'];
const ORDERED = new Set(['el-v2-hemi', 'el-v2-strip']);
const STEPS = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] };
// Charts with text are drawn for the width their slot really has, so the text renders at its named size.
const MEASURED = ['hemi', 'arrows', 'scatter', 'dumb', 'strip', 'replay'];
const RESIZE_STEP = 24;
// A seat reached by the keyboard is read out through the page's live region after this pause.
const ANNOUNCE_MS = 300;

let ctx = null;
let preview = null;
let selected = () => null;
const cache = { map: null, layout: null, boxes: null };
const widths = {};
let observer = null;
let announceTimer = null;
let quiet = false;

const T = (en, zh) => (ctx.lang === 'zh' ? zh : en);
const L = (pair) => (ctx.lang === 'zh' ? pair.zh : pair.en);
const cap = (title, note = '') => `<p class="el-v2-cap"><b>${title}</b>${note ? `<span>${note}</span>` : ''}</p>`;
const partyOf = (id) => ctx.parties.find((party) => party.id === id) ?? null;
const leads = (row) => Boolean(row.party) && row.status !== 'none' && row.status !== 'unavailable';
const partyName = (id) => (partyOf(id) ? L(partyOf(id)) : T('No lead', '未领先'));
const colourOf = (id) => partyOf(id)?.color ?? NEUTRAL;

function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
// White or ink, whichever reads better on the fill.
const textOn = (hex) => (1.05 / (luminance(hex) + 0.05) >= (luminance(hex) + 0.05) / 0.0603 ? '#FFFFFF' : '#16191A');

// The layout built ahead of time for this map and seat list; anything else is laid out here.
const presetLayout = (map, rows) => (map.id === VIC_EQUAL_SEATS.mapId && map.version === VIC_EQUAL_SEATS.version
  && rows.length === VIC_EQUAL_SEATS.layout.length && rows.every((row, i) => row.seatId === VIC_EQUAL_SEATS.layout[i].seatId)
  ? VIC_EQUAL_SEATS.layout : null);

function mapParts() {
  if (cache.map !== ctx.map) {
    cache.map = ctx.map;
    cache.layout = ctx.map ? presetLayout(ctx.map, ctx.rows) ?? equalSeatLayout(ctx.map, ctx.rows, EQUAL_SIZE) : null;
    cache.boxes = ctx.map ? atlasBoxes(ctx.map, ctx.rows) : null;
  }
  return cache;
}

const shadeName = (shade) => ({
  result: T('Who is ahead', '谁领先'),
  labor: T('Labor swing', '工党摆动'),
  onenation: T('One Nation vote', '一国党得票'),
})[shade];

function topParty() {
  const tally = visualTally(ctx.rows);
  return ctx.parties.reduce((best, party) => ((tally[party.id] ?? 0) > (tally[best?.id] ?? 0) ? party : best), null)?.id ?? 'labor';
}

function ramp() {
  const shade = ctx.state.shade;
  if (shade === 'result' && ctx.byRegion) return `<span class="el-v2-ring-key">${T('colour = each region’s first-preference leader', '填色 = 各大区第一优先票领先者')}</span>`;
  const fill = (row) => shadeFill({ status: 'leading', primary: {}, laborDelta: null, ...row }, shade, ctx.parties).fill;
  const [lo, hi, from, to] = shade === 'labor'
    ? ['0', T('−36 pts', '−36 点'), fill({ laborDelta: 0 }), fill({ laborDelta: -36 })]
    : shade === 'onenation'
      ? ['0%', '40%', fill({ primary: { onenation: 0 } }), fill({ primary: { onenation: 40 } })]
      : ['50%', '62%+', fill({ party: topParty(), leadPct: 50 }), fill({ party: topParty(), leadPct: 62 })];
  return `<span class="el-v2-ramp" aria-hidden="true"><span>${lo}</span><i style="background:linear-gradient(90deg,${from},${to})"></i><span>${hi}</span></span>`;
}

function shadesHtml() {
  return `<div class="el-seg el-v2-shade-seg" role="group" aria-label="${T('Shade the maps by', '地图着色方式')}">${SHADES.map((shade) => `<button type="button" data-shade="${shade}" aria-pressed="${shade === ctx.state.shade}">${shadeName(shade)}</button>`).join('')}</div>${ramp()}${ctx.state.shade === 'result' && !ctx.byRegion ? `<span class="el-v2-ring-key">${T('dark outline = declared · dashed = Projected by RSI AI', '深色描边 = 已宣布 · 虚线 = Projected by RSI AI')}</span>` : ''}`;
}

// The chamber's rows: one per seat. For the Council these are regionSeatRows(), apart from the region rows.
const seatRows = () => ctx.seatRows ?? ctx.rows;
let motionPreference;
const reducedMotion = () => (motionPreference ??= window.matchMedia?.('(prefers-reduced-motion: reduce)'))?.matches;

function chipsHtml() {
  const tally = visualTally(seatRows());
  const ids = ctx.parties.map((party) => party.id).filter((id) => tally[id]).sort((a, b) => tally[b] - tally[a]);
  return `<ul class="el-v2-chips">${ids.map((id) => `<li data-party="${id}">${renderPartyBadge(ctx.event.family, id, 'sm')}<span>${partyName(id)}</span><b>${tally[id]}</b></li>`).join('')}${tally.none ? `<li data-party="none"><i aria-hidden="true"></i><span>${ctx.byRegion ? T('Not yet allocated', '尚未分配') : T('No recorded leader', '暂无可用领先方')}</span><b>${tally.none}</b></li>` : ''}</ul>`;
}

const chipMarkup = new WeakMap();
const chipMoves = new WeakMap();
const hemiMarkup = new WeakMap();
const seatRolls = new WeakMap();

function clearSeatRoll(number) {
  const roll = seatRolls.get(number);
  if (!roll) return;
  cancelAnimationFrame(roll.frame);
  roll.layer.remove();
  number.classList.remove('is-rolling');
  seatRolls.delete(number);
}

function chipRollLayer(number) {
  const layer = document.createElement('span');
  layer.className = 'el-v2-seat-roll';
  number.append(layer);
  return {
    layer,
    digits(lower) {
      layer.dataset.lower = lower;
      layer.dataset.upper = lower + 1;
    },
    offset(fraction) {
      layer.style.setProperty('--el-seat-roll-offset', `${fraction * -100}%`);
    },
  };
}

function hemiRollLayer(number) {
  const x = Number(number.getAttribute('x'));
  const y = Number(number.getAttribute('y'));
  const size = Number(number.getAttribute('font-size'));
  const layer = document.createElementNS(number.namespaceURI, 'g');
  layer.setAttribute('class', 'el-v2-hemi-roll');
  layer.innerHTML = `<clipPath id="el-v2-hemi-roll-clip"><rect x="${x - size}" y="${y - size * 0.85}" width="${size * 2}" height="${size}"/></clipPath>
    <g clip-path="url(#el-v2-hemi-roll-clip)"><g></g></g>`;
  const digits = layer.lastElementChild.firstElementChild;
  const lower = number.cloneNode(false);
  const upper = number.cloneNode(false);
  for (const text of [lower, upper]) text.setAttribute('class', 'el-v2-hemi-roll-digit');
  upper.setAttribute('y', y + size);
  digits.append(lower, upper);
  number.after(layer);
  return {
    layer,
    digits(value) {
      lower.textContent = value;
      upper.textContent = value + 1;
    },
    offset(fraction) {
      digits.setAttribute('transform', `translate(0 ${fraction * -size})`);
    },
  };
}

function startSeatRoll(number, previous, onFinish) {
  const next = Number(number.firstChild.data);
  if (previous === next || reducedMotion()) {
    onFinish?.();
    return;
  }
  const roll = number.matches('.el-v2-hemi-n') ? hemiRollLayer(number) : chipRollLayer(number);
  roll.layer.setAttribute('aria-hidden', 'true');
  number.classList.add('is-rolling');
  seatRolls.set(number, roll);
  const draw = (value) => {
    const lower = Math.floor(value);
    if (roll.lower !== lower) roll.digits(lower);
    roll.lower = lower;
    roll.value = value;
    roll.offset(value - lower);
  };
  draw(previous);
  const start = performance.now();
  const step = (now) => {
    const progress = Math.min(1, (now - start) / 280);
    if (!number.isConnected || progress === 1 || reducedMotion()) {
      clearSeatRoll(number);
      onFinish?.();
      return;
    }
    const eased = 1 - (1 - progress) ** 3;
    draw(previous + (next - previous) * eased);
    roll.frame = requestAnimationFrame(step);
  };
  roll.frame = requestAnimationFrame(step);
}

function updateSeatNumber(number, next, animate, onFinish) {
  if (number.firstChild.data === next) return;
  const previous = seatRolls.get(number)?.value ?? Number(number.firstChild.data);
  number.firstChild.data = next;
  clearSeatRoll(number);
  if (animate) startSeatRoll(number, previous, onFinish);
}

function paintHemi(slot, animate) {
  const markup = SLOTS.hemi();
  const previous = slot.querySelector('.el-v2-hemi-n');
  if (hemiMarkup.get(slot) === markup) {
    if (ctx.replayIndex !== null) clearSeatRoll(previous);
    return;
  }
  hemiMarkup.set(slot, markup);
  const oldRoll = seatRolls.get(previous);
  const oldCount = previous?.textContent;
  clearSeatRoll(previous);
  slot.innerHTML = markup;
  const number = slot.querySelector('.el-v2-hemi-n');
  if (!number || oldCount === undefined) return;
  const continuing = oldRoll && ctx.replayIndex === null && oldCount === number.textContent;
  if (animate || continuing) startSeatRoll(number, oldRoll?.value ?? Number(oldCount));
}

function paintChips(slot, animate) {
  const markup = chipsHtml();
  if (chipMarkup.get(slot) === markup && ctx.replayIndex === null) return;
  chipMarkup.set(slot, markup);
  const list = slot.querySelector('.el-v2-chips');
  if (!list) {
    slot.innerHTML = markup;
    return;
  }
  const template = document.createElement('template');
  template.innerHTML = markup;
  const current = new Map([...list.children].map((chip) => [chip.dataset.party, chip]));
  const positions = animate && !reducedMotion()
    ? new Map([...current.values()].map((chip) => [chip, chip.getBoundingClientRect()])) : null;
  for (const chip of current.values()) chipMoves.get(chip)?.cancel();
  [...template.content.firstElementChild.children].forEach((next, index) => {
    const chip = current.get(next.dataset.party) ?? next;
    const number = chip.querySelector('b');
    if (chip !== next) {
      const candidate = next.querySelector('b');
      const label = number.previousElementSibling;
      if (label.textContent !== candidate.previousElementSibling.textContent) label.textContent = candidate.previousElementSibling.textContent;
      if (ctx.replayIndex !== null) clearSeatRoll(number);
      updateSeatNumber(number, candidate.textContent, animate);
    }
    const before = list.children[index] ?? null;
    if (chip !== before) {
      if (chip.parentNode === list && list.moveBefore) list.moveBefore(chip, before);
      else list.insertBefore(chip, before);
    }
    if (chip === next && animate) startSeatRoll(number, 0);
    current.delete(next.dataset.party);
  });
  for (const chip of current.values()) {
    const number = chip.querySelector('b');
    if (positions) {
      updateSeatNumber(number, '0', true, () => chip.remove());
    } else {
      clearSeatRoll(number);
      chip.remove();
    }
  }
  if (positions) for (const chip of list.children) {
    const previous = positions.get(chip);
    if (!previous) continue;
    const current = chip.getBoundingClientRect();
    const x = previous.left - current.left;
    const y = previous.top - current.top;
    if ((x || y) && chip.animate) {
      chipMoves.set(chip, chip.animate([{ translate: `${x}px ${y}px` }, { translate: '0px 0px' }], {
        duration: 280, easing: 'cubic-bezier(.2,.7,.3,1)',
      }));
    }
  }
}

/* The first-preference dots slide from their 2022 place to the count the first time the chart is seen, then from
   wherever they stood to each new count. Each dot drags its bar behind it; rows start a beat apart. */
const DUMB_MS = 1100;
const DUMB_STAGGER = 90;
const dumbSeen = new WeakSet();
let dumbWatch = null;

function paintDumbbell(slot) {
  const was = new Map([...slot.querySelectorAll('.el-v2-dumb-row')].map((row) => [row.dataset.party, Number(row.querySelector('.el-v2-dumb-now').getAttribute('cx'))]));
  slot.innerHTML = SLOTS.dumb();
  if (reducedMotion()) return;
  const rows = [...slot.querySelectorAll('.el-v2-dumb-row')].map((row) => {
    const now = row.querySelector('.el-v2-dumb-now');
    const to = Number(now.getAttribute('cx'));
    const from = dumbSeen.has(slot) ? was.get(row.dataset.party) ?? to : Number(row.querySelector('.el-v2-dumb-prior').getAttribute('cx'));
    return { now, bar: row.querySelector('line'), from, to };
  }).filter(({ from, to }) => from !== to);
  if (!rows.length) return;
  const place = (row, x) => {
    row.now.setAttribute('cx', x);
    row.bar.setAttribute('x2', x);
  };
  for (const row of rows) place(row, row.from);
  const run = () => {
    dumbSeen.add(slot);
    const start = performance.now();
    const step = (time) => {
      if (!slot.isConnected) return;
      let moving = false;
      rows.forEach((row, i) => {
        const t = Math.min(1, Math.max(0, (time - start - i * DUMB_STAGGER) / DUMB_MS));
        const eased = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
        place(row, row.from + (row.to - row.from) * eased);
        if (t < 1) moving = true;
      });
      if (moving) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };
  dumbWatch?.disconnect();
  if (dumbSeen.has(slot) || typeof IntersectionObserver !== 'function') return run();
  dumbWatch = new IntersectionObserver((entries) => {
    if (!entries.some((entry) => entry.isIntersecting)) return;
    dumbWatch.disconnect();
    run();
  }, { threshold: 0.5 });
  dumbWatch.observe(slot);
}

/* The count timeline draws itself from left to right the first time it is seen, the moment under the moving edge
   named as it goes, then rests on the latest snapshot. Not while looking back at a snapshot. */
const REPLAY_MS = 5200;
const replaySeen = new WeakSet();
let replayWatch = null;

function paintReplay(slot) {
  slot.innerHTML = SLOTS.replay();
  const svg = slot.querySelector('.el-v2-timeline');
  replayWatch?.disconnect();
  if (!svg) return;
  if (replaySeen.has(slot) || ctx.replayIndex !== null || reducedMotion()) return replaySeen.add(slot);
  const reveal = svg.querySelector('.el-v2-timeline-reveal');
  const line = svg.querySelector('.el-v2-timeline-now');
  const label = svg.querySelector('.el-v2-timeline-when');
  const hits = [...svg.querySelectorAll('.el-v2-timeline-hit')].map((hit) => [Number(hit.getAttribute('x')), hit.dataset.when]);
  const [from, to] = [hits[0]?.[0] ?? 0, Number(line?.getAttribute('x1') ?? reveal.getAttribute('width'))];
  const end = { width: reveal.getAttribute('width'), x: line?.getAttribute('x1'), label: label && [label.getAttribute('x'), label.getAttribute('text-anchor'), label.textContent, label.getAttribute('visibility')] };
  const place = (edge) => {
    reveal.setAttribute('width', edge);
    if (!line) return;
    line.setAttribute('x1', edge);
    line.setAttribute('x2', edge);
    if (!label) return;
    const left = edge > Number(svg.viewBox.baseVal.width) / 2;
    label.setAttribute('x', edge + (left ? -6 : 6));
    label.setAttribute('text-anchor', left ? 'end' : 'start');
    label.textContent = hits.findLast(([at]) => at <= edge)?.[1] ?? hits[0]?.[1] ?? '';
    label.removeAttribute('visibility');
  };
  const finish = () => {
    reveal.setAttribute('width', end.width);
    if (line) for (const key of ['x1', 'x2']) line.setAttribute(key, end.x);
    if (!label) return;
    const [x, anchor, text, hidden] = end.label;
    label.setAttribute('x', x);
    label.setAttribute('text-anchor', anchor);
    label.textContent = text;
    if (hidden) label.setAttribute('visibility', hidden);
  };
  place(from);
  const run = () => {
    replaySeen.add(slot);
    const start = performance.now();
    const step = (time) => {
      if (!svg.isConnected) return;
      const t = Math.min(1, (time - start) / REPLAY_MS);
      place(from + (to - from) * (0.5 - Math.cos(Math.PI * t) / 2));
      if (t < 1) requestAnimationFrame(step);
      else finish();
    };
    requestAnimationFrame(step);
  };
  if (typeof IntersectionObserver !== 'function') return run();
  replayWatch = new IntersectionObserver((entries) => {
    if (!entries.some((entry) => entry.isIntersecting)) return;
    replayWatch.disconnect();
    run();
  }, { threshold: 0.6 });
  replayWatch.observe(svg);
}

function atlasHtml() {
  if (ctx.mapFailed) return `<p class="el-geo-gap">${T('The map could not load. Every seat remains in the other charts and the table.', '地图未能加载。全部选区仍在其他图表和表格中。')}</p>`;
  if (!ctx.map) return `<p class="el-note">${T('Loading the map…', '正在加载地图…')}</p>`;
  const { boxes } = mapParts();
  const shade = shadeName(ctx.state.shade);
  const options = { shade: ctx.state.shade, parties: ctx.parties, lang: ctx.lang };
  return `<div class="el-v2-atlas-state">${atlasSvg(ctx.map, ctx.rows, { ...options, box: boxes.state, label: ctx.byRegion ? T(`Map of Victoria, ${ctx.rows.length} regions shaded by ${shade}`, `维多利亚州地图，${ctx.rows.length} 个大区按「${shade}」着色`) : T(`Map of Victoria, ${ctx.rows.length} districts shaded by ${shade}`, `维多利亚州地图，${ctx.rows.length} 个选区按「${shade}」着色`) })}</div>`
    + `<div class="el-v2-atlas-metro">${atlasSvg(ctx.map, ctx.rows, { ...options, box: boxes.metro, label: T(`Map of Greater Melbourne shaded by ${shade}`, `大墨尔本地图，按「${shade}」着色`) })}</div>`;
}

/* ---------- Where the seats went ----------
   On the Victorian Assembly map this is the 3D map (seatMap3d/scene.js, loaded on demand): the slot holds one
   long-lived scene that is handed each new count, never redrawn as markup. Anywhere else, or when WebGL or the
   module is not available, it is the arrow maps below (arrowsHtml). */
const SEAT_MAP_3D = 'vic-assembly';
const REGION_ZH = { 'eastern-victoria': '维州东部', 'north-eastern-metropolitan': '东北都会', 'northern-metropolitan': '北部都会', 'northern-victoria': '维州北部', 'south-eastern-metropolitan': '东南都会', 'southern-metropolitan': '南部都会', 'western-metropolitan': '西部都会', 'western-victoria': '维州西部' };
let seatMap = null;       // { element, api } once the scene is up, { element } while it loads
let seatMapFailed = false;
let pick = () => {};      // the page's onSelect, from bindVisual

const wantsSeatMap = () => !seatMapFailed && ctx.map?.id === SEAT_MAP_3D;

function seatMapData() {
  const rows = new Map(ctx.rows.map((row) => [row.seatId, row]));
  const areas = new Map(geographyAreas(ctx.event.id, ctx.office.id).map((area) => [area.id, area.label.en]));
  const zh = ctx.lang === 'zh';
  return {
    lang: ctx.lang,
    parties: ctx.parties,
    overlay: ctx.map.overlay,
    areaName: (id) => (zh && REGION_ZH[id]) || (areas.get(id) ?? id ?? '').replace(/ Region$/, '').replace('Metropolitan', 'Metro'),
    seats: ctx.map.features.filter((feature) => rows.has(feature.id)).map((feature) => {
      const row = rows.get(feature.id);
      const winner = row.prior.winner;
      const changed = changedHands(row);
      const before = row.prior.primary[winner], after = row.primary[winner];
      return {
        id: row.seatId, n: typeof row.name === 'string' ? row.name : L(row.name), d: feature.d, b: feature.b, c: feature.c, area: row.areaId,
        party: leads(row) ? row.party : null, prior: winner, changed, fall: changed ? winnerFall(row) : 0,
        dPrior: before == null || after == null ? null : after - before, tcp: row.tcp,
      };
    }),
  };
}

function dropSeatMap() {
  seatMap?.api?.destroy();
  seatMap = null;
}

function paintSeatMap(element) {
  if (!wantsSeatMap()) {
    dropSeatMap();
    element.innerHTML = arrowsHtml();
    return;
  }
  if (seatMap?.element === element) {
    seatMap.api?.update(seatMapData());
    seatMap.api?.select(selected());
    return;
  }
  dropSeatMap();
  const mine = seatMap = { element, api: null };
  element.innerHTML = `<div class="el-v3d"><p class="el-note">${T('Loading the map…', '正在加载地图…')}</p></div>`;
  const fallBack = () => {
    if (seatMap !== mine) return;
    seatMapFailed = true;
    dropSeatMap();
    if (element.isConnected && ctx) element.innerHTML = arrowsHtml();
  };
  import('../lib/electionCharts/seatMap3d/scene.js').then(({ mountSeatMap }) => {
    if (seatMap !== mine || !element.isConnected || !ctx?.map) return;
    mine.api = mountSeatMap(element.firstElementChild, seatMapData(), { onSelect: (id) => pick(id, element) });
    mine.api.select(selected());
  }).catch(fallBack);
}

// The arrow maps: the counts of each change of hands, then the state and Greater Melbourne maps with one
// arrow per seat that changed hands (seatArrowsSvg). The Melbourne seats' arrows are drawn only in its view.
function arrowsHtml() {
  if (ctx.mapFailed) return `<p class="el-geo-gap">${T('The map could not load. Every seat remains in the other charts and the table.', '地图未能加载。全部选区仍在其他图表和表格中。')}</p>`;
  if (!ctx.map) return `<p class="el-note">${T('Loading the map…', '正在加载地图…')}</p>`;
  const { boxes } = mapParts();
  const metro = boxes.metro;
  // Room on the right of the city for the arrows that leave it.
  const view = [metro[0], metro[1], metro[2] * 1.12, metro[3]];
  const width = widths.arrows ?? 900;
  const stacked = window.matchMedia?.('(max-width:560px)').matches;
  const [stateWidth, metroWidth] = stacked ? [width, width] : [(width - 12) * 0.6, (width - 12) * 0.4];
  const { flows, held } = seatFlows(ctx.rows);
  const inMetro = inBox(metro);
  const options = { parties: ctx.parties, lang: ctx.lang };
  const dot = (id) => `<i style="background:${colourOf(id)}"></i>`;
  const legend = `<ul class="el-v2-flows">${flows.map(({ from, to, seats }) => `<li data-flow="${esc(`${from}>${to}`)}"><span class="el-v2-flows-arrow" style="color:${colourOf(to)}" aria-hidden="true">↗</span>${dot(from)}<span>${partyName(from)}</span><span aria-hidden="true">→</span><span class="el-sr">${T('to', '到')}</span>${dot(to)}<span>${partyName(to)}</span><b>${seats.length}</b></li>`).join('')}<li data-flow="held"><span>${T('Held', '守住')}</span><b>${held}</b></li></ul>`;
  const states = ctx.map.features.filter((feature) => !inMetro(feature));
  const changedIn = (features) => {
    const ids = new Set(features.map((feature) => feature.id));
    return ctx.rows.filter((row) => ids.has(row.feature ?? row.seatId) && changedHands(row)).length;
  };
  const scale = [10, 20, 30].map((points) => {
    const length = Math.max(8, points * 1.5);
    return `<span><svg class="el-v2-arrow-key" width="${length + 8}" height="12" viewBox="0 0 ${length + 8} 12" aria-hidden="true"><path d="M1,6H${length - 3}" stroke="currentColor" stroke-width="2.4"/><path d="M${length + 2},6l-6,-3.5v7z" fill="currentColor"/></svg>${points}</span>`;
  }).join('');
  return `${legend}
    <div class="el-v2-maps el-v2-arrow-maps">
      <div>${cap(T('Victoria', '维多利亚州'), T(`${changedIn(states)} arrows · dashed box = Greater Melbourne`, `${changedIn(states)} 支箭头 · 虚线框 = 大墨尔本`))}${seatArrowsSvg(ctx.map, ctx.rows, { ...options, box: boxes.state, width: stateWidth, arrowsFor: (feature) => !inMetro(feature), frame: metro, label: T('Map of Victoria: one arrow per seat that changed hands outside Greater Melbourne', '维多利亚州地图：大墨尔本以外每个换手选区一支箭头') })}</div>
      <div>${cap(T('Greater Melbourne', '大墨尔本'), T(`${changedIn(ctx.map.features) - changedIn(states)} arrows`, `${changedIn(ctx.map.features) - changedIn(states)} 支箭头`))}${seatArrowsSvg(ctx.map, ctx.rows, { ...options, box: view, width: metroWidth, arrowsFor: inMetro, label: T('Map of Greater Melbourne: one arrow per seat that changed hands', '大墨尔本地图：每个换手选区一支箭头') })}</div>
    </div>
    <p class="el-v2-arrow-scale">${T('Arrow length = fall in the 2022 winner’s first-preference share, in points; colour = current leader; grey = held', '箭头长度 = 2022 当选党首选票下降的百分点；颜色 = 当前领先方；灰 = 守住')}<span class="el-v2-arrow-keys">${scale}</span></p>`;
}

function equalHtml() {
  if (!ctx.map) return ctx.mapFailed ? '' : `<p class="el-note">${T('Loading the map…', '正在加载地图…')}</p>`;
  return equalSeatsSvg(mapParts().layout, ctx.rows, { shade: ctx.state.shade, parties: ctx.parties, lang: ctx.lang, r: EQUAL_SIZE.r });
}

const rowFor = (seatId) => ctx.rows.find((row) => row.seatId === seatId) ?? null;

function defaultRow() {
  const close = ctx.rows.filter((row) => leads(row) && row.leadPct !== null).sort((a, b) => a.leadPct - b.leadPct)[0];
  return close ?? ctx.rows[0] ?? null;
}

// The region's status bar: the RSI AI projection as one band per group (in its colour) and the open seats,
// or else the first-preference leader.
function regionStatusHtml(row) {
  const projected = row.projectedSeats ?? [];
  if (!projected.length) {
    return `<p class="el-status-bar">${leads(row) ? `${T('First-preference leader', '第一优先票领先')} · ${partyName(row.party)}` : T('No lead yet', '尚无领先')}</p>`;
  }
  const open = row.positions - projected.reduce((total, item) => total + item.count, 0);
  const bands = projected.map(({ party, count }) => {
    const fill = colourOf(party);
    return `<span style="flex-grow:${count};--el-cell-fill:${fill};--el-cell-ink:${readableInk(fill)}">${esc(partyName(party))} ${count}</span>`;
  }).join('') + (open ? `<span class="is-open" style="flex-grow:${open}">${T(`${open} open`, `待定 ${open}`)}</span>` : '');
  const words = projected.map(({ party, count }) => `${partyName(party)} ${count}`).join(' · ');
  return `<p class="el-status-bar">Projected by RSI AI</p><p class="el-v2-region-seats" role="img" aria-label="${esc(`Projected by RSI AI · ${words}${open ? ` · ${T(`${open} open`, `待定 ${open}`)}` : ''}`)}">${bands}</p>`;
}

function regionCardHtml(row) {
  const { reported, total } = row.progress;
  const sub = [T(`${row.positions} seats`, `${row.positions} 席`), ...(total ? [T(`${reported}/${total} places reported`, `已报 ${reported}/${total} 投票站`)] : [])].join(' · ');
  return `<h2>${esc(L(row.name))}</h2>${regionStatusHtml(row)}<p class="el-v2-card-sub">${sub}</p>${primaryBars(row)}${ctx.facts(row.seatId)}`;
}

function primaryBars(row) {
  const ids = ctx.parties.map((party) => party.id)
    .filter((id) => (row.primary[id] ?? 0) > 0 || (row.prior.primary[id] ?? 0) > 0)
    .sort((a, b) => (row.primary[b] ?? 0) - (row.primary[a] ?? 0));
  const width = (pct) => num(Math.min(100, (pct ?? 0) * 1.6));
  return ids.length
    ? `${cap(T('First preferences', '首选票'), T('grey 2022 · colour 2026', '灰 = 2022 · 彩 = 2026'))}<div class="el-v2-pv">${ids.map((id) => {
      const now = row.primary[id] ?? 0;
      const before = row.prior.primary[id] ?? 0;
      return `<span>${partyName(id)}</span><span class="el-v2-pv-bars"><i style="inline-size:${width(before)}%"></i><i style="inline-size:${width(now)}%;background:${colourOf(id)}"></i><span class="el-sr">2022 ${before.toFixed(1)}%, 2026 ${now.toFixed(1)}%</span></span><em>${signed(now - before)}</em>`;
    }).join('')}</div>`
    : '';
}

function cardHtml(row) {
  if (!row) return '';
  if (row.byRegion) return regionCardHtml(row);
  const seat = ctx.seats.find((item) => item.seatId === row.seatId);
  const { reported, total } = row.progress;
  const sub = [
    ...(seat?.group ? [esc(seat.group)] : []),
    ...(total ? [T(`${reported}/${total} places reported`, `已报 ${reported}/${total} 投票站`)] : []),
    `2022 ${row.prior.winner ? partyName(row.prior.winner) : '—'} → ${leads(row) ? partyName(row.party) : T('No lead', '未领先')}`,
  ].join(' · ');
  const tcp = row.tcp
    ? `<div class="el-v2-tcp">${row.tcp.map((item) => {
      const colour = colourOf(item.party);
      return `<span style="flex-grow:${num(item.pct)};background:${colour};color:${textOn(colour)}">${item.pct.toFixed(1)}%</span>`;
    }).join('')}</div><p class="el-v2-tcp-names">${row.tcp.map((item) => `<span>${esc(item.name)}</span>`).join('')}</p>`
    : '';
  const primary = primaryBars(row);
  // A status bar under the name, filled with the leading (or projected) party's colour and carrying its logo.
  const fill = row.projected || leads(row) ? colourOf(row.party) : null;
  const statusBar = `<p class="el-status-bar${fill ? ' is-projected' : ''}"${fill ? ` style="--el-cell-fill:${fill};--el-cell-ink:${readableInk(fill)}"` : ''}>${fill ? renderPartyBadge(ctx.event.family, row.party, 'sm') : ''}${row.projected
    ? `Projected by RSI AI · ${esc(row.projected.name)}`
    : leads(row) ? `${row.status === 'called' || row.status === 'final' ? T('Declared', '已宣布') : T('Ahead', '领先')} · ${partyName(row.party)}` : T('No lead yet', '尚无领先')}</p>`;
  return `<h2>${esc(L(row.name))}</h2>${statusBar}<p class="el-v2-card-sub">${sub}</p>${tcp}${primary}${ctx.facts(row.seatId)}`;
}

function replayHtml() {
  const entries = ctx.timeline?.entries ?? [];
  // The Council has no replay bar: until its count history exists the regions fill in by update time (say so).
  if (entries.length < 2 && ctx.byRegion) {
    return `<p class="el-note el-v2-order-note">${T('The Council’s count history is not available yet, so on arrival the regions fill in by the time of their latest update, not as the count happened.', '立法院暂无计票过程记录，进入页面时各大区按最近一次更新的先后填色，不代表实际计票过程。')}</p>`;
  }
  if (entries.length < 2) return ctx.replayBar;
  const found = entries.findIndex((entry) => entry.snapshotId === ctx.snapshot.snapshotId);
  // A snapshot the timeline lacks sits at the last entry recorded before it.
  const shownAt = Date.parse(ctx.snapshot.publishedAt);
  const index = found >= 0 ? found : entries.reduce((at, entry, i) => (Date.parse(entry.publishedAt) <= shownAt ? i : at), 0);
  const time = timelineMoment(Date.parse(entries[index].publishedAt), ctx.lang);
  return `<section class="el-panel el-v2-replay" aria-label="${T('Replay the count', '回放开票')}"${ctx.byRegion ? '' : ' aria-describedby="el-v2-timeline-note"'}>
    ${cap(ctx.byRegion ? T('Region leaders through the count', '开票过程中各大区的第一优先票领先方') : T('Seats ahead through the count', '开票过程中的领先席位'), T(`${entries.length} snapshots · Melbourne time · click to look back`, `${entries.length} 个快照 · 墨尔本时间 · 点图回看`))}
    ${timelineSvg(ctx.timeline, { parties: ctx.parties, lang: ctx.lang, majority: ctx.byRegion ? null : ctx.office.majority, total: ctx.rows.length, index, width: widths.replay })}
    ${ctx.byRegion ? '' : `<p class="el-v2-credit" id="el-v2-timeline-note">${T('Leads change as batches arrive. Grey marks seats without a recorded leader. Long gaps between batches are compressed.', '领先席位会随批次变动。灰色代表没有可用领先方的席位。批次之间的长间隔已压缩。')}</p>`}
    <div class="el-v2-play">
      <input type="range" class="el-v2-range" min="0" max="${entries.length - 1}" value="${index}" aria-label="${T('Snapshot', '快照')}" aria-valuetext="${time}">
      <output>${time}</output>
      ${ctx.replayIndex !== null ? `<button type="button" class="el-btn el-btn-o el-btn-sm" data-replay="exit">${T('Back to latest', '回到最新')}</button>` : ''}
    </div>
  </section>`;
}

const SLOTS = {
  status: () => ctx.status,
  hemi: () => hemicycleSvg(seatRows(), { parties: ctx.parties, majority: ctx.office.majority, lang: ctx.lang, width: widths.hemi, eventId: ctx.event.id, officeId: ctx.office.id, emptyNote: ctx.byRegion ? T('Seats not allocated yet', '席位尚未分配') : null }),
  chips: chipsHtml,
  arrows: () => (wantsSeatMap() ? `<p class="el-note">${T('Loading the map…', '正在加载地图…')}</p>` : arrowsHtml()),
  shades: shadesHtml,
  atlas: atlasHtml,
  card: () => cardHtml(rowFor(preview ?? selected()) ?? defaultRow()),
  equal: equalHtml,
  scatter: () => scatterSvg(ctx.rows, { parties: ctx.parties, lang: ctx.lang, width: widths.scatter }),
  dumb: () => dumbbellSvg(ctx.snapshot.comparison.offices[ctx.office.id].parties, { parties: ctx.parties, lang: ctx.lang, width: widths.dumb }),
  primary: () => ctx.primaryTable,
  strip: () => seatStripSvg(ctx.rows, { parties: ctx.parties, lang: ctx.lang, width: widths.strip }),
  replay: replayHtml,
};
const slot = (name, tag = 'div', attrs = '') => `<${tag} data-v2-slot="${name}"${attrs}>${SLOTS[name]()}</${tag}>`;

function searchHtml() {
  const geography = geographyFor(ctx.event.id, ctx.office.id);
  const areas = [...new Map(ctx.seats.filter((seat) => seat.area).map((seat) => [seat.area, seat.group])).entries()];
  return `<div class="el-v2-tools">
      <form class="el-search" id="el-search-form" role="search">
        <label for="el-search" class="el-sr">${T('Find a seat', '查找席位')}</label>
        <input id="el-search" type="search" list="el-search-list" autocomplete="off" enterkeyhint="search" placeholder="${T('Search seats…', '搜索席位…')}">
        <datalist id="el-search-list">${ctx.seats.map((seat) => `<option value="${esc(L(seat.label))}"></option>`).join('')}</datalist>
        <p class="el-note" id="el-search-note" role="status"></p>
      </form>
      ${areas.length ? `<label class="el-v2-area"><span>${geography ? L(geography.areaLabel) : T('Region', '大区')}</span><select id="el-area"><option value="">${T('All', '全部')}</option>${areas.map(([id, name]) => `<option value="${esc(id)}"${id === ctx.state.geographyArea ? ' selected' : ''}>${esc(name)}</option>`).join('')}</select></label>` : ''}
    </div>`;
}

// The Council: the chamber (coloured only by RSI AI projections) beside the statewide first preferences, the
// map and region card, the region table and the count history.
function regionHtml(geography) {
  return `<div class="el-v2 is-region" id="el-v2">
    <div class="el-v2-head">
      <section class="el-panel el-v2-hemi-panel">
        ${slot('status')}
        ${cap(T(`${ctx.office.seats} seats · ${ctx.rows.length} regions of ${ctx.rows[0]?.positions ?? 5}`, `${ctx.office.seats} 席 · ${ctx.rows.length} 个大区各 ${ctx.rows[0]?.positions ?? 5} 席`), T('grey = not allocated by VEC yet · ○ Projected by RSI AI', '灰 = VEC 尚未按席位分配 · ○ Projected by RSI AI'))}
        ${slot('hemi')}
        ${slot('chips')}
      </section>
      <section class="el-panel el-v2-votes">
        ${cap(T('First-preference vote', '首选票得票率'), T('○ 2022  ● 2026 counted · change in points', '○ 2022  ● 2026 已计 · 变化（百分点）'))}
        ${slot('dumb')}
        ${slot('primary')}
      </section>
    </div>
    ${slot('shades', 'div', ' class="el-v2-shades"')}
    <div class="el-v2-atlas-row">
      <section class="el-panel el-v2-maps-panel">
        ${cap(T('Victoria', '维多利亚州'), T('Greater Melbourne', '大墨尔本'))}
        ${searchHtml()}
        ${slot('atlas', 'div', ' class="el-v2-maps"')}
        ${geography ? `<p class="el-v2-credit">${L(geography.credit)}</p>` : ''}
      </section>
      ${slot('card', 'section', ` class="el-panel el-v2-card" id="el-v2-card" aria-label="${T('Region details', '大区详情')}"`)}
      <aside class="el-panel el-drawer" id="el-drawer" aria-label="${T('Race details', '比赛详情')}" hidden></aside>
    </div>
    <section class="el-panel el-v2-regions">
      ${cap(T('Every region', '全部大区'))}
      <div id="el-races-table"></div>
    </section>
    ${slot('replay', 'div', ' class="el-v2-replay-row"')}
  </div>`;
}

export function renderVisual(next) {
  ctx = next;
  preview = null;
  const geography = geographyFor(ctx.event.id, ctx.office.id);
  if (ctx.byRegion) return regionHtml(geography);
  const html = `<div class="el-v2" id="el-v2">
    <div class="el-v2-head">
      <section class="el-panel el-v2-hemi-panel">
        ${slot('status')}
        ${cap(T(`${ctx.rows.length} seats · ahead on current count`, `${ctx.rows.length} 席 · 按当前计票领先`), T('paler = closer · ● declared · ○ Projected by RSI AI', '颜色越浅越胶着 · ● 已宣布 · ○ Projected by RSI AI'))}
        ${slot('hemi')}
        ${slot('chips')}
      </section>
      <section class="el-panel el-v2-votes">
        ${cap(T('First-preference vote', '首选票得票率'), T('○ 2022  ● 2026 counted · change in points', '○ 2022  ● 2026 已计 · 变化（百分点）'))}
        ${slot('dumb')}
        ${slot('primary')}
      </section>
    </div>
    <section class="el-panel el-v2-arrows-row">
      ${cap(T('Where the seats went', '席位去向'), T('seats that changed hands since 2022', '2022 年以来换手的选区'))}
      ${slot('arrows')}
    </section>
    ${slot('shades', 'div', ' class="el-v2-shades"')}
    <div class="el-v2-atlas-row">
      <section class="el-panel el-v2-maps-panel">
        ${cap(T('Victoria', '维多利亚州'), T('Greater Melbourne', '大墨尔本'))}
        ${searchHtml()}
        ${slot('atlas', 'div', ' class="el-v2-maps"')}
        ${geography ? `<p class="el-v2-credit">${L(geography.credit)}</p>` : ''}
      </section>
      ${slot('card', 'section', ` class="el-panel el-v2-card" id="el-v2-card" aria-label="${T('Seat details', '选区详情')}"`)}
      <aside class="el-panel el-drawer" id="el-drawer" aria-label="${T('Race details', '比赛详情')}" hidden></aside>
    </div>
    <div class="el-v2-compare">
      <section class="el-panel">${cap(T('Every seat the same size', '每席等大'))}${slot('equal')}</section>
      <section class="el-panel">${cap(T('Labor’s loss against One Nation’s vote', '工党失票与一国党得票'), T('dot = seat, coloured by leader', '点 = 选区，按领先方着色'))}${slot('scatter')}</section>
    </div>
    <section class="el-panel el-v2-strip-row">
      ${cap(T('Every seat by two-candidate lead', '全部席位 · 按两党对比领先幅度排序'), T('bar = leader’s share · square = 2022 holder', '柱 = 领先者得票率 · 方块 = 2022 当选方'))}
      ${slot('strip')}
      <details class="el-v2-table"><summary>${T('View as table', '以表格查看')}</summary><div id="el-races-table"></div></details>
    </section>
    ${slot('replay', 'div', ' class="el-v2-replay-row"')}
  </div>`;
  return html;
}

const root = () => document.getElementById('el-v2');

function rememberFocus(host) {
  const el = document.activeElement;
  const scope = el && host.contains(el) ? el.closest('[data-v2-slot]') : null;
  if (!scope) return null;
  const attribute = ['data-seat', 'data-shade', 'data-replay'].find((item) => el.hasAttribute(item));
  if (!attribute && !el.classList.contains('el-v2-range')) return null;
  // Two charts can share a slot (the state and Melbourne maps), so the chart is kept by its place in the slot.
  const svg = el.closest('svg');
  return {
    name: scope.dataset.v2Slot,
    chart: svg ? [...scope.querySelectorAll('svg')].indexOf(svg) : -1,
    selector: attribute ? `[${attribute}="${CSS.escape(el.getAttribute(attribute))}"]` : '.el-v2-range',
  };
}

function recallFocus(host, focus) {
  const scope = host.querySelector(`[data-v2-slot="${focus.name}"]`);
  return (focus.chart < 0 ? scope : scope?.querySelectorAll('svg')[focus.chart])?.querySelector(focus.selector) ?? null;
}

function rove(mark) {
  for (const other of mark.closest('svg')?.querySelectorAll('[tabindex]') ?? []) other.tabIndex = other === mark ? 0 : -1;
}

function applyDim(host) {
  const area = ctx.state.geographyArea;
  const inArea = new Set(ctx.rows.filter((row) => row.areaId === area).map((row) => row.seatId));
  for (const mark of host.querySelectorAll('svg [data-seat]')) mark.classList.toggle('is-dim', inArea.size > 0 && !inArea.has(mark.dataset.seat));
}

function paintLink(host) {
  const id = preview ?? selected();
  for (const mark of host.querySelectorAll('.is-linked')) mark.classList.remove('is-linked');
  if (id) for (const mark of host.querySelectorAll(`[data-seat="${CSS.escape(id)}"]`)) mark.classList.add('is-linked');
  // aria-current, not aria-pressed: the marks are graphics-symbol, which allows only global ARIA states.
  const chosen = selected();
  for (const mark of host.querySelectorAll('svg .el-v2-mark[aria-current]')) mark.removeAttribute('aria-current');
  if (chosen) for (const mark of host.querySelectorAll(`svg .el-v2-mark[data-seat="${CSS.escape(chosen)}"]`)) mark.setAttribute('aria-current', 'true');
  const card = host.querySelector('[data-v2-slot="card"]');
  if (card) card.innerHTML = SLOTS.card();
  seatMap?.api?.select(chosen);
}

// The replay chart sits inside its panel's padding, so the panel's content box is measured.
const measured = (host, name) => {
  const element = host.querySelector(`[data-v2-slot="${name}"]`);
  return name === 'replay' ? element?.querySelector('.el-v2-replay') : element;
};

function paint(host, names = null, animateSeats = false) {
  const focus = rememberFocus(host);
  for (const element of host.querySelectorAll('[data-v2-slot]')) {
    const name = element.dataset.v2Slot;
    if (names && !names.includes(name)) continue;
    if (name === 'hemi') paintHemi(element, animateSeats);
    else if (name === 'chips') paintChips(element, animateSeats);
    else if (name === 'arrows') paintSeatMap(element);
    else if (name === 'dumb') paintDumbbell(element);
    else if (name === 'replay') paintReplay(element);
    else element.innerHTML = SLOTS[name]();
  }
  const replay = measured(host, 'replay');
  if (replay && (!names || names.includes('replay'))) observer?.observe(replay);
  applyDim(host);
  paintLink(host);
  refreshTip();
  if (intro?.host === host) {
    // Any redraw (a new count, a resize) draws the latest count: remember it again; the next frame paints over it.
    intro.finals = recordFinals(host, names, intro.finals);
    intro.frame = -1;
  }
  const target = focus && recallFocus(host, focus);
  if (target) {
    if (target.closest('svg')) rove(target);
    // Putting focus back after a repaint is not a move, so nothing is read out.
    quiet = true;
    target.focus({ preventScroll: true });
    quiet = false;
  }
}

// WebKit reports "ResizeObserver loop completed with undelivered notifications" when a redraw resizes an
// observed slot; the notification is simply delivered next frame. Only that message is silenced.
function quietLoop(event) {
  if (/^ResizeObserver loop/.test(event.message ?? '')) {
    event.preventDefault();
    event.stopImmediatePropagation();
  }
}

// Redraws a chart when its slot first gets a width, or later changes by RESIZE_STEP px or more.
function watchWidths(host) {
  window.addEventListener('error', quietLoop, true);
  observer?.disconnect();
  observer = null;
  if (typeof ResizeObserver !== 'function') return;
  observer = new ResizeObserver((entries) => {
    const changed = [];
    for (const entry of entries) {
      const name = entry.target.closest('[data-v2-slot]')?.dataset.v2Slot;
      const width = Math.round(entry.contentRect.width);
      if (!name || !width || (widths[name] !== undefined && Math.abs(width - widths[name]) < RESIZE_STEP)) continue;
      widths[name] = width;
      changed.push(name);
    }
    // Painting inside the callback resizes observed slots again, which WebKit reports as a "ResizeObserver loop" error.
    if (changed.length) requestAnimationFrame(() => ctx && root() === host && paint(host, changed));
  });
  for (const name of MEASURED) {
    const element = measured(host, name);
    if (element) observer.observe(element);
  }
}

/** Repaints every chart from a new snapshot, shading, map or replay position; keeps focus and open tables. */
export function refreshVisual(next) {
  const animateSeats = ctx?.replayIndex === null && next.replayIndex === null
    && ctx.event.id === next.event.id && ctx.office.id === next.office.id
    && ctx.snapshot?.snapshotId !== next.snapshot?.snapshotId;
  ctx = next;
  const host = root();
  if (!host) return;
  paint(host, null, animateSeats);
  maybeIntro(host);
}

/* ---------- Council map fill-in ----------
   On arrival the regions fill by recorded leader, or by latest update when there is no history.
   The chamber always shows the current snapshot's projections. */
const INTRO_MS = 7000;
const introDone = new Set();
let intro = null;

const REGION_MARKS = '[data-v2-slot="atlas"] [data-seat]';
const REGION_TEXT = '.el-v2-play output';

// What the latest count shows, so ending the fill-in puts it back in place. Nothing is redrawn, so a click or
// key press that ends it still lands on the element it was aimed at.
// Only the slots just drawn (`names`, or all) hold the latest count; elsewhere the fill-in may be showing.
function recordFinals(host, names = null, previous = null) {
  const drawn = (node) => !names || names.includes(node.closest('[data-v2-slot]')?.dataset.v2Slot);
  const keep = (entries) => (previous ? entries.filter(([node]) => node.isConnected && !drawn(node)) : []);
  const range = host.querySelector('.el-v2-range');
  return {
    fills: [...keep(previous?.fills ?? []), ...[...host.querySelectorAll(REGION_MARKS)].filter(drawn).map((mark) => [mark, mark.getAttribute('fill')])],
    texts: [...keep(previous?.texts ?? []), ...[...host.querySelectorAll(REGION_TEXT)].filter(drawn).map((node) => [node, node.textContent])],
    range: range && drawn(range) ? [range, range.value] : previous?.range?.[0].isConnected ? previous.range : null,
  };
}

function stopIntro() {
  if (!intro) return;
  cancelAnimationFrame(intro.raf);
  intro.host.classList.remove('is-intro');
  intro = null;
}

function endIntro() {
  if (!intro) return;
  const { finals } = intro;
  stopIntro();
  for (const [node, fill] of finals.fills) if (fill !== null) node.setAttribute('fill', fill);
  for (const [node, text] of finals.texts) node.textContent = text;
  if (finals.range) finals.range[0].value = finals.range[1];
}

function maybeIntro(host) {
  // ctx.intro: the recorded count (timeline.json), or for the Council without one, the regions in update order.
  const entries = ctx.intro ?? [];
  const key = `${ctx.event.id}/${ctx.office.id}`;
  if (intro || introDone.has(key) || entries.length < 2 || !ctx.map || ctx.replayIndex !== null) return;
  introDone.add(key);
  if (reducedMotion()) return;
  const ids = ctx.rows.map((row) => row.seatId);
  intro = { host, frame: -1, start: performance.now(), raf: 0, finals: recordFinals(host) };
  host.classList.add('is-intro');
  const step = (now) => {
    if (!intro || root() !== host) return;
    if (reducedMotion()) return endIntro();
    const elapsed = now - intro.start;
    const raw = Math.max(0, Math.min(1, elapsed / INTRO_MS));
    const eased = raw < 0.5 ? 2 * raw * raw : 1 - ((-2 * raw + 2) ** 2) / 2;
    const frame = Math.round(eased * (entries.length - 1));
    if (frame !== intro.frame) {
      intro.frame = frame;
      paintIntroFrame(host, entries[frame], ids, frame, entries.length);
    }
    if (elapsed < INTRO_MS) intro.raf = requestAnimationFrame(step);
    else endIntro();
  };
  intro.raf = requestAnimationFrame(step);
}

// One recorded moment: each region in its leader's colour, with the replay time.
function paintIntroFrame(host, entry, ids, index, total) {
  const fills = new Map(ids.map((id, i) => [id, ctx.parties[entry.lead[i]]?.color ?? NEUTRAL]));
  for (const mark of host.querySelectorAll(REGION_MARKS)) {
    const fill = fills.get(mark.dataset.seat);
    if (fill && mark.getAttribute('fill') !== fill) mark.setAttribute('fill', fill);
  }
  const range = host.querySelector('.el-v2-range');
  if (range) range.value = String(Math.round((index / (total - 1)) * Number(range.max)));
  const output = host.querySelector('.el-v2-play output');
  if (output) output.textContent = timelineMoment(Date.parse(entry.publishedAt), ctx.lang);
}

/** Highlights one seat in every chart and shows it on the card; null goes back to the selected seat. */
export function focusVisualSeat(seatId) {
  preview = seatId ?? null;
  const host = root();
  if (host && ctx) paintLink(host);
}

function centre(mark) {
  const box = mark.getBBox();
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

function neighbour(mark, key) {
  const svg = mark.closest('svg');
  const marks = [...svg.querySelectorAll('.el-v2-mark[tabindex]')];
  if (ORDERED.has(svg.classList[0])) {
    const step = key === 'ArrowRight' || key === 'ArrowDown' ? 1 : -1;
    return marks[(marks.indexOf(mark) + step + marks.length) % marks.length];
  }
  const [ux, uy] = STEPS[key];
  const from = centre(mark);
  let best = null;
  let score = Infinity;
  for (const other of marks) {
    if (other === mark) continue;
    const at = centre(other);
    const along = (at.x - from.x) * ux + (at.y - from.y) * uy;
    if (along <= 0) continue;
    const value = along + 2 * Math.abs((at.x - from.x) * uy - (at.y - from.y) * ux);
    if (value < score) [best, score] = [other, value];
  }
  return best;
}

// Each chart is one image to assistive technology, so the seat the keyboard lands on is read out here.
function announce(mark) {
  const text = mark.getAttribute('aria-label');
  clearTimeout(announceTimer);
  announceTimer = setTimeout(() => {
    const live = document.getElementById('el-live');
    if (live && text) live.textContent = text;
  }, ANNOUNCE_MS);
}

/* ---------- The seat tip ----------
   With a mouse, the equal-size map, the scatter and the seat strip name the seat under the pointer in a small card
   beside it (name, the leader's two-candidate share, the 2022 holder and its first-preference change). A click pins
   the card where it is and offers a way to the full seat card. Touch keeps the page's own seat card. */
const TIP_SLOTS = '[data-v2-slot="equal"], [data-v2-slot="scatter"], [data-v2-slot="strip"]';
let tip = null; // { element, seat, pinned }

function tipHtml(row, pinned) {
  const share = row.tcp?.find((item) => item.party === row.party)?.pct ?? (leads(row) ? row.primary[row.party] : null);
  const fill = leads(row) ? colourOf(row.party) : NEUTRAL;
  const status = row.projected ? `Projected by RSI AI · ${partyName(row.party)}`
    : leads(row) ? `${row.status === 'called' || row.status === 'final' ? T('Declared', '已宣布') : T('Ahead', '领先')} · ${partyName(row.party)}` : T('No lead yet', '尚无领先');
  const winner = row.prior.winner;
  const before = winner ? row.prior.primary[winner] : null;
  const after = winner ? row.primary[winner] : null;
  const change = before == null || after == null ? '' : ` · ${T(`${partyName(winner)} first preferences`, `${partyName(winner)}首选票`)} ${signed(after - before)}`;
  return `<b class="el-v2-tip-name">${esc(L(row.name))}</b>`
    + `<span class="el-v2-tip-lead"><em style="color:${fill}">${share == null ? '—' : `${share.toFixed(1)}%`}</em><span>${esc(status)}</span></span>`
    + `<span class="el-v2-tip-sub">2022 ${winner ? partyName(winner) : '—'} → ${leads(row) ? partyName(row.party) : T('No lead', '未领先')}${change}</span>`
    + (pinned ? `<button type="button" class="el-v2-tip-go" data-tip-go>${T('Full seat card ↑', '完整选区卡 ↑')}</button>` : '');
}

function placeTip(x, y) {
  const { element } = tip;
  const { width, height } = element.getBoundingClientRect();
  const left = x + 16 + width > window.innerWidth - 8 ? x - 16 - width : x + 16;
  const top = Math.min(Math.max(8, y - height / 2), window.innerHeight - height - 8);
  element.style.translate = `${Math.round(left)}px ${Math.round(top)}px`;
}

function showTip(host, seat, x, y, pinned = false) {
  const row = rowFor(seat);
  if (!row) return hideTip();
  if (!tip?.element.isConnected) {
    const element = document.createElement('div');
    element.className = 'el-v2-tip';
    host.append(element);
    tip = { element };
  }
  Object.assign(tip, { seat, pinned });
  tip.element.classList.toggle('is-pinned', pinned);
  tip.element.innerHTML = tipHtml(row, pinned);
  tip.element.hidden = false;
  placeTip(x, y);
}

function hideTip() {
  if (!tip) return;
  tip.element.hidden = true;
  tip.seat = null;
  tip.pinned = false;
}

// A redraw (a new count) refreshes the pinned card's numbers where it stands.
function refreshTip() {
  if (!tip?.pinned || tip.element.hidden) return;
  const row = rowFor(tip.seat);
  if (row) tip.element.innerHTML = tipHtml(row, true);
  else hideTip();
}

export function bindVisual(host, { onSelect, onShade, onReplay, selected: current = () => null }) {
  selected = current;
  pick = onSelect;
  const markOf = (target) => {
    const mark = target?.closest?.('[data-seat]');
    return mark && mark.closest('svg') && host.contains(mark) ? mark : null;
  };
  const show = (id) => {
    if (preview === id) return;
    focusVisualSeat(id);
  };
  const handlers = {
    pointerover: (event) => {
      const mark = markOf(event.target);
      if (mark) show(mark.dataset.seat);
      if (mark && event.pointerType === 'mouse' && !tip?.pinned && mark.closest(TIP_SLOTS)) showTip(host, mark.dataset.seat, event.clientX, event.clientY);
    },
    pointermove: (event) => {
      if (tip && !tip.pinned && !tip.element.hidden && event.pointerType === 'mouse') placeTip(event.clientX, event.clientY);
    },
    pointerout: (event) => {
      const mark = markOf(event.target);
      if (mark && markOf(event.relatedTarget)?.dataset.seat !== mark.dataset.seat) {
        show(null);
        if (!tip?.pinned) hideTip();
      }
    },
    focusin: (event) => {
      const mark = markOf(event.target);
      if (!mark) return;
      show(mark.dataset.seat);
      if (!quiet) announce(mark);
    },
    focusout: (event) => {
      if (markOf(event.target) && !markOf(event.relatedTarget)) show(null);
    },
    click: (event) => {
      const moment = event.target.closest?.('[data-replay-at]');
      if (moment) {
        onReplay(Number(moment.dataset.replayAt));
        return;
      }
      if (event.target.closest?.('[data-tip-go]')) {
        // The seat's details: the drawer where the layout shows it, or else the seat card.
        const target = [document.getElementById('el-drawer'), document.getElementById('el-v2-card')].find((element) => element?.getClientRects().length);
        target?.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'center' });
        hideTip();
        return;
      }
      const mark = markOf(event.target);
      if (mark) {
        event.stopPropagation();
        // A mouse click on the lower charts pins the seat tip; the page's own selection follows as before.
        if (event.pointerType === 'mouse' && mark.closest(TIP_SLOTS)) showTip(host, mark.dataset.seat, event.clientX, event.clientY, true);
        onSelect(mark.dataset.seat, mark);
        return;
      }
      if (tip?.pinned && !event.target.closest?.('.el-v2-tip')) hideTip();
      const shade = event.target.closest?.('[data-shade]');
      if (shade && shade.getAttribute('aria-pressed') !== 'true') onShade(shade.dataset.shade);
    },
    change: (event) => {
      if (event.target.classList?.contains('el-v2-range')) onReplay(Number(event.target.value));
    },
    keydown: (event) => {
      const mark = markOf(event.target);
      if (!mark || mark !== event.target) return;
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        event.stopPropagation();
        onSelect(mark.dataset.seat, mark);
      } else if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onSelect(null, mark);
        mark.focus({ preventScroll: true });
      } else if (STEPS[event.key]) {
        event.preventDefault();
        const next = neighbour(mark, event.key);
        if (!next) return;
        rove(next);
        next.focus();
      }
    },
  };
  for (const [type, handler] of Object.entries(handlers)) host.addEventListener(type, handler);
  // The tip stands beside the pointer, so it goes when the page scrolls under it, or on Escape.
  const dropTip = (event) => { if (event.type !== 'keydown' || event.key === 'Escape') hideTip(); };
  window.addEventListener('scroll', dropTip, { passive: true });
  window.addEventListener('keydown', dropTip);
  // Any touch, click or key ends the fill-in at once and shows the latest count.
  for (const type of ['pointerdown', 'keydown']) host.addEventListener(type, endIntro, true);
  const arrows = host.querySelector('[data-v2-slot="arrows"]');
  if (arrows && ctx.map) paintSeatMap(arrows);
  applyDim(host);
  watchWidths(host);
  maybeIntro(host);
  return () => {
    dropSeatMap();
    window.removeEventListener('scroll', dropTip);
    window.removeEventListener('keydown', dropTip);
    tip?.element.remove();
    tip = null;
    for (const type of ['pointerdown', 'keydown']) host.removeEventListener(type, endIntro, true);
    stopIntro();
    clearTimeout(announceTimer);
    observer?.disconnect();
    observer = null;
    window.removeEventListener('error', quietLoop, true);
    for (const [type, handler] of Object.entries(handlers)) host.removeEventListener(type, handler);
  };
}
