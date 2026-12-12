import { describe, it, expect } from 'vitest';
import {
  CARD_FINISHES,
  aceCardModel,
  activeTitleOdds,
  buildKnockoutBracket,
  combinedUserRecord,
  defaultDuelTarget,
  duelStatus,
  finishThickness,
  loadFinishPref,
  loadReplayPicks,
  loadSpoilerMode,
  nextStageAfter,
  recordReplayPick,
  resolveFinish,
  saveFinishPref,
  saveReplayPicks,
  saveSpoilerMode,
  winnerSide,
} from '../src/lib/worldsDuel.js';
import { buildStages } from '../src/lib/worldsStages.js';
import { playerCardPortraitUrl, teamLogoUrl } from '../src/lib/worldsCardAssets.js';

function memStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, v),
  };
}

describe('worldsDuel finish mapping & persistence', () => {
  it('auto-maps stage stakes to Sound Atlas finishes and respects explicit overrides', () => {
    expect(resolveFinish('final', 'auto')).toBe('holo');
    expect(resolveFinish('sf', 'auto')).toBe('chrome');
    expect(resolveFinish('qf', 'auto')).toBe('chrome');
    expect(resolveFinish('swiss', 'auto')).toBe('acrylic');
    expect(resolveFinish('final', 'vhs')).toBe('vhs');
    expect(resolveFinish('swiss', 'lenticular')).toBe('lenticular');
    expect(CARD_FINISHES.map((f) => f.id)).toEqual(['auto', 'holo', 'chrome', 'lenticular', 'vhs', 'acrylic']);
    expect(finishThickness('acrylic')).toBeGreaterThan(finishThickness('holo'));
  });

  it('round-trips finish preference, spoiler mode, and replay picks safely', () => {
    const s = memStorage();
    expect(loadFinishPref(s)).toBe('auto');
    expect(saveFinishPref(s, 'chrome')).toBe(true);
    expect(loadFinishPref(s)).toBe('chrome');
    expect(saveFinishPref(s, 'invalid')).toBe(false);

    expect(loadSpoilerMode(s)).toBe('blind');
    saveSpoilerMode(s, 'results');
    expect(loadSpoilerMode(s)).toBe('results');

    const next = recordReplayPick({}, 'qf1-tes-ig', 'away', 1700000000000);
    saveReplayPicks(s, next);
    expect(loadReplayPicks(s)['qf1-tes-ig']).toMatchObject({ side: 'away', revealed: true });
  });
});

describe('duelStatus & combinedUserRecord', () => {
  const settledSeries = {
    id: 'sf2-blg-t1',
    stage: 'sf',
    bo: 5,
    kickoff: '2026-11-08T18:00:00Z',
    home: 'BLG',
    away: 'T1',
    result: { home: 3, away: 1, games: [] },
    pick: null,
  };
  const openSeries = {
    id: 'f-blg-gen',
    stage: 'final',
    bo: 5,
    kickoff: '2026-11-14T19:00:00Z',
    home: 'BLG',
    away: 'GEN',
    result: null,
    pick: { side: 'away', pWin: [0.453, 0.547], score: '1-3' },
  };

  it('hides settled results in blind mode until picked, then reveals winner & loser', () => {
    const before = duelStatus(settledSeries, { spoilerMode: 'blind' });
    expect(before.phase).toBe('pick');
    expect(before.winner).toBeNull();

    const replay = recordReplayPick({}, settledSeries.id, 'home', Date.now());
    const after = duelStatus(settledSeries, { replayPicks: replay, spoilerMode: 'blind' });
    expect(after.phase).toBe('settled');
    expect(after.winner).toBe('home');
    expect(after.loser).toBe('away');
    expect(after.pickKind).toBe('replay');
  });

  it('reveals settled outcomes immediately in results mode', () => {
    const res = duelStatus(settledSeries, { spoilerMode: 'results' });
    expect(res.phase).toBe('settled');
    expect(res.winner).toBe('home');
    expect(res.loser).toBe('away');
  });

  it('moves unsettled series from pick to forecast after choosing', () => {
    expect(duelStatus(openSeries, { spoilerMode: 'blind' }).phase).toBe('pick');
    const replay = recordReplayPick({}, openSeries.id, 'home', Date.now());
    expect(duelStatus(openSeries, { replayPicks: replay, spoilerMode: 'blind' }).phase).toBe('forecast');
    expect(duelStatus(openSeries, { spoilerMode: 'results' }).phase).toBe('forecast');
  });

  it('merges live picks over replay picks for combinedUserRecord', () => {
    const rec = combinedUserRecord(
      [settledSeries, openSeries],
      {},
      { 'sf2-blg-t1': { side: 'home', revealed: true } },
    );
    expect(rec).toEqual({ judged: 1, hits: 1, rate: 100, streak: 1, liveJudged: 0 });
  });
});

describe('aceCardModel, bracket, and assets', () => {
  it('uses KP% instead of DPM for support aces and resolves local WebP assets', () => {
    const teamsMap = new Map([
      ['T1', {
        team: 'T1',
        players: {
          best: {
            player: 'Keria',
            role: 'sup',
            score: 1.733,
            stats: { kda: 6.5, dpm: 213, kp: 81.3, gd15: 258 },
            reason_en: 'Keria led support impact.',
            reason_zh: 'Keria 辅助表现最佳。',
          },
        },
        tactics: { best: { key: 'FT%', value: '75%', pct: 0.9 } },
      }],
    ]);
    const card = aceCardModel('T1', {
      teamsMap,
      series: { id: 'sf2-blg-t1', stage: 'sf', bo: 5, pick: { pWin: [0.4, 0.6] } },
      side: 'away',
      lang: 'en',
    });
    expect(card.name).toBe('Keria');
    expect(card.stats[1]).toEqual(['81%', 'KP%']);
    expect(card.portraitUrl).toBe('/assets/worlds-cards/players/keria.webp');
    expect(card.logoUrl).toBe('/assets/worlds-cards/teams/t1.webp');
    expect(playerCardPortraitUrl('JiaQi')).toBe('/assets/worlds-cards/players/jiaqi.webp');
    expect(teamLogoUrl('BLG')).toBe('/assets/worlds-cards/teams/blg.webp');
  });

  it('orders knockout bracket QFs to align with SF feeders and filters 0% title odds', () => {
    const list = [
      { id: 'qf1', stage: 'qf', kickoff: '2026-11-01T10:00Z', home: 'TES', away: 'IG', result: { home: 1, away: 3 } },
      { id: 'qf2', stage: 'qf', kickoff: '2026-11-02T10:00Z', home: 'DK', away: 'BLG', result: { home: 0, away: 3 } },
      { id: 'qf3', stage: 'qf', kickoff: '2026-11-03T10:00Z', home: 'GEN', away: 'LYON', result: { home: 3, away: 0 } },
      { id: 'qf4', stage: 'qf', kickoff: '2026-11-04T10:00Z', home: 'KC', away: 'T1', result: { home: 1, away: 3 } },
      { id: 'sf1', stage: 'sf', kickoff: '2026-11-07T10:00Z', home: 'IG', away: 'GEN', result: { home: 0, away: 3 } },
      { id: 'sf2', stage: 'sf', kickoff: '2026-11-08T10:00Z', home: 'BLG', away: 'T1', result: { home: 3, away: 1 } },
      { id: 'f1', stage: 'final', kickoff: '2026-11-14T10:00Z', home: 'BLG', away: 'GEN', result: null },
    ];
    const br = buildKnockoutBracket(list);
    expect(br.qf.slice(0, 2).map((m) => m.id)).toEqual(['qf1', 'qf3']);
    expect(br.qf.slice(2, 4).map((m) => m.id)).toEqual(['qf2', 'qf4']);
    expect(winnerSide(br.sf[0])).toBe('away');
    expect(nextStageAfter(br.qf[0])?.key).toBe('sf');
    expect(nextStageAfter(br.sf[0])?.key).toBe('final');
    expect(nextStageAfter(br.final[0])?.key).toBe('champion');

    const stages = buildStages(list);
    expect(defaultDuelTarget(stages, { spoilerMode: 'blind' }).seriesId).toBe('f1');

    const contenders = activeTitleOdds([
      { team: 'GEN', prob: 54.8 },
      { team: 'BLG', prob: 45.2 },
      { team: 'DK', prob: 0 },
      { team: 'T1', prob: 0 },
    ], 3);
    expect(contenders.map((c) => c.team)).toEqual(['GEN', 'BLG']);
  });
});
