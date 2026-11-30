/* ============================================================
   Seat chart for the chart layout: the real room's shape, one mark per seat.
   The Victorian Legislative Assembly is a Westminster horseshoe. It is drawn
   with the Speaker at the bottom facing the seats, so the Speaker's right hand
   is the viewer's right: the largest party on the current count sits on
   the right bench, the second largest on the left, and the
   crossbench round the far end (seatingOrder in chamberLayout.js). Parties sit
   in blocks; this is not a seating plan of individual members. Who leads comes
   from each row (seatStates() upstream); this file only draws.
   ============================================================ */
import { createChamberLayout, seatingOrder } from '../chamberLayout.js';
import { shadeFill } from '../electionVisual.js';
import { esc, num, partyOf, pick, seatLabel } from './shared.js';

const ORDER = ['greens', 'labor', 'teal', 'other', 'onenation', 'coalition'];
const BENCH_PARTIES = ['labor', 'coalition', 'greens', 'onenation'];

const groupOf = (row, parties) => {
  if (!row.party || row.status === 'none' || row.status === 'unavailable') return null;
  return ORDER.includes(row.party) ? row.party : (partyOf(parties, row.party) ? 'other' : null);
};

const inkFor = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.55 ? '#1A1A1A' : '#FFFFFF';
};

// Same geometry at every width; drawn small, the letters and captions grow so they render at 10.5 px or more.
// `emptyNote` replaces the count while no seat has a leader (the Council before any RSI AI projection).
export function hemicycleSvg(rows, { parties, majority, lang, width = 720, eventId = 'vic-2026', officeId = 'assembly', emptyNote = null }) {
  const layout = createChamberLayout(eventId, officeId);
  const [, , W, H] = layout.viewBox;
  const scale = Math.max(width, 320) / W;
  const least = Math.ceil(10.5 / scale);
  const [tagSize, subSize] = [Math.min(22, Math.max(12, least)), Math.min(22, Math.max(15, least))];

  const counts = Object.fromEntries(ORDER.map((id) => [id, 0]));
  for (const row of rows) if (groupOf(row, parties)) counts[groupOf(row, parties)] += 1;
  const top = ORDER.reduce((best, id) => (counts[id] > counts[best] ? id : best), 'labor');
  const topCount = counts[top];
  const topParty = partyOf(parties, top);
  const ranked = BENCH_PARTIES.filter((id) => counts[id]).sort((a, b) => counts[b] - counts[a]);
  const major = counts.coalition > counts.labor ? 'coalition' : 'labor';
  const [government, opposition] = officeId === 'assembly' ? ranked
    : [major, major === 'labor' ? 'coalition' : 'labor'];
  const benches = officeId === 'assembly' && government ? [government, opposition] : undefined;

  const seated = seatingOrder('au', rows, (row) => groupOf(row, parties), benches);
  // Rotated half a turn: the Speaker's chair at the bottom, the seats in front of it.
  const turn = (x, y) => ({ x: W - x, y: H - y });
  const slots = layout.slots.slice(0, seated.length).map((slot) => turn(slot.x, slot.y));
  const R = layout.radius;

  // An upper house is presided over by its President, a lower house by its Speaker.
  const [chairEn, chairZh] = layout.chairLabel === 'president' ? ['President', '主席'] : ['Speaker', '议长'];
  const label = topCount
    ? pick(lang, `Seat chart in the shape of the chamber: ${topParty?.en ?? top} lead in ${topCount} of ${rows.length} seats; ${majority} needed for a majority. Government benches on the ${chairEn}'s right, opposition on the left.`, `按议会会场形状排列的议席图：${topParty?.zh ?? top}领先 ${topCount} 席（共 ${rows.length} 席），过半需 ${majority} 席。执政方坐${chairZh}右侧，反对方坐左侧。`)
    : pick(lang, `Seat chart: no seat has a leader yet; ${majority} needed for a majority`, `议席图：暂无选区出现领先者，过半需 ${majority} 席`);

  const marks = seated.map((row, i) => {
    const { x, y } = slots[i];
    const { fill, ring, projected } = shadeFill(row, 'lead', parties);
    const announced = row.status === 'called' || row.status === 'final';
    const party = partyOf(parties, row.party);
    const tag = party?.tag ? esc(pick(lang, party.tag.en, party.tag.zh)) : '';
    const dot = R * 0.62;
    return `<g class="el-v2-mark${row.stale ? ' is-stale' : ''}" data-seat="${esc(row.seatId)}" data-x="${num(x)}" tabindex="${i === 0 ? 0 : -1}" role="graphics-symbol" aria-label="${esc(seatLabel(row, parties, lang))}">`
      + `<circle cx="${num(x)}" cy="${num(y)}" r="${R}" fill="${fill}"${ring ? ' stroke="#1A1A1A" stroke-opacity="0.55" stroke-width="1"' : ''}/>`
      + (tag ? `<text x="${num(x)}" y="${num(y + tagSize / 3)}" text-anchor="middle" font-size="${tagSize}" font-weight="700" fill="${inkFor(fill)}">${tag}</text>` : '')
      + (announced ? `<circle cx="${num(x + dot)}" cy="${num(y - dot)}" r="3" fill="#1A1A1A"/>` : '')
      + (projected ? `<circle class="el-v2-proj-dot" cx="${num(x + dot)}" cy="${num(y - dot)}" r="3" fill="#FAF8F4" stroke="#1A1A1A" stroke-width="1.2"/>` : '')
      + '</g>';
  }).join('');

  // The Speaker's chair and the table in front of it, turned with the seats.
  const { chair } = layout;
  const chairBox = turn(chair.x + chair.width, chair.y + chair.height);
  const tableTop = chair.y + chair.height + 24;
  const tableHeight = layout.benchSeats * layout.pitch * 0.6;
  const table = turn(W / 2 + 24, tableTop + tableHeight);
  const chairWord = pick(lang, chairEn, chairZh);
  const room = `<g class="el-v2-room" aria-hidden="true"><rect x="${num(chairBox.x)}" y="${num(chairBox.y)}" width="${chair.width}" height="${chair.height}" rx="3"/>`
    + `<text x="${W / 2}" y="${num(chairBox.y + chair.height / 2 + subSize / 3)}" text-anchor="middle" font-size="${subSize}">${chairWord}</text>`
    + `<rect class="el-v2-room-table" x="${num(table.x)}" y="${num(table.y)}" width="48" height="${num(tableHeight)}" rx="3"/></g>`;

  // Read inward from the two edges, keeping the bilingual labels inside the viewBox.
  const benchY = H + 22;
  const narrow = width < 420;
  const side = (id, en, zh, x, anchor) => {
    const party = partyOf(parties, id);
    if (!party || !counts[id]) return '';
    const role = pick(lang, en, zh);
    const name = esc(pick(lang, party.en, party.zh));
    const text = narrow ? `${role}<tspan x="${x}" dy="1.15em">${name}</tspan>` : `${role} · ${name}`;
    return `<text class="el-v2-hemi-side" x="${x}" y="${benchY}" text-anchor="${anchor}" font-size="${subSize}">${text}</text>`;
  };
  const sides = side(government, 'Government', '执政方', W - 14, 'end')
    + side(opposition, 'Opposition', '反对方', 14, 'start');

  // In a small room (the Council) the count sits above the table rather than over it.
  const centreY = Math.min(H - (layout.top + layout.benchSeats * layout.pitch + layout.gangway) + 30, table.y - 24);
  const centre = !topCount && emptyNote
    ? `<text class="el-v2-hemi-sub" x="${W / 2}" y="${num(centreY)}" text-anchor="middle" font-size="${subSize}">${esc(emptyNote)}</text>`
    : `<text class="el-v2-hemi-n" x="${W / 2}" y="${num(centreY - 20)}" text-anchor="middle" font-size="64" font-weight="700">${topCount}</text>`
      + `<text class="el-v2-hemi-sub" x="${W / 2}" y="${num(centreY + 12)}" text-anchor="middle" font-size="${subSize}">${esc(pick(lang, `${majority} for a majority`, `过半需 ${majority} 席`))}</text>`;
  const footer = narrow && sides ? 54 : 34;
  return `<svg class="el-v2-hemi" viewBox="0 0 ${W} ${H + footer}" role="img" aria-label="${esc(label)}">${room}${marks}${sides}${centre}</svg>`;
}
