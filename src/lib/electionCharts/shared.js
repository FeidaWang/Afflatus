/* Helpers shared by the SVG-string chart modules (no DOM, no dependencies). */
export const NEUTRAL = '#C7C8C4';
// Phone variant: a viewBox about as wide as a phone column, so 11 px text renders at about 10 px or more.
export const NARROW = 360;

export const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
export const pick = (lang, en, zh) => (lang === 'zh' ? zh : en);
export const partyOf = (parties, id) => parties.find((party) => party.id === id) ?? null;
export const num = (value) => Number(value.toFixed(2));
