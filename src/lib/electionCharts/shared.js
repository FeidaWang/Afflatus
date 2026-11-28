/* Helpers shared by the SVG-string chart modules (no DOM, no dependencies). */
export const NEUTRAL = '#C7C8C4';
// `width` is the chart's rendered width in px. A chart drawn narrower than its default viewBox
// uses a viewBox that wide instead, so its text renders at the font size it names.
export const fitWidth = (width, max) => Math.round(Math.min(max, Math.max(320, width ?? max)));

export const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
export const pick = (lang, en, zh) => (lang === 'zh' ? zh : en);
export const partyOf = (parties, id) => parties.find((party) => party.id === id) ?? null;
export const num = (value) => Number(value.toFixed(2));
