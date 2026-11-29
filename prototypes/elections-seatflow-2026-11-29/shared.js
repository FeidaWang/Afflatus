/* Shared by a-dot-matrix.html, b-net-bars.html, c-arrow-map.html: language, party lookup, flows, selection readout. */
const D = window.SEATFLOW, S = D.seats, P = Object.fromEntries(D.parties.map(p => [p.id, p]));
const ORDER = ['labor', 'coalition', 'greens', 'onenation', 'teal', 'other'];
const lang = new URLSearchParams(location.search).get('lang') === 'en' ? 'en' : 'zh';
document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
const T = (en, zh) => (lang === 'zh' ? zh : en);
const pn = id => (id ? P[id][lang] : T('No lead', '未领先'));
const col = id => (id ? P[id].color : '#C7C8C4');
const esc = v => String(v ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const REG = { 'southern-metropolitan': ['Southern Metro', '南部都会'], 'eastern-victoria': ['Eastern Victoria', '维州东部'], 'north-eastern-metropolitan': ['North-Eastern Metro', '东北都会'], 'western-victoria': ['Western Victoria', '维州西部'], 'northern-victoria': ['Northern Victoria', '维州北部'], 'south-eastern-metropolitan': ['South-Eastern Metro', '东南都会'], 'northern-metropolitan': ['Northern Metro', '北部都会'], 'western-metropolitan': ['Western Metro', '西部都会'] };
const byId = Object.fromEntries(S.map(s => [s.id, s]));
const pp = v => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(1);
const byName = (a, b) => a.n.localeCompare(b.n);
const changed = S.filter(s => s.prior !== s.party);
// Groups of seats that changed hands, largest first: [{ from, to, seats }].
const flows = Object.values(changed.reduce((m, s) => {
  const k = s.prior + '>' + s.party;
  (m[k] ||= { from: s.prior, to: s.party, seats: [] }).seats.push(s);
  return m;
}, {})).sort((a, b) => b.seats.length - a.seats.length);
flows.forEach(f => f.seats.sort(byName));
const tag = id => `<span class="tag"><i style="background:${col(id)}"></i>${pn(id)}</span>`;
const stamp = new Intl.DateTimeFormat(lang === 'zh' ? 'zh-CN' : 'en-AU', { timeZone: 'Australia/Melbourne', dateStyle: 'medium', timeStyle: 'short', hour12: false }).format(new Date(D.publishedAt));

function chrome(title, sub) {
  const other = lang === 'zh' ? 'en' : 'zh';
  document.getElementById('lang').innerHTML = `<a href="?lang=${other}">${other === 'en' ? 'EN' : '中文'}</a>`;
  document.getElementById('title').textContent = title;
  document.getElementById('sub').textContent = sub;
  document.getElementById('foot').textContent = T(
    `Snapshot ${D.snapshotId.slice(-8)} · ${stamp} Melbourne · all 88 seats are leads, none declared · 2022 winners from the VEC 2022 archive`,
    `快照 ${D.snapshotId.slice(-8)} · 墨尔本时间 ${stamp} · 88 席均为计票领先，尚未宣布 · 2022 当选方来自 VEC 2022 档案`);
  document.title = T('Where the seats went', '席位去向') + ' · ' + title;
  document.getElementById('placeholder').textContent = T('Chamber card (7 of 12 columns)', '议事厅卡片（12 栏中的 7 栏）');
}

function readout(id) {
  const box = document.getElementById('readout');
  if (!id) { box.innerHTML = `<span class="hint">${T('Select any seat to see the district.', '点任一席位查看选区。')}</span>`; return; }
  const s = byId[id], held = s.prior === s.party;
  box.innerHTML = `<b>${esc(s.n)}</b><span class="rg">${T(...REG[s.area])}</span>`
    + `<span class="flow">2022 ${tag(s.prior)} → 2026 ${tag(s.party)}${held ? T(' held', ' 守住') : T(' gain', ' 夺得')}</span>`
    + `<span class="rg">${T('Labor primary', '工党第一优先票')} ${pp(s.dLab)} ${T('pts', '点')}</span>`;
}

let selected = null;
function select(id) {
  selected = id === selected ? null : id;
  document.querySelectorAll('[data-seat]').forEach(el => el.setAttribute('aria-pressed', String(el.dataset.seat === selected)));
  readout(selected);
  window.onSelect?.(selected);
}
document.addEventListener('click', e => { const el = e.target.closest('[data-seat]'); if (el) select(el.dataset.seat); });
document.addEventListener('keydown', e => {
  const el = e.target.closest?.('[data-seat]');
  if (el && el.tagName !== 'BUTTON' && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); select(el.dataset.seat); }
});
