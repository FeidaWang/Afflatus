import { expect, test } from '@playwright/test';
import { serveVicFeed, vicFeedFixture } from './helpers/vicFeed.js';

const V2 = '/en/elections.html?event=vic-2026&office=assembly&layout=v2';

let timeline;
let expectedTop;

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

test('without layout=v2 the page keeps the current layout', async ({ page }) => {
  await serveVicFeed(page, { stage: 'counting', timeline });
  await page.goto('/en/elections.html?event=vic-2026&office=assembly');
  await expect(page.locator('#el-tally')).toBeVisible();
  await expect(page.locator('#el-v2')).toHaveCount(0);
});

test('switching to the Council returns to the current layout and keeps layout in the URL', async ({ page }) => {
  await serveVicFeed(page, { stage: 'counting', timeline });
  await page.goto(V2);
  await expect(page.locator('#el-v2')).toBeVisible();
  await page.getByRole('button', { name: 'Council' }).click();
  await expect(page.locator('#el-v2')).toHaveCount(0);
  await expect(page.locator('#el-tally')).toBeVisible();
  expect(page.url()).toContain('layout=v2');
});
