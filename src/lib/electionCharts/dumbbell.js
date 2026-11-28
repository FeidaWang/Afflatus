/* ============================================================
   First-preference dumbbell: hollow = 2022, solid = current count,
   one row per party, sorted by current share.
   ============================================================ */
import { scaleLinear } from 'd3-scale';
import { NEUTRAL, fitWidth, esc, num, partyOf, pick } from './shared.js';

const W = 1000;
const ROW = 46;
const X0 = 150;
const X1 = 900;
const TICKS = [0, 10, 20, 30, 40];

export const signed = (value) => `${value < 0 ? '−' : '+'}${Math.abs(value).toFixed(1)}`;

// Below 640 wide, share and change sit in a right-aligned column instead of after the dots.
export function dumbbellSvg(partyRows, { parties, lang, width: rendered }) {
  const rows = [...partyRows].sort((a, b) => b.currentPct - a.currentPct);
  const H = rows.length * ROW + 34;
  const width = fitWidth(rendered, W);
  const narrow = width < 640;
  const x = scaleLinear([0, 40], narrow ? [96, width - 104] : [X0, X1 - (W - width)]).clamp(true);
  const colour = (id) => partyOf(parties, id)?.color ?? NEUTRAL;
  const nameOf = (id) => { const party = partyOf(parties, id); return party ? pick(lang, party.en, party.zh) : id; };

  const grid = TICKS.map((t) => `<line x1="${num(x(t))}" x2="${num(x(t))}" y1="20" y2="${H - 6}" stroke="#C7C8C4" stroke-opacity="0.6"/><text x="${num(x(t))}" y="12" text-anchor="middle" font-size="11">${t}%</text>`).join('');
  const body = rows.map((row, i) => {
    const y = i * ROW + 46;
    const prior = num(x(row.priorPct));
    const now = num(x(row.currentPct));
    const end = num(x(Math.max(row.currentPct, row.priorPct)) + 18);
    const c = colour(row.party);
    return `<g class="el-v2-dumb-row" data-party="${esc(row.party)}" transform="translate(0,${y})">`
      + `<text x="0" y="5" font-size="15">${esc(nameOf(row.party))}</text>`
      + `<line x1="${prior}" x2="${now}" stroke="${c}" stroke-width="4" stroke-linecap="round" opacity="0.45"/>`
      + `<circle class="el-v2-dumb-prior" cx="${prior}" r="7" fill="#fff" stroke="${c}" stroke-width="2.5"/>`
      + `<circle class="el-v2-dumb-now" cx="${now}" r="10" fill="${c}" stroke="#fff" stroke-width="2"/>`
      + (narrow
        ? `<text x="${width - 44}" y="5" text-anchor="end" font-size="15" font-weight="600">${row.currentPct.toFixed(1)}%</text><text x="${width}" y="5" text-anchor="end" font-size="12">${signed(row.deltaPp)}</text></g>`
        : `<text x="${end}" y="5" font-size="15" font-weight="600">${row.currentPct.toFixed(1)}%</text>`
          + `<text x="${num(end + 58)}" y="5" font-size="12">${signed(row.deltaPp)}</text></g>`);
  }).join('');
  const label = rows.length
    ? pick(lang, `First-preference vote: ${nameOf(rows[0].party)} leads on ${rows[0].currentPct.toFixed(1)}% (${signed(rows[0].deltaPp)} points on 2022)`, `首选票：${nameOf(rows[0].party)} 领先，得票率 ${rows[0].currentPct.toFixed(1)}%（较 2022 ${signed(rows[0].deltaPp)} 个百分点）`)
    : pick(lang, 'First-preference vote: no data yet', '首选票：暂无数据');
  return `<svg class="el-v2-dumb" viewBox="0 0 ${width} ${H}" role="img" aria-label="${esc(label)}">${grid}${body}</svg>`;
}
