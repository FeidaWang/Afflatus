/* Helpers shared by the SVG-string chart modules (no DOM, no dependencies). */
export const NEUTRAL = '#C7C8C4';

export const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
export const pick = (lang, en, zh) => (lang === 'zh' ? zh : en);
export const partyOf = (parties, id) => parties.find((party) => party.id === id) ?? null;
export const num = (value) => Number(value.toFixed(2));
