/* Localized Worlds 2026 visual assets and team palettes for the Sound Atlas
   physical player-card renderer and match centre.
   Official Riot Games player cutouts and team crests are stored locally under
   /assets/worlds-cards/ so WebGL shaders load same-origin textures cleanly
   without CORS failures or third-party hotlink breakage. */

import { playerSlug } from './worldsPlayerPhotos.js';

export const TEAM_THEMES = Object.freeze({
  GEN: Object.freeze({ accent: '#d8b45c', accent2: '#3f3217', region: 'LCK', name: 'Gen.G' }),
  BLG: Object.freeze({ accent: '#38c8ff', accent2: '#e85d99', region: 'LPL', name: 'Bilibili Gaming' }),
  T1: Object.freeze({ accent: '#e62e3d', accent2: '#5c1420', region: 'LCK', name: 'T1' }),
  IG: Object.freeze({ accent: '#cbd5e1', accent2: '#334155', region: 'LPL', name: 'Invictus Gaming' }),
  DK: Object.freeze({ accent: '#4de4cc', accent2: '#134e4a', region: 'LCK', name: 'Dplus KIA' }),
  TES: Object.freeze({ accent: '#ff5c39', accent2: '#5b1e16', region: 'LPL', name: 'Top Esports' }),
  KC: Object.freeze({ accent: '#3cb4ff', accent2: '#12325c', region: 'LEC', name: 'Karmine Corp' }),
  LYON: Object.freeze({ accent: '#f5b841', accent2: '#4d3310', region: 'LTA', name: 'LYON' }),
  HLE: Object.freeze({ accent: '#ff8528', accent2: '#5c280b', region: 'LCK', name: 'Hanwha Life' }),
  LOS: Object.freeze({ accent: '#fb7a28', accent2: '#4a1d0b', region: 'LTA', name: 'LOS' }),
  MKOI: Object.freeze({ accent: '#5ca9ff', accent2: '#1e2c59', region: 'LEC', name: 'Movistar KOI' }),
  CFO: Object.freeze({ accent: '#f0a63b', accent2: '#4d2b12', region: 'LCP', name: 'Flying Oyster' }),
  G2: Object.freeze({ accent: '#f04b5e', accent2: '#3b1522', region: 'LEC', name: 'G2 Esports' }),
  TL: Object.freeze({ accent: '#569cff', accent2: '#13284f', region: 'LTA', name: 'Team Liquid' }),
  AL: Object.freeze({ accent: '#eb3d48', accent2: '#4a141d', region: 'LPL', name: "Anyone's Legend" }),
  TSW: Object.freeze({ accent: '#36d9a2', accent2: '#103e38', region: 'LCP', name: 'Secret Whales' }),
});

const DEFAULT_THEME = Object.freeze({ accent: '#6ea8ff', accent2: '#1a2b4c', region: 'W26', name: '' });

export const LOCAL_TEAM_CODES = Object.freeze(new Set(Object.keys(TEAM_THEMES)));

export const LOCAL_PLAYER_SLUGS = Object.freeze(new Set([
  'alvaro',
  'berserker',
  'canna',
  'canyon',
  'chovy',
  'creme',
  'dire',
  'jiaqi',
  'kael',
  'keria',
  'kiin',
  'knight',
  'ruler',
  'showmaker',
  'skewmond',
  'viper',
  'yeon',
  'zest',
  'zeus',
]));

const ROLE_LABELS = Object.freeze({
  top: Object.freeze({ en: 'TOP', zh: '上单' }),
  jng: Object.freeze({ en: 'JUNGLE', zh: '打野' }),
  mid: Object.freeze({ en: 'MID', zh: '中单' }),
  adc: Object.freeze({ en: 'BOT', zh: '下路' }),
  sup: Object.freeze({ en: 'SUPPORT', zh: '辅助' }),
});

export function teamTheme(code) {
  const key = String(code || '').toUpperCase();
  return TEAM_THEMES[key] || { ...DEFAULT_THEME, name: key };
}

export function teamLogoUrl(code, fallbackMap = null) {
  const key = String(code || '').toUpperCase();
  if (LOCAL_TEAM_CODES.has(key)) return `/assets/worlds-cards/teams/${key.toLowerCase()}.webp`;
  return fallbackMap?.[key] || null;
}

export function playerCardPortraitUrl(name) {
  const slug = playerSlug(name);
  if (LOCAL_PLAYER_SLUGS.has(slug)) return `/assets/worlds-cards/players/${slug}.webp`;
  return null;
}

export function roleLabel(role, lang = 'en') {
  const key = String(role || '').toLowerCase();
  const hit = ROLE_LABELS[key];
  if (!hit) return String(role || 'ACE').toUpperCase();
  return lang === 'zh' ? hit.zh : hit.en;
}
