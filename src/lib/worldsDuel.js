/* Pure, DOM-free state helpers for the Worlds 2026 Dual-Card Clash Arena:
   - Sound Atlas finish auto-mapping & switcher persistence
   - Spoiler-free blind pick'em vs results review state machine
   - Strongest-player ("Ace") card view-model builder
   - Knockout bracket tree + advancement routing */

import { playerCardPortraitUrl, teamLogoUrl, teamTheme } from './worldsCardAssets.js';

export const REPLAY_PICKS_KEY = 'afflatus-worlds:replay-picks:v1';
export const FINISH_PREF_KEY = 'afflatus-worlds:card-finish:v1';
export const SPOILER_MODE_KEY = 'afflatus-worlds:spoiler-mode:v1';

export const CARD_FINISHES = Object.freeze([
  Object.freeze({ id: 'auto', en: 'Auto', zh: '自动', thickness: null }),
  Object.freeze({ id: 'holo', en: 'Prism', zh: '全息箔', thickness: 0.62 }),
  Object.freeze({ id: 'chrome', en: 'Chrome', zh: '液态铬', thickness: 1.25 }),
  Object.freeze({ id: 'lenticular', en: 'Flip', zh: '光栅', thickness: 0.9 }),
  Object.freeze({ id: 'vhs', en: 'VHS', zh: '录像带', thickness: 1.8 }),
  Object.freeze({ id: 'acrylic', en: 'Acrylic', zh: '亚克力', thickness: 3.1 }),
]);

const CONCRETE_FINISHES = new Set(['holo', 'chrome', 'lenticular', 'vhs', 'acrylic']);
const FINISH_IDS = new Set(CARD_FINISHES.map((f) => f.id));
const SIDES = new Set(['home', 'away']);

export function resolveFinish(stage, pref = 'auto') {
  if (CONCRETE_FINISHES.has(pref)) return pref;
  if (stage === 'final') return 'holo';
  if (stage === 'sf' || stage === 'qf') return 'chrome';
  return 'acrylic';
}

export function finishThickness(finishId) {
  const hit = CARD_FINISHES.find((f) => f.id === finishId);
  return hit?.thickness ?? 0.9;
}

export function loadFinishPref(storage) {
  try {
    const val = storage?.getItem(FINISH_PREF_KEY);
    return FINISH_IDS.has(val) ? val : 'auto';
  } catch {
    return 'auto';
  }
}

export function saveFinishPref(storage, pref) {
  if (!FINISH_IDS.has(pref)) return false;
  try {
    storage?.setItem(FINISH_PREF_KEY, pref);
    return true;
  } catch {
    return false;
  }
}

export function loadSpoilerMode(storage) {
  try {
    const val = storage?.getItem(SPOILER_MODE_KEY);
    return val === 'results' ? 'results' : 'blind';
  } catch {
    return 'blind';
  }
}

export function saveSpoilerMode(storage, mode) {
  const clean = mode === 'results' ? 'results' : 'blind';
  try {
    storage?.setItem(SPOILER_MODE_KEY, clean);
    return true;
  } catch {
    return false;
  }
}

export function loadReplayPicks(storage) {
  try {
    const parsed = JSON.parse(storage?.getItem(REPLAY_PICKS_KEY));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function saveReplayPicks(storage, map) {
  try {
    storage?.setItem(REPLAY_PICKS_KEY, JSON.stringify(map));
    return true;
  } catch {
    return false;
  }
}

export function recordReplayPick(replayPicks, seriesId, side, now = Date.now()) {
  if (!seriesId || !SIDES.has(side)) return replayPicks;
  const ts = now instanceof Date ? now.toISOString() : new Date(Number(now)).toISOString();
  return { ...replayPicks, [seriesId]: { side, pickedAt: ts, revealed: true } };
}

export function winnerSide(series) {
  if (!series?.result) return null;
  return series.result.home > series.result.away ? 'home' : 'away';
}

/**
 * Computes the interactive duel state for a series under either blind pick'em
 * mode (default) or results review mode.
 *
 * Returns:
 * - phase: 'pick' (awaiting user click to clash)
 *        | 'settled' (real match result shown: winner advances, loser grayscale)
 *        | 'forecast' (unsettled series after user pick or in results view: model duel shown)
 * - activePick: user pick entry (authentic pre-match pick takes priority over replay pick)
 * - pickKind: 'live' | 'replay' | null
 * - winner: 'home' | 'away' | null (only set when real result is revealed)
 * - loser: 'home' | 'away' | null
 */
export function duelStatus(series, { picks = {}, replayPicks = {}, spoilerMode = 'blind' } = {}) {
  const livePick = picks?.[series.id] || null;
  const replayPick = replayPicks?.[series.id] || null;
  const activePick = livePick || replayPick;
  const pickKind = livePick ? 'live' : replayPick ? 'replay' : null;
  const realWinner = winnerSide(series);

  if (spoilerMode === 'results') {
    if (realWinner) {
      return {
        phase: 'settled',
        activePick,
        pickKind,
        winner: realWinner,
        loser: realWinner === 'home' ? 'away' : 'home',
      };
    }
    return {
      phase: 'forecast',
      activePick,
      pickKind,
      winner: null,
      loser: null,
    };
  }

  // Blind pick'em mode: hide outcome until the user picks a card and clashes.
  if (!activePick) {
    return {
      phase: 'pick',
      activePick: null,
      pickKind: null,
      winner: null,
      loser: null,
    };
  }
  if (realWinner) {
    return {
      phase: 'settled',
      activePick,
      pickKind,
      winner: realWinner,
      loser: realWinner === 'home' ? 'away' : 'home',
    };
  }
  return {
    phase: 'forecast',
    activePick,
    pickKind,
    winner: null,
    loser: null,
  };
}

export function combinedUserRecord(seriesList, picks = {}, replayPicks = {}) {
  const merged = { ...replayPicks, ...picks };
  const judged = (seriesList || [])
    .filter((s) => s.result && merged[s.id])
    .sort((a, b) => Date.parse(a.kickoff) - Date.parse(b.kickoff))
    .map((s) => ({
      hit: merged[s.id].side === winnerSide(s),
      live: Boolean(picks[s.id]),
    }));
  const hits = judged.filter((j) => j.hit).length;
  const liveJudged = judged.filter((j) => j.live).length;
  let streak = 0;
  for (let i = judged.length - 1; i >= 0 && judged[i].hit; i -= 1) streak += 1;
  return {
    judged: judged.length,
    hits,
    rate: judged.length ? Math.round((hits / judged.length) * 100) : 0,
    streak,
    liveJudged,
  };
}

function fmtSigned(n) {
  const v = Math.round(Number(n) || 0);
  return v > 0 ? `+${v}` : String(v);
}

/** Builds the Sound Atlas card data payload for a team's strongest player ("Ace"). */
export function aceCardModel(teamCode, { teamsMap, teamLogos, series, side, lang = 'en' }) {
  const code = String(teamCode || '').toUpperCase();
  const theme = teamTheme(code);
  const team = teamsMap?.get(code) || null;
  const best = team?.players?.best || null;
  const worst = team?.players?.worst || null;
  const stats = best?.stats || {};
  const role = String(best?.role || 'ace').toLowerCase();
  const isSup = role === 'sup';
  const name = best?.player || code;

  const kdaVal = Number.isFinite(stats.kda) ? Number(stats.kda).toFixed(1) : '—';
  const midVal = isSup
    ? (Number.isFinite(stats.kp) ? `${Math.round(stats.kp)}%` : '—')
    : (Number.isFinite(stats.dpm) ? String(Math.round(stats.dpm)) : '—');
  const midLabel = isSup ? 'KP%' : 'DPM';
  const gdVal = Number.isFinite(stats.gd15) ? fmtSigned(stats.gd15) : '—';

  const scoreRating = Number.isFinite(best?.score) ? best.score : 0;
  const ratingBadge = Math.max(70, Math.min(99, Math.round(84 + scoreRating * 7.5)));

  const tacticBest = team?.tactics?.best;
  const tacticWorst = team?.tactics?.worst;
  const stageTag = series?.stage === 'final'
    ? 'FINALIST'
    : series?.stage === 'sf'
      ? 'SEMIFINAL'
      : series?.stage === 'qf'
        ? 'QUARTERFINAL'
        : `SWISS R${series?.round || 1}`;

  const winProb = series?.pick?.pWin
    ? Math.round(series.pick.pWin[side === 'home' ? 0 : 1] * 100)
    : null;

  return {
    key: `${code}:${name}:${series?.id || 'card'}`,
    team: code,
    teamName: theme.name,
    region: theme.region,
    name,
    role,
    roleUpper: role.toUpperCase(),
    mark: `${code} · ${role.toUpperCase()}`,
    tier: `${theme.region} ACE · ${stageTag}`,
    glyph: code.length <= 2 ? code : code.slice(0, 2),
    num: String(ratingBadge),
    accent: theme.accent,
    accent2: theme.accent2,
    portraitUrl: playerCardPortraitUrl(name),
    logoUrl: teamLogoUrl(code, teamLogos),
    stats: [
      [kdaVal, 'KDA'],
      [midVal, midLabel],
      [gdVal, 'GD@15'],
    ],
    big: [
      winProb != null ? `${winProb}%` : `${ratingBadge}`,
      winProb != null ? 'FABLE WIN PROBABILITY' : 'TOURNAMENT ACE RATING',
    ],
    panel: [
      tacticBest ? `STRONGEST · ${tacticBest.key}` : 'TEAM EDGE',
      tacticBest ? `${tacticBest.value}` : code,
      best ? (lang === 'zh' ? best.reason_zh : best.reason_en) || '' : '',
    ],
    facts: [
      ['ROLE', role.toUpperCase()],
      ['KP%', Number.isFinite(stats.kp) ? `${Math.round(stats.kp)}%` : '—'],
      ['WATCH', worst?.player || (tacticWorst?.key || '—')],
    ],
    tape: side === 'home' ? 'SIDE A' : 'SIDE B',
    fx: `WORLDS 2026 · ${code}`,
    reason: best ? (lang === 'zh' ? best.reason_zh : best.reason_en) : '',
  };
}

/** Structures knockout stages (QF -> SF -> Final) for the connected bracket tree. */
export function buildKnockoutBracket(seriesList) {
  const byStage = (stage) => (seriesList || [])
    .filter((s) => s.stage === stage)
    .sort((a, b) => Date.parse(a.kickoff) - Date.parse(b.kickoff));

  const qf = byStage('qf');
  const sf = byStage('sf');
  const final = byStage('final');

  // Order QFs so top two feed SF1 and bottom two feed SF2 when team codes match.
  const orderedQf = [...qf];
  if (sf.length === 2 && qf.length === 4) {
    const teamsIn = (m) => new Set([m.home, m.away]);
    const sf1Set = teamsIn(sf[0]);
    const sf2Set = teamsIn(sf[1]);
    const top = [];
    const bot = [];
    const rest = [];
    for (const m of qf) {
      const w = winnerSide(m);
      const wt = w ? m[w] : null;
      if (wt && sf1Set.has(wt)) top.push(m);
      else if (wt && sf2Set.has(wt)) bot.push(m);
      else if (sf1Set.has(m.home) || sf1Set.has(m.away)) top.push(m);
      else if (sf2Set.has(m.home) || sf2Set.has(m.away)) bot.push(m);
      else rest.push(m);
    }
    if (top.length === 2 && bot.length === 2) {
      orderedQf.splice(0, orderedQf.length, ...top, ...bot);
    }
  }

  return { qf: orderedQf, sf, final };
}

/** Returns the next knockout stage label a winner advances into, or null. */
export function nextStageAfter(series) {
  if (!series) return null;
  if (series.stage === 'qf') return { key: 'sf', en: 'SEMIFINALS', zh: '半决赛' };
  if (series.stage === 'sf') return { key: 'final', en: 'GRAND FINAL', zh: '总决赛' };
  if (series.stage === 'final') return { key: 'champion', en: 'WORLD CHAMPION', zh: '全球总冠军' };
  return null;
}

/** Filters sidebar title odds so 0.0% eliminated teams don't clutter Top Contenders. */
export function activeTitleOdds(championList, limit = 4) {
  const sorted = (championList || []).slice().sort((a, b) => b.prob - a.prob);
  const alive = sorted.filter((c) => Number(c.prob) > 0.05);
  return (alive.length ? alive : sorted).slice(0, limit);
}

/** Picks the best initial stage/series to showcase when opening #competition. */
export function defaultDuelTarget(stages, { picks = {}, replayPicks = {}, spoilerMode = 'blind' } = {}) {
  // Prefer the latest knockout stage that has matches (Final, else SF, else QF),
  // or the first stage with an unpicked match in blind mode if Final is already done.
  for (let i = stages.length - 1; i >= 0; i -= 1) {
    const st = stages[i];
    if (!st.matches.length) continue;
    const unpicked = st.matches.find((m) => duelStatus(m, { picks, replayPicks, spoilerMode }).phase === 'pick');
    if (unpicked) return { stageIndex: i, seriesId: unpicked.id };
  }
  for (let i = stages.length - 1; i >= 0; i -= 1) {
    if (stages[i].matches.length) return { stageIndex: i, seriesId: stages[i].matches[0].id };
  }
  return { stageIndex: 0, seriesId: null };
}
