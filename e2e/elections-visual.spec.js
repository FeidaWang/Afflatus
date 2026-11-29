import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { serveVicFeed, vicFeedFixture } from './helpers/vicFeed.js';

const V2 = '/en/elections.html?event=vic-2026&office=assembly&layout=v2';

let timeline;
let expectedTop;

// The atlas and equal-seat map draw after the map file arrives, later than the rest of the layout.
const mapsDrawn = async (page) => {
  await expect(page.locator('.el-v2-atlas')).toHaveCount(2);
  await expect(page.locator('.el-v2-equal')).toBeVisible();
};

test.beforeAll(async () => {
  ({ timeline } = await vicFeedFixture());
  const { none, ...parties } = timeline.entries.at(-1).seats;
  expectedTop = Math.max(...Object.values(parties));
});

test('the visual layout appears and its party count matches the snapshot', async ({ page }) => {
  await serveVicFeed(page, { stage: 'counting', timeline });
  await page.goto(V2);
  await expect(page.locator('#el-v2')).toBeVisible();
  await expect(page.locator('.el-v2-hemi .el-v2-mark')).toHaveCount(88);
  await expect(page.locator('.el-v2-hemi-n')).toHaveText(String(expectedTop));
});

test('the chart layout is the Victorian default; layout=classic keeps the current layout', async ({ page }) => {
  await serveVicFeed(page, { stage: 'counting', timeline });
  await page.goto('/en/elections.html?event=vic-2026&office=assembly');
  await expect(page.locator('#el-v2')).toBeVisible();
  expect(page.url()).not.toContain('layout=');
  await page.goto('/en/elections.html?event=vic-2026&office=assembly&layout=classic');
  await expect(page.locator('#el-tally')).toBeVisible();
  await expect(page.locator('#el-v2')).toHaveCount(0);
});

test('RSI AI projections show in every chart, apart from declarations, and on the card', async ({ page }) => {
  await serveVicFeed(page, { stage: 'counting', timeline, projected: ['ashwood'] });
  await page.goto(V2);
  await mapsDrawn(page);
  await expect(page.locator('.el-v2-hemi [data-seat="ashwood"] .el-v2-proj-dot')).toHaveCount(1);
  await expect(page.locator('.el-v2-hemi .el-v2-proj-dot')).toHaveCount(1);
  await expect(page.locator('.el-v2-atlas [data-seat="ashwood"]').first()).toHaveClass(/is-projected/);
  await expect(page.locator('.el-v2-equal [data-seat="ashwood"]')).toHaveClass(/is-projected/);
  await expect(page.locator('.el-v2-strip .el-v2-mark[data-seat="ashwood"]')).toHaveClass(/is-projected/);
  await expect(page.locator('.el-v2-scatter [data-seat="ashwood"]')).toHaveClass(/is-projected/);
  await expect(page.locator('.el-v2-hemi [data-seat="ashwood"]')).toHaveAttribute('aria-label', /Projected by RSI AI/);
  await page.locator('.el-v2-hemi [data-seat="ashwood"]').click();
  await expect(page.locator('#el-v2')).toContainText('Projected by RSI AI · ');
});

test('switching to the Council returns to the current layout and keeps layout in the URL', async ({ page }) => {
  await serveVicFeed(page, { stage: 'counting', timeline });
  await page.goto(V2);
  await expect(page.locator('#el-v2')).toBeVisible();
  await page.getByRole('button', { name: 'Council' }).click();
  await expect(page.locator('#el-v2')).toHaveCount(0);
  await expect(page.locator('#el-tally')).toBeVisible();
  expect(page.url()).not.toContain('layout=');
  // The chart layout's listeners left with it.
  const silenced = await page.evaluate(() => {
    const event = new ErrorEvent('error', { message: 'ResizeObserver loop completed with undelivered notifications.', cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(silenced).toBe(false);
});

test('Council with layout=v2 neither holds the header nor downloads the chart code', async ({ page }) => {
  const chunks = [];
  page.on('request', (request) => request.url().includes('electionsVisual') && chunks.push(request.url()));
  await serveVicFeed(page, { stage: 'counting', timeline });
  await page.goto('/en/elections.html?event=vic-2026&office=council&layout=v2');
  await expect(page.locator('#el-hero-controls')).not.toBeEmpty();
  await expect(page.locator('body')).not.toHaveAttribute('data-layout');
  await page.waitForLoadState('networkidle');
  expect(chunks).toEqual([]);
});

test('if the chart code fails to load after results arrived, the current layout is drawn', async ({ page }) => {
  await serveVicFeed(page, { stage: 'counting', timeline });
  let served;
  const snapshotServed = new Promise((resolve) => { served = resolve; });
  await page.route('**/elections-feed/vic-2026/snapshots/**', async (route) => { await route.fallback(); served(); });
  await page.route('**/assets/electionsVisual-*.js', async (route) => {
    await snapshotServed;
    await new Promise((resolve) => { setTimeout(resolve, 500); });
    await route.abort();
  });
  await page.goto(V2);
  // The results are drawn, not just the loading view (which also has #el-tally).
  await expect(page.locator('#el-tally')).toContainText('88/88');
  await expect(page.locator('#el-v2')).toHaveCount(0);
});

test('pointing at a seat highlights it in every chart and shows it on the card', async ({ page, isMobile }) => {
  test.skip(isMobile, 'hover needs a pointer');
  await serveVicFeed(page, { stage: 'counting', timeline });
  await page.goto(V2);
  await mapsDrawn(page);
  await page.locator('.el-v2-strip [data-seat="brunswick"]').first().hover();
  const all = await page.locator('#el-v2 [data-seat="brunswick"]').count();
  expect(all).toBeGreaterThan(3);
  await expect(page.locator('#el-v2 [data-seat="brunswick"].is-linked')).toHaveCount(all);
  await expect(page.locator('#el-v2-card h2')).toHaveText('Brunswick');
});

test('clicking a seat writes it to the URL and it stays selected after a reload', async ({ page }) => {
  await serveVicFeed(page, { stage: 'counting', timeline });
  await page.goto(V2);
  await page.locator('.el-v2-hemi [data-seat="brunswick"]').click();
  await expect(page).toHaveURL(/race=brunswick/);
  await expect(page.locator('#el-v2-card h2')).toHaveText('Brunswick');
  await page.reload();
  await expect(page.locator('#el-v2')).toBeVisible();
  await expect(page.locator('#el-v2-card h2')).toHaveText('Brunswick');
});

test('the shade switch writes to the URL and recolours the map', async ({ page }) => {
  await serveVicFeed(page, { stage: 'counting', timeline });
  await page.goto(V2);
  const seat = page.locator('.el-v2-atlas [data-seat="brunswick"]').first();
  const before = await seat.getAttribute('fill');
  await page.getByRole('button', { name: 'One Nation vote' }).click();
  await expect(page).toHaveURL(/shade=onenation/);
  await expect.poll(() => seat.getAttribute('fill')).not.toBe(before);
  await page.reload();
  await expect(page.getByRole('button', { name: 'One Nation vote' })).toHaveAttribute('aria-pressed', 'true');
});

test('dragging the timeline shows the party count at that moment', async ({ page }) => {
  await serveVicFeed(page, { stage: 'counting', timeline });
  await page.goto(V2);
  const { none, ...first } = timeline.entries[0].seats;
  const atStart = Math.max(...Object.values(first));
  expect(atStart).not.toBe(expectedTop);
  await page.locator('.el-v2-range').fill('0');
  await expect(page.locator('.el-v2-hemi-n')).toHaveText(String(atStart));
});

test('a live snapshot newer than timeline.json is the last timeline position', async ({ page }) => {
  await serveVicFeed(page, { stage: 'counting', timeline: { ...timeline, entries: timeline.entries.slice(0, 1) } });
  await page.goto(V2);
  const range = page.locator('.el-v2-range');
  await expect(range).toHaveAttribute('max', '1');
  await expect(range).toHaveValue('1');
  await expect(page.locator('.el-v2-hemi-n')).toHaveText(String(expectedTop));
  const { none, ...first } = timeline.entries[0].seats;
  await range.fill('0');
  await expect(page.locator('.el-v2-hemi-n')).toHaveText(String(Math.max(...Object.values(first))));
  await expect(page.locator('[data-replay="exit"]')).toBeVisible();
  // Dragging back to the end returns to the live count rather than replaying it.
  await page.locator('.el-v2-range').fill('1');
  await expect(page.locator('[data-replay="exit"]')).toHaveCount(0);
  await expect(page.locator('.el-v2-hemi-n')).toHaveText(String(expectedTop));
  await expect(page.locator('.el-v2-range')).toHaveValue('1');
});

test('without timeline.json the old replay bar is used', async ({ page }) => {
  await serveVicFeed(page, { stage: 'counting', timeline: null });
  await page.goto(V2);
  await expect(page.locator('#el-v2')).toBeVisible();
  await expect(page.locator('.el-v2-replay')).toHaveCount(0);
  await expect(page.locator('#el-replay')).toBeAttached();
});

test('early in the count most seats have no leader and the page does not break', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await serveVicFeed(page, { stage: 'early', timeline });
  await page.goto(V2);
  await expect(page.locator('.el-v2-hemi-n')).toBeVisible();
  await expect(page.locator('.el-v2-hemi .el-v2-mark')).toHaveCount(88);
  await mapsDrawn(page);
  await expect.poll(() => page.locator('#el-v2').innerHTML()).not.toContain('NaN');
  expect(errors).toEqual([]);
});

test('only the ResizeObserver loop report is silenced; other page errors still surface', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await serveVicFeed(page, { stage: 'counting', timeline });
  await page.goto(V2);
  await expect(page.locator('#el-v2')).toBeVisible();
  const silenced = await page.evaluate(() => ['ResizeObserver loop completed with undelivered notifications.', 'a real failure'].map((message) => {
    const event = new ErrorEvent('error', { message, cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  }));
  expect(silenced).toEqual([true, false]);
  await page.evaluate(() => {
    const script = document.createElement('script');
    script.textContent = 'throw new Error("a real failure")';
    document.head.append(script);
  });
  await expect.poll(() => errors).toEqual(['a real failure']);
});

test('results arriving do not push the visual layout down; the old layout has no hold', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await serveVicFeed(page, { stage: 'counting', timeline });
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  await page.route('**/elections-feed/vic-2026/latest.json', async (route) => { await gate; await route.fallback(); });
  await page.goto(V2);
  await expect(page.locator('#el-hero-controls')).not.toBeEmpty();
  await expect(page.locator('body')).toHaveAttribute('data-layout', 'v2');
  const top = () => page.locator('#el-view').evaluate((element) => Math.round(element.getBoundingClientRect().top));
  const before = await top();
  release();
  await expect(page.locator('#el-v2')).toBeVisible();
  expect(await top()).toBe(before);
  await page.goto('/en/elections.html?event=vic-2026&office=assembly&layout=classic');
  await expect(page.locator('#el-tally')).toBeVisible();
  await expect(page.locator('body')).not.toHaveAttribute('data-layout');
});

test('a declared seat is drawn with its ring and marker', async ({ page }) => {
  await serveVicFeed(page, { stage: 'declared', timeline });
  await page.goto(V2);
  const hemi = page.locator('.el-v2-hemi [data-seat="albert-park"]');
  await expect(hemi.locator('circle')).toHaveCount(2);
  await expect(hemi.locator('circle').first()).toHaveAttribute('stroke', '#1A1A1A');
  await expect(page.locator('.el-v2-atlas [data-seat="albert-park"]').first()).toHaveClass(/is-declared/);
  await expect(page.locator('.el-v2-equal [data-seat="albert-park"]')).toHaveClass(/is-declared/);
  await expect(page.locator('.el-v2-strip .el-v2-mark[data-seat="albert-park"]')).toHaveClass(/is-declared/);
  await expect(page.locator('.el-v2-scatter [data-seat="albert-park"]')).toHaveClass(/is-declared/);
  await expect(page.locator('.el-v2-ring-key')).toHaveText('dark outline = declared · dashed = Projected by RSI AI');
  // A seat that is only leading has neither.
  await expect(page.locator('.el-v2-hemi [data-seat="ashwood"] circle')).toHaveCount(1);
  await expect(page.locator('.el-v2-atlas [data-seat="ashwood"]').first()).not.toHaveClass(/is-declared/);
});

test('keyboard: Tab into the seat chart, arrows move, Enter selects, Esc clears', async ({ page, isMobile }) => {
  test.skip(isMobile, 'needs a keyboard');
  await serveVicFeed(page, { stage: 'counting', timeline });
  await page.goto(V2);
  await expect(page.locator('.el-v2-hemi .el-v2-mark')).toHaveCount(88);
  const inHemi = () => page.evaluate(() => Boolean(document.activeElement?.closest('.el-v2-hemi')));
  for (let i = 0; i < 80 && !(await inHemi()); i += 1) await page.keyboard.press('Tab');
  expect(await inHemi()).toBe(true);
  const focused = () => page.evaluate(() => document.activeElement?.closest('.el-v2-hemi') && document.activeElement.dataset.seat);
  const start = await focused();
  await page.keyboard.press('ArrowRight');
  const next = await focused();
  expect(next).toBeTruthy();
  expect(next).not.toBe(start);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp(`race=${next}`));
  await page.keyboard.press('Escape');
  await expect(page).not.toHaveURL(/race=/);
  expect(await focused()).toBe(next);
});

test('the seat the keyboard lands on is read out; pointing is not', async ({ page, isMobile }) => {
  test.skip(isMobile, 'needs a keyboard');
  await serveVicFeed(page, { stage: 'counting', timeline });
  await page.goto(V2);
  await mapsDrawn(page);
  await page.locator('.el-v2-strip [data-seat="brunswick"]').first().hover();
  await page.waitForTimeout(600);
  await expect(page.locator('#el-live')).not.toContainText('Brunswick');
  const inHemi = () => page.evaluate(() => Boolean(document.activeElement?.closest('.el-v2-hemi')));
  for (let i = 0; i < 80 && !(await inHemi()); i += 1) await page.keyboard.press('Tab');
  await page.keyboard.press('ArrowRight');
  const { seat, label } = await page.evaluate(() => ({ seat: document.activeElement.dataset.seat, label: document.activeElement.getAttribute('aria-label') }));
  expect(label).toMatch(/^.+ · .+ · (ahead|declared) · \d+\.\d%$|^.+ · no leader$/);
  await expect(page.locator('#el-live')).toHaveText(label);
  await page.keyboard.press('Enter');
  await expect(page.locator(`.el-v2-hemi [data-seat="${seat}"]`)).toHaveAttribute('aria-current', 'true');
  await expect(page.locator('.el-v2-hemi [aria-current]')).toHaveCount(1);
});

test('a repaint keeps focus on the Melbourne map rather than the state map', async ({ page, isMobile }) => {
  test.skip(isMobile, 'needs a keyboard');
  await serveVicFeed(page, { stage: 'counting', timeline });
  await page.goto(V2);
  await mapsDrawn(page);
  const metro = page.locator('.el-v2-atlas-metro [data-seat="brunswick"]');
  await metro.focus();
  // A narrower window redraws the charts with text (not the maps), which puts focus back.
  const strip = await page.locator('.el-v2-strip').elementHandle();
  const { width, height } = page.viewportSize();
  await page.setViewportSize({ width: width - 200, height });
  await expect.poll(() => strip.evaluate((element) => element.isConnected)).toBe(false);
  expect(await page.evaluate(() => document.activeElement?.closest('.el-v2-atlas-metro') && document.activeElement.dataset.seat)).toBe('brunswick');
  await expect(metro).toHaveAttribute('tabindex', '0');
});

test('the Chinese page at 390 px does not scroll sideways and its copy is Chinese', async ({ page }) => {
  await serveVicFeed(page, { stage: 'counting', timeline });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${V2.replace('/en/', '/zh/')}&race=narre-warren-north`);
  await expect(page.locator('#el-v2')).toBeAttached();
  await expect(page.locator('.el-v2-hemi')).toContainText('过半需 45 席');
  await mapsDrawn(page);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test('has no serious axe violations', async ({ page }) => {
  await serveVicFeed(page, { stage: 'counting', timeline });
  await page.goto(`${V2}&race=brunswick`);
  await expect(page.locator('.el-v2-timeline')).toBeAttached();
  await page.evaluate(() => Promise.all((document.getElementById('el-drawer')?.getAnimations() || []).map((animation) => animation.finished)));
  const { violations } = await new AxeBuilder({ page }).include('main').analyze();
  expect(violations.filter((item) => ['serious', 'critical'].includes(item.impact)).map((item) => `${item.id}: ${item.nodes[0]?.target}`)).toEqual([]);
});

test('the calendar page does not download D3', async ({ page }) => {
  // alphaDecay is a d3-force method name, so it survives minification.
  const scriptsOf = async (url) => {
    const scripts = [];
    page.on('response', (response) => response.url().endsWith('.js') && scripts.push(response.url()));
    await page.goto(url);
    await page.waitForLoadState('networkidle');
    page.removeAllListeners('response');
    return Promise.all(scripts.map(async (script) => (await page.request.get(script)).text()));
  };
  const calendar = await scriptsOf('/en/elections.html');
  expect(calendar.length).toBeGreaterThan(0);
  for (const text of calendar) expect(text).not.toContain('alphaDecay');
  // The marker is real: the results page with the visual layout does download it.
  await serveVicFeed(page, { stage: 'counting', timeline });
  const visual = await scriptsOf(V2);
  await expect(page.locator('#el-v2')).toBeVisible();
  expect(visual.some((text) => text.includes('alphaDecay'))).toBe(true);
});
