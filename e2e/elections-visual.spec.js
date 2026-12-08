import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { contrastRatio } from '../src/lib/electionRules.js';
import { VIC_CHECKED, serveVicFeed, vicFeedFixture } from './helpers/vicFeed.js';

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

test('switching to the Council keeps the chart layout, drawn region by region', async ({ page }) => {
  await serveVicFeed(page, { stage: 'counting', timeline });
  await page.goto(V2);
  await expect(page.locator('#el-v2')).toBeVisible();
  await page.getByRole('button', { name: 'Council' }).click();
  await expect(page.locator('#el-v2.is-region')).toBeVisible();
  await expect(page.locator('#el-tally')).toHaveCount(0);
  expect(page.url()).not.toContain('layout=');
  // The Assembly's charts left with it.
  await expect(page.locator('.el-v2-flow, .el-v2-equal, .el-v2-scatter, .el-v2-strip')).toHaveCount(0);
});

test('Council with layout=classic keeps the earlier layout and does not download the chart code', async ({ page }) => {
  const chunks = [];
  page.on('request', (request) => request.url().includes('electionsVisual') && chunks.push(request.url()));
  await serveVicFeed(page, { stage: 'counting', timeline });
  await page.goto('/en/elections.html?event=vic-2026&office=council&layout=classic');
  await expect(page.locator('#el-tally')).toBeVisible();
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

test('clicking the timeline looks back to that moment; the slider shows only for the keyboard', async ({ page, isMobile }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await serveVicFeed(page, { stage: 'counting', timeline });
  await page.goto(V2);
  const { none, ...first } = timeline.entries[0].seats;
  await expect(page.locator('.el-v2-range')).toHaveCSS('clip-path', 'inset(50%)');
  await page.locator('.el-v2-timeline-hit').first().click({ force: isMobile });
  await expect(page.locator('.el-v2-hemi-n')).toHaveText(String(Math.max(...Object.values(first))));
  await expect(page.locator('.el-v2-timeline-when')).toBeVisible();
  await page.locator('.el-v2-replay [data-replay="exit"]').click();
  await expect(page.locator('[data-replay="exit"]')).toHaveCount(0);
  await expect(page.locator('.el-v2-hemi-n')).toHaveText(String(expectedTop));
});

test('with a mouse the lower charts name the seat beside the pointer; a click pins it with a way to the seat card', async ({ page, isMobile }) => {
  test.skip(isMobile, 'touch keeps the page’s own seat card');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await serveVicFeed(page, { stage: 'counting', timeline });
  await page.goto(V2);
  await mapsDrawn(page);
  const bar = page.locator('[data-v2-slot="strip"] .el-v2-mark').first();
  await bar.evaluate((node) => node.scrollIntoView({ block: 'center' }));
  const seat = await bar.getAttribute('data-seat');
  await bar.hover();
  const tip = page.locator('.el-v2-tip');
  await expect(tip).toBeVisible();
  await expect(tip.locator('[data-tip-go]')).toHaveCount(0);
  await expect(page.locator(`[data-v2-slot="equal"] [data-seat="${seat}"]`)).toHaveClass(/is-linked/);
  await bar.click();
  await expect(tip).toHaveClass(/is-pinned/);
  await tip.locator('[data-tip-go]').click();
  await expect(tip).toBeHidden();
  // The click opened the seat's details; the button brought them (the drawer, or else the seat card) into view.
  await expect.poll(() => page.evaluate(() => {
    const shown = [document.getElementById('el-drawer'), document.getElementById('el-v2-card')].find((element) => element?.getClientRects().length);
    const { top, bottom } = shown.getBoundingClientRect();
    return bottom > 0 && top < innerHeight;
  })).toBe(true);
});

test('the statewide first preferences are shown open, with no disclosure', async ({ page }) => {
  await serveVicFeed(page, { stage: 'counting', timeline });
  await page.goto(V2);
  await expect(page.locator('.el-v2-votes .el-vic-primary table')).toBeVisible();
  await expect(page.locator('.el-v2-votes summary')).toHaveCount(0);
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

test('results arriving do not push the visual layout down', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await serveVicFeed(page, { stage: 'counting', timeline });
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  await page.route('**/elections-feed/vic-2026/latest.json', async (route) => { await gate; await route.fallback(); });
  await page.goto(V2);
  await expect(page.locator('#el-hero-controls')).not.toBeEmpty();
  const top = () => page.locator('#el-view').evaluate((element) => Math.round(element.getBoundingClientRect().top));
  const before = await top();
  release();
  await expect(page.locator('#el-v2')).toBeVisible();
  expect(await top()).toBe(before);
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

/* ---------- Roadmap R1: one header row, no pause, a named source ---------- */

const headerCentres = (page) => page.locator('.el-command').evaluate((bar) => [...bar.querySelectorAll('.el-events ul, .el-seg, .el-strip')]
  .map((element) => element.getBoundingClientRect()).map((box) => box.top + box.height / 2));

test('every election page keeps its header on one row at 1512 and 390 px, in both languages', async ({ page }) => {
  await serveVicFeed(page, { stage: 'counting', timeline });
  await page.route('https://civicapi.org/**', (route) => route.abort());
  for (const width of [1512, 390]) {
    await page.setViewportSize({ width, height: 900 });
    for (const lang of ['en', 'zh']) {
      for (const query of ['event=us-2026&office=house', 'event=vic-2026&office=assembly', 'event=vic-2026&office=council', 'event=nsw-2027', 'event=au-2028', 'event=us-2028']) {
        await page.goto(`/${lang}/elections.html?${query}`);
        await expect(page.locator('.el-events [aria-current="page"]')).toBeVisible();
        const centres = await headerCentres(page);
        expect(Math.max(...centres) - Math.min(...centres), `${width} ${lang} ${query} ${centres}`).toBeLessThanOrEqual(2);
        // The election switcher starts with the way back; the current election is the title, not a second heading.
        await expect(page.locator('.el-events li').first()).toHaveText(lang === 'en' ? 'All elections' : '全部选举');
        await expect(page.locator('.el-events-all')).toHaveCount(0);
        expect((await page.locator('#el-title').boundingBox()).width).toBeLessThanOrEqual(1);
        // Grouped so that a plain search of the code for the removed labels finds nothing.
        await expect(page.locator('body')).not.toContainText(/(Pause|Resume) updates|(暂停|恢复)更新|Unofficial (results)|非正式(结果)/);
      }
    }
  }
});

test('the Victorian strip names VEC as the source and still opens the source notes', async ({ page }) => {
  await serveVicFeed(page, { stage: 'counting', timeline });
  await page.goto('/zh/elections.html?event=vic-2026&office=assembly');
  await expect(page.locator('.el-strip b')).toHaveText('数据来源 · VEC');
  await expect(page.locator('.el-strip')).toContainText('覆盖 88/88');
  await expect(page.locator('.el-strip')).toContainText('检查');
  await page.locator('#el-source-btn').click();
  await expect(page.locator('#el-sources')).toBeVisible();
  await page.goto('/en/elections.html?event=vic-2026&office=assembly');
  await expect(page.locator('.el-strip b')).toHaveText('Source · VEC');
});

test('the calendar names VEC as the source and uses the official Chinese house names', async ({ page }) => {
  await page.clock.setFixedTime(new Date(VIC_CHECKED));
  await serveVicFeed(page, { stage: 'counting', timeline });
  await page.route('https://civicapi.org/**', (route) => route.abort());
  await page.goto('/zh/elections.html?view=calendar');
  await expect(page.locator('.el-strip b')).toHaveText('数据来源 · VEC');
  await expect(page.locator('#el-hub-count')).toContainText('立法议会 ');
  await expect(page.getByRole('link', { name: '立法院结果 →' })).toBeVisible();
  await expect(page.locator('main')).not.toContainText(/下议院|上议院/);
});

/* ---------- Roadmap R2: the race table ---------- */

const openTable = async (page) => {
  await page.locator('details.el-v2-table', { has: page.locator('#el-races-table') }).locator('summary').click();
  await page.locator('[data-expand]').click();
  await expect(page.locator('.el-table tbody tr')).toHaveCount(88);
};

test('all 88 Victorian rows show whole names with a gap after every party badge, in both languages', async ({ page }) => {
  await serveVicFeed(page, { stage: 'counting', timeline });
  for (const width of [1512, 390]) {
    await page.setViewportSize({ width, height: 900 });
    for (const lang of ['en', 'zh']) {
      await page.goto(`/${lang}/elections.html?event=vic-2026&office=assembly`);
      await openTable(page);
      const report = await page.locator('.el-table').evaluate((table) => ({
        cut: [...table.querySelectorAll('th, td')].filter((cell) => cell.scrollWidth > cell.clientWidth + 1).map((cell) => cell.textContent.trim()),
        gaps: [...table.querySelectorAll('.el-party-badge')].map((badge) => {
          const range = document.createRange();
          const text = [...badge.parentElement.childNodes].find((node) => node !== badge && node.textContent.trim());
          range.selectNodeContents(text);
          return range.getBoundingClientRect().left - badge.getBoundingClientRect().right;
        }),
        numbersRight: [...table.querySelectorAll('td.el-num')].every((cell) => getComputedStyle(cell).textAlign === 'right' && getComputedStyle(cell).fontVariantNumeric.includes('tabular-nums')),
      }));
      expect(report.cut, `${width} ${lang}`).toEqual([]);
      expect(Math.min(...report.gaps), `${width} ${lang}`).toBeGreaterThanOrEqual(6);
      expect(report.numbersRight).toBe(true);
    }
  }
});

test('a Projected by RSI AI row fills only its status cell, in the party colour, with readable text', async ({ page }) => {
  await serveVicFeed(page, { stage: 'counting', timeline, projected: ['ashwood'] });
  await page.goto(V2);
  await openTable(page);
  const cells = await page.locator('tr[data-row="ashwood"]').evaluate((row) => [...row.cells].map((cell) => ({
    projected: cell.classList.contains('is-projected'),
    background: getComputedStyle(cell).backgroundColor,
    color: getComputedStyle(cell).color,
  })));
  const hex = (rgb) => `#${rgb.match(/\d+/g).slice(0, 3).map((n) => Number(n).toString(16).padStart(2, '0')).join('')}`;
  const [status] = cells.filter((cell) => cell.projected);
  expect(status).toBeTruthy();
  expect(status.background).not.toBe('rgba(0, 0, 0, 0)');
  expect(contrastRatio(hex(status.background), hex(status.color))).toBeGreaterThanOrEqual(4.5);
  for (const cell of cells.filter((item) => !item.projected)) expect(cell.background).not.toBe(status.background);
  await expect(page.locator('tr[data-row="ashwood"] td.is-projected')).toContainText('Projected by RSI AI');
  await expect(page.locator('td.is-projected')).toHaveCount(1);
});

test('the table header stays in view, and a desktop column can be dragged wider', async ({ page, isMobile }) => {
  test.skip(isMobile, 'dragging a column edge needs a mouse');
  await serveVicFeed(page, { stage: 'counting', timeline });
  await page.goto(V2);
  await openTable(page);
  const scroller = page.locator('.el-table-scroll');
  await scroller.evaluate((element) => { element.scrollTop = 400; });
  const [boxTop, headTop] = await scroller.evaluate((element) => [element.getBoundingClientRect().top, element.querySelector('thead th').getBoundingClientRect().top]);
  expect(Math.abs(headTop - boxTop)).toBeLessThanOrEqual(1);
  const header = page.locator('.el-table thead th').nth(1);
  await header.scrollIntoViewIfNeeded();
  const before = (await header.boundingBox()).width;
  const grip = await page.locator('.el-table thead th').nth(1).locator('.el-col-grip').boundingBox();
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await page.mouse.down();
  await page.mouse.move(grip.x + grip.width / 2 + 60, grip.y + grip.height / 2, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => (await header.boundingBox()).width - before).toBeCloseTo(60, -1);
  // Sorting redraws the table; the width stays.
  await page.locator('[data-sort="status"]').click();
  await expect.poll(async () => (await page.locator('.el-table thead th').nth(1).boundingBox()).width - before).toBeCloseTo(60, -1);
});

test('the calendar header is one row too, and the party counts sit in two even columns on a phone', async ({ page }) => {
  await page.clock.setFixedTime(new Date(VIC_CHECKED));
  await serveVicFeed(page, { stage: 'counting', timeline });
  await page.route('https://civicapi.org/**', (route) => route.abort());
  for (const width of [1512, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/zh/elections.html?view=calendar');
    await expect(page.locator('.el-strip b')).toHaveText('数据来源 · VEC');
    const [title, strip] = await Promise.all(['#el-title', '#el-strip'].map(async (selector) => {
      const box = await page.locator(selector).boundingBox();
      return box.y + box.height / 2;
    }));
    expect(Math.abs(title - strip), `${width}`).toBeLessThanOrEqual(2);
  }
  await page.goto(V2);
  await expect(page.locator('.el-v2-chips li').first()).toBeVisible();
  const chips = await page.locator('.el-v2-chips li').evaluateAll((items) => items.map((item) => item.getBoundingClientRect()).map((box) => [Math.round(box.x), Math.round(box.width)]));
  expect(new Set(chips.map(([, w]) => w)).size).toBe(1);
  expect(new Set(chips.map(([x]) => x)).size).toBe(2);
});

/* ---------- Roadmap R3, R7 and the merged source ---------- */

test('the Assembly shows the latest tally without automatically playing the count history', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await serveVicFeed(page, { stage: 'counting', timeline, projected: ['ashwood'] });
  await page.goto(V2);
  await mapsDrawn(page);
  await expect(page.locator('#el-v2.is-intro')).toHaveCount(0);
  await expect(page.locator('.el-v2-hemi-n')).toHaveText(String(expectedTop));
  await expect(page.locator('.el-v2-hemi .el-v2-proj-dot')).toHaveCount(1);
  await expect(page.locator('.el-v2-hemi-roll, .el-v2-seat-roll')).toHaveCount(0);
  await expect(page.locator('#el-v2-timeline-note')).toContainText('Long gaps between batches are compressed');
});

test('Assembly tallies roll from the previous live batch and respect reduced motion', async ({ page }) => {
  const control = await serveVicFeed(page, { stage: 'early', timeline });
  const early = timeline.entries[0].seats;
  const latest = timeline.entries.at(-1).seats;
  const { none, ...parties } = early;
  const earlyTop = String(Math.max(...Object.values(parties)));
  const changed = Object.keys(parties).find((party) => early[party] > 0 && latest[party] > 0 && early[party] !== latest[party]);
  expect(changed).toBeDefined();
  for (const motion of ['no-preference', 'reduce']) {
    control.stage = 'early';
    await page.emulateMedia({ reducedMotion: motion });
    await page.goto(V2);
    await mapsDrawn(page);
    await expect(page.locator('.el-v2-hemi-n')).toHaveText(earlyTop);
    await expect(page.locator('.el-v2-hemi-roll, .el-v2-seat-roll')).toHaveCount(0);
    await page.evaluate(() => {
      window.seatRollStarts = [];
      new MutationObserver((records) => {
        for (const { addedNodes } of records) for (const node of addedNodes) {
          if (node.matches?.('.el-v2-hemi-roll')) {
            window.seatRollStarts.push(['chamber', node.querySelector('.el-v2-hemi-roll-digit')?.textContent]);
          } else if (node.matches?.('.el-v2-seat-roll')) {
            window.seatRollStarts.push([node.closest('li')?.dataset.party, node.dataset.lower]);
          }
        }
      }).observe(document.getElementById('el-v2'), { childList: true, subtree: true });
    });
    control.stage = 'counting';
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(page.locator('.el-v2-hemi-n')).toHaveText(String(expectedTop));
    await expect(page.locator(`.el-v2-chips [data-party="${changed}"] b`)).toHaveText(String(latest[changed]));
    await expect(page.locator('.el-v2-hemi-roll, .el-v2-seat-roll')).toHaveCount(0);
    const rolls = await page.evaluate(() => window.seatRollStarts);
    if (motion === 'reduce') expect(rolls).toEqual([]);
    else {
      expect(rolls).toContainEqual(['chamber', earlyTop]);
      expect(rolls).toContainEqual([changed, String(early[changed])]);
    }
  }
});

test('VEC is named once: in the header, not again in the count panel', async ({ page }) => {
  await serveVicFeed(page, { stage: 'counting', timeline });
  await page.goto(V2);
  await expect(page.locator('.el-strip b')).toHaveText('Source · VEC');
  await expect(page.locator('#el-vic-official')).toHaveCount(0);
  await page.locator('#el-source-btn').click();
  await expect(page.locator('#el-sources .el-sources-status a')).toHaveText('Victorian Electoral Commission ↗');
});

test('a delayed feed is reported with Checked in both languages, without a tally badge', async ({ page }) => {
  await serveVicFeed(page, { stage: 'counting', timeline });
  await page.clock.setFixedTime(new Date(Date.parse(VIC_CHECKED) + 25 * 60_000));
  for (const [lang, warning, labels] of [
    ['en', 'Updates delayed', ['Official source', 'Latest count file', 'Checked', 'Coverage']],
    ['zh', '更新延迟', ['官方来源', '最新计票文件', '检查', '覆盖']],
  ]) {
    await page.goto(`/${lang}/elections.html?event=vic-2026&office=assembly`);
    await expect(page.locator('.el-strip-checked .el-check-warning')).toHaveText(warning);
    await expect(page.locator('.el-strip-checked')).toBeVisible();
    await expect(page.locator('#el-vic-summary')).not.toContainText(warning);
    await page.locator('#el-source-btn').click();
    await expect(page.locator('#el-sources .el-sources-status dt')).toHaveText(labels);
    await expect(page.locator('#el-sources .el-sources-checked')).toContainText(warning);
    await expect(page.locator('#el-sources-attribution')).not.toHaveAttribute('open');
  }
});

test('the seat chart has the chamber\'s shape: government on the Speaker\'s right, opposition on the left', async ({ page }) => {
  await serveVicFeed(page, { stage: 'counting', timeline });
  await page.goto(V2);
  await expect(page.locator('.el-v2-room')).toContainText('Speaker');
  const sides = page.locator('.el-v2-hemi-side');
  await expect(sides).toHaveText([/^Government[ ·]*[A-Z]/, /^Opposition[ ·]*[A-Z]/]);
  await expect(sides.nth(0)).toHaveAttribute('text-anchor', 'end');
  await expect(sides.nth(1)).toHaveAttribute('text-anchor', 'start');
});

test('a Projected by RSI AI seat card has a status bar in the party colour with readable text', async ({ page, isMobile }) => {
  test.skip(isMobile, 'the seat card is the desktop panel; phones use the sheet');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await serveVicFeed(page, { stage: 'counting', timeline, projected: ['ashwood'] });
  await page.goto(`${V2}&race=ashwood`);
  const bar = page.locator('#el-v2-card .el-status-bar.is-projected');
  await expect(bar).toContainText('Projected by RSI AI');
  // The card is redrawn when new data arrives, so the bar is looked up afresh on each read.
  const hex = (rgb) => `#${(rgb.match(/\d+/g) ?? [0, 0, 0]).slice(0, 3).map((n) => Number(n).toString(16).padStart(2, '0')).join('')}`;
  await expect.poll(async () => {
    const [background, color] = await page.evaluate(() => {
      const node = document.querySelector('#el-v2-card .el-status-bar.is-projected');
      return node ? [getComputedStyle(node).backgroundColor, getComputedStyle(node).color] : ['', ''];
    });
    return contrastRatio(hex(background), hex(color));
  }).toBeGreaterThanOrEqual(4.5);
});

test('the seat card’s “Ahead” bar is filled in the leader’s colour and carries its logo', async ({ page, isMobile }) => {
  test.skip(isMobile, 'the seat card is the desktop panel; phones use the sheet');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await serveVicFeed(page, { stage: 'counting', timeline });
  await page.goto(V2);
  const bar = page.locator('#el-v2-card .el-status-bar');
  await expect(bar).toContainText('Ahead');
  await expect(bar.locator('.el-party-badge')).toHaveCount(1);
  await expect(bar).not.toHaveCSS('background-color', 'rgb(232, 229, 221)');
});

/* ---------- The Victorian Council, region by region ---------- */

const COUNCIL = '/en/elections.html?event=vic-2026&office=council';
const greyRegions = (page) => page.locator('.el-v2-atlas-state [data-seat]').evaluateAll((marks) => marks.filter((mark) => mark.getAttribute('fill') === '#C7C8C4').length);
const regionMaps = async (page) => {
  await expect(page.locator('.el-v2-atlas')).toHaveCount(2);
  await expect(page.locator('.el-v2-atlas-state [data-seat]')).toHaveCount(8);
};

for (const [lang, url, chair, open, empty] of [
  ['English', COUNCIL, 'President', 'Not yet allocated', 'Seats not allocated yet'],
  ['Chinese', COUNCIL.replace('/en/', '/zh/'), '主席', '尚未分配', '席位尚未分配'],
]) {
  test(`${lang} Council: horseshoe of 40 grey seats, 8 shaded regions, a region table, no replay button`, async ({ page }) => {
    await serveVicFeed(page, { stage: 'counting', timeline });
    await page.goto(url);
    await expect(page.locator('#el-v2.is-region')).toBeVisible();
    await expect(page.locator('.el-v2-hemi .el-v2-mark')).toHaveCount(40);
    await expect(page.locator('.el-v2-room')).toContainText(chair);
    await expect(page.locator('.el-v2-hemi')).toContainText(empty);
    await expect(page.locator('.el-v2-chips li[data-party="none"]')).toContainText(open);
    await expect(page.locator('.el-v2-chips li[data-party="none"] b')).toHaveText('40');
    await regionMaps(page);
    // Every region has a leader in the fixture, so none is drawn grey.
    await expect.poll(() => greyRegions(page)).toBe(0);
    await expect(page.locator('#el-races-table [data-row]')).toHaveCount(8);
    await expect(page.locator('[data-replay], #el-replay')).toHaveCount(0);
    await expect(page.getByText(/Replay election night|回放开票夜/)).toHaveCount(0);
    // VEC is named in the header only.
    await expect(page.locator('#el-vic-summary')).not.toContainText('VEC');
    await expect(page.locator('.el-strip b')).toContainText('VEC');
  });
}

test('Council: choosing a region on the map highlights its five seats and shows it on the card', async ({ page }) => {
  await serveVicFeed(page, { stage: 'counting', timeline });
  await page.goto(COUNCIL);
  await regionMaps(page);
  await page.locator('.el-v2-atlas-state [data-seat="northern-victoria-1"]').click();
  await expect(page).toHaveURL(/race=northern-victoria-1/);
  await expect(page.locator('.el-v2-hemi [data-seat="northern-victoria-1"].is-linked')).toHaveCount(5);
  await expect(page.locator('#el-races-table [data-row="northern-victoria-1"]')).toHaveClass(/is-selected/);
  if (!(await page.locator('#el-v2-card').isVisible())) return;
  await expect(page.locator('#el-v2-card h2')).toHaveText('Northern Victoria');
  await expect(page.locator('#el-v2-card .el-status-bar')).toHaveText('First-preference leader · One Nation');
});

test('Council: RSI AI projected seats are coloured in the chamber and the region card, with readable text', async ({ page, isMobile }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await serveVicFeed(page, { stage: 'counting', timeline, councilProjected: { 'Northern Victoria': [['One Nation Victoria', 2], ['Liberal / The Nationals', 1]] } });
  await page.goto(`${COUNCIL}&race=northern-victoria-1`);
  await expect(page.locator('.el-v2-hemi .el-v2-proj-dot')).toHaveCount(3);
  await expect(page.locator('.el-v2-chips li[data-party="onenation"] b')).toHaveText('2');
  await expect(page.locator('.el-v2-chips li[data-party="none"] b')).toHaveText('37');
  await expect(page.locator('.el-v2-hemi [data-seat="northern-victoria-1"][aria-label*="Projected by RSI AI"]')).toHaveCount(3);
  test.skip(isMobile, 'the region card is the desktop panel; phones use the sheet');
  const bands = page.locator('#el-v2-card .el-v2-region-seats span');
  await expect(bands).toHaveText(['One Nation 2', 'Coalition 1', '2 open']);
  const hex = (rgb) => `#${(rgb.match(/\d+/g) ?? [0, 0, 0]).slice(0, 3).map((n) => Number(n).toString(16).padStart(2, '0')).join('')}`;
  for (const at of [0, 1]) {
    const [background, color] = await bands.nth(at).evaluate((node) => [getComputedStyle(node).backgroundColor, getComputedStyle(node).color]);
    expect(contrastRatio(hex(background), hex(color))).toBeGreaterThanOrEqual(4.5);
  }
});

test('Council: without its count history the regions fill in by update time on arrival, and the page says so', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await serveVicFeed(page, { stage: 'counting', timeline });
  await page.goto(COUNCIL);
  await expect(page.locator('#el-v2.is-intro')).toBeAttached();
  await expect(page.locator('.el-v2-order-note')).toContainText('fill in by the time of their latest update');
  await expect(page.locator('#el-v2.is-intro')).toHaveCount(0, { timeout: 12_000 });
  await expect.poll(() => greyRegions(page)).toBe(0);
});

test('Council: with timeline-council.json the count history is drawn, by region and without a majority line', async ({ page }) => {
  await serveVicFeed(page, { stage: 'counting', timeline, councilTimeline: 'fixture' });
  await page.goto(COUNCIL);
  await expect(page.locator('.el-v2-timeline')).toBeVisible();
  await expect(page.locator('.el-v2-timeline')).toHaveAttribute('aria-label', /first-preference leader of each of 8 regions/);
  await expect(page.locator('.el-v2-timeline-majority')).toHaveCount(0);
  await expect(page.locator('.el-v2-order-note')).toHaveCount(0);
  // Pauses are cut out of the time axis (tests/electionCharts.test.js), with no note under the chart.
  await expect(page.locator('.el-v2-gap-note')).toHaveCount(0);
});

test('Council at 390 px in Chinese: one column, the region table after the chamber, no sideways scroll', async ({ page }) => {
  await serveVicFeed(page, { stage: 'counting', timeline });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(COUNCIL.replace('/en/', '/zh/'));
  await regionMaps(page);
  await expect(page.locator('.el-v2-hemi-panel')).toContainText('40 席 · 8 个大区各 5 席');
  const [hemi, table] = await Promise.all(['.el-v2-hemi-panel', '.el-v2-regions'].map((selector) => page.locator(selector).evaluate((node) => node.getBoundingClientRect().top)));
  expect(table).toBeGreaterThan(hemi);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test('Council has no serious axe violations', async ({ page }) => {
  await serveVicFeed(page, { stage: 'counting', timeline });
  await page.goto(COUNCIL);
  await regionMaps(page);
  const results = await new AxeBuilder({ page }).include('#el-v2').analyze();
  expect(results.violations.filter((violation) => ['serious', 'critical'].includes(violation.impact))).toEqual([]);
});

/* ---------- The data statement ---------- */

test('the calendar and every election page state the data sources and that they are not a political position, in both languages', async ({ page }) => {
  await serveVicFeed(page, { stage: 'counting', timeline });
  await page.route('https://civicapi.org/**', (route) => route.abort());
  const short = {
    en: /^Sources: the VEC for Victoria \(used with permission for neutral reporting, © Victorian Electoral Commission\) and civicAPI for the US\. .*not endorsed by these organisations\.$/,
    zh: /^数据来源：维州为 VEC（经许可用于中立播报，© Victorian Electoral Commission），美国为 civicAPI。.*也未获上述机构认可。$/,
  };
  for (const lang of ['en', 'zh']) {
    for (const query of ['', '?event=us-2026&office=house', '?event=vic-2026&office=assembly', '?event=vic-2026&office=council', '?event=nsw-2027', '?event=au-2028', '?event=us-2028']) {
      await page.goto(`/${lang}/elections.html${query}`);
      await expect(page.locator('#el-notice'), `${lang} ${query}`).toHaveText(short[lang]);
    }
  }
});

test('the Sources popover gives the full data statement', async ({ page }) => {
  await serveVicFeed(page, { stage: 'counting', timeline });
  for (const [lang, texts] of [
    ['en', ['used with the VEC’s permission for neutral reporting of election results. © Victorian Electoral Commission', 'They are not results or decisions of the VEC', 'not affiliated with or endorsed by the VEC, civicAPI', 'accept no liability']],
    ['zh', ['本站经 VEC 许可用于中立的选举结果播报。© Victorian Electoral Commission', '不是 VEC 或任何官方机构的结果或判定', '均无关联，也未获其认可', '不对因使用本页信息造成的任何损失负责']],
  ]) {
    await page.goto(`/${lang}/elections.html?event=vic-2026&office=assembly`);
    await page.locator('#el-source-btn').click();
    await page.locator('#el-sources-attribution-label').click();
    await expect(page.locator('#el-sources .el-sources-notice')).toBeVisible();
    for (const text of texts) await expect(page.locator('#el-sources .el-sources-notice')).toContainText(text);
    await expect(page.locator('#el-sources .el-sources-notice a[href="https://www.civicapi.org"]')).toHaveText('civicapi.org');
  }
});

/* ---------- Where the seats went: the 3D map, with the arrow maps (roadmap R4, design C) behind it ---------- */

test('where the seats went: the 3D map counts every changed seat, and a column picked in its chart selects the seat', async ({ page }) => {
  await serveVicFeed(page, { stage: 'counting', timeline });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(V2);
  await mapsDrawn(page);
  const card = page.locator('.el-v2-arrows-row');
  await expect(card.locator('.el-v3d-stage canvas')).toBeVisible();
  await expect(card.locator('.el-v2-arrows')).toHaveCount(0);
  // Reduced motion: the opening is skipped, so every changed seat is counted at once.
  await card.scrollIntoViewIfNeeded();
  const columns = card.locator('[data-chart="fall"] [data-seat-col]');
  await expect.poll(async () => Number(await card.locator('.el-v3d-n b').textContent()) - await columns.count()).toBe(0);
  expect(await columns.count()).toBeGreaterThan(0);
  expect(await columns.count()).toBeLessThanOrEqual(88);
  const seat = await card.locator('[data-chart="fall"] [data-seat-col]').first().getAttribute('data-seat-col');
  await card.locator(`[data-seat-col="${seat}"]`).click({ force: true });
  await expect(page).toHaveURL(new RegExp(`race=${seat}`));
  await expect(card.locator('.el-v3d-card')).toBeVisible();
  await expect(page.locator(`.el-v2-atlas [data-seat="${seat}"]`).first()).toHaveClass(/is-linked/);
});

test('where the seats went in Chinese at 390 px: labels stay steady and the toolbar sits under the map', async ({ page }) => {
  await serveVicFeed(page, { stage: 'counting', timeline });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(V2.replace('/en/', '/zh/'));
  await mapsDrawn(page);
  const card = page.locator('.el-v2-arrows-row');
  await expect(card).toContainText('席位去向');
  await expect(card.locator('.el-v3d-stage canvas')).toBeVisible();
  await expect(card.locator('.el-v3d .sum-h')).toContainText('席换手');
  const [canvas, tools] = await Promise.all(['.el-v3d-stage canvas', '.el-v3d .tools'].map((selector) => card.locator(selector).evaluate((el) => el.getBoundingClientRect().toJSON())));
  expect(tools.top).toBeGreaterThanOrEqual(canvas.bottom - 1);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  const stage = card.locator('.el-v3d-stage');
  await stage.scrollIntoViewIfNeeded();
  await expect(card.locator('[data-chart="fall"] [data-seat-col]').first()).toBeAttached();
  await expect(stage.locator('.place:not([hidden])').first()).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const { frames, culledWidths } = await stage.evaluate(async (element) => {
    const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));
    const labels = [...element.querySelectorAll('.place')];
    const positions = () => labels.filter((label) => !label.hidden)
      .map((label) => [label.textContent, label.style.transform]);
    for (let i = 0; i < 4; i++) await nextFrame();
    const sampled = [];
    for (let i = 0; i < 12; i++) {
      await nextFrame();
      sampled.push(positions());
    }
    return { frames: sampled, culledWidths: labels.filter((label) => label.hidden).map((label) => label.offsetWidth) };
  });
  // Collision checks still need the full text width for names that are currently out of view.
  expect(culledWidths.length).toBeGreaterThan(0);
  expect(Math.min(...culledWidths)).toBeGreaterThan(0);
  expect(frames[0].length).toBeGreaterThan(0);
  expect(new Set(frames.map((frame) => JSON.stringify(frame))).size).toBe(1);
});

test('where the seats went without the 3D map: the arrow maps, one arrow per changed seat, and an arrow selects its seat', async ({ page }) => {
  await serveVicFeed(page, { stage: 'counting', timeline });
  await page.route('**/assets/scene-*.js', (route) => route.abort());
  await page.goto(V2);
  await mapsDrawn(page);
  await expect(page.locator('.el-v2-arrows')).toHaveCount(2);
  const counts = (await page.locator('.el-v2-flows li:not([data-flow="held"]) b').allTextContents()).map(Number);
  expect(counts.length).toBeGreaterThan(0);
  expect(counts).toEqual([...counts].sort((a, b) => b - a));
  const arrows = await page.locator('.el-v2-arrow').count();
  expect(counts.reduce((sum, n) => sum + n, 0)).toBe(arrows);
  const held = Number(await page.locator('.el-v2-flows li[data-flow="held"] b').textContent());
  expect(held + arrows).toBeLessThanOrEqual(88);
  // Both views draw every district; each changed seat's arrow is drawn in exactly one of them.
  await expect(page.locator('.el-v2-arrows').first().locator('path.el-v2-mark')).toHaveCount(88);
  const seat = await page.locator('.el-v2-arrow').first().getAttribute('data-seat');
  await expect(page.locator(`.el-v2-arrow[data-seat="${seat}"]`)).toHaveCount(1);
  await page.locator(`.el-v2-arrow[data-seat="${seat}"]`).click({ force: true });
  await expect(page).toHaveURL(new RegExp(`race=${seat}`));
  await expect(page.locator(`.el-v2-arrow[data-seat="${seat}"]`)).toHaveClass(/is-linked/);
});

test('Council: a new RSI AI projection is named in the count updates with its seats', async ({ page }) => {
  await serveVicFeed(page, { stage: 'counting', timeline, councilProjected: { 'Northern Victoria': [['One Nation Victoria', 2], ['Liberal / The Nationals', 1]] } });
  await page.goto(COUNCIL);
  await expect(page.locator('#el-change-track li[data-change="projection"]')).toContainText('Northern Victoria');
  await expect(page.locator('#el-change-track li[data-change="projection"] .el-change-value')).toHaveText('One Nation 2 · Coalition 1');
});
