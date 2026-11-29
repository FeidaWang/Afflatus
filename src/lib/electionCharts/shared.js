/* Helpers shared by the SVG-string chart modules (no DOM, no dependencies). */
export const NEUTRAL = '#C7C8C4';
// `width` is the chart's rendered width in px. A chart drawn narrower than its default viewBox
// uses a viewBox that wide instead, so its text renders at the font size it names.
export const fitWidth = (width, max) => Math.round(Math.min(max, Math.max(320, width ?? max)));

export const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
export const pick = (lang, en, zh) => (lang === 'zh' ? zh : en);
export const partyOf = (parties, id) => parties.find((party) => party.id === id) ?? null;
export const num = (value) => Number(value.toFixed(2));

// What a seat mark says: "Seat · leader party · status · share%". Leader and status come from the row (seatStates() upstream).
export function seatLabel(row, parties, lang) {
  const name = pick(lang, row.name.en, row.name.zh);
  const party = row.party && row.status !== 'none' && row.status !== 'unavailable' ? partyOf(parties, row.party) : null;
  if (!party) return `${name} · ${pick(lang, 'no leader', '未领先')}`;
  const status = row.status === 'called' || row.status === 'final' ? pick(lang, 'declared', '已宣布')
    : row.projected ? 'Projected by RSI AI' : row.byRegion ? pick(lang, 'first-preference leader', '第一优先票领先') : pick(lang, 'ahead', '领先');
  const share = row.leadPct === null || row.leadPct === undefined ? [] : [`${row.leadPct.toFixed(1)}%`];
  return [name, pick(lang, party.en, party.zh), status, ...share].join(' · ');
}
