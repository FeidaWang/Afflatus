/* The Summary panel beside the 3D map: three chart cards in plain SVG. Every chart redraws from one state object:
   { landed: Set of seat ids whose column has risen, keep(seat): passes the current filter, party, region, sel, hot }.
   env = { S: the scene's seats (kept up to date in place), T, pn, pc, areaName, parties }. */
const svg = (w, h, body) => `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`;
const chip = (c, label, dashed) => `<span class="chip"><i style="${dashed ? `border:1.5px dashed ${c}` : `background:${c}`}"></i>${label}</span>`;
const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
// The rendered width of a label in the plot's 11 px label font, so the longest region name is never clipped.
let pen = null;
const textWidth = (text, el) => {
  pen ??= document.createElement('canvas').getContext('2d');
  pen.font = `11px ${getComputedStyle(el).getPropertyValue('--sans')}`;
  return pen.measureText(text).width;
};
// Before its column has risen, a seat that changed hands still counts for nobody in 2026.
const now2026 = (s, landed) => !s.changed || landed.has(s.id);

export function makeCharts({ S, T, pn, pc, areaName, parties }) {
  const ids = parties.map((p) => p.id);
  const majority = Math.floor(S.length / 2) + 1;

  /** 1 · Seats by party, 2022 (dashed outline) against 2026 (solid), with the majority line. Click a party to filter. */
  function seatsChart(card, { onParty }) {
    const plot = card.querySelector('.plot');
    card.querySelector('.lg').innerHTML = chip('var(--muted)', T('2022 won', '2022 当选'), true) + chip('var(--ink)', T('2026 leading', '2026 领先'));
    let st = null;
    function render(state = st) {
      st = state;
      const shown = ids.filter((id) => S.some((s) => s.prior === id || s.party === id));
      const count = (p, year) => S.filter((s) => (year === 2022 ? s.prior === p : s.party === p && now2026(s, st.landed))).length;
      const top = Math.max(majority, ...shown.flatMap((p) => [count(p, 2022), count(p, 2026)]));
      const W = plot.clientWidth, H = 168, L = 30, B = 24, TOP = 14, pw = W - L - 6, ph = H - B - TOP, max = Math.ceil((top + 4) / 10) * 10;
      const y = (v) => TOP + ph - (v / max) * ph, gw = pw / shown.length, bw = Math.min(18, gw * 0.28);
      const grid = [0, 20, 40, 60, 80].filter((v) => v < max).map((v) => `<line class="gl" x1="${L}" x2="${W - 6}" y1="${y(v)}" y2="${y(v)}"/><text class="tk" x="${L - 6}" y="${y(v) + 3}" text-anchor="end">${v}</text>`).join('');
      const bars = shown.map((p, i) => {
        const a = count(p, 2022), b = count(p, 2026);
        const x = L + gw * i + gw / 2, c = pc(p), on = !st.party || st.party === p;
        return `<g class="grp${on ? '' : ' off'}" data-party="${p}"><rect class="hit" x="${x - gw / 2}" y="${TOP}" width="${gw}" height="${ph + B}"/>`
          + `<rect x="${x - bw - 1.5}" y="${y(a)}" width="${bw}" height="${Math.max(0.5, ph + TOP - y(a))}" fill="${c}" fill-opacity=".12" stroke="${c}" stroke-dasharray="3 2"/>`
          + `<rect x="${x + 1.5}" y="${y(b)}" width="${bw}" height="${Math.max(0.5, ph + TOP - y(b))}" fill="${c}"/>`
          + `<text class="vl" x="${x - bw / 2 - 1.5}" y="${y(a) - 4}" text-anchor="middle">${a}</text><text class="vl b" x="${x + bw / 2 + 1.5}" y="${y(b) - 4}" text-anchor="middle" fill="${c}">${b}</text>`
          + `<text class="xl" x="${x}" y="${H - 7}" text-anchor="middle">${pn(p)}</text></g>`;
      }).join('');
      const maj = `<line class="mj" x1="${L}" x2="${W - 6}" y1="${y(majority)}" y2="${y(majority)}"/><text class="mjl" x="${W - 8}" y="${y(majority) - 4}" text-anchor="end">${T('majority', '过半')} ${majority}</text>`;
      plot.innerHTML = svg(W, H, `${grid}${maj}${bars}<text class="at" transform="translate(9 ${TOP + ph / 2}) rotate(-90)" text-anchor="middle">${T('Seats', '席位')}</text>`);
    }
    plot.addEventListener('click', (e) => { const g = e.target.closest('[data-party]'); if (g) onParty(g.dataset.party); });
    return { render };
  }

  /** 2 · Where Labor's 2022 seats went, one bar per region, stacked by 2026 leader. Click a region to fly there. */
  function regionChart(card, { onRegion }) {
    const plot = card.querySelector('.plot');
    let st = null;
    function render(state = st) {
      st = state;
      const labor = S.filter((s) => s.prior === 'labor');
      const regions = [...new Set(labor.map((s) => s.area))].map((a) => ({ a, seats: labor.filter((s) => s.area === a) })).sort((x, y) => y.seats.length - x.seats.length);
      const gainers = ids.filter((id) => id !== 'labor' && labor.some((s) => s.party === id));
      const order = [...gainers, 'labor'];
      card.querySelector('.lg').innerHTML = gainers.map((p) => chip(pc(p), pn(p))).join('') + chip(pc('labor'), T('Labor held', '工党守住'), true);
      const W = plot.clientWidth, LBL = 12 + Math.ceil(Math.max(0, ...regions.map((r) => textWidth(areaName(r.a), plot)))), R = 22, RH = 17, GAP = 6, TOP = 4, B = 20, max = Math.max(1, ...regions.map((r) => r.seats.length));
      const H = TOP + regions.length * (RH + GAP) + B, pw = W - LBL - R, x = (v) => LBL + (v / max) * pw;
      const ticks = [0, 5, 10, 15].filter((v) => v <= max).map((v) => `<line class="gl" x1="${x(v)}" x2="${x(v)}" y1="${TOP}" y2="${H - B}"/><text class="tk" x="${x(v)}" y="${H - 6}" text-anchor="middle">${v}</text>`).join('');
      const rows = regions.map((r, i) => {
        const y = TOP + i * (RH + GAP), on = !st.region || st.region === r.a;
        let acc = 0;
        const segs = order.map((p) => {
          const n = r.seats.filter((s) => s.party === p && now2026(s, st.landed)).length;
          if (!n) return '';
          const x0 = x(acc); acc += n;
          const w = x(acc) - x0, c = pc(p), held = p === 'labor';
          return `<rect x="${x0 + 0.5}" y="${y}" width="${Math.max(0, w - 1)}" height="${RH}" fill="${c}" fill-opacity="${held ? 0.14 : 1}" ${held ? `stroke="${c}" stroke-dasharray="3 2"` : ''}/>`
            + (w > 16 ? `<text class="sv${held ? ' h' : ''}" x="${x0 + w / 2}" y="${y + RH / 2 + 3.5}" text-anchor="middle">${n}</text>` : '');
        }).join('');
        return `<g class="row${on ? '' : ' off'}" data-region="${esc(r.a)}"><rect class="hit" x="0" y="${y - GAP / 2}" width="${W}" height="${RH + GAP}"/>`
          + `<rect class="trk" x="${x(0)}" y="${y}" width="${x(r.seats.length) - x(0)}" height="${RH}"/>${segs}`
          + `<text class="yl" x="${LBL - 8}" y="${y + RH / 2 + 3.5}" text-anchor="end">${esc(areaName(r.a))}</text>`
          + `<text class="tot" x="${x(r.seats.length) + 5}" y="${y + RH / 2 + 3.5}">${r.seats.length}</text></g>`;
      }).join('');
      plot.innerHTML = svg(W, H, `${ticks}${rows}`);
    }
    plot.addEventListener('click', (e) => { const g = e.target.closest('[data-region]'); if (g) onRegion(g.dataset.region); });
    return { render };
  }

  /** 3 · The fall in the 2022 winner's first preferences in every seat that changed hands, tallest first: the same
      encoding as the map's columns. Hover to point a seat out on the map, click to fly to it. */
  function fallChart(card, { onPick, onHover }) {
    const plot = card.querySelector('.plot'), read = card.querySelector('.tag');
    let st = null, shown = 0;
    function render(state = st) {
      st = { ...state };
      const seats = S.filter((s) => s.changed).sort((a, b) => b.fall - a.fall);
      card.querySelector('.lg').innerHTML = ids.filter((id) => seats.some((s) => s.party === id)).map((p) => chip(pc(p), pn(p))).join('');
      const W = plot.clientWidth, H = 150, L = 30, B = 10, TOP = 12, pw = W - L - 6, ph = H - B - TOP, max = 35;
      const y = (v) => TOP + ph - (Math.min(v, max) / max) * ph, cw = pw / Math.max(1, seats.length);
      const list = seats.filter((s) => st.landed.has(s.id) && st.keep(s));
      const mean = list.length ? list.reduce((t, s) => t + s.fall, 0) / list.length : null;
      const grid = [0, 10, 20, 30].map((v) => `<line class="gl" x1="${L}" x2="${W - 6}" y1="${y(v)}" y2="${y(v)}"/><text class="tk" x="${L - 6}" y="${y(v) + 3}" text-anchor="end">${v ? `−${v}` : 0}</text>`).join('');
      const cols = seats.map((s, i) => {
        const on = st.landed.has(s.id), k = st.keep(s), x = L + i * cw;
        return `<g data-seat-col="${esc(s.id)}"><rect class="hit" x="${x}" y="${TOP}" width="${cw}" height="${ph}"/>`
          + `<rect x="${(x + cw * 0.12).toFixed(1)}" y="${y(on ? s.fall : 0).toFixed(1)}" width="${(cw * 0.76).toFixed(1)}" height="${(on ? ph + TOP - y(s.fall) : 0).toFixed(1)}" rx="1" fill="${pc(s.party)}" opacity="${k ? 1 : 0.18}"/></g>`;
      }).join('');
      const meanEl = mean == null ? '' : `<line class="mn" x1="${L}" x2="${W - 6}" y1="${y(mean)}" y2="${y(mean)}"/><text class="mnl" x="${W - 8}" y="${y(mean) - 4}" text-anchor="end">${T('mean', '均值')} −${mean.toFixed(1)}</text>`;
      plot.innerHTML = svg(W, H, `${grid}${meanEl}${cols}<text class="at" transform="translate(9 ${TOP + ph / 2}) rotate(-90)" text-anchor="middle">${T('Fall, pts', '降幅（点）')}</text>`);
      shown = list.length;
      point(st.hot, st.sel);
    }
    // Marks the hovered or selected seat's column and names it, without redrawing the chart.
    function point(hot, sel) {
      if (!st) return;
      Object.assign(st, { hot, sel });
      for (const g of plot.querySelectorAll('[data-seat-col]')) g.lastElementChild.classList.toggle('mk', g.dataset.seatCol === hot || g.dataset.seatCol === sel);
      const focus = S.find((s) => s.changed && s.id === (hot ?? sel));
      read.innerHTML = focus ? `<b style="color:${pc(focus.party)}">−${focus.fall.toFixed(1)}</b> ${esc(focus.n)}` : T(`${shown} seats`, `${shown} 席`);
    }
    plot.addEventListener('click', (e) => { const g = e.target.closest('[data-seat-col]'); if (g) onPick(g.dataset.seatCol); });
    plot.addEventListener('pointermove', (e) => { const id = e.target.closest('[data-seat-col]')?.dataset.seatCol ?? null; if (st && id !== st.hot) onHover(id); });
    plot.addEventListener('pointerleave', () => onHover(null));
    return { render, point };
  }

  return { seatsChart, regionChart, fallChart };
}
