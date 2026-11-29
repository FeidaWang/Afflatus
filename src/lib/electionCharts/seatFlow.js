/* ============================================================
   Seat flow: left column = 2022 winner, right column = current leader,
   band width = seat count. Node order is fixed (no re-sorting).
   ============================================================ */
import { sankey, sankeyLinkHorizontal } from 'd3-sankey';
import { NEUTRAL, fitWidth, esc, num, partyOf, pick } from './shared.js';

const ORDER = ['greens', 'labor', 'teal', 'other', 'none', 'onenation', 'coalition', 'na'];
const rank = (id) => (ORDER.includes(id) ? ORDER.indexOf(id) : ORDER.length - 1);

export function seatFlowSvg(rows, { parties, lang, width }) {
  const W = fitWidth(width, 720);
  const [H, size] = W < 420 ? [400, 12] : [440, 13];
  const nameOf = (id) => {
    if (id === 'na') return pick(lang, 'No 2022 baseline', '无 2022 对比');
    if (id === 'none') return pick(lang, 'No leader yet', '未领先');
    const party = partyOf(parties, id);
    return party ? pick(lang, party.en, party.zh) : id;
  };
  const colour = (id) => partyOf(parties, id)?.color ?? NEUTRAL;

  const counts = new Map();
  for (const row of rows) {
    const key = `${row.prior?.winner || 'na'}\u0000${row.party || 'none'}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const flows = [...counts].map(([key, value]) => ({ from: key.split('\u0000')[0], to: key.split('\u0000')[1], value }));
  const ids = (pick2) => [...new Set(flows.map(pick2))].sort((a, b) => rank(a) - rank(b));
  const nodes = [...ids((f) => f.from).map((id) => ({ key: `L${id}`, id, side: 'L' })), ...ids((f) => f.to).map((id) => ({ key: `R${id}`, id, side: 'R' }))];

  // Each side keeps just the room its longest label needs (CJK at full size, Latin about 0.62 of it), so on a
  // phone the bands get the width rather than empty margins.
  const textWidth = (text) => [...text].reduce((sum, char) => sum + (/[\u3000-\u9fff\uff00-\uffef]/.test(char) ? size : size * 0.62), 0);
  const total = (side, id) => flows.filter((flow) => flow[side] === id).reduce((sum, flow) => sum + flow.value, 0);
  const sideWidth = (side) => Math.ceil(Math.max(30, ...ids((f) => f[side]).map((id) => textWidth(`${nameOf(id)} ${total(side, id)}`)))) + 14;
  const [LEFT, RIGHT] = [sideWidth('from'), sideWidth('to')];

  const label = pick(lang, `Seat flow: ${rows.length} seats from their 2022 winner to the current leader`, `席位去向：${rows.length} 个选区从 2022 当选方到当前领先方`);
  let body = '';
  if (flows.length) {
    const graph = sankey().nodeId((node) => node.key).nodeWidth(14).nodePadding(16).nodeSort(null).iterations(0)
      .extent([[LEFT, 30], [W - RIGHT, H - 8]])({
        nodes: nodes.map((node) => ({ ...node })),
        links: flows.map((flow) => ({ source: `L${flow.from}`, target: `R${flow.to}`, value: flow.value, from: flow.from, to: flow.to })),
      });
    const link = sankeyLinkHorizontal();
    body = graph.links.map((l) => `<path class="el-v2-flow-link" data-from="${esc(l.from)}" data-to="${esc(l.to)}" data-count="${l.value}" d="${link(l)}" fill="none" stroke="${colour(l.from)}" stroke-opacity="0.42" stroke-width="${num(Math.max(1, l.width))}"/>`).join('')
      + graph.nodes.map((n) => {
        const left = n.side === 'L';
        const x = left ? n.x0 - 8 : n.x1 + 8;
        return `<rect class="el-v2-flow-node" data-party="${esc(n.id)}" x="${num(n.x0)}" y="${num(n.y0)}" width="${num(n.x1 - n.x0)}" height="${num(Math.max(1, n.y1 - n.y0))}" fill="${colour(n.id)}"/>`
          + `<text x="${num(x)}" y="${num((n.y0 + n.y1) / 2 + 4)}" text-anchor="${left ? 'end' : 'start'}" font-size="${size}" font-weight="600">${esc(nameOf(n.id))} ${n.value}</text>`;
      }).join('')
      + `<text x="${LEFT}" y="16" font-size="12" font-weight="700">2022</text><text x="${W - RIGHT}" y="16" text-anchor="end" font-size="12" font-weight="700">2026</text>`;
  }
  return `<svg class="el-v2-flow" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}">${body}</svg>`;
}
