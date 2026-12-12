import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { sourceById } from '../src/config/electionSources.js';
import { collectOnce, directoryTransport } from '../scripts/elections/collector.mjs';
import { parseVecFeed } from '../scripts/elections/vec-adapter.mjs';
import { withVicSwing } from '../scripts/elections/vic-swing.mjs';
import { contestXml, feedXml, lowerName, regionXml, zipOf } from '../tests/helpers/electionFixtures.js';
import { civicHouse, civicRegion, civicSenate } from '../tests/helpers/civicFixture.js';

const HUB = '/en/elections.html';
const NOW = new Date('2026-11-04T22:00:00+11:00');

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(NOW);
  // The US pages read civicAPI from the browser. Tests never reach it: unrouted, it fails, and the page stays a preview.
  await page.route('https://civicapi.org/**', (route) => route.abort());
});

const console_ = (query) => `${HUB}?${query}`;
const noOverflow = async (page) => {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
};
// Race table cells whose text is cut off (wider than the cell shows).
const cutCells = (page) => page.locator('.el-table').evaluate((table) => [...table.querySelectorAll('th, td')]
  .filter((cell) => cell.scrollWidth > cell.clientWidth + 1).map((cell) => cell.textContent.trim()));
// The results header is one row: the switcher, the office toggle and the source strip share a centre line.
const headerOnOneRow = async (page) => {
  const centres = await page.locator('.el-command').evaluate((bar) => [...bar.querySelectorAll('.el-events ul, .el-seg, .el-strip')]
    .map((element) => element.getBoundingClientRect()).map((box) => box.top + box.height / 2));
  expect(centres.length).toBeGreaterThanOrEqual(2);
  for (const centre of centres) expect(Math.abs(centre - centres[0])).toBeLessThanOrEqual(2);
};

// The drawer fades in over 160ms. Measuring mid-flight reports a shifted box and false low contrast.
const settled = (page) => page.evaluate(() => Promise.all((document.getElementById('el-drawer')?.getAnimations() || []).map((animation) => animation.finished)));

test.describe('Elections hub', () => {
  test('leads with Victoria, renders chamber silhouettes and lists the other four events', async ({ page }) => {
    await page.goto(HUB);
    await expect(page.locator('h1')).toContainText('ELECTIONS');
    await expect(page.locator('.el-next h2')).toHaveText('Victoria votes on Saturday 28 November');
    await expect(page.locator('.el-countdown strong')).toHaveText('24');
    await expect(page.locator('.el-card')).toHaveCount(4);
    await expect(page.locator('.el-mini-chamber')).toHaveCount(5);
    await expect(page.locator('.el-strip b')).toHaveText('Preview');
    await noOverflow(page);
  });

  test('never claims a result for the US midterms', async ({ page }) => {
    await page.goto(HUB);
    await expect(page.locator('.el-card').first()).toContainText('no verified results loaded');
    await expect(page.locator('#el-view')).not.toContainText(/uncalled|won\b|winner/i);
  });

  test('opens the Victoria console and returns', async ({ page }) => {
    await page.goto(HUB);
    await page.locator('.el-next a.el-btn').click();
    await expect(page).toHaveURL(/event=vic-2026/);
    await expect(page.locator('h1')).toContainText('VIC 2026');
    await page.goBack();
    await expect(page.locator('.el-next')).toBeVisible();
  });

  test('is reachable from the shared header', async ({ page }) => {
    await page.goto('/en/signal.html');
    await expect(page.locator('#af-analysis a[data-header-path="/elections.html"]')).toHaveCount(1);
  });

  test('the Chinese election-night entrance opens the map and the calendar remains reachable', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-11-28T06:59:59Z'));
    await page.goto('/zh/elections.html');
    await expect(page.locator('.el-next')).toBeVisible();
    await page.clock.setFixedTime(new Date('2026-11-28T07:00:00Z'));
    await page.route('**/elections-feed/vic-2026/**', (route) => route.fulfill({ status: 404 }));
    await page.reload();
    await expect(page).toHaveURL(/\/zh\/elections\.html\?event=vic-2026&office=assembly$/);
    await expect(page.locator('.el-map-svg [data-feature]')).toHaveCount(88);
    await page.getByRole('link', { name: '全部选举', exact: true }).click();
    await expect(page).toHaveURL(/\?view=calendar$/);
    await page.reload();
    await expect(page.locator('.el-next')).toBeVisible();
  });
});

test.describe('Elections console', () => {
  test('Victoria carries its own rules and provenance popover', async ({ page }) => {
    await page.goto(console_('event=vic-2026'));
    await expect(page.locator('[data-office]')).toHaveCount(2);
    await expect(page.locator('[data-office="assembly"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.el-tally-mark').first()).toContainText('45 for majority');
    await expect(page.locator('#el-tally')).toContainText('Labor');
    await expect(page.locator('.el-strip b')).toHaveText('Preview');
    await expect(page.locator('.el-strip')).toContainText('Coverage 0/88');
    await expect(page.locator('#el-sources')).toBeHidden();
    await page.locator('#el-source-btn').click();
    await expect(page.locator('#el-sources')).toBeVisible();
    await expect(page.locator('#el-sources')).toContainText('VEC results feed: not connected');
    await expect(page.locator('#el-sources')).not.toContainText(/2022|Baseline|Swing/);
    await page.keyboard.press('Escape');
    await expect(page.locator('#el-sources')).toBeHidden();
    await noOverflow(page);
  });

  test('the US console uses US parties and 435 blocks', async ({ page }) => {
    await page.goto(console_('event=us-2026&geo=blocks'));
    await expect(page.locator('.el-tally-mark')).toContainText('218 for majority');
    await expect(page.locator('.el-tally-keys')).toContainText('Republican');
    await expect(page.locator('.el-tally-keys')).not.toContainText('Labor');
    await expect(page.locator('.el-tile-map [data-seat]')).toHaveCount(435);
    await expect(page.locator('.el-tile-map [tabindex="0"]')).toHaveCount(1);
  });

  test('colours no seat and fills no value', async ({ page }) => {
    await page.goto(console_('event=us-2026&office=senate&geo=blocks'));
    await expect(page.locator('.el-tile-map [data-seat]:not(.is-off)')).toHaveCount(35);
    await expect(page.locator('.el-seat.is-neutral')).toHaveCount(35);
    await expect(page.locator('.el-seat.is-off')).toHaveCount(65);
    const inline = await page.locator('[data-roving] [data-seat][style]').count();
    expect(inline).toBe(0);
    await expect(page.locator('.el-tally-keys')).toContainText('No result loaded35');
    await expect(page.locator('.el-tally-keys')).toContainText('Not on ballot65');
    const cells = await page.locator('.el-table tbody td.el-num').allTextContents();
    expect(new Set(cells)).toEqual(new Set(['—']));
  });

  test('selecting a race opens the drawer, survives refresh and clears on office change', async ({ page }) => {
    await page.goto(console_('event=us-2026'));
    await page.locator('.el-seat-link[data-seat="AL-03"]').click();
    await expect(page).toHaveURL(/race=AL-03/);
    await expect(page.locator('#el-drawer-title')).toHaveText('AL-03');
    await expect(page.locator('#el-drawer')).toContainText('House of Representatives');
    await page.reload();
    await expect(page.locator('#el-drawer-title')).toHaveText('AL-03');
    await page.locator('[data-office="senate"]').click();
    await expect(page).not.toHaveURL(/race=/);
    await expect(page.locator('#el-drawer')).toBeHidden();
  });

  test('a deep link outside the short list stays short', async ({ page }) => {
    await page.goto(console_('event=us-2026&office=house&race=WY-AL'));
    await expect(page.locator('.el-table tbody tr')).toHaveCount(13);
    await expect(page.locator('tr[data-row="WY-AL"]')).toHaveClass(/is-selected/);
  });

  test('an invalid race is dropped from the URL', async ({ page }) => {
    await page.goto(console_('event=vic-2026&office=senate&race=CA-12&mode=live'));
    await expect(page).toHaveURL(/\?event=vic-2026&office=assembly$/);
    await expect(page.locator('#el-drawer')).toBeHidden();
  });

  test('Escape closes the drawer and returns focus to the seat', async ({ page }) => {
    await page.goto(console_('event=vic-2026'));
    const link = page.locator('.el-table tbody .el-seat-link').nth(1);
    await link.click();
    await expect(page.locator('#el-drawer')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#el-drawer')).toBeHidden();
    await expect(link).toBeFocused();
  });

  test('sorting is explicit and reversible', async ({ page }) => {
    await page.goto(console_('event=vic-2026'));
    await page.locator('[data-sort="seat"]').click();
    await expect(page.locator('.el-table tbody tr').first()).toHaveAttribute('data-row', 'yan-yean');
    await expect(page.locator('th[aria-sort="descending"]')).toHaveCount(1);
  });

  test('replay stays hidden until two snapshots exist', async ({ page }) => {
    await page.goto(console_('event=vic-2026'));
    await expect(page.locator('#el-replay')).toBeHidden();
  });

  test('an office with no seat view explains itself', async ({ page }) => {
    await page.goto(console_('event=us-2028'));
    await expect(page.locator('.el-tally-mark')).toContainText('270 to win');
    await expect(page.locator('.el-chamber')).toContainText('not built yet');
    await expect(page.locator('.el-table')).toHaveCount(0);
  });

  test('the language link keeps the view after moving around in the page', async ({ page, isMobile }) => {
    test.skip(isMobile, 'The language link sits in the collapsed header on phones.');
    await page.goto(HUB);
    await page.locator('.el-next .el-btn').click();
    await page.locator('[data-office="council"]').click();
    await expect(page.locator('[data-header-language]')).toHaveAttribute('href', /event=vic-2026.*office=council/);
  });

  test('switching office keeps focus and says where you are', async ({ page }) => {
    await page.goto(console_('event=vic-2026'));
    await page.locator('[data-office="council"]').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-office="council"]')).toBeFocused();
    await expect(page.locator('#el-live')).toHaveText('Legislative Council');
    await expect(page).toHaveTitle(/VIC 2026 · Legislative Council/);
  });

  test('opening a console moves focus to its title', async ({ page }) => {
    await page.goto(HUB);
    await page.locator('.el-next .el-btn').click();
    await expect(page.locator('#el-title')).toBeFocused();
    await expect(page).toHaveTitle(/VIC 2026/);
    await page.goBack();
    await expect(page).toHaveTitle(/Elections 2026–28/);
  });

  test('a tablet keeps the map and the main columns', async ({ page, isMobile }) => {
    test.skip(isMobile, 'Viewport test.');
    await page.setViewportSize({ width: 768, height: 1024 });
    await page.goto(console_('event=vic-2026'));
    await expect(page.locator('.el-map-svg')).toBeVisible();
    await expect(page.locator('.el-explore-toggle')).toBeHidden();
    await noOverflow(page);
  });

  test('with no seats-not-up data, the Senate draws no 51 line', async ({ page }) => {
    await page.goto(console_('event=us-2026&office=senate'));
    await expect(page.locator('.el-chamber-svg')).toBeVisible();
    await expect(page.locator('.el-tally-mark')).toHaveCount(0);
    await expect(page.locator('#el-tally')).toContainText('51 for an outright majority');
  });

  test('desktop workbench keeps map width stable when the race inspector opens, and swaps stage views', async ({ page, isMobile }) => {
    test.skip(isMobile, 'Desktop workbench split layout.');
    await page.goto(console_('event=us-2026&office=house'));
    await page.locator('.el-map-svg [data-feature]').first().waitFor({ state: 'attached' });
    const mapBefore = await page.locator('.el-map-svg').boundingBox();
    const dockBefore = await page.locator('#el-dock').boundingBox();
    expect(dockBefore.x).toBeGreaterThanOrEqual(mapBefore.x + mapBefore.width - 1);

    await page.locator('.el-seat-link[data-seat="AL-03"]').click();
    await settled(page);
    const mapAfter = await page.locator('.el-map-svg').boundingBox();
    expect(Math.abs(mapAfter.width - mapBefore.width)).toBeLessThan(2);

    const exploreTop = (await page.locator('#el-explore').boundingBox()).y;
    const chamberTop = (await page.locator('#el-chamber').boundingBox()).y;
    expect(exploreTop).toBeLessThan(chamberTop);

    await page.locator('#el-chamber .el-pip-swap').click();
    const swappedChamberTop = (await page.locator('#el-chamber').boundingBox()).y;
    const swappedExploreTop = (await page.locator('#el-explore').boundingBox()).y;
    expect(swappedChamberTop).toBeLessThan(swappedExploreTop);
  });

  test('shows readers no internal stage codes', async ({ page }) => {
    for (const query of ['event=us-2026', 'event=vic-2026', 'event=nsw-2027&office=council', 'event=au-2028', 'event=us-2028']) {
      await page.goto(console_(query));
      await expect(page.locator('.el-strip')).toBeVisible();
      expect(await page.locator('main').innerText()).not.toMatch(/\bM[0-9]\b/);
    }
  });

  test('the Chinese document translates the rules', async ({ page }) => {
    await page.goto('/zh/elections.html?event=vic-2026');
    await expect(page.locator('h1')).toContainText('维州 2026');
    await expect(page.locator('.el-strip b')).toHaveText('预览');
    await expect(page.locator('#el-tally')).toContainText('工党');
    await noOverflow(page);
  });

  test('coverage counts contests, not seats that are not on the ballot', async ({ page }) => {
    await page.goto(console_('event=us-2026&office=senate'));
    await expect(page.locator('.el-strip')).toContainText('Coverage 0/35');
    await page.locator('#el-source-btn').click();
    await expect(page.locator('#el-sources')).toContainText('0 of 35');
  });

  for (const [name, path] of [
    ['English Senate', '/en/elections.html?event=us-2026&office=senate'],
    ['Chinese Senate', '/zh/elections.html?event=us-2026&office=senate'],
    ['English House', '/en/elections.html?event=us-2026&office=house'],
    ['English Victoria', '/en/elections.html?event=vic-2026'],
    ['English Victorian Council', '/en/elections.html?event=vic-2026&office=council'],
    ['Chinese Victorian Council', '/zh/elections.html?event=vic-2026&office=council'],
    ['English NSW', '/en/elections.html?event=nsw-2027'],
  ]) {
    test(`the ${name} race table scrolls sideways on a 390px phone with the seat column fixed`, async ({ page, isMobile }) => {
      test.skip(!isMobile, 'phone layout');
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(path);
      const scroller = page.locator('.el-table-scroll');
      await scroller.waitFor();
      await page.evaluate(() => document.fonts.ready);
      expect(await cutCells(page)).toEqual([]);
      const seat = page.locator('.el-table tbody th[scope="row"]').first();
      const before = (await seat.boundingBox()).x;
      await scroller.evaluate((element) => { element.scrollLeft = element.scrollWidth; });
      expect((await seat.boundingBox()).x).toBeCloseTo(before, 0);
      await noOverflow(page);
    });
  }

  test('phones get the list before the seat blocks, with a usable sheet', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'phone layout');
    await page.goto(console_('event=vic-2026'));
    const y = async (selector) => (await page.locator(selector).boundingBox()).y;
    expect(await y('.el-races')).toBeLessThan(await y('.el-explore'));
    await expect(page.locator('#el-explore-body')).toBeHidden();
    await page.locator('#el-explore-toggle').click();
    await expect(page.locator('#el-explore-body')).toBeVisible();
    await page.locator('.el-table tbody .el-seat-link').nth(2).click();
    await settled(page);
    const sheet = await page.locator('#el-drawer').boundingBox();
    const viewport = page.viewportSize();
    expect(Math.round(sheet.y + sheet.height)).toBe(viewport.height);
    await noOverflow(page);
  });
});

test.describe('Elections chamber chart', () => {
  const CHARTS = [
    ['us-2026', 'house', 435, 'fan'],
    ['us-2026', 'senate', 100, 'fan'],
    ['vic-2026', 'assembly', 88, 'horseshoe'],
    ['vic-2026', 'council', 40, 'horseshoe'],
    ['nsw-2027', 'assembly', 93, 'horseshoe'],
    ['nsw-2027', 'council', 42, 'horseshoe'],
    ['au-2028', 'house', 150, 'horseshoe'],
    ['au-2028', 'senate', 76, 'horseshoe'],
  ];

  for (const [event, office, seats, shape] of CHARTS) {
    test(`${event} ${office} draws ${seats} marks as a ${shape} with one Tab stop`, async ({ page }) => {
      await page.goto(console_(`event=${event}&office=${office}`));
      await expect(page.locator('.el-chamber-svg')).toHaveAttribute('data-chamber', shape);
      await expect(page.locator('.el-chamber-svg [data-seat]')).toHaveCount(seats);
      await expect(page.locator('.el-chamber-svg [tabindex="0"]')).toHaveCount(1);
      await expect(page.locator('.el-chamber .el-cap')).toHaveCount(0);
      await noOverflow(page);
    });
  }

  test('draws no majority line, and the tally keeps its one', async ({ page }) => {
    await page.goto(console_('event=vic-2026'));
    await expect(page.locator('.el-chamber-svg')).toBeVisible();
    await expect(page.locator('.el-chamber')).not.toContainText('45');
    await expect(page.locator('.el-tally-mark span')).toHaveCount(1);
  });

  test('the Chinese document translates the chamber heading without redundant captions', async ({ page }) => {
    await page.goto('/zh/elections.html?event=au-2028');
    await expect(page.locator('#el-chamber-title')).toContainText('众议院 · 150 席');
    await expect(page.locator('.el-chamber .el-cap')).toHaveCount(0);
  });

  test('clicking a mark syncs the drawer, race table and seat block, and keeps the seat in place', async ({ page }) => {
    await page.goto(console_('event=us-2026&geo=blocks'));
    const mark = page.locator('.el-chamber-svg [data-seat="WY-AL"]');
    const before = await mark.getAttribute('cx');
    await mark.click({ force: true });
    await expect(page).toHaveURL(/race=WY-AL/);
    await expect(page.locator('#el-drawer-title')).toHaveText('WY-AL');
    await expect(page.locator('tr[data-row="WY-AL"]')).toHaveClass(/is-selected/);
    await expect(page.locator('.el-tile-map [data-seat="WY-AL"]')).toHaveClass(/is-selected/);
    await expect(mark).toHaveClass(/is-selected/);
    await expect(mark).toHaveAttribute('aria-pressed', 'true');
    expect(await mark.getAttribute('cx')).toBe(before);
    await expect(page.locator('.el-chamber-svg [tabindex="0"]')).toHaveCount(1);
    await expect(mark).toHaveAttribute('tabindex', '0');
  });

  test('selecting from the race table marks the chart', async ({ page }) => {
    await page.goto(console_('event=vic-2026'));
    await page.locator('.el-seat-link[data-seat="albert-park"]').click();
    await expect(page.locator('.el-chamber-svg [data-seat="albert-park"]')).toHaveClass(/is-selected/);
    await expect(page.locator('#el-chamber-readout')).toContainText('Albert Park');
  });

  test('a deep link selects its mark after a refresh', async ({ page }) => {
    await page.goto(console_('event=us-2026&office=senate&race=FL-S1'));
    await expect(page.locator('.el-chamber-svg [data-seat="FL-S1"]')).toHaveClass(/is-selected/);
    await page.reload();
    await expect(page.locator('.el-chamber-svg [data-seat="FL-S1"]')).toHaveClass(/is-selected/);
  });

  test('keyboard: arrows rove, Enter selects, Escape returns to the mark', async ({ page, isMobile }) => {
    test.skip(isMobile, 'keyboard flow');
    await page.goto(console_('event=vic-2026&office=council'));
    const first = page.locator('.el-chamber-svg [tabindex="0"]');
    await expect(first).toHaveCount(1);
    await first.focus();
    await page.keyboard.press('ArrowRight');
    const focused = page.locator('.el-chamber-svg [data-seat="eastern-victoria-2"]');
    await expect(focused).toBeFocused();
    await expect(focused).toHaveAttribute('tabindex', '0');
    await expect(page.locator('.el-chamber-svg [tabindex="0"]')).toHaveCount(1);
    await expect(page.locator('#el-chamber-readout')).toContainText('Eastern Victoria 2 of 5');
    await page.keyboard.press('Enter');
    await expect(page.locator('#el-drawer-title')).toHaveText('Eastern Victoria 2 of 5');
    await expect(page).toHaveURL(/race=eastern-victoria-2/);
    await page.keyboard.press('Escape');
    await expect(page.locator('#el-drawer')).toBeHidden();
    await expect(focused).toBeFocused();
  });

  test('hover previews a seat and leaving clears the readout', async ({ page, isMobile }) => {
    test.skip(isMobile, 'hover flow');
    await page.goto(console_('event=au-2028'));
    const readout = page.locator('#el-chamber-readout');
    await expect(readout).toHaveText('');
    await page.locator('.el-chamber-svg [data-seat="seat-010"]').hover({ force: true });
    await expect(readout).toContainText('Seat 010 · No result loaded');
    await page.locator('#el-strip').hover();
    await expect(readout).toHaveText('');
  });

  test('the US 2028 office draws no chart', async ({ page }) => {
    await page.goto(console_('event=us-2028'));
    await expect(page.locator('.el-chamber-svg')).toHaveCount(0);
  });
});

test.describe('Elections map', () => {
  const MAPS = [
    ['us-2026', 'house', 'us-house', 435, 'TIGER/Line 2026', 0],
    ['us-2026', 'senate', 'us-senate', 50, 'Cartographic Boundary 2025', 0],
    ['vic-2026', 'assembly', 'vic-assembly', 88, 'Vicmap Admin', 0],
    ['vic-2026', 'council', 'vic-council', 8, 'Vicmap Admin', 0],
    ['nsw-2027', 'assembly', 'nsw-assembly', 93, 'NSW Administrative Boundaries', 93],
  ];
  const mapReady = (page) => page.locator('.el-map-svg [data-feature]').first().waitFor({ state: 'attached' });
  const viewBox = (page) => page.locator('.el-map-svg').getAttribute('viewBox');
  // Not a real tap: a deep link's sheet covers the toggle until the page is scrolled.
  const openToggle = (page) => page.locator('#el-explore-toggle').evaluate((element) => element.click());
  const openPanel = async (page, isMobile) => {
    if (isMobile) await openToggle(page);
    await mapReady(page);
  };
  // A real click at a point the feature actually owns, since a bounding box centre may be another district or the sea.
  const clickFeature = async (page, id) => {
    const feature = page.locator(`.el-map-svg [data-feature="${id}"]`);
    await feature.scrollIntoViewIfNeeded();
    const point = await feature.evaluate((element) => {
      const box = element.getBoundingClientRect();
      const points = [];
      for (let i = 1; i < 12; i += 1) {
        for (let j = 1; j < 12; j += 1) points.push({ x: box.x + (box.width * i) / 12, y: box.y + (box.height * j) / 12, off: Math.abs(i - 6) + Math.abs(j - 6) });
      }
      return points.sort((a, b) => a.off - b.off).find(({ x, y }) => document.elementFromPoint(x, y) === element) || null;
    });
    expect(point, `${id} has a clickable point`).not.toBeNull();
    await page.mouse.click(point.x, point.y);
  };

  for (const [event, office, map, features, source, coloredSeats] of MAPS) {
    test(`${event} ${office} draws ${features} verified features and names its source`, async ({ page, isMobile }) => {
      await page.goto(console_(`event=${event}&office=${office}`));
      await openPanel(page, isMobile);
      await expect(page.locator('.el-map-svg')).toHaveAttribute('data-map', map);
      await expect(page.locator('.el-map-svg [data-feature]')).toHaveCount(features);
      await expect(page.locator('.el-map-svg [tabindex="0"]')).toHaveCount(1);
      await expect(page.locator('.el-map')).toContainText(source);
      await expect(page.locator('.el-map')).not.toContainText('Map area is not seat weight');
      await expect(page.locator('.el-map-svg [style*="--seat"]')).toHaveCount(coloredSeats);
      await noOverflow(page);
    });
  }

  test('the House map is neutral, and the Senate separates contests from seats not up', async ({ page, isMobile }) => {
    await page.goto(console_('event=us-2026'));
    await openPanel(page, isMobile);
    await expect(page.locator('.el-feature.is-neutral')).toHaveCount(435);
    await page.goto(console_('event=us-2026&office=senate'));
    await openPanel(page, isMobile);
    await expect(page.locator('.el-feature.is-neutral')).toHaveCount(35);
    await expect(page.locator('.el-feature.is-off')).toHaveCount(15);
    await expect(page.locator('.el-map .el-chamber-key')).toContainText('Not on ballot');
    await expect(page.locator('.el-map-inset')).toHaveCount(2);
    await expect(page.locator('.el-map-inset').first()).toContainText('AK · inset');
  });

  test('clicking a district syncs the drawer, race table, chart and URL', async ({ page, isMobile }) => {
    await page.goto(console_('event=us-2026'));
    await openPanel(page, isMobile);
    const feature = page.locator('.el-map-svg [data-feature="WY-AL"]');
    await clickFeature(page, 'WY-AL');
    await expect(page).toHaveURL(/race=WY-AL/);
    await expect(page.locator('#el-drawer-title')).toHaveText('WY-AL');
    await expect(page.locator('tr[data-row="WY-AL"]')).toHaveClass(/is-selected/);
    await expect(page.locator('.el-chamber-svg [data-seat="WY-AL"]')).toHaveClass(/is-selected/);
    await expect(feature).toHaveClass(/is-selected/);
    await expect(feature).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.el-map-svg [tabindex="0"]')).toHaveCount(1);
  });

  test('selecting from the race table marks the map and rings a small district', async ({ page, isMobile }) => {
    await page.goto(console_('event=us-2026&race=NY-12'));
    await openPanel(page, isMobile);
    await expect(page.locator('.el-map-svg [data-feature="NY-12"]')).toHaveClass(/is-selected/);
    await expect(page.locator('.el-map-locator')).not.toHaveAttribute('hidden', '');
    await expect(page.locator('.el-map-readout, #el-map-readout')).toContainText('NY-12');
  });

  test('a state selects its contest, and either seat marks the state', async ({ page, isMobile }) => {
    await page.goto(console_('event=us-2026&office=senate&race=FL-S2'));
    await openPanel(page, isMobile);
    await expect(page.locator('.el-map-svg [data-feature="FL"]')).toHaveClass(/is-selected/);
    await expect(page.locator('#el-drawer')).toContainText('not on the 2026 ballot');
    await page.keyboard.press('Escape');
    await clickFeature(page, 'WY');
    await expect(page).toHaveURL(/race=WY-S1/);
    await expect(page.locator('#el-drawer-title')).toHaveText('WY Senate 1');
  });

  test('a Victorian region shows five seats and no single result', async ({ page, isMobile }) => {
    await page.goto(console_('event=vic-2026&office=council'));
    await openPanel(page, isMobile);
    const region = page.locator('.el-map-svg [data-feature="northern-victoria"]');
    await expect(region).toHaveAttribute('aria-label', /5 seats/);
    await clickFeature(page, 'northern-victoria');
    await expect(page).toHaveURL(/race=northern-victoria-1/);
    await expect(page.locator('#el-drawer')).toContainText('elects five members');
    await expect(region).toHaveClass(/is-selected/);
  });

  test('office switches clear the race, change the map and never drift', async ({ page, isMobile }) => {
    await page.goto(console_('event=us-2026&race=NY-12&area=NY'));
    await openPanel(page, isMobile);
    await page.locator('[data-office="senate"]').click();
    await expect(page).toHaveURL(/office=senate$/);
    await expect(page.locator('#el-drawer')).toBeHidden();
    await expect(page.locator('[data-office][aria-pressed="true"]')).toHaveCount(1);
    await expect(page.locator('[data-office="senate"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.el-chamber-svg [data-seat]')).toHaveCount(100);
    await openPanel(page, isMobile);
    await expect(page.locator('.el-map-svg')).toHaveAttribute('data-map', 'us-senate');
    await page.goBack();
    await expect(page.locator('[data-office="house"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.el-chamber-svg [data-seat]')).toHaveCount(435);
    await expect(page.locator('#el-drawer-title')).toHaveText('NY-12');
  });

  test('an area zoom survives a refresh, shows counts and names no winner', async ({ page, isMobile }) => {
    await page.goto(console_('event=us-2026'));
    await openPanel(page, isMobile);
    const whole = await viewBox(page);
    await page.locator('#el-area').selectOption('NY');
    await expect(page).toHaveURL(/area=NY/);
    expect(await viewBox(page)).not.toBe(whole);
    const summary = page.locator('#el-map-area');
    await expect(summary).toContainText('26 seats');
    await expect(summary).toContainText('Coverage 0/26');
    await expect(summary).toContainText('a state has no single House winner');
    const zoomed = await viewBox(page);
    await page.reload();
    await openPanel(page, isMobile);
    await expect(page.locator('#el-area')).toHaveValue('NY');
    expect(await viewBox(page)).toBe(zoomed);
    await page.locator('#el-area').selectOption('');
    expect(await viewBox(page)).toBe(whole);
    await expect(page).not.toHaveURL(/area=/);
  });

  test('an unknown area is dropped from the URL', async ({ page }) => {
    await page.goto(console_('event=us-2026&area=atlantis'));
    await expect(page).toHaveURL(/\?event=us-2026&office=house$/);
  });

  test('search reaches a small district, zooms to it and can reset', async ({ page, isMobile }) => {
    test.skip(isMobile, 'covered by the phone flow below');
    await page.goto(console_('event=us-2026'));
    await mapReady(page);
    const whole = await viewBox(page);
    await page.locator('#el-search').fill('ny 12');
    await page.locator('#el-search').press('Enter');
    await expect(page.locator('#el-drawer-title')).toHaveText('NY-12');
    await expect(page).toHaveURL(/race=NY-12/);
    expect(await viewBox(page)).not.toBe(whole);
    await page.locator('#el-zoom-seat').click();
    expect(await viewBox(page)).toBe(whole);
    await page.locator('#el-search').fill('nowhere');
    await page.locator('#el-search').press('Enter');
    await expect(page.locator('#el-search-note')).toContainText('No single seat matches');
  });

  test('search finds an official Victorian name', async ({ page, isMobile }) => {
    await page.goto(console_('event=vic-2026'));
    await openPanel(page, isMobile);
    await page.locator('#el-search').fill('Albert Park');
    await page.locator('#el-search').press('Enter');
    await expect(page.locator('#el-drawer-title')).toHaveText('Albert Park');
    await expect(page).toHaveURL(/race=albert-park/);
  });

  test('the blocks view keeps the race and stays in the URL', async ({ page, isMobile }) => {
    await page.goto(console_('event=us-2026&race=CA-12'));
    await openPanel(page, isMobile);
    await page.locator('[data-geo="schematic"]').evaluate((element) => element.click());
    await expect(page).toHaveURL(/geo=blocks/);
    await expect(page.locator('.el-map-svg')).toHaveCount(0);
    await expect(page.locator('#el-explore-title')).toHaveText('Seat blocks');
    await expect(page.locator('.el-tile-map [data-seat="CA-12"]')).toHaveClass(/is-selected/);
    await page.reload();
    if (isMobile) await openToggle(page);
    await expect(page.locator('.el-tile-map [data-seat="CA-12"]')).toHaveClass(/is-selected/);
    await page.locator('[data-geo="map"]').evaluate((element) => element.click());
    await mapReady(page);
    await expect(page.locator('.el-map-svg [data-feature="CA-12"]')).toHaveClass(/is-selected/);
    await expect(page).not.toHaveURL(/geo=/);
  });

  test('keyboard: arrows rove the map, Enter selects, Escape returns', async ({ page, isMobile }) => {
    test.skip(isMobile, 'keyboard flow');
    await page.goto(console_('event=vic-2026&office=council'));
    await mapReady(page);
    const first = page.locator('.el-map-svg [tabindex="0"]');
    await first.focus();
    await page.keyboard.press('ArrowRight');
    const next = page.locator('.el-map-svg [data-feature="north-eastern-metropolitan"]');
    await expect(next).toBeFocused();
    await expect(page.locator('.el-map-svg [tabindex="0"]')).toHaveCount(1);
    await expect(page.locator('#el-map-readout')).toContainText('North-Eastern Metropolitan');
    await page.keyboard.press('Enter');
    await expect(page.locator('#el-drawer-title')).toContainText('North-Eastern Metropolitan');
    await page.keyboard.press('Escape');
    await expect(page.locator('#el-drawer')).toBeHidden();
    await expect(next).toBeFocused();
  });

  test('Back closes the drawer, Forward reopens it, and moving between seats adds no entries', async ({ page, isMobile }) => {
    await page.goto(console_('event=us-2026'));
    const before = await page.evaluate(() => history.length);
    await page.locator('.el-seat-link[data-seat="AL-01"]').click();
    await expect(page.locator('#el-drawer-title')).toHaveText('AL-01');
    await settled(page);
    await page.evaluate(() => document.querySelector('.el-seat-link[data-seat="AL-02"]').click());
    await expect(page.locator('#el-drawer-title')).toHaveText('AL-02');
    expect(await page.evaluate(() => history.length)).toBe(before + 1);
    await page.goBack();
    await expect(page.locator('#el-drawer')).toBeHidden();
    await expect(page).not.toHaveURL(/race=/);
    await expect(page.locator('h1')).toContainText('US 2026');
    await page.goForward();
    await expect(page.locator('#el-drawer-title')).toHaveText('AL-02');
    if (isMobile) await expect(page.locator('body')).toHaveClass(/el-sheet-open/);
  });

  test('phones load the map only when the panel opens, and keep it above the sheet', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'phone layout');
    const requests = [];
    page.on('request', (request) => { if (request.url().includes('/elections/maps/')) requests.push(request.url()); });
    await page.goto(console_('event=us-2026'));
    await page.locator('#el-explore-toggle').waitFor();
    await expect(page.locator('#el-explore-body')).toBeHidden();
    expect(requests).toEqual([]);
    await page.locator('#el-explore-toggle').click();
    await mapReady(page);
    expect(requests).toHaveLength(1);
    await clickFeature(page, 'TX-23');
    await page.locator('#el-drawer-title').waitFor();
    await settled(page);
    await page.evaluate(() => new Promise((resolve) => { setTimeout(resolve, 300); }));
    const [map, sheet] = await Promise.all([page.locator('.el-map-svg').boundingBox(), page.locator('#el-drawer').boundingBox()]);
    const header = await page.locator('#afflatus-header').boundingBox();
    expect(map.y).toBeGreaterThanOrEqual(header.height);
    expect(map.y + map.height).toBeLessThanOrEqual(sheet.y + 1);
    await noOverflow(page);
  });

  test('coverage counts the contests that are up, not the whole chamber', async ({ page }) => {
    for (const [query, text, continuing] of [['event=nsw-2027&office=council', 'Coverage 0/21', 21], ['event=au-2028&office=senate', 'Coverage 0/40', 36]]) {
      await page.goto(console_(query));
      await expect(page.locator('.el-strip')).toContainText(text);
      // The chart agrees with the strip: the members who are not up are drawn as not on this ballot.
      await expect(page.locator('.el-chamber-svg .el-seat.is-off')).toHaveCount(continuing);
      await expect(page.locator('.el-tally-keys')).toContainText(`Not on ballot${continuing}`);
    }
  });

  test('table columns carry something, the AU 2028 clock is not pinned to summer, and reduced motion stops fades', async ({ page }) => {
    await page.goto(console_('event=vic-2026'));
    await expect(page.locator('.el-table thead')).toContainText('Region');
    await expect(page.locator('.el-table thead')).not.toContainText('Swing');
    await expect(page.locator('[data-row="albert-park"] td').first()).not.toHaveText('—');
    await expect(page.locator('[data-row="albert-park"]')).toContainText('No result');
    await page.goto(console_('event=nsw-2027'));
    await expect(page.locator('.el-table thead')).not.toContainText('Region');
    await expect(page.locator('.el-table thead')).not.toContainText('State');
    await page.goto(console_('event=au-2028'));
    await expect(page.locator('.el-table tbody td[title^="Not loaded"]').first()).toHaveText('—');
    await expect(page.locator('.el-strip')).toContainText('AEST/AEDT');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect.poll(() => page.locator('[data-office]').first().evaluate((button) => getComputedStyle(button).transitionDuration)).toBe('0s');
  });

  test('NSW shows the date set by its Electoral Commission', async ({ page }) => {
    await page.goto(console_('event=nsw-2027'));
    await expect(page.locator('body')).toContainText('13 Mar 2027');
    await expect(page.locator('body')).not.toContainText('27 Mar 2027');
  });

  test('offices with no verified boundaries state the gap and draw no shape', async ({ page, isMobile }) => {
    for (const [query, text] of [
      ['event=au-2028', 'not settled'],
      ['event=au-2028&office=senate', 'whole states'],
      ['event=nsw-2027&office=council', 'state-wide'],
    ]) {
      await page.goto(console_(query));
      if (isMobile) await openToggle(page);
      await expect(page.locator('.el-geo-gap')).toContainText(text);
      await expect(page.locator('.el-map-svg')).toHaveCount(0);
      await expect(page.locator('[data-geo]')).toHaveCount(0);
      await expect(page.locator('#el-explore-title')).toHaveText('Seat blocks');
      await expect(page.locator('.el-tile-map [data-seat]').first()).toBeVisible();
      await expect(page.locator('.el-sources')).toContainText('no verified boundaries');
    }
  });

  test('partial coverage draws only verified features and lists the rest', async ({ page, isMobile }) => {
    await page.route('**/elections/maps/**/us-house.json', async (route) => {
      const response = await route.fetch();
      const map = await response.json();
      map.features = map.features.filter((feature) => !feature.id.startsWith('CA-'));
      await route.fulfill({ response, json: map });
    });
    await page.goto(console_('event=us-2026'));
    await openPanel(page, isMobile);
    await expect(page.locator('.el-map-svg [data-feature]')).toHaveCount(383);
    const gap = page.locator('#el-map-gap');
    await expect(gap).toContainText('52 of 435 seats have no verified boundary');
    await expect(gap).toContainText('Coverage 0/52');
    await expect(page.locator('.el-chamber-svg [data-seat]')).toHaveCount(435);
    await gap.locator('[data-seat="CA-12"]').click();
    await expect(page.locator('#el-drawer-title')).toHaveText('CA-12');
    await expect(page.locator('#el-zoom-seat')).toBeDisabled();
    await expect(page.locator('.el-chamber-svg [data-seat="CA-12"]')).toHaveClass(/is-selected/);
  });

  test('a failed map download falls back to the seat blocks', async ({ page, isMobile }) => {
    await page.route('**/elections/maps/**', (route) => route.abort());
    await page.goto(console_('event=vic-2026'));
    if (isMobile) await openToggle(page);
    await expect(page.locator('.el-map')).toContainText('The map could not load');
    await expect(page.locator('.el-map .el-tile-map [data-seat]')).toHaveCount(88);
    await expect(page.locator('.el-map-svg')).toHaveCount(0);
  });

  test('no result reaches the map, and history is explained rather than computed', async ({ page, isMobile }) => {
    await page.goto(console_('event=us-2026&race=TX-23'));
    await openPanel(page, isMobile);
    await expect(page.locator('#el-drawer')).toContainText('no verified crosswalk');
    await expect(page.locator('#el-explore-body')).not.toContainText(/winner:|flipped|gained/i);
    await expect(page.locator('.el-explore')).not.toContainText(/M4/);
    await page.locator('#el-source-btn').evaluate((element) => element.click());
    await expect(page.locator('#el-sources')).toContainText('nine states were redrawn for 2026');
    await expect(page.locator('#el-sources')).not.toContainText(/M4/);
  });

  test('the Chinese document labels the map in Chinese', async ({ page, isMobile }) => {
    await page.goto('/zh/elections.html?event=us-2026');
    await page.locator('#el-explore-title').waitFor();
    await openPanel(page, isMobile);
    await expect(page.locator('#el-explore-title')).toHaveText('地图');
    await expect(page.locator('.el-map-inset').first()).toContainText('插图');
    await expect(page.locator('.el-map')).toContainText('TIGER/Line 2026');
    await noOverflow(page);
  });
});

test.describe('Elections accessibility', () => {
  for (const [name, path, ready] of [['hub', HUB, '.el-next'], ['console', console_('event=vic-2026&race=albert-park'), '#el-drawer-title'], ['House map', console_('event=us-2026&race=CA-12'), '.el-map-svg [data-feature]:not(.never)'], ['Senate map', console_('event=us-2026&office=senate'), '.el-map-svg [data-feature]:not(.never)']]) {
    test(`${name} has no serious axe violations`, async ({ page, isMobile }) => {
      await page.goto(path);
      await page.locator('#el-view > *').first().waitFor({ state: 'attached' }); // The bundle boots after load on built pages.
      if (isMobile && ready.includes('el-map-svg')) await page.locator('#el-explore-toggle').evaluate((element) => element.click());
      await page.locator(ready).first().waitFor({ state: 'attached' });
      await settled(page);
      const { violations } = await new AxeBuilder({ page }).include('main').analyze();
      expect(violations.filter((item) => ['serious', 'critical'].includes(item.impact)).map((item) => `${item.id}: ${item.nodes[0]?.target}`)).toEqual([]);
    });
  }
});

/* Everything below is synthetic, built by the real collector in a temp folder and
   served by a test route. The public route starts checking at polls close. */
test.describe('Elections feed', () => {
  const FEED = '/elections-feed/';
  const at = (time) => `2026-11-04T${time}:00+11:00`;
  const stagesInput = [
    ['190000', [contestXml({ name: 'Albert Park', returned: 0, updated: '', votes: { a: 0, b: 0 } }), contestXml({ name: 'Bass', id: 101, updated: at('18:50'), votes: { a: 30, b: 20 } })]],
    ['200000', [contestXml({ name: 'Albert Park', updated: at('19:55'), votes: { a: 40, b: 30 }, tcp: { a: 45, b: 25 } }), contestXml({ name: 'Bass', id: 101, updated: at('19:50'), votes: { a: 60, b: 50 }, tcp: 'withheld' })]],
    ['203000', [contestXml({ name: 'Albert Park', updated: at('20:25'), votes: { a: 38, b: 31 }, tcp: { a: 44, b: 25 } }), contestXml({ name: 'Bass', id: 101, updated: at('20:20'), votes: { a: 60, b: 70 }, tcp: { a: 40, b: 90 } })]],
    ['210000', [contestXml({ name: 'Albert Park', updated: at('20:55'), votes: { a: 38, b: 31 }, tcp: { a: 44, b: 25 }, declared: true, elected: 'a' })]],
    ['213000', [contestXml({ name: 'Albert Park', updated: at('21:25'), votes: { a: 38, b: 31 }, tcp: { a: 44, b: 25 } }), contestXml({ name: 'Bass', id: 101, updated: at('21:20'), votes: { a: 61, b: 70 }, tcp: { a: 40, b: 91 } })]],
  ];
  let root;
  let stages;

  test.beforeAll(async () => {
    root = mkdtempSync(join(tmpdir(), 'el-e2e-'));
    const feedDir = join(root, 'feed');
    mkdirSync(feedDir);
    const lower = sourceById('vec-sample');
    const source = { ...lower, feeds: [lower.feeds[0]] };
    stages = [];
    for (const [time, contests] of stagesInput) {
      const stamp = `20261104_${time}`;
      const created = `2026-11-04T${time.slice(0, 2)}:${time.slice(2, 4)}:00`;
      writeFileSync(join(feedDir, lowerName(stamp)), zipOf('x.xml', feedXml({ contests, created })));
      await collectOnce({ source, store: join(root, 'store'), force: true, now: Date.parse(`${created}+11:00`), transport: directoryTransport(feedDir) });
      stages.push(JSON.parse(readFileSync(join(root, 'store', 'vic-2026', 'latest.json'), 'utf8')));
    }
  });

  test.afterAll(() => rmSync(root, { recursive: true, force: true }));

  async function serve(page, stage = 1) {
    const control = { stage, status: 200, requests: [], patchSnapshot: null };
    await page.addInitScript((base) => {
      window.__ELECTION_FEED_BASE__ = base;
    }, FEED);
    await page.route(`**${FEED}**`, (route) => {
      const path = new URL(route.request().url()).pathname.slice(FEED.length);
      control.requests.push(path);
      if (control.status !== 200) return route.fulfill({ status: control.status });
      if (path === 'vic-2026/latest.json') return route.fulfill({ json: stages[control.stage] });
      if (!path.startsWith('vic-2026/snapshots/')) return route.fulfill({ status: 404 });
      const snapshot = JSON.parse(readFileSync(join(root, 'store', path), 'utf8'));
      return route.fulfill({ json: control.patchSnapshot ? control.patchSnapshot(snapshot) : snapshot });
    });
    return control;
  }

  const POLLS_CLOSE = '2026-11-28T07:00:00.000Z';

  async function serveOfficial(page, control) {
    await page.clock.setFixedTime(new Date(POLLS_CLOSE));
    await page.route('**/elections-feed/vic-2026/**', (route) => {
      if (control.unavailable) return route.fulfill({ status: 503 });
      const fixture = stages[control.stage];
      const sourceIds = ['vec-2026'];
      if (route.request().url().endsWith('/latest.json')) {
        const sources = fixture.sources.map((source) => ({
          ...source,
          sourceId: sourceIds[0],
          lastCheckedAt: POLLS_CLOSE,
          feeds: source.feeds.map((item) => ({ ...item, status: control.status ?? 'ok' })),
        }));
        return route.fulfill({ json: { ...fixture, revision: fixture.revision * 10 + (control.checkOnly ?? 0), publishedAt: POLLS_CLOSE, isSynthetic: false, sourceIds, sources } });
      }
      const path = new URL(route.request().url()).pathname.slice(FEED.length);
      const snapshot = JSON.parse(readFileSync(join(root, 'store', path), 'utf8'));
      const council = control.includeCouncil ? councilRaces(control.stage) : [];
      const races = [...snapshot.races, ...council].map((race) => ({ ...race, provenance: { ...race.provenance, sourceId: sourceIds[0] } }));
      const official = { ...snapshot, races, publishedAt: POLLS_CLOSE, isSynthetic: false, mode: 'live', sourceIds };
      return route.fulfill({ json: control.swing ? withVicSwing(official) : official });
    });
  }

  function councilRaces(stage) {
    const source = sourceById('vec-sample');
    const groups = [['One Nation Victoria', stage === 1 ? 60 : 70], ['Australian Labor Party - Victorian Branch', stage === 1 ? 30 : 90]];
    const contest = regionXml({ name: 'Eastern Victoria', groups, ungrouped: 10 });
    return parseVecFeed(feedXml({ category: 'UpperHouse', contests: [contest] }), {
      feed: source.feeds[1], source, fetchedAt: POLLS_CLOSE, payloadHash: null, fileName: 'council-test.zip',
    }).races;
  }

  const checkVisibleFeed = async (page) => {
    await page.bringToFront();
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  };

  const row = (page, seat) => page.locator(`[data-row="${seat}"]`);
  const mark = (page, seat) => page.locator(`.el-chamber-svg [data-seat="${seat}"]`);
  // Only moves the feed along: the next check (a tab coming back into view checks at once) reads the new stage.
  const toStage = async (page, control, stage) => {
    control.stage = stage;
    await checkVisibleFeed(page);
  };
  const open = async (page, query = 'event=vic-2026') => {
    await page.goto(console_(query));
    await expect(page.locator('.el-strip b')).toHaveText('Synthetic test data');
  };

  test('the calendar and Council visualizations update from the same official feed', async ({ page, isMobile }) => {
    const control = { stage: 1, includeCouncil: true };
    await serveOfficial(page, control);
    await page.goto('/en/elections.html?view=calendar');
    const hub = page.locator('#el-hub-count');
    await expect(hub).toContainText('Assembly 2/88 districts reporting');
    await expect(hub).toContainText('Council 1/8 regions reporting');
    await expect(hub.locator('[data-party-row="labor"] b')).toHaveText('1');
    control.stage = 2;
    await checkVisibleFeed(page);
    await expect(hub.locator('[data-party-row="coalition"] b')).toHaveText('1');

    await page.getByRole('link', { name: 'Council results →' }).click();
    await expect(page.locator('#el-vic-summary')).toContainText('1/8 regions reporting');
    await expect(page.locator('.el-vic-primary')).toContainText('170 formal votes counted');
    await expect(page.locator('.el-vic-primary')).toContainText('52.9%');
    await expect(page.locator('.el-table tbody tr')).toHaveCount(8);
    await expect(page.getByRole('button', { name: 'Eastern Victoria', exact: true })).toBeVisible();
    if (isMobile) await page.locator('#el-explore-toggle').evaluate((button) => button.click());
    const lead = page.locator('.el-map-svg [data-feature].is-leading');
    await expect(lead).toHaveAttribute('aria-label', /First-preference leader Australian Labor Party/);
    await expect(page.locator('.el-chamber-svg .el-seat.is-leading')).toHaveCount(0);
    await expect(page.locator('.el-chamber-svg .el-seat.is-final')).toHaveCount(0);
  });

  test('live swing shows prior shares, fixed weights and a comparable 2CP without overflowing the page', async ({ page }) => {
    await serveOfficial(page, { stage: 1, swing: true });
    // With the 2022 comparison the chart layout is the default; this checks the earlier layout's tables.
    await page.goto(console_('event=vic-2026&office=assembly&race=albert-park&layout=classic'));
    const statewide = page.getByRole('table', { name: 'Statewide first preferences' });
    await expect(statewide.getByRole('columnheader', { name: 'Fixed weights (pp)' })).toBeVisible();
    const tcp = page.getByRole('table', { name: 'Same-pair 2CP swing' });
    const coalition = tcp.getByRole('row', { name: /Coalition/ });
    await expect(coalition).toContainText('38.8%');
    await expect(coalition).toContainText('35.7%');
    await expect(coalition).toContainText('-3.1');
    await noOverflow(page);
  });

  test('before polls close Victoria shows an empty preview and fetches no result data', async ({ page }) => {
    const urls = [];
    page.on('request', (request) => urls.push(request.url()));
    await page.goto(console_('event=vic-2026'));
    await expect(page.locator('.el-chamber-svg .el-seat')).toHaveCount(88);
    await page.waitForLoadState('networkidle');
    expect(urls.filter((url) => /elections-feed|snapshots|baselines|civicapi|vec\.vic|latest\.json/.test(url))).toEqual([]);
    await expect(page.locator('.el-strip b')).toHaveText('Preview');
    await expect(page.locator('.el-seat.is-final')).toHaveCount(0);
    await expect(page.locator('#el-feed-toggle')).toHaveCount(0);
    await expect(page.locator('#el-replay')).toBeHidden();
    await expect(page.locator('.el-tally-seg')).toHaveCount(0);
  });

  test('live-filters and selects a district from the dock search bar', async ({ page }) => {
    await page.goto(console_('event=vic-2026&office=assembly'));
    await expect(page.locator('#el-vic-summary')).toContainText('28 Nov 2026');
    const search = page.getByLabel('Find a seat');
    await search.fill('Albert Park');
    await expect(page.locator('.el-table tbody tr')).toHaveCount(1);
    await search.press('Enter');
    await expect(page.locator('#el-drawer-title')).toHaveText('Albert Park');
  });

  for (const [language, counting, reporting, delay] of [
    ['en', 'Counting updates', 'districts reporting', 'Updates delayed'],
    ['zh', '计票更新', '选区已报票', '更新延迟'],
  ]) {
    test(`${language} reads the same-origin VEC feed at polls close and shows delays`, async ({ page }) => {
      const control = { stage: 1, unavailable: false };
      await serveOfficial(page, control);
      await page.goto(`/${language}/elections.html?event=vic-2026&office=assembly`);
      await expect(page.locator('#el-vic-summary')).toContainText(counting);
      await expect(page.locator('#el-vic-summary')).toContainText(reporting);
      await expect(mark(page, 'albert-park')).toHaveClass(/is-leading/);
      control.unavailable = true;
      await checkVisibleFeed(page);
      const warning = page.locator('.el-strip-checked .el-check-warning');
      await expect(warning).toHaveText(delay);
      await expect(warning).toBeVisible();
      await expect(mark(page, 'albert-park')).toHaveClass(/is-leading/);
      control.unavailable = false;
      await checkVisibleFeed(page);
      await expect(warning).toHaveCount(0);
      await expect(page.locator('#el-vic-summary')).toContainText(counting);
    });
  }

  test('the bilingual live maps advance together and ignore an older pointer', async ({ page, context }) => {
    const chinese = await context.newPage();
    const control = { stage: 1 };
    const query = 'event=vic-2026&office=assembly&race=albert-park';
    const district = (tab, id) => tab.locator(`.el-map-svg [data-feature="${id}"]`);
    const marks = (tab) => tab.locator('.el-map-svg [data-feature]').evaluateAll((regions) => regions.map(
      (region) => [region.dataset.feature, region.getAttribute('class'), region.getAttribute('style')],
    ));
    const checkRevision = async (tab, index, increment = 0) => {
      const strip = tab.locator('#el-strip');
      await expect(strip).toHaveAttribute('data-revision', String(stages[index].revision * 10 + increment));
      await expect(strip).toHaveAttribute('data-snapshot-id', stages[index].snapshotId);
    };
    for (const [tab, language, other] of [[page, 'en', 'zh'], [chinese, 'zh', 'en']]) {
      await serveOfficial(tab, control);
      await tab.goto(`/${language}/elections.html?${query}`);
      await checkRevision(tab, 1);
      await expect(tab.locator('#afflatus-header [data-header-language]')).toHaveAttribute('href', `/${other}/elections.html?${query}`);
      await expect(district(tab, 'albert-park')).toHaveClass(/is-leading.*is-selected/);
      await expect(tab.locator('.el-map-svg [data-feature]')).toHaveCount(88);
    }
    expect(await marks(page)).toEqual(await marks(chinese));

    // An unchanged snapshot advances the timestamp without touching map shapes.
    const svg = page.locator('.el-map-svg');
    await svg.evaluate((element) => {
      element.resultMutations = 0;
      new MutationObserver((records) => { element.resultMutations += records.length; }).observe(element, { subtree: true, attributes: true, childList: true });
    });
    control.checkOnly = 1;
    await checkVisibleFeed(page);
    await checkRevision(page, 1, 1);
    expect(await svg.evaluate((element) => element.resultMutations)).toBe(0);

    control.stage = 2;
    control.checkOnly = 0;
    for (const tab of [page, chinese]) {
      await checkVisibleFeed(tab);
      await checkRevision(tab, 2);
      await expect(district(tab, 'bass')).toHaveClass(/is-leading/);
      await expect(tab.locator('#el-drawer-title')).toContainText('Albert Park');
    }
    expect(await marks(page)).toEqual(await marks(chinese));

    control.status = 'delayed';
    control.checkOnly = 1;
    for (const tab of [page, chinese]) {
      await checkVisibleFeed(tab);
      await checkRevision(tab, 2, 1);
      await expect(district(tab, 'albert-park')).toHaveClass(/is-leading.*is-stale/);
    }
    control.stage = 1;
    for (const tab of [page, chinese]) {
      const response = tab.waitForResponse('**/elections-feed/vic-2026/latest.json');
      await checkVisibleFeed(tab);
      await response;
      await checkRevision(tab, 2, 1);
    }
    expect(await marks(page)).toEqual(await marks(chinese));

    control.stage = 3;
    control.status = 'ok';
    control.checkOnly = 0;
    for (const tab of [page, chinese]) {
      await checkVisibleFeed(tab);
      await checkRevision(tab, 3);
      const selected = district(tab, 'albert-park');
      await expect(selected).toHaveClass(/is-final.*is-selected/);
      await expect(selected).not.toHaveClass(/is-stale/);
      expect(await selected.evaluate((element) => getComputedStyle(element).fill)).not.toContain('url(');
    }
    expect(await marks(page)).toEqual(await marks(chinese));

    await page.bringToFront();
    await page.locator('#afflatus-header [data-header-language]').click();
    await expect(page).toHaveURL(`/zh/elections.html?${query}`);
    await checkRevision(page, 3);
    await expect(district(page, 'albert-park')).toHaveClass(/is-final.*is-selected/);
  });

  test('labels synthetic data everywhere it appears', async ({ page, isMobile }) => {
    await serve(page);
    await open(page);
    await expect(page.locator('.el-strip')).toContainText('Coverage 2/88');
    await expect(page.locator('.el-sources')).toContainText('synthetic test data');
    await expect(page.locator('#el-foot')).toContainText('Synthetic test data on this computer only');
    await row(page, 'albert-park').locator('button').click();
    await expect(page.locator('#el-drawer')).toContainText('Synthetic test data. Not a real result.');
    await expect(page.locator('#el-drawer .el-cands:not(.el-cands-two) img[src$="/au-liberal.svg"]')).toHaveCount(1);
    await expect(page.locator('#el-drawer .el-cands-two img[src$="/au-liberal.svg"]')).toHaveCount(1);
    if (!isMobile) await noOverflow(page);
  });

  test('a 2CP lead is hatched, a withheld 2CP is not, and first preferences alone name no seat leader', async ({ page }) => {
    const control = await serve(page, 0);
    await open(page);
    await expect(mark(page, 'albert-park')).toHaveClass(/is-neutral/);
    await expect(mark(page, 'bass')).toHaveClass(/is-neutral/);
    await expect(row(page, 'bass')).toContainText('SYNTHETIC, Alpha');
    await expect(row(page, 'albert-park')).toContainText('Not yet counting');
    await expect(row(page, 'albert-park').locator('td').nth(2)).toHaveText('—');

    await toStage(page, control, 1);
    await expect(mark(page, 'albert-park')).toHaveClass(/is-leading/);
    await expect(mark(page, 'albert-park')).toHaveAttribute('style', /--seat:#C8302E/);
    await expect(mark(page, 'bass')).toHaveClass(/is-neutral/);
    await expect(row(page, 'bass')).toContainText('Withheld by source');
    await expect(page.locator('[data-party-num="labor"] b')).toHaveText('1');
    await expect(page.locator('.el-tally-keys')).toContainText('Ahead on current count');
  });

  test('a correction lowers the numbers and is labelled as one', async ({ page }) => {
    const control = await serve(page, 1);
    await open(page);
    await toStage(page, control, 2);
    await expect(page.locator('.el-changes')).toContainText('Correction');
    const correction = page.locator('#el-change-ticker [data-change="correction"]').filter({ hasText: 'Albert Park' });
    await expect(correction).toContainText('Net -1 votes');
    await expect(page.locator('#el-change-ticker time').first()).toHaveAttribute('datetime', /T/);
    await expect(page.locator('#el-change-ticker button')).toHaveCount(0);
    await row(page, 'albert-park').locator('button').click();
    await expect(page.locator('#el-drawer .el-cands:not(.el-cands-two)')).toContainText('38');
  });

  test('a declaration fills the seat with its authority, and withdrawing it un-fills the seat', async ({ page }) => {
    const control = await serve(page, 2);
    await open(page, 'event=vic-2026&race=albert-park');
    await toStage(page, control, 3);
    await expect(mark(page, 'albert-park')).toHaveClass(/is-final/);
    await expect(page.locator('[data-party-num="labor"] b')).toHaveText('1');
    await expect(page.locator('.el-tally-keys')).toContainText('Decided');
    const drawer = page.locator('#el-drawer');
    await expect(drawer).toContainText('VEC · first seen in the feed');
    await expect(drawer).toContainText('the feed gives no declaration date');
    await expect(drawer.locator('.is-winner')).toContainText('SYNTHETIC, Alpha');
    // The decision links its own evidence, not only the commission's home page.
    await expect(drawer.getByRole('link', { name: 'Evidence ↗' })).toHaveAttribute('href', sourceById('vec-sample').url);
    // The party is told by a letter as well as its colour.
    await expect(page.locator('.el-chamber-svg .el-seat-tags text.is-final')).toHaveText(['L']);

    await toStage(page, control, 4);
    await expect(mark(page, 'albert-park')).toHaveClass(/is-leading/);
    await expect(row(page, 'albert-park')).toContainText('Decision withdrawn');
    await expect(drawer).toContainText('has been withdrawn by the source');
    await expect(page.locator('[data-party-num="labor"] b')).toHaveText('1');
    await expect(page.locator('.el-changes')).toContainText('Decision withdrawn');
  });

  test('a contest a new file omits shows its own stale age, under a fresh check', async ({ page }) => {
    const control = await serve(page, 2);
    await open(page);
    await toStage(page, control, 3);
    await expect(page.locator('.el-strip')).toContainText('1 stale');
    await expect(row(page, 'bass').locator('.is-stale')).toContainText('stale');
    await expect(row(page, 'albert-park').locator('.is-stale')).toHaveCount(0);
    await expect(mark(page, 'bass')).toHaveClass(/is-leading/);
    await row(page, 'bass').locator('button').click();
    await expect(page.locator('#el-drawer')).toContainText('The source has not refreshed this contest');
  });

  test('a refresh keeps the selection, the focus, the scroll and the URL', async ({ page, isMobile }) => {
    test.skip(isMobile, 'keyboard flow');
    const control = await serve(page, 1);
    await open(page, 'event=vic-2026&race=albert-park');
    const url = page.url();
    control.stage = 2;
    // The Sources button is drawn again with the strip on every refresh.
    await page.locator('#el-source-btn').focus();
    await page.evaluate(() => window.scrollTo(0, 300));
    const workbenchTop = () => page.locator('#el-workbench').evaluate((element) => element.getBoundingClientRect().top);
    const anchor = await workbenchTop();
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(page.locator('#el-drawer .el-cands:not(.el-cands-two)')).toContainText('38');
    await expect(page.locator('#el-source-btn')).toBeFocused();
    await expect(page.locator('#el-drawer')).toBeVisible();
    await expect(page.locator('#el-drawer-title')).toHaveText('Albert Park');
    await expect(page.locator('.el-chamber-svg .is-selected')).toHaveAttribute('data-seat', 'albert-park');
    // The tally and messages can change height while the workbench stays within one line of its position.
    await expect.poll(async () => Math.abs(await workbenchTop() - anchor)).toBeLessThan(18);
    expect(page.url()).toBe(url);
  });

  test('a focused seat mark keeps focus through a repaint', async ({ page, isMobile }) => {
    test.skip(isMobile, 'keyboard flow');
    const control = await serve(page, 0);
    await open(page);
    await page.evaluate(() => document.querySelector('.el-chamber-svg [data-seat="albert-park"]').focus());
    control.stage = 1;
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(mark(page, 'albert-park')).toHaveClass(/is-leading/);
    await expect(mark(page, 'albert-park')).toBeFocused();
    await expect(page.locator('#el-live')).toContainText('Updated');
  });

  test('there is no pause: every check shows the newest data', async ({ page }) => {
    const control = await serve(page, 0);
    await open(page);
    await expect(page.locator('#el-feed-toggle')).toHaveCount(0);
    await expect(page.locator('body')).not.toContainText(/(Pause|Resume) updates/);
    control.stage = 1;
    await checkVisibleFeed(page);
    await expect(mark(page, 'albert-park')).toHaveClass(/is-leading/);
  });

  test('each party gets its own bar against the majority line', async ({ page, isMobile }) => {
    await serve(page, 1);
    await open(page);
    const rows = page.locator('.el-tally-row');
    expect(await rows.count()).toBeGreaterThan(0);
    await expect(page.locator('.el-tally-bar')).toHaveCount(await rows.count());
    await expect(page.locator('.el-tally-mark')).toHaveCount(await rows.count());
    await expect(rows.first()).toContainText(/Labor|Coalition|Greens|Independent|Other/);
    if (!isMobile) {
      await page.setViewportSize({ width: 1024, height: 768 });
      const bar = await page.locator('.el-tally-bar').first().boundingBox();
      expect(bar.width).toBeGreaterThan(100);
    }
  });

  test('status words carry the party and a stale flag, at every width', async ({ page, isMobile }) => {
    const control = await serve(page, 1);
    await open(page);
    await expect(row(page, 'albert-park')).toContainText('Labor');
    control.patchSnapshot = (snapshot) => ({ ...snapshot, races: snapshot.races.map((race) => ({ ...race, coverage: 'stale' })) });
    await page.reload();
    await expect(row(page, 'albert-park').locator('.el-status')).toContainText('stale');
    if (!isMobile) await expect(mark(page, 'albert-park')).toHaveClass(/is-stale/);
    else await expect(row(page, 'albert-park').locator('.el-status')).toBeVisible();
  });

  test('a failed check keeps the last good data and says so, then recovers', async ({ page }) => {
    const control = await serve(page, 1);
    await open(page);
    control.status = 500;
    await checkVisibleFeed(page);
    await expect(page.locator('#el-feed-note')).toContainText('This is the last good data');
    await expect(mark(page, 'albert-park')).toHaveClass(/is-leading/);
    await expect(page.locator('.el-strip b')).toHaveText('Synthetic test data');
    control.status = 200;
    control.stage = 2;
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(page.locator('#el-feed-note')).toHaveCount(0);
    await expect(page.locator('.el-changes')).toContainText('Correction');
  });

  test('a snapshot that does not match its pointer is refused', async ({ page }) => {
    const control = await serve(page, 1);
    await open(page);
    control.stage = 2;
    control.patchSnapshot = (snapshot) => ({ ...snapshot, snapshotId: 'something-else' });
    await checkVisibleFeed(page);
    await expect(page.locator('#el-feed-note')).toContainText('This is the last good data');
    await expect(page.locator('.el-changes')).not.toContainText('Correction');
  });

  test('replay steps through recorded snapshots only and looks different from live', async ({ page }) => {
    const control = await serve(page, 4);
    await open(page);
    await page.locator('[data-replay="start"]').click();
    await expect(page.locator('.el-strip')).toHaveAttribute('data-mode', 'replay');
    await expect(page.locator('.el-strip b')).toHaveText('Replay · not live');
    await expect(page.locator('#el-replay-position')).toContainText('Snapshot 1 of 5');
    await expect(page.locator('#el-replay-position')).toContainText('4 Nov');
    await expect(mark(page, 'albert-park')).toHaveClass(/is-neutral/);

    await page.locator('[data-replay="next"]').click();
    await expect(page.locator('#el-replay-position')).toContainText('Snapshot 2 of 5');
    await expect(mark(page, 'albert-park')).toHaveClass(/is-leading/);
    await page.locator('#el-replay-range').fill('3');
    await expect(page.locator('#el-replay-position')).toContainText('Snapshot 4 of 5');
    await expect(mark(page, 'albert-park')).toHaveClass(/is-final/);
    await expect(page.locator('[data-replay="prev"]')).toBeEnabled();

    await page.locator('[data-replay="exit"]').click();
    await expect(page.locator('.el-strip')).toHaveAttribute('data-mode', 'synthetic');
    await expect(row(page, 'albert-park')).toContainText('Decision withdrawn');
    expect(control.requests.some((path) => path.includes('snapshots/'))).toBe(true);
  });

  test('replay plays forward by itself and can be paused', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await serve(page, 4);
    await open(page);
    await page.locator('[data-replay="start"]').click();
    await expect(page.locator('#el-replay-position')).toContainText('Snapshot 2 of 5', { timeout: 5000 });
    await page.locator('[data-replay="play"]').click();
    await expect(page.locator('[data-replay="play"]')).toHaveAttribute('aria-pressed', 'false');
    const paused = await page.locator('#el-replay-position').textContent();
    await page.waitForTimeout(2000);
    await expect(page.locator('#el-replay-position')).toHaveText(paused);
  });

  test('a replay is not moved by new data', async ({ page }) => {
    const control = await serve(page, 3);
    await open(page);
    await page.locator('[data-replay="start"]').click();
    await expect(page.locator('#el-replay-position')).toContainText('of 4');
    control.stage = 4;
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(page.locator('#el-replay-position')).toContainText('Snapshot 1 of 5');
    await expect(page.locator('.el-strip')).toHaveAttribute('data-mode', 'replay');
    await expect(mark(page, 'albert-park')).toHaveClass(/is-neutral/);
  });

  test('replay needs at least two recorded snapshots', async ({ page }) => {
    await serve(page, 0);
    await open(page);
    await expect(page.locator('#el-replay')).toBeHidden();
  });

  test('text from a feed is escaped', async ({ page }) => {
    const control = await serve(page, 1);
    control.patchSnapshot = (snapshot) => ({ ...snapshot, races: snapshot.races.map((race) => ({ ...race, candidates: race.candidates.map((candidate) => ({ ...candidate, name: '<img src=x id=el-injected>' })) })) });
    await open(page, 'event=vic-2026&race=albert-park');
    await expect(page.locator('#el-drawer .el-cands:not(.el-cands-two)')).toContainText('<img src=x id=el-injected>');
    await expect(page.locator('#el-injected')).toHaveCount(0);
  });

  test('moving to another event drops the data and its controls', async ({ page }) => {
    await serve(page, 1);
    await open(page);
    await page.locator('.el-events a', { hasText: 'US 2026' }).click();
    await expect(page.locator('.el-strip b')).toHaveText('Preview');
    await expect(page.locator('.el-strip')).toContainText('Coverage 0/435');
    await expect(page.locator('.el-seat.is-leading')).toHaveCount(0);
    await expect(page.locator('#el-feed-toggle')).toHaveCount(0);
  });

  test('the Chinese document labels synthetic data and its states in Chinese', async ({ page }) => {
    await serve(page, 1);
    await page.goto('/zh/elections.html?event=vic-2026');
    await expect(page.locator('.el-strip b')).toHaveText('合成测试数据');
    await expect(row(page, 'bass')).toContainText('来源暂不公布');
    await expect(page.locator('#el-foot')).toContainText('合成测试数据，只在本机显示');
    await noOverflow(page);
  });

  test('the race table with data keeps every name whole on a phone, in both languages', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'phone layout');
    await page.setViewportSize({ width: 390, height: 844 });
    await serve(page, 1);
    for (const path of ['/en/elections.html?event=vic-2026', '/zh/elections.html?event=vic-2026']) {
      await page.goto(path);
      await expect(page.locator('.el-strip')).toHaveAttribute('data-mode', 'synthetic');
      await page.locator('[data-expand]').click();
      expect(await cutCells(page)).toEqual([]);
      await noOverflow(page);
    }
  });

  test('has no serious axe violations with data on screen', async ({ page }) => {
    await serve(page, 2);
    await open(page, 'event=vic-2026&race=albert-park');
    await settled(page);
    const { violations } = await new AxeBuilder({ page }).include('main').analyze();
    expect(violations.filter((item) => ['serious', 'critical'].includes(item.impact)).map((item) => `${item.id}: ${item.nodes[0]?.target}`)).toEqual([]);
  });

  test('has no serious axe violations during a replay', async ({ page }) => {
    await serve(page, 4);
    await open(page);
    await page.locator('[data-replay="start"]').click();
    await expect(page.locator('#el-replay-position')).toBeVisible();
    const { violations } = await new AxeBuilder({ page }).include('main').analyze();
    expect(violations.filter((item) => ['serious', 'critical'].includes(item.impact)).map((item) => `${item.id}: ${item.nodes[0]?.target}`)).toEqual([]);
  });
});

test.describe('Elections civicAPI', () => {
  async function serveCivic(page, { house = civicHouse(), senate = civicSenate(), status = 200 } = {}) {
    const requests = [];
    await page.unroute('https://civicapi.org/**');
    await page.route('https://civicapi.org/**', (route) => {
      const url = route.request().url();
      requests.push(url);
      if (status !== 200) return route.fulfill({ status });
      if (url.endsWith('/race/87524')) return route.fulfill({ json: house, headers: { 'access-control-allow-origin': '*' } });
      if (url.endsWith('/race/87528')) return route.fulfill({ json: senate, headers: { 'access-control-allow-origin': '*' } });
      return route.fulfill({ status: 404 });
    });
    return requests;
  }

  test('names civicAPI as the source of the counts and calls, and credits it', async ({ page }) => {
    const requests = await serveCivic(page, { house: civicHouse({ 'ca-12': civicRegion('ca-12', { winner: 'd' }), 'nc-01': civicRegion('nc-01', { votes: [400, 600] }) }) });
    await page.goto(console_('event=us-2026&office=house'));
    await expect(page.locator('.el-strip b')).toHaveText('Source · civicAPI');
    await expect(page.locator('.el-strip')).toContainText('Coverage 435/435');
    await expect(page.locator('.el-chamber-svg [data-seat="CA-12"]')).toHaveClass(/is-called/);
    await expect(page.locator('.el-chamber-svg [data-seat="NC-01"]')).toHaveClass(/is-leading/);
    await expect(page.locator('.el-sources a[href="https://civicapi.org"]')).toHaveText('civicAPI ↗');
    await expect(page.locator('#el-foot')).toContainText('civicAPI (civicapi.org)');
    expect(requests.every((url) => /^https:\/\/civicapi\.org\/api\/v2\/race\/8752[48]$/.test(url))).toBe(true);
  });

  test('the US House table shows all 435 names whole and the header stays on one row, in both languages', async ({ page }) => {
    const winners = ['ca-12', 'nc-01', 'tx-23', 'ny-14', 'al-01'];
    await serveCivic(page, { house: civicHouse(Object.fromEntries(winners.map((id, i) => [id, civicRegion(id, { winner: i % 2 ? 'r' : 'd' })]))) });
    for (const lang of ['en', 'zh']) {
      for (const width of [1512, 390]) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto(`/${lang}/elections.html?event=us-2026&office=house`);
        await expect(page.locator('.el-strip b')).toHaveText(lang === 'en' ? 'Source · civicAPI' : '数据来源 · civicAPI');
        await headerOnOneRow(page);
        await page.locator('[data-expand]').click();
        await expect(page.locator('.el-table tbody tr')).toHaveCount(435);
        expect(await cutCells(page)).toEqual([]);
      }
    }
  });

  test('says the call time is not published', async ({ page }) => {
    await serveCivic(page, { house: civicHouse({ 'ca-12': civicRegion('ca-12', { winner: 'd' }) }) });
    await page.goto(console_('event=us-2026&office=house&race=CA-12'));
    await expect(page.locator('#el-drawer')).toContainText('the source publishes no call time');
    await expect(page.locator('#el-drawer')).toContainText('80% reported (source estimate)');
  });

  test('stays a preview when civicAPI cannot be read', async ({ page }) => {
    await serveCivic(page, { status: 503 });
    await page.goto(console_('event=us-2026&office=house'));
    await expect(page.locator('.el-strip b')).toHaveText('Preview');
  });

  test('the calendar reads only the House and Senate races, and never for the other events', async ({ page }) => {
    const requests = await serveCivic(page);
    await page.goto(console_('event=vic-2026'));
    await expect(page.locator('.el-strip b')).toHaveText('Preview');
    expect(requests).toEqual([]);
    await page.goto(HUB);
    await expect(page.locator('#el-result-us-2026 [data-party-row]').first()).toBeVisible();
    expect(requests.every((url) => /^https:\/\/civicapi\.org\/api\/v2\/race\/8752[48]$/.test(url))).toBe(true);
  });

  test('the calendar shows the midterm count: both houses seated by party, the majority line and reporting', async ({ page }) => {
    const house = civicHouse(Object.fromEntries(['ca-12', 'ny-14', 'tx-23'].map((id, i) => [id, civicRegion(id, { winner: i === 2 ? 'r' : 'd' })])));
    await serveCivic(page, { house });
    await page.goto(HUB);
    const card = page.locator('#el-result-us-2026');
    await expect(card.locator('.el-hub-office')).toHaveCount(2);
    await expect(card).toContainText('House of Representatives');
    await expect(card).toContainText('218');
    await expect(card).toContainText('435/435 reporting');
    await expect(card.locator('.el-mini-chamber.is-coloured')).toHaveCount(2);
    await expect(page.locator('[data-rail="us-2026"]')).not.toBeEmpty();
    await expect(page.locator('.el-strip b')).toHaveText('Source · civicAPI');
  });

  test('renders official party SVG emblems across US and Australian views including dual Coalition partners', async ({ page }) => {
    await page.goto(console_('event=vic-2026&office=assembly&race=bass'));
    await expect(page.locator('.el-tally-keys [data-party="labor"] img[src$="/au-alp.svg"]')).toHaveCount(1);
    await expect(page.locator('.el-tally-keys [data-party="coalition"] img[src$="/au-liberal.svg"]')).toHaveCount(1);
    await expect(page.locator('.el-tally-keys [data-party="coalition"] img[src$="/au-nationals.svg"]')).toHaveCount(1);
    await expect(page.locator('.el-tally-keys [data-party="greens"] img[src$="/au-greens.svg"]')).toHaveCount(1);
    const loaded = await page.locator('.el-party-icon').evaluateAll((imgs) => imgs.every((img) => img.complete && img.naturalWidth > 0));
    expect(loaded).toBe(true);

    await serveCivic(page, { house: civicHouse({ 'ca-12': civicRegion('ca-12', { winner: 'd' }), 'tx-23': civicRegion('tx-23', { winner: 'r' }) }) });
    await page.goto(console_('event=us-2026&office=house&race=CA-12'));
    await expect(page.locator('.el-tally-row[data-party-row="dem"] img[src$="/us-dem.svg"]')).toHaveCount(1);
    await expect(page.locator('.el-tally-row[data-party-row="rep"] img[src$="/us-rep.svg"]')).toHaveCount(1);
    await expect(page.locator('#el-drawer .el-cands img[src$="/us-dem.svg"]')).toHaveCount(1);
  });

  test('paints districts progressively on first entry and respects prefers-reduced-motion', async ({ page, isMobile }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto(console_('event=nsw-2027&office=assembly'));
    if (!isMobile) {
      await expect.poll(async () => {
        const count = await page.locator('.el-map-svg [style*="--seat"]').count();
        const sweeping = await page.evaluate(() => document.body.dataset.sweeping === 'true');
        return sweeping && count < 93;
      }, { timeout: 2500 }).toBe(true);
      await expect(page.locator('.el-map-svg [style*="--seat"]')).toHaveCount(93);
    }
    await expect(page.locator('.el-chamber-svg .el-seat.is-final')).toHaveCount(93);

    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.reload();
    await expect(page.locator('.el-chamber-svg .el-seat.is-final')).toHaveCount(93);
    const reducedSweeping = await page.evaluate(() => document.body.dataset.sweeping === 'true');
    expect(reducedSweeping).toBe(false);
  });

  test('keeps status labels concise and aligns column headers with cell values across all election consoles', async ({ page, isMobile }) => {
    await serveCivic(page, { house: civicHouse({ 'al-01': civicRegion('al-01', { winner: 'r' }), 'al-02': civicRegion('al-02', { winner: 'd' }) }) });
    const urls = [
      console_('event=us-2026&office=house'),
      console_('event=us-2026&office=senate'),
      console_('event=vic-2026&office=assembly'),
      console_('event=vic-2026&office=council'),
      console_('event=nsw-2027&office=assembly'),
      console_('event=nsw-2027&office=council'),
      console_('event=au-2028&office=house'),
      console_('event=au-2028&office=senate'),
      '/zh/elections.html?event=vic-2026&office=assembly',
      '/zh/elections.html?event=us-2026&office=house',
    ];
    for (const url of urls) {
      await page.goto(url);
      await page.locator('.el-table tbody tr').first().waitFor();
      if (url === console_('event=vic-2026&office=assembly')) {
        await expect(page.locator('.el-strip b')).toHaveText('Preview');
        await page.locator('[data-expand]').click();
      } else if (url === '/zh/elections.html?event=vic-2026&office=assembly') {
        await expect(page.locator('.el-strip b')).toHaveText('预览');
      } else if (url === console_('event=nsw-2027&office=assembly')) {
        await expect(page.locator('.el-strip b')).toHaveText('2023 baseline');
      }
      const statusTexts = await page.locator('.el-table .el-status').allTextContents();
      for (const text of statusTexts) {
        expect(text).not.toMatch(/Declared by|Called by provider|Electoral Commission|civicAPI|with primary votes|由.*宣布|由提供方判定/i);
      }
      const metrics = await page.evaluate(() => {
        const table = document.querySelector('.el-table');
        const headers = [...table.tHead.rows[0].cells].filter((cell) => getComputedStyle(cell).display !== 'none');
        const firstRowCells = [...table.tBodies[0].rows[0].cells].filter((cell) => getComputedStyle(cell).display !== 'none');
        const innerEdge = (cell) => {
          const cs = getComputedStyle(cell);
          const rect = cell.getBoundingClientRect();
          const left = rect.left + parseFloat(cs.paddingLeft);
          const right = rect.right - parseFloat(cs.paddingRight);
          const align = cs.textAlign === 'center' ? 'center' : cs.textAlign === 'right' ? 'right' : 'left';
          return { align, left, right, center: (left + right) / 2 };
        };
        const deltas = headers.map((th, idx) => {
          const h = innerEdge(th);
          const c = innerEdge(firstRowCells[idx]);
          const edgeDelta = h.align === 'right'
            ? Math.abs(h.right - c.right)
            : h.align === 'center'
              ? Math.abs(h.center - c.center)
              : Math.abs(h.left - c.left);
          return {
            header: th.textContent.trim(),
            isProgress: th.classList.contains('el-col-progress'),
            align: h.align,
            sameAlign: h.align === c.align,
            edgeDelta,
          };
        });
        return {
          cut: [...table.querySelectorAll('th, td')].filter((cell) => cell.scrollWidth > cell.clientWidth + 1).map((cell) => cell.textContent.trim()),
          deltas,
        };
      });
      // Names are never cut short; a table wider than its panel scrolls sideways with the seat column fixed.
      expect(metrics.cut, `${url} cut cells`).toEqual([]);
      for (const item of metrics.deltas) {
        if (item.isProgress) expect(item.align, `${url} ${item.header} right-aligned progress`).toBe('right');
        expect(item.sameAlign, `${url} ${item.header} text-align parity`).toBe(true);
        expect(item.edgeDelta, `${url} ${item.header} content edge alignment`).toBeLessThanOrEqual(1);
      }
    }
  });
});
