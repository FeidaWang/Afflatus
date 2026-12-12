/* ============================================================
   WORLDS 2026 — Match Centre × Sound Atlas Ace Clash
   Dual-card physical material arena, four-phase clash choreography,
   connected knockout bracket, spoiler-free blind pick'em + replay.
   For entertainment only — not betting advice.
   ============================================================ */
import { fetchJson } from '../lib/fetchJson.js';
import { buildProvenanceBadge } from '../lib/provenanceBadge.js';
import { renderTrackRecordHTML } from '../lib/trackRecord.js';
import { STAGES, buildStages, nextKickoff } from '../lib/worldsStages.js';
import {
  agreement,
  chooseAndReveal,
  fableRecord,
  loadPicks,
  savePicks,
} from '../lib/worldsCards.js';
import {
  CARD_FINISHES,
  aceCardModel,
  activeTitleOdds,
  buildKnockoutBracket,
  combinedUserRecord,
  defaultDuelTarget,
  duelStatus,
  loadFinishPref,
  loadReplayPicks,
  loadSpoilerMode,
  nextStageAfter,
  recordReplayPick,
  resolveFinish,
  saveFinishPref,
  saveReplayPicks,
  saveSpoilerMode,
} from '../lib/worldsDuel.js';
import {
  playerCardPortraitUrl,
  roleLabel,
  teamLogoUrl,
  teamTheme,
} from '../lib/worldsCardAssets.js';
import { getLocale } from '../lib/localeStore.js';
import { championKey } from '../lib/worldsChampionKey.js';

const $ = (id) => document.getElementById(id);

const FABLE_ICON = '<svg class="fable-ic" viewBox="0 0 14 12" width="15" height="13" aria-hidden="true" shape-rendering="crispEdges" xmlns="http://www.w3.org/2000/svg"><g fill="#D77757"><rect x="2" y="1" width="10" height="7"/><rect x="0" y="4" width="2" height="2"/><rect x="12" y="4" width="2" height="2"/><rect x="3" y="8" width="1" height="3"/><rect x="5" y="8" width="1" height="3"/><rect x="8" y="8" width="1" height="3"/><rect x="10" y="8" width="1" height="3"/></g><rect x="4" y="3" width="1" height="2" fill="#0b0b0d"/><rect x="9" y="3" width="1" height="2" fill="#0b0b0d"/></svg>';
const CHAMP_ICON = (slug) => `https://gol.gg/_img/champions_icon/${encodeURIComponent(slug)}.png`;
const DDRAGON_FALLBACK = '16.21.1';
const DDRAGON_ICON = (key) => `https://ddragon.leagueoflegends.com/cdn/${data?.ddragon || DDRAGON_FALLBACK}/img/champion/${encodeURIComponent(key)}.png`;

const TACTIC_LABEL = {
  'GD@15': ['Gold lead at 15', '15 分钟经济差'],
  'FB%': ['First blood', '一血率'],
  'FT%': ['First tower', '首塔率'],
  'DRA%': ['Dragon control', '控龙率'],
  VGPG: ['Void grubs per game', '场均虚空巢虫'],
  'NASH%': ['Baron control', '大龙控制率'],
};

let lang = window.AfflatusI18N ? window.AfflatusI18N.get() : getLocale('en');
const T = (en, zh) => (lang === 'zh' ? zh : en);
const storage = (() => { try { return window.localStorage; } catch { return null; } })();
const reducedMotion = () => Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

let data = null;
let teamsMap = new Map();
let stages = buildStages([]);
let bracket = { qf: [], sf: [], final: [] };

let picks = loadPicks(storage);
let replayPicks = loadReplayPicks(storage);
let finishPref = loadFinishPref(storage);
let spoilerMode = loadSpoilerMode(storage);

let activeStageIdx = STAGES.length - 1;
let showBracket = false;
let activeSeriesId = null;

// Lazy-loaded WebGL Sound Atlas card engine + currently mounted left/right card handles
let cardEngine = null;
let cardEnginePromise = null;
let competitionActivated = false;
let mountedHandles = { home: null, away: null };
let clashTimers = [];
let clashToken = 0;

const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const pct = (p) => `${Math.round(p * 100)}%`;
const pct1 = (v) => `${Number(v).toFixed(1)}%`;
const two = (n) => String(n).padStart(2, '0');

function fmtDur(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return `${d ? `${d}d ` : ''}${two(h)}h ${two(m)}m ${two(sec)}s`;
}

const fmtLocal = (iso) => new Date(iso).toLocaleString(lang === 'zh' ? 'zh-CN' : 'en-AU', {
  weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
});

function crestHTML(code, size = '') {
  const url = teamLogoUrl(code, data?.teamLogos);
  const cls = size ? `crest crest-${size}` : 'crest';
  return `<span class="${cls}">${url
    ? `<img src="${esc(url)}" alt="" loading="lazy" decoding="async" width="36" height="36">`
    : `<span class="crest-txt" aria-hidden="true">${esc(code)}</span>`}</span>`;
}

const seriesById = (id) => data?.series?.find((s) => s.id === id) || null;
const stageOf = (s) => STAGES.find((st) => st.stage === s.stage && (st.stage !== 'swiss' || st.round === s.round));
const stageLabel = (s) => { const st = stageOf(s); return st ? T(st.long_en, st.long_zh) : ''; };
const pickIdx = (p) => (p.side === 'home' ? 0 : 1);

function clearClashTimers() {
  for (const id of clashTimers) clearTimeout(id);
  clashTimers = [];
}

function disposeMountedCards() {
  mountedHandles.home?.destroy();
  mountedHandles.away?.destroy();
  mountedHandles = { home: null, away: null };
}

function ensureCardEngine() {
  if (cardEngine) return Promise.resolve(cardEngine);
  if (!cardEnginePromise) {
    cardEnginePromise = import('../lib/worldsCardRenderer.js')
      .then((mod) => {
        cardEngine = mod.createWorldsCardEngine();
        return cardEngine;
      })
      .catch((err) => {
        console.warn('[worlds] card renderer unavailable', err);
        cardEnginePromise = null;
        return null;
      });
  }
  return cardEnginePromise;
}

/* ---------- Toolbar: Stage Bar, Spoiler Mode, Sound Atlas Finish Picker ---------- */
function renderStageBar() {
  const host = $('stageBar');
  if (!host) return;
  const pills = stages.map((st, idx) => {
    const ms = st.matches;
    const active = !showBracket && activeStageIdx === idx;
    const anyOpen = ms.some((m) => duelStatus(m, { picks, replayPicks, spoilerMode }).phase === 'pick');
    const allSettled = ms.length > 0 && ms.every((m) => m.result);
    const cls = `stage-pill${anyOpen ? ' has-open' : allSettled ? ' all-done' : ''}`;
    const sep = idx === 5 ? '<span class="stage-sep" aria-hidden="true"></span>' : '';
    return `${sep}<button type="button" class="${cls}" data-stage-idx="${idx}" aria-pressed="${active}"><span class="stage-dot" aria-hidden="true"></span><span>${esc(T(st.label_en, st.label_zh))}</span><span class="stage-cnt">${ms.length}</span></button>`;
  }).join('');
  const bracketBtn = `<span class="stage-sep" aria-hidden="true"></span><button type="button" class="stage-pill is-bracket" data-bracket-toggle="1" aria-pressed="${showBracket}"><span>${T('BRACKET', '晋级图')}</span></button>`;
  host.innerHTML = pills + bracketBtn;
}

function renderControls() {
  const sp = $('spoilerToggle');
  if (sp) {
    sp.innerHTML = `
      <button type="button" class="mode-btn" data-spoiler="blind" aria-pressed="${spoilerMode === 'blind'}">${T('Blind Pick', '盲猜揭晓')}</button>
      <button type="button" class="mode-btn" data-spoiler="results" aria-pressed="${spoilerMode === 'results'}">${T('Results', '赛果复盘')}</button>
    `;
  }
  const fp = $('finishPicker');
  if (fp) {
    fp.innerHTML = CARD_FINISHES.map((f) => `
      <button type="button" role="radio" class="finish-btn" data-finish="${f.id}" aria-checked="${finishPref === f.id}">
        <span class="f-sw" data-f="${f.id}" aria-hidden="true"></span>
        <span>${esc(T(f.en, f.zh))}</span>
      </button>
    `).join('');
  }
  const resetBtn = $('resetBlind');
  if (resetBtn) resetBtn.hidden = Object.keys(replayPicks).length === 0;
}

/* ---------- Match Rail (for active stage) ---------- */
function renderMatchRail() {
  const host = $('matchRail');
  if (!host) return;
  if (showBracket) {
    host.innerHTML = '';
    return;
  }
  const st = stages[activeStageIdx];
  if (!st || st.matches.length <= 1) {
    host.innerHTML = '';
    return;
  }
  host.innerHTML = st.matches.map((m) => {
    const ds = duelStatus(m, { picks, replayPicks, spoilerMode });
    const current = m.id === activeSeriesId;
    const hit = ds.phase === 'settled' && ds.activePick ? ds.activePick.side === ds.winner : null;
    const mid = ds.phase === 'settled'
      ? `<span class="rc-score">${m.result.home}–${m.result.away}</span>`
      : '<span class="rc-vs">VS</span>';
    const stateTag = ds.phase === 'settled'
      ? (hit === true ? T('HIT ✓', '命中 ✓') : hit === false ? T('MISS ✗', '未中 ✗') : T('FINAL', '完场'))
      : ds.phase === 'forecast'
        ? T('PICKED', '已选')
        : T('CLASH', '待战');
    const cls = `rail-chip${hit === true ? ' is-hit' : hit === false ? ' is-miss' : ds.activePick ? ' is-picked' : ''}`;
    return `<button type="button" class="${cls}" data-series-id="${esc(m.id)}" aria-current="${current ? 'true' : 'false'}">
      ${crestHTML(m.home, 'sm')}
      <span>${esc(m.home)}</span>
      ${mid}
      <span>${esc(m.away)}</span>
      ${crestHTML(m.away, 'sm')}
      <span class="rc-state">${stateTag}</span>
    </button>`;
  }).join('');
}

/* ---------- Connected Knockout Bracket (QF -> SF -> F) ---------- */
function bracketNodeHTML(m) {
  const ds = duelStatus(m, { picks, replayPicks, spoilerMode });
  const settled = ds.phase === 'settled';
  const row = (side) => {
    const code = m[side];
    const url = teamLogoUrl(code, data?.teamLogos);
    const win = settled && ds.winner === side;
    const lose = settled && ds.loser === side;
    const score = settled ? m.result[side] : (ds.activePick?.side === side ? '★' : '');
    return `<span class="ko-row${win ? ' is-win' : lose ? ' is-lose' : ''}">${url ? `<img src="${esc(url)}" alt="" width="20" height="20" loading="lazy">` : '<span></span>'}<span>${esc(code)}</span><b>${score}</b></span>`;
  };
  const metaRight = settled
    ? T('CLASHED', '已揭晓')
    : ds.activePick
      ? T('PICKED', '已选边')
      : T('TAP TO CLASH', '点击对撞');
  return `<button type="button" class="ko-node" data-series-id="${esc(m.id)}" aria-current="${m.id === activeSeriesId ? 'true' : 'false'}">
    ${row('home')}
    ${row('away')}
    <span class="ko-node-meta"><span>BO${m.bo}</span><span>${metaRight}</span></span>
  </button>`;
}

function renderBracket() {
  const host = $('bracketHost');
  if (!host) return;
  host.hidden = !showBracket;
  if (!showBracket) return;
  const { qf, sf, final } = bracket;
  if (!qf.length && !sf.length && !final.length) {
    host.innerHTML = `<div class="empty">${T('Knockout bracket opens after Swiss.', '淘汰赛晋级图将于瑞士轮后开启。')}</div>`;
    return;
  }
  const hasWin = (list) => list.some((m) => duelStatus(m, { picks, replayPicks, spoilerMode }).phase === 'settled');
  const qfTop = qf.slice(0, 2);
  const qfBot = qf.slice(2, 4);
  host.innerHTML = `<div class="ko-grid">
    <div class="ko-col">
      <div class="ko-col-h">${T('QUARTERFINALS', '八强淘汰赛')}</div>
      <div class="ko-pair${hasWin(qfTop) ? ' has-win' : ''}">${qfTop.map(bracketNodeHTML).join('')}</div>
      <div class="ko-pair${hasWin(qfBot) ? ' has-win' : ''}">${qfBot.map(bracketNodeHTML).join('')}</div>
    </div>
    <div class="ko-col">
      <div class="ko-col-h">${T('SEMIFINALS', '半决赛')}</div>
      <div class="ko-sf-wrap${hasWin(sf) ? ' has-win' : ''}">${sf.map(bracketNodeHTML).join('')}</div>
    </div>
    <div class="ko-col">
      <div class="ko-col-h">${T('GRAND FINAL', '全球总决赛')}</div>
      <div>${final.map(bracketNodeHTML).join('')}</div>
    </div>
  </div>`;
}

/* ---------- Dual-Card Clash Arena ---------- */
function stampMarkup(outcome, series) {
  if (outcome === 'winner') {
    const label = series.stage === 'final' ? T('CHAMPION', '冠军') : T('ADVANCES', '晋级');
    return `<span class="sa-stamp is-win">${label}</span>`;
  }
  if (outcome === 'eliminated') {
    return `<span class="sa-stamp is-elim">${T('ELIMINATED', '淘汰')}</span>`;
  }
  return '';
}

function slotHTML(side, ace, series, ds) {
  const outcome = ds.phase === 'settled'
    ? (ds.winner === side ? 'winner' : 'eliminated')
    : ds.activePick?.side === side
      ? 'picked'
      : 'idle';
  const selectable = ds.phase === 'pick';
  const picked = ds.activePick?.side === side;
  const finish = resolveFinish(series.stage, finishPref);
  const theme = teamTheme(ace.team);
  const btnText = outcome === 'winner'
    ? (series.stage === 'final' ? T('CHAMPION', '夺冠') : T('ADVANCES', '晋级下一轮'))
    : outcome === 'eliminated'
      ? T('ELIMINATED', '已淘汰')
      : picked
        ? T('YOUR PICK ★', '你的选择 ★')
        : T(`PICK ${ace.team}`, `支持 ${ace.team}`);
  const btnCls = `slot-pick-btn${outcome === 'winner' ? ' is-win' : outcome === 'eliminated' ? ' is-elim' : picked ? ' is-picked' : ''}`;

  return `<div class="duel-slot is-${side}" data-side="${side}" data-outcome="${outcome}" style="--team-glow:${esc(theme.accent)}55">
    <div class="sa-pocket${selectable ? ' is-selectable' : ''}${picked ? ' is-picked' : ''}" data-card-side="${side}" data-card-style="${finish}" ${selectable ? `role="button" tabindex="0" aria-label="${esc(T(`Pick ${ace.team} — ${ace.name}`, `支持 ${ace.team} · ${ace.name}`))}"` : ''}>
      <div class="sa-card">
        <div class="sa-sides" aria-hidden="true"></div>
        <div class="sa-face sa-face-front"><canvas aria-label="${esc(`${ace.team} ${ace.name} ${ace.roleUpper} card`)}"></canvas></div>
        <div class="sa-face sa-face-back"><canvas aria-hidden="true"></canvas></div>
      </div>
      ${stampMarkup(outcome, series)}
    </div>
    <div class="slot-foot">
      <div class="slot-meta">
        ${crestHTML(ace.team, 'sm')}
        <div class="slot-meta-txt">
          <span class="slot-team">${esc(ace.team)} · ${esc(ace.name)}</span>
          <span class="slot-role">${esc(roleLabel(ace.role, lang))} · KDA ${esc(ace.stats[0][0])}</span>
        </div>
        <button type="button" class="sa-flip-btn" data-flip-side="${side}" aria-label="${esc(T(`Flip ${ace.name} card`, `翻转 ${ace.name} 卡牌`))}" title="${esc(T('Flip card', '翻转看背面'))}">↻</button>
      </div>
      <button type="button" class="${btnCls}" data-pick-side="${side}" ${selectable ? '' : 'disabled'}>${esc(btnText)}</button>
    </div>
  </div>`;
}

function nextSeriesInFlow(series) {
  if (!series || !data?.series?.length) return null;
  if (showBracket) {
    const order = [...bracket.qf, ...bracket.sf, ...bracket.final];
    const idx = order.findIndex((m) => m.id === series.id);
    if (idx >= 0 && idx + 1 < order.length) return order[idx + 1];
    return null;
  }
  const list = stages[activeStageIdx]?.matches || [];
  const idx = list.findIndex((m) => m.id === series.id);
  if (idx >= 0 && idx + 1 < list.length) return list[idx + 1];
  // If on Final (unsettled) and there are settled SF matches, suggest jumping to SF clash
  if (!series.result && bracket.sf.length) return bracket.sf[bracket.sf.length - 1];
  return null;
}

function centerHTML(series, ds) {
  if (ds.phase === 'pick') {
    return `<div class="duel-center" id="duelCenter">
      <div class="clash-vs" aria-hidden="true"><span>VS</span></div>
      <div class="clash-prompt">${T('TAP AN ACE TO CLASH', '点击王牌卡牌触发碰撞')}</div>
    </div>`;
  }

  const next = nextSeriesInFlow(series);
  const nextBtn = next
    ? `<button type="button" class="clash-btn primary" data-jump-series="${esc(next.id)}">${esc(
      !series.result && next.result
        ? T(`TRY ${next.home} vs ${next.away} →`, `体验 ${next.home} vs ${next.away} →`)
        : T('NEXT MATCH →', '下一场 →'),
    )}</button>`
    : '';
  const replayBtn = `<button type="button" class="clash-btn" data-replay-clash="1">${T('REPLAY CLASH', '重播碰撞')}</button>`;

  if (ds.phase === 'settled') {
    const p = series.pick;
    const w = ds.winner;
    const winTeam = series[w];
    const adv = nextStageAfter(series);
    const youOk = ds.activePick ? ds.activePick.side === w : null;
    const fableOk = p ? p.side === w : null;
    const vCls = (ok) => (ok === null ? '' : ok ? ' ok' : ' no');
    return `<div class="duel-center" id="duelCenter">
      <div class="clash-score">${series.result.home}–${series.result.away}</div>
      ${adv ? `<div class="clash-advance">${esc(winTeam)} → ${esc(T(adv.en, adv.zh))}</div>` : ''}
      <div class="clash-verdicts">
        <span class="cv-pill${vCls(youOk)}">${T('YOU', '你')} ${ds.activePick ? `${youOk ? '✓' : '✗'} ${esc(series[ds.activePick.side])}` : T('—', '未选')}</span>
        <span class="cv-pill${vCls(fableOk)}">${FABLE_ICON} Fable ${p ? `${fableOk ? '✓' : '✗'} ${esc(series[p.side])} ${esc(p.score)}` : T('no call', '未研判')}</span>
      </div>
      <div class="clash-actions">${replayBtn}${nextBtn}</div>
    </div>`;
  }

  // Forecast phase (unsettled series such as Final before match result)
  const p = series.pick;
  const agree = agreement(series, ds.activePick);
  const probLine = p ? `${pct(p.pWin[0])} · ${pct(p.pWin[1])}` : 'BO' + series.bo;
  return `<div class="duel-center" id="duelCenter">
    <div class="clash-score">${probLine}</div>
    <div class="clash-advance">${p ? `${FABLE_ICON} ${T('FABLE', 'FABLE')} ${esc(series[p.side])} ${esc(p.score)}` : T('FORECAST DUEL', '赛前对峙')}</div>
    <div class="clash-verdicts">
      ${ds.activePick ? `<span class="cv-pill ok">${T('YOUR PICK', '你的选择')} · ${esc(series[ds.activePick.side])}</span>` : ''}
      ${agree ? `<span class="cv-pill${agree === 'agree' ? ' ok' : ''}">${T('VS FABLE', '与 Fable')} · ${agree === 'agree' ? T('AGREE', '一致') : T('SPLIT', '分歧')}</span>` : ''}
    </div>
    <div class="clash-actions">${replayBtn}${nextBtn}</div>
  </div>`;
}

function renderDuelArena(series, { animateReveal = false } = {}) {
  clearClashTimers();
  disposeMountedCards();
  const host = $('duelStage');
  if (!host) return;
  if (!series) {
    host.innerHTML = `<div class="empty">${T('No series scheduled for this stage.', '该赛段尚无赛程。')}</div>`;
    renderDossier(null, null);
    return;
  }

  const ds = duelStatus(series, { picks, replayPicks, spoilerMode });
  const finish = resolveFinish(series.stage, finishPref);
  const finishDef = CARD_FINISHES.find((f) => f.id === finish);
  const homeAce = aceCardModel(series.home, { teamsMap, teamLogos: data?.teamLogos, series, side: 'home', lang });
  const awayAce = aceCardModel(series.away, { teamsMap, teamLogos: data?.teamLogos, series, side: 'away', lang });

  const visualDs = animateReveal ? { ...ds, phase: 'pick', winner: null, loser: null } : ds;

  host.innerHTML = `<div class="duel-arena" id="duelArena" data-series-id="${esc(series.id)}" data-phase="${ds.phase}" style="--left-glow:${esc(homeAce.accent)}2a;--right-glow:${esc(awayAce.accent)}2a">
    <div class="duel-head">
      <div class="duel-stage-tag"><span class="duel-bo">BO${series.bo}</span><span>${esc(stageLabel(series))}</span></div>
      <div class="duel-finish-tag">${esc(T(`${finishDef?.en || finish} FINISH`, `${finishDef?.zh || finish} 材质`))}</div>
    </div>
    <div class="duel-grid">
      ${slotHTML('home', homeAce, series, visualDs)}
      ${centerHTML(series, visualDs)}
      ${slotHTML('away', awayAce, series, visualDs)}
    </div>
    <div class="clash-fx" id="clashFx" aria-hidden="true"></div>
  </div>`;

  // Mount WebGL Sound Atlas cards (lazy-loaded on first entry into #competition)
  const initWin = (side) => (!animateReveal && ds.phase === 'settled' && ds.winner === side ? 1 : 0);
  const initElim = (side) => (!animateReveal && ds.phase === 'settled' && ds.loser === side ? 1 : 0);

  const mountCards = (engine) => {
    if (!engine) return;
    const arena = $('duelArena');
    if (!arena || arena.dataset.seriesId !== series.id) return;
    const homePocket = arena.querySelector('.sa-pocket[data-card-side="home"]');
    const awayPocket = arena.querySelector('.sa-pocket[data-card-side="away"]');
    if (homePocket) {
      mountedHandles.home = engine.mount(homePocket, homeAce, {
        finish, win: initWin('home'), elim: initElim('home'), seed: 2.13,
      });
    }
    if (awayPocket) {
      mountedHandles.away = engine.mount(awayPocket, awayAce, {
        finish, win: initWin('away'), elim: initElim('away'), seed: 9.47,
      });
    }
    if (animateReveal) runClashChoreography(series, ds);
  };

  if (cardEngine) mountCards(cardEngine);
  else if (competitionActivated || animateReveal) {
    competitionActivated = true;
    ensureCardEngine().then(mountCards);
  }

  if (!animateReveal) renderDossier(series, ds);
  else {
    const dos = $('duelDossier');
    if (dos) dos.hidden = true;
  }
}

function spawnClashParticles(accentHex) {
  const fx = $('clashFx');
  if (!fx || reducedMotion()) return;
  fx.innerHTML = '';
  const ring1 = document.createElement('span');
  ring1.className = 'clash-ring';
  const ring2 = document.createElement('span');
  ring2.className = 'clash-ring is-ring2';
  ring2.style.setProperty('--fx-accent', accentHex || '#4be8ff');
  const flash = document.createElement('span');
  flash.className = 'clash-flash';
  fx.append(ring1, ring2, flash);

  const colors = ['#f4dfa0', '#ffffff', accentHex || '#4be8ff', '#4be8ff'];
  for (let i = 0; i < 24; i += 1) {
    const sp = document.createElement('span');
    sp.className = 'clash-spark';
    const ang = (i / 24) * Math.PI * 2 + (Math.random() - 0.5) * 0.22;
    const dist = 84 + Math.random() * 140;
    sp.style.setProperty('--sp-x', `${Math.round(Math.cos(ang) * dist)}px`);
    sp.style.setProperty('--sp-y', `${Math.round(Math.sin(ang) * dist)}px`);
    sp.style.setProperty('--sp-a', `${Math.round((ang * 180) / Math.PI)}deg`);
    sp.style.setProperty('--sp-d', `${Math.round(Math.random() * 85)}ms`);
    sp.style.setProperty('--sp-col', colors[i % colors.length]);
    fx.append(sp);
  }
}

function applyResolvedOutcomeToDOM(series, ds) {
  const arena = $('duelArena');
  if (!arena || arena.dataset.seriesId !== series.id) return;
  arena.dataset.phase = ds.phase;

  for (const side of ['home', 'away']) {
    const slot = arena.querySelector(`.duel-slot[data-side="${side}"]`);
    const pocket = slot?.querySelector('.sa-pocket');
    const btn = slot?.querySelector('.slot-pick-btn');
    if (!slot || !pocket || !btn) continue;

    const outcome = ds.phase === 'settled'
      ? (ds.winner === side ? 'winner' : 'eliminated')
      : ds.activePick?.side === side
        ? 'picked'
        : 'idle';

    slot.dataset.outcome = outcome;
    pocket.classList.remove('is-selectable');
    pocket.removeAttribute('role');
    pocket.removeAttribute('tabindex');
    pocket.classList.toggle('is-picked', ds.activePick?.side === side);

    slot.querySelectorAll('.sa-stamp').forEach((n) => n.remove());
    if (outcome === 'winner' || outcome === 'eliminated') {
      const tmp = document.createElement('div');
      tmp.innerHTML = stampMarkup(outcome, series);
      if (tmp.firstElementChild) pocket.append(tmp.firstElementChild);
    }

    btn.disabled = true;
    btn.className = `slot-pick-btn${outcome === 'winner' ? ' is-win' : outcome === 'eliminated' ? ' is-elim' : ds.activePick?.side === side ? ' is-picked' : ''}`;
    btn.textContent = outcome === 'winner'
      ? (series.stage === 'final' ? T('CHAMPION', '夺冠') : T('ADVANCES', '晋级下一轮'))
      : outcome === 'eliminated'
        ? T('ELIMINATED', '已淘汰')
        : ds.activePick?.side === side
          ? T('YOUR PICK ★', '你的选择 ★')
          : series[side];
  }

  const center = $('duelCenter');
  if (center) {
    const tmp = document.createElement('div');
    tmp.innerHTML = centerHTML(series, ds);
    if (tmp.firstElementChild) center.replaceWith(tmp.firstElementChild);
  }

  if (ds.phase === 'settled') {
    mountedHandles.home?.setOutcome({ win: ds.winner === 'home' ? 1 : 0, elim: ds.loser === 'home' ? 1 : 0 });
    mountedHandles.away?.setOutcome({ win: ds.winner === 'away' ? 1 : 0, elim: ds.loser === 'away' ? 1 : 0 });
  } else {
    const fav = series.pick?.side || ds.activePick?.side;
    mountedHandles.home?.setOutcome({ win: fav === 'home' ? 0.45 : 0, elim: 0 });
    mountedHandles.away?.setOutcome({ win: fav === 'away' ? 0.45 : 0, elim: 0 });
  }

  renderDossier(series, ds);
  renderStageBar();
  renderMatchRail();
  renderBracket();
  renderRecord();
}

function runClashChoreography(series, ds) {
  const token = ++clashToken;
  clearClashTimers();
  const arena = $('duelArena');
  if (!arena) return;

  if (reducedMotion()) {
    applyResolvedOutcomeToDOM(series, ds);
    return;
  }

  const winCode = ds.winner ? series[ds.winner] : (ds.activePick ? series[ds.activePick.side] : series.home);
  const winAccent = teamTheme(winCode).accent;

  // Phase 1: Wind-up outward lean
  arena.classList.remove('is-impact', 'is-shake');
  arena.classList.add('is-windup');
  mountedHandles.home?.nudgeTilt(0.75, -0.2);
  mountedHandles.away?.nudgeTilt(-0.75, -0.2);

  // Phase 2: High-velocity center collision + shockwave + sparks + WebGL impact flash
  clashTimers.push(setTimeout(() => {
    if (token !== clashToken) return;
    arena.classList.remove('is-windup');
    arena.classList.add('is-impact', 'is-shake');
    mountedHandles.home?.pulseImpact();
    mountedHandles.away?.pulseImpact();
    spawnClashParticles(winAccent);
  }, 240));

  // Phase 3: Rebound into Winner Gold-Prism Ascension & Loser Grayscale Elimination
  clashTimers.push(setTimeout(() => {
    if (token !== clashToken) return;
    arena.classList.remove('is-impact');
    mountedHandles.home?.nudgeTilt(0, 0);
    mountedHandles.away?.nudgeTilt(0, 0);
    applyResolvedOutcomeToDOM(series, ds);
  }, 430));

  // Phase 4: Clean up impact shake & particles
  clashTimers.push(setTimeout(() => {
    if (token !== clashToken) return;
    arena.classList.remove('is-shake');
    const fx = $('clashFx');
    if (fx) fx.innerHTML = '';
  }, 1150));
}

/* ---------- Compact Match Dossier (below Duel Arena) ---------- */
function triadHTML(s, p) {
  if (!(s.bo > 1) || !Number.isFinite(p.pDecider)) return '';
  const cell = (label, v, cls) => `<span class="${cls}"><i>${label}</i><b>${pct(v)}</b></span>`;
  return `<div class="wdl">${cell(esc(s.home), p.pWin[0], 'h')}${cell(T('DECIDER', '打满'), p.pDecider, 'd')}${cell(esc(s.away), p.pWin[1], 'a')}</div>`;
}

function scoreBarHTML(s, p) {
  if (!p.scores) return '';
  const margin = (k) => { const [h, a] = k.split('-').map(Number); return h - a; };
  const rows = Object.entries(p.scores).sort((x, y) => margin(y[0]) - margin(x[0]));
  const label = rows.map(([k, v]) => `${k} ${pct(v)}`).join(' · ');
  return `<div class="sbar" role="img" aria-label="${esc(`${T('Scoreline', '比分分布')} (${s.home}–${s.away}): ${label}`)}" title="${esc(label)}">${rows.map(([k, v]) =>
    `<span class="seg ${margin(k) > 0 ? 'h' : 'a'}" style="flex:${v}">${v >= 0.1 ? `<em>${k}</em>` : ''}</span>`).join('')}</div><div class="sleg">${esc(label)}</div>`;
}

function extremesHTML(s) {
  const side = (code) => {
    const t = teamsMap.get(code);
    if (!t || !(t.players || t.tactics)) return '';
    const why = (x) => { const r = T(x.reason_en, x.reason_zh); return r ? `<p>${esc(r)}</p>` : ''; };
    const player = (x, up) => (x ? `<li class="${up ? 'up' : 'dn'}"><i>${up ? T('STRONGEST PLAYER', '最强选手') : T('WEAKEST PLAYER', '最弱选手')}</i><b>${esc(x.player)}</b> <small>${esc(String(x.role || '').toUpperCase())}</small>${why(x)}</li>` : '');
    const tactic = (x, up) => {
      if (!x) return '';
      const [en, zh] = TACTIC_LABEL[x.key] || [x.key, x.key];
      return `<li class="${up ? 'up' : 'dn'}"><i>${up ? T('STRONGEST TACTIC', '最强战术点') : T('WEAKEST TACTIC', '最弱战术点')}</i><b>${esc(T(en, zh))}</b> <small>${esc(x.value)}</small>${why(x)}</li>`;
    };
    return `<div class="ext-team"><h4>${crestHTML(code, 'sm')}${esc(code)}</h4><ul>${player(t.players?.best, true)}${player(t.players?.worst, false)}${tactic(t.tactics?.best, true)}${tactic(t.tactics?.worst, false)}</ul></div>`;
  };
  const body = side(s.home) + side(s.away);
  return body ? `<details class="ext"><summary>${T('Team aces and weak spots', '双方强弱点拆解')}</summary><div class="ext-grid">${body}</div></details>` : '';
}

function renderDossier(series, ds) {
  const host = $('duelDossier');
  if (!host) return;
  if (!series || !ds || ds.phase === 'pick') {
    host.hidden = true;
    host.innerHTML = '';
    return;
  }
  const p = series.pick;
  const factors = ((lang === 'zh' ? series.factors_zh : series.factors_en) || []).slice(0, 3);
  const mk = series.market && p
    ? `<div class="mkt">market · ${pct(series.market.pWin[pickIdx(p)])}${Number.isFinite(series.market.liquidity) ? ` (${Math.round(series.market.liquidity).toLocaleString('en-US')} USD)` : ''}</div>`
    : '';
  const ext = extremesHTML(series);

  if (!p && !factors.length && !ext) {
    host.hidden = true;
    host.innerHTML = '';
    return;
  }

  host.hidden = false;
  host.innerHTML = `${p ? `<div class="dos-top">
    <div class="dos-block">
      <div class="dos-kicker">${FABLE_ICON} ${T('FABLE PRE-MATCH MODEL', 'FABLE 赛前模型')} · ${esc(series[p.side])} ${pct(p.pWin[pickIdx(p)])}</div>
      <div class="fprob"><span>${esc(series.home)} ${pct(p.pWin[0])}</span><i class="pbar"><b style="--w:${p.pWin[0] * 100}%"></b></i><span>${pct(p.pWin[1])} ${esc(series.away)}</span></div>
      <div class="fodds"><span>${T('Implied', '隐含赔率')} ${Number(p.oddsImplied[0]).toFixed(2)} · ${Number(p.oddsImplied[1]).toFixed(2)}</span><span>${T('Most likely', '最可能比分')} <b>${esc(p.score)}</b> ${pct(p.pScore)}</span></div>
      ${triadHTML(series, p)}
      ${scoreBarHTML(series, p)}
      ${mk}
    </div>
    <div class="dos-block">
      <div class="dos-kicker">${T('KEY MATCHUP FACTORS', '胜负关键因子')}</div>
      ${factors.length ? `<ul class="ffac">${factors.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>` : `<p class="mkt">${esc(T(series.reason_en, series.reason_zh))}</p>`}
    </div>
  </div>` : ''}${ext}`;
}

/* ---------- User Actions ---------- */
function selectSeries(id, { replay = false } = {}) {
  const s = seriesById(id);
  if (!s) return;
  activeSeriesId = s.id;
  if (!showBracket) {
    const idx = stages.findIndex((st) => st.matches.some((m) => m.id === s.id));
    if (idx >= 0) activeStageIdx = idx;
  }
  renderStageBar();
  renderMatchRail();
  renderBracket();
  renderDuelArena(s, { animateReveal: replay });
}

function handlePickSide(side) {
  competitionActivated = true;
  const s = seriesById(activeSeriesId);
  if (!s) return;
  const dsBefore = duelStatus(s, { picks, replayPicks, spoilerMode });
  if (dsBefore.phase !== 'pick') return;

  const now = Date.now();
  // Authentic pre-match pick when before kickoff and unsettled; otherwise stored in replayPicks.
  const nextLive = chooseAndReveal(picks, s, side, now);
  if (nextLive !== picks) {
    picks = nextLive;
    savePicks(storage, picks);
  } else {
    replayPicks = recordReplayPick(replayPicks, s.id, side, now);
    saveReplayPicks(storage, replayPicks);
  }
  renderControls();

  const dsAfter = duelStatus(s, { picks, replayPicks, spoilerMode });
  runClashChoreography(s, dsAfter);
}

function setCardFinish(pref) {
  if (finishPref === pref) return;
  finishPref = pref;
  saveFinishPref(storage, pref);
  renderControls();
  const s = seriesById(activeSeriesId);
  if (!s) return;
  const concrete = resolveFinish(s.stage, finishPref);
  const finishDef = CARD_FINISHES.find((f) => f.id === concrete);
  const tag = document.querySelector('.duel-finish-tag');
  if (tag) tag.textContent = T(`${finishDef?.en || concrete} FINISH`, `${finishDef?.zh || concrete} 材质`);
  mountedHandles.home?.setFinish(concrete);
  mountedHandles.away?.setFinish(concrete);
}

function setSpoilerMode(mode) {
  if (spoilerMode === mode) return;
  spoilerMode = mode;
  saveSpoilerMode(storage, mode);
  renderControls();
  renderStageBar();
  renderMatchRail();
  renderBracket();
  renderDuelArena(seriesById(activeSeriesId));
}

function wireDuelInteractions() {
  $('stageBar')?.addEventListener('click', (e) => {
    const br = e.target.closest('[data-bracket-toggle]');
    if (br) {
      showBracket = !showBracket;
      if (showBracket) {
        const current = seriesById(activeSeriesId);
        if (!current || current.stage === 'swiss') {
          const fallback = bracket.final[0] || bracket.sf[0] || bracket.qf[0];
          if (fallback) activeSeriesId = fallback.id;
        }
      }
      renderStageBar();
      renderMatchRail();
      renderBracket();
      renderDuelArena(seriesById(activeSeriesId));
      return;
    }
    const pill = e.target.closest('[data-stage-idx]');
    if (!pill) return;
    showBracket = false;
    activeStageIdx = Number(pill.dataset.stageIdx);
    const list = stages[activeStageIdx]?.matches || [];
    const pickable = list.find((m) => duelStatus(m, { picks, replayPicks, spoilerMode }).phase === 'pick');
    activeSeriesId = (pickable || list[0])?.id || null;
    renderStageBar();
    renderMatchRail();
    renderBracket();
    renderDuelArena(seriesById(activeSeriesId));
  });

  $('spoilerToggle')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-spoiler]');
    if (btn) setSpoilerMode(btn.dataset.spoiler);
  });

  $('finishPicker')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-finish]');
    if (btn) setCardFinish(btn.dataset.finish);
  });

  $('matchRail')?.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-series-id]');
    if (chip) selectSeries(chip.dataset.seriesId);
  });

  $('bracketHost')?.addEventListener('click', (e) => {
    const node = e.target.closest('[data-series-id]');
    if (node) selectSeries(node.dataset.seriesId);
  });

  $('duelStage')?.addEventListener('click', (e) => {
    const flip = e.target.closest('[data-flip-side]');
    if (flip) {
      e.stopPropagation();
      const side = flip.dataset.flipSide;
      const pocket = $('duelArena')?.querySelector(`.sa-pocket[data-card-side="${side}"]`);
      pocket?.classList.toggle('is-flipped');
      cardEngine?.wake();
      return;
    }
    const replay = e.target.closest('[data-replay-clash]');
    if (replay) {
      const s = seriesById(activeSeriesId);
      if (s) renderDuelArena(s, { animateReveal: true });
      return;
    }
    const jump = e.target.closest('[data-jump-series]');
    if (jump) {
      selectSeries(jump.dataset.jumpSeries);
      return;
    }
    const pickBtn = e.target.closest('[data-pick-side]');
    if (pickBtn && !pickBtn.disabled) {
      handlePickSide(pickBtn.dataset.pickSide);
      return;
    }
    const pocket = e.target.closest('.sa-pocket.is-selectable');
    if (pocket) handlePickSide(pocket.dataset.cardSide);
  });

  $('duelStage')?.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const pocket = e.target.closest('.sa-pocket.is-selectable');
    if (!pocket || e.target !== pocket) return;
    e.preventDefault();
    handlePickSide(pocket.dataset.cardSide);
  });

  $('resetBlind')?.addEventListener('click', () => {
    replayPicks = {};
    saveReplayPicks(storage, replayPicks);
    spoilerMode = 'blind';
    saveSpoilerMode(storage, 'blind');
    renderControls();
    renderStageBar();
    renderMatchRail();
    renderBracket();
    renderDuelArena(seriesById(activeSeriesId));
    renderRecord();
  });
}

/* ---------- Hero / Sidebar / Countdown ---------- */
function renderHero() {
  const patch = $('patch');
  if (patch && data.patch) patch.textContent = String(data.patch);
  const prov = $('prov');
  if (prov) {
    const badge = buildProvenanceBadge({ updatedAt: data.updated, version: data.version, lang });
    prov.className = `w-prov prov-${badge.tier}`;
    prov.textContent = badge.text;
  }
}

function tick() {
  const now = Date.now();
  const cd = $('countdown');
  const label = $('statusLabel');
  if (cd && data) {
    const nk = nextKickoff(data.series, now);
    if (nk) {
      if (label) label.textContent = T('NEXT SERIES', '下一场');
      cd.textContent = `${fmtLocal(nk)} · ${fmtDur(Date.parse(nk) - now)}`;
    } else {
      const settled = (data.series || []).filter((s) => s.result).length;
      const total = (data.series || []).length;
      if (label) label.textContent = T('TOURNAMENT', '赛事进度');
      cd.textContent = T(`${settled}/${total} PLAYED`, `已赛 ${settled}/${total}`);
    }
  }
}

/* ---------- Panels (Sidebar Tabs) ---------- */
const PANELS = ['cards', 'odds', 'mvp', 'swiss', 'meta'];
function setPanel(id, { focus = false } = {}) {
  const panel = PANELS.includes(id) ? id : 'cards';
  for (const key of PANELS) {
    const tab = $(`tab-${key}`);
    const on = key === panel;
    tab?.setAttribute('aria-selected', String(on));
    if (tab) tab.tabIndex = on ? 0 : -1;
    const panelEl = $(key);
    if (panelEl) panelEl.hidden = !on;
    if (on && focus) tab?.focus();
  }
  if (panel === 'mvp') loadFallbackPhotos();
  if (location.hash.slice(1) !== panel) history.replaceState(null, '', `#${panel}`);
}

function wirePanels() {
  const nav = document.querySelector('.w-nav');
  if (!nav) return;
  nav.addEventListener('click', (e) => {
    const tab = e.target.closest('[role="tab"]');
    if (tab) setPanel(tab.dataset.panel);
  });
  nav.addEventListener('keydown', (e) => {
    const i = PANELS.indexOf(document.activeElement?.dataset?.panel);
    if (i < 0) return;
    const delta = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (delta) { setPanel(PANELS[(i + delta + PANELS.length) % PANELS.length], { focus: true }); e.preventDefault(); }
    else if (e.key === 'Home' || e.key === 'End') { setPanel(PANELS[e.key === 'Home' ? 0 : PANELS.length - 1], { focus: true }); e.preventDefault(); }
  });
  window.addEventListener('hashchange', () => {
    const id = location.hash.slice(1);
    if (PANELS.includes(id)) setPanel(id);
  });
  if (PANELS.includes(location.hash.slice(1))) setPanel(location.hash.slice(1));
}

function renderMini() {
  if (!data) return;
  const you = combinedUserRecord(data.series, picks, replayPicks);
  const fab = fableRecord(data.series);
  const miniRec = $('miniRec');
  if (miniRec) miniRec.textContent = `${you.hits}/${you.judged} · ${fab.hits}/${fab.judged}`;
  const top = activeTitleOdds(data.champion, 3);
  const miniTop = $('miniTop');
  if (miniTop) {
    miniTop.innerHTML = top.map((c) => `<li><span>${esc(c.team)}</span><span>${pct1(c.prob)}${Number.isFinite(c.oddsImplied) ? ` · <b>${c.oddsImplied.toFixed(2)}×</b>` : ''}</span></li>`).join('');
  }
}

/* ---------- Record / Champion / MVP / Swiss / Meta ---------- */
function renderRecord() {
  if (!data) return;
  renderMini();
  const you = combinedUserRecord(data.series, picks, replayPicks);
  const fab = fableRecord(data.series);
  const brier = Number.isFinite(data.record?.brier) ? data.record.brier : fab.brier;
  const kv = (b, l) => `<div class="rkv"><b>${b}</b><i>${l}</i></div>`;
  const cols = $('recordCols');
  if (cols) {
    cols.innerHTML =
      `<div class="rcol you"><h3>${T('YOU', '你')}</h3><div class="rgrid">${kv(you.judged, T('judged', '已判'))}${kv(you.hits, T('hits', '命中'))}${kv(`${you.rate}%`, T('hit rate', '命中率'))}${kv(you.streak, T('streak', '连胜'))}</div></div>` +
      `<div class="rcol fable"><h3>${FABLE_ICON} Fable 5.1 Max</h3><div class="rgrid">${kv(fab.judged, T('judged', '已判'))}${kv(fab.hits, T('hits', '命中'))}${kv(`${fab.rate}%`, T('hit rate', '命中率'))}${kv(`${fab.exact} ⭐`, T('exact score', '比分全中'))}${kv(Number(brier).toFixed(3), 'Brier')}</div></div>`;
  }
  const rec = data.record;
  const html = rec?.log?.length
    ? renderTrackRecordHTML({ ...rec, note_en: rec.note_en ?? '', note_zh: rec.note_zh ?? '' }, {
      T, fableIcon: FABLE_ICON, exactLabel: { en: 'exact series score', zh: '比分全中' }, logLimit: 12, title: { en: 'FABLE LOG', zh: 'FABLE 记录' },
    })
    : null;
  const log = $('recordLog');
  if (log) log.innerHTML = html || '';
}

const oddsHTML = (odds) => (Number.isFinite(odds) ? `<span class="odds">${odds.toFixed(2)}× <i>${T('implied', '隐含')}</i></span>` : '');
const initials = (name) => String(name || '?').replace(/[^A-Za-z0-9]/g, '').slice(0, 2).toUpperCase() || '?';

function renderChampion() {
  const fl = new Map((data.fearless || []).map((f) => [f.team, f]));
  const rows = (data.champion || []).slice().sort((a, b) => b.prob - a.prob);
  const host = $('championList');
  if (!host) return;
  host.innerHTML = rows.map((c) => {
    const f = fl.get(c.team);
    const chips = f?.champs?.length
      ? `<div class="chips">${f.champs.map((ch) => `<img src="${CHAMP_ICON(ch.slug)}" alt="${esc(ch.name)}" title="${esc(ch.name)}" loading="lazy" decoding="async" width="28" height="28">`).join('')}</div>`
      : '';
    const fear = f ? `<div class="fear"><span class="depth">${T('Fearless pool', '无畏征召英雄池')} · ${esc(f.depth)}</span>${chips}${f.note_en ? `<span class="fnote">${esc(T(f.note_en, f.note_zh))}</span>` : ''}</div>` : '';
    return `<div class="prow"><div class="prow-h">${crestHTML(c.team)}<b>${esc(c.team)}</b><span class="pv">${pct1(c.prob)}</span>${oddsHTML(c.oddsImplied)}${c.market != null ? `<small>market ${pct1(c.market)}</small>` : ''}</div><i class="pbar"><b style="--w:${Math.max(0, Math.min(100, c.prob))}%"></b></i>${c.reason_en ? `<p class="why">${esc(T(c.reason_en, c.reason_zh))}</p>` : ''}${fear}</div>`;
  }).join('') || `<div class="empty">${T('Champion odds arrive with the first data run.', '夺冠概率将随首批数据发布。')}</div>`;
}

let remotePhotoFor = null;
function loadFallbackPhotos() {
  if (remotePhotoFor) return;
  import('../lib/worldsPlayerPhotos.js').then((m) => { remotePhotoFor = m.photoFor; if (data) renderMvp(); });
}

function mvpPhotoHTML(player) {
  const local = playerCardPortraitUrl(player);
  const src = local || remotePhotoFor?.(player)?.src;
  return src
    ? `<img class="mvp-ph" src="${esc(src)}" alt="" width="52" height="52" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-fallback="${esc(initials(player))}">`
    : `<span class="mvp-ph ph" aria-hidden="true">${esc(initials(player))}</span>`;
}

function renderMvp() {
  const rows = (data.mvp || []).slice().sort((a, b) => b.prob - a.prob).slice(0, 6);
  const host = $('mvpList');
  if (!host) return;
  host.innerHTML = rows.map((m) =>
    `<div class="prow"><div class="prow-h">${mvpPhotoHTML(m.player)}${crestHTML(m.teamCode, 'sm')}<b>${esc(m.player)}</b><span class="tc">${esc(m.teamCode)}</span><span class="pv">${pct1(m.prob)}</span>${oddsHTML(m.oddsImplied)}${m.market != null ? `<small>market ${pct1(m.market)}</small>` : ''}</div><i class="pbar"><b style="--w:${Math.max(0, Math.min(100, m.prob))}%"></b></i>${m.basis_en ? `<p class="why">${esc(T(m.basis_en, m.basis_zh))}</p>` : ''}</div>`,
  ).join('') || `<div class="empty">${T('MVP candidates appear once the market names players.', 'MVP 候选将在市场公布选手后出现。')}</div>`;
}

function renderSwiss() {
  const rows = (data.swiss || []).slice().sort((a, b) => b.w - a.w || a.l - b.l || String(a.team).localeCompare(String(b.team)));
  const groups = [3, 2, 1, 0].map((w) => ({ w, teams: rows.filter((t) => t.w === w) })).filter((g) => g.teams.length);
  const badge = (status) => (status === 'advanced' ? T('ADVANCED', '晋级') : status === 'eliminated' ? T('ELIMINATED', '出局') : T('IN PLAY', '进行中'));
  const host = $('swissGroups');
  if (!host) return;
  host.innerHTML = groups.map((g) => {
    const label = [...new Set(g.teams.map((t) => `${t.w}-${t.l}`))].join(' / ');
    return `<div class="sgroup"><h3>${label}</h3>${g.teams.map((t) => `<div class="srow ${esc(t.status)}">${crestHTML(t.team, 'sm')}<b>${esc(t.team)}</b><span class="wl">${t.w}–${t.l}</span><span class="sbadge">${badge(t.status)}</span></div>`).join('')}</div>`;
  }).join('') || `<div class="empty">${T('Standings arrive with the first data run.', '积分表将随首批数据发布。')}</div>`;
}

function renderMeta() {
  const fmt = (v) => (Number.isFinite(v) ? (v <= 1 ? pct1(v * 100) : pct1(v)) : esc(v ?? '—'));
  const rows = (data.meta || []).slice(0, 12);
  const host = $('metaBody');
  if (!host) return;
  host.innerHTML = rows.map((m) =>
    `<tr><th scope="row"><span class="champ"><img class="cav" src="${esc(DDRAGON_ICON(m.key || championKey(m.champ)))}" alt="" width="32" height="32" loading="lazy" decoding="async" data-fallback="${esc(String(m.champ).slice(0, 1))}">${esc(m.champ)}</span></th><td>${esc(m.picks ?? '—')}</td><td>${esc(m.bans ?? '—')}</td><td>${fmt(m.presence)}</td><td>${fmt(m.winrate)}</td></tr>`,
  ).join('') || `<tr><td colspan="5" class="empty">${T('Meta table arrives with the first data run.', 'Meta 表将随首批数据发布。')}</td></tr>`;
}

function renderAll() {
  renderHero();
  renderControls();
  renderStageBar();
  renderMatchRail();
  renderBracket();
  renderDuelArena(seriesById(activeSeriesId));
  renderRecord();
  renderChampion();
  renderMvp();
  renderSwiss();
  renderMeta();
  tick();
}

let tournamentRequested = false;
function loadTournament() {
  if (tournamentRequested) return;
  tournamentRequested = true;
  competitionActivated = true;
  ensureCardEngine().then((engine) => {
    if (engine && data && !mountedHandles.home) renderDuelArena(seriesById(activeSeriesId));
  });
  void load();
}

function observeCompetitionEntry() {
  const comp = $('competition');
  if (!comp) {
    loadTournament();
    return;
  }
  const hash = location.hash.slice(1);
  if (hash === 'competition' || PANELS.includes(hash) || !('IntersectionObserver' in window)) {
    loadTournament();
    return;
  }
  const io = new IntersectionObserver((entries) => {
    if (entries.some((e) => e.isIntersecting)) {
      io.disconnect();
      comp.removeEventListener('focusin', loadTournament);
      loadTournament();
    }
  }, { rootMargin: '1200px 0px' });
  comp.addEventListener('focusin', loadTournament, { once: true });
  comp.addEventListener('pointerdown', loadTournament, { once: true });
  window.addEventListener('hashchange', () => {
    const h = location.hash.slice(1);
    if (h === 'competition' || PANELS.includes(h)) loadTournament();
  });
  io.observe(comp);
}

async function load() {
  try {
    data = await fetchJson('worlds');
  } catch (err) {
    console.warn('[worlds] data unavailable', err);
    const stage = $('duelStage');
    if (stage) stage.innerHTML = `<div class="empty">${T('Worlds data failed to load. Refresh to retry.', '赛事数据加载失败，请刷新重试。')}</div>`;
    return;
  }
  teamsMap = new Map((data.teams || []).map((t) => [t.team, t]));
  stages = buildStages(data.series);
  bracket = buildKnockoutBracket(data.series);
  const initial = defaultDuelTarget(stages, { picks, replayPicks, spoilerMode });
  activeStageIdx = initial.stageIndex;
  activeSeriesId = initial.seriesId;
  renderAll();
  setInterval(tick, 1000);
}

/* ---------- Boot ---------- */
wirePanels();
wireDuelInteractions();
observeCompetitionEntry();

// Fallback broken images (champion / player thumbnails) gracefully
document.addEventListener('error', (e) => {
  const img = e.target;
  if (!(img instanceof HTMLImageElement) || !img.dataset.fallback) return;
  const sp = document.createElement('span');
  sp.className = `${img.className} ph`;
  sp.setAttribute('aria-hidden', 'true');
  sp.textContent = img.dataset.fallback;
  img.replaceWith(sp);
}, true);

window.addEventListener('afflatus-lang', (e) => {
  lang = e.detail || getLocale('en');
  if (data) renderAll();
});
