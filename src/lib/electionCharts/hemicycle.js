/* ============================================================
   Hemicycle: one mark per seat, grouped by party from left to right. Who leads
   comes from each row (seatStates() upstream); this file only draws.
   ============================================================ */
import { shadeFill } from '../electionVisual.js';
import { esc, num, partyOf, pick, seatLabel } from './shared.js';

const ORDER = ['greens', 'labor', 'teal', 'other', 'none', 'onenation', 'coalition'];
const LEFT_BLOC = new Set(['greens', 'labor', 'teal', 'other']);
const ROWS = 5;
const INNER = 156;
const OUTER = 330;
const MARK_R = 14;
const CX = 360;
const CY = 344;

/** Slot centres for `total` marks, ordered left to right. */
function slots(total) {
  const radii = Array.from({ length: ROWS }, (_, i) => INNER + (OUTER - INNER) * i / (ROWS - 1));
  const sum = radii.reduce((a, b) => a + b, 0);
  const counts = radii.map((r) => Math.floor(total * r / sum));
  counts[ROWS - 1] += total - counts.reduce((a, b) => a + b, 0);
  return radii
    .flatMap((r, i) => Array.from({ length: counts[i] }, (_, k) => {
      const angle = Math.PI * (1 - (counts[i] === 1 ? 0.5 : k / (counts[i] - 1)));
      return { angle, r, x: CX + r * Math.cos(angle), y: CY - r * Math.sin(angle) };
    }))
    .sort((a, b) => b.angle - a.angle || a.r - b.r);
}

const groupOf = (row, parties) => {
  if (!row.party || row.status === 'none' || row.status === 'unavailable') return 'none';
  return ORDER.includes(row.party) ? row.party : (partyOf(parties, row.party) ? 'other' : 'none');
};

const inkFor = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.55 ? '#1A1A1A' : '#FFFFFF';
};

// Same geometry at every width; drawn small, the letters and caption grow so they render at 10.5 px or more.
export function hemicycleSvg(rows, { parties, majority, lang, width = 720, outcomes = false }) {
  const least = Math.ceil((10.5 * 720) / Math.max(width, 320));
  const [tagSize, subSize] = [Math.min(22, Math.max(12, least)), Math.min(24, Math.max(15, least))];
  const groups = Object.fromEntries(ORDER.map((id) => [id, []]));
  for (const row of rows) groups[groupOf(row, parties)].push(row);
  // Within a group the tightest seat sits nearest the opposing side.
  for (const id of ORDER) {
    const margin = (row) => row.leadPct ?? 100;
    if (LEFT_BLOC.has(id)) groups[id].sort((a, b) => margin(b) - margin(a));
    else if (id !== 'none') groups[id].sort((a, b) => margin(a) - margin(b));
  }
  const ordered = ORDER.flatMap((id) => groups[id]);
  const places = slots(ordered.length);

  const bodyCount = (id) => outcomes ? groups[id].filter((row) => row.projection || row.status === 'final').length : groups[id].length;
  const top = ORDER.filter((id) => id !== 'none').reduce((best, id) => (bodyCount(id) > bodyCount(best) ? id : best), 'labor');
  const topCount = bodyCount(top);
  const topParty = partyOf(parties, top);
  const label = outcomes
    ? pick(lang, `Seat chart: ${rows.length} districts; ${majority} seats for a majority. Official declarations and projections are marked separately.`, `下议院议席图：共 ${rows.length} 席，过半需 ${majority} 席。正式宣布和预测分别标注。`)
    : topCount
    ? pick(lang, `Seat chart: ${topParty?.en ?? top} lead in ${topCount} of ${rows.length} seats; ${majority} needed for a majority`, `议席图：${topParty?.zh ?? top}领先 ${topCount} 席（共 ${rows.length} 席），过半需 ${majority} 席`)
    : pick(lang, `Seat chart: no seat has a leader yet; ${majority} needed for a majority`, `议席图：暂无选区出现领先者，过半需 ${majority} 席`);

  const marks = ordered.map((row, i) => {
    const { x, y } = places[i];
    const { fill, ring } = shadeFill(row, 'lead', parties);
    const announced = !row.projection && (row.status === 'called' || row.status === 'final');
    const party = partyOf(parties, row.party);
    const tag = party?.tag ? esc(pick(lang, party.tag.en, party.tag.zh)) : '';
    return `<g class="el-v2-mark${row.stale ? ' is-stale' : ''}" data-seat="${esc(row.seatId)}" data-x="${num(x)}" tabindex="${i === 0 ? 0 : -1}" role="graphics-symbol" aria-label="${esc(seatLabel(row, parties, lang))}">`
      + `<circle cx="${num(x)}" cy="${num(y)}" r="${MARK_R}" fill="${fill}"${ring ? ' stroke="#1A1A1A" stroke-opacity="0.55" stroke-width="1"' : ''}/>`
      + (tag ? `<text x="${num(x)}" y="${num(y + tagSize / 3)}" text-anchor="middle" font-size="${tagSize}" font-weight="700" fill="${inkFor(fill)}">${tag}</text>` : '')
      + (announced || row.projection ? `<circle cx="${num(x + 9)}" cy="${num(y - 9)}" r="3" ${row.projection ? 'fill="#FAF8F4" stroke="#1A1A1A" stroke-width="1.1"' : 'fill="#1A1A1A"'}/>` : '')
      + '</g>';
  }).join('');

  return `<svg class="el-v2-hemi" viewBox="0 0 720 358" role="img" aria-label="${esc(label)}">${marks}`
    + `<text class="el-v2-hemi-n" x="${CX}" y="${CY - 36}" text-anchor="middle" font-size="64" font-weight="700">${outcomes ? majority : topCount}</text>`
    + `<text class="el-v2-hemi-sub" x="${CX}" y="${CY - 8}" text-anchor="middle" font-size="${subSize}">${esc(outcomes ? pick(lang, 'seats for a majority', '席即过半') : pick(lang, `${majority} for a majority`, `过半需 ${majority} 席`))}</text></svg>`;
}
