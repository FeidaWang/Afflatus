import { expect, settlePage, test } from './site-fixture.js';

async function enterTournament(page) {
  await page.goto('/worlds.html');
  await settlePage(page);
  await page.getByRole('link', { name: 'Enter Worlds', exact: true }).click();
  const arena = page.locator('#duelArena');
  await expect(arena).toBeVisible();
  await arena.scrollIntoViewIfNeeded();
}

test.describe('Worlds 2026 Ace Clash Arena', () => {
  test('picking an ace on an open final runs the clash and saves the pre-match pick', async ({ page }) => {
    await enterTournament(page);
    await expect(page.locator('#duelArena')).toHaveAttribute('data-phase', 'pick');

    await page.locator('#duelArena .slot-pick-btn[data-pick-side="home"]').click();
    await expect(page.locator('#duelArena')).toHaveAttribute('data-phase', 'forecast', { timeout: 2500 });
    await expect(page.locator('#duelDossier')).toBeVisible();

    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('afflatus-worlds:picks:v1')));
    expect(Object.values(stored)[0]).toMatchObject({ side: 'home', revealed: true });
  });

  test('blind pick on a settled knockout match clashes winner to advance and loser to grayscale', async ({ page }) => {
    await enterTournament(page);
    await page.locator('#stageBar [data-stage-idx="6"]').click(); // Semifinals
    await expect(page.locator('#duelArena')).toHaveAttribute('data-phase', 'pick');

    await page.locator('#duelArena .slot-pick-btn[data-pick-side="home"]').click();
    await expect(page.locator('#duelArena')).toHaveAttribute('data-phase', 'settled', { timeout: 2500 });
    await expect(page.locator('#duelArena .duel-slot[data-outcome="winner"]')).toHaveCount(1);
    await expect(page.locator('#duelArena .duel-slot[data-outcome="eliminated"]')).toHaveCount(1);
    await expect(page.locator('#duelArena .sa-stamp.is-win')).toBeVisible();
    await expect(page.locator('#duelArena .sa-stamp.is-elim')).toBeVisible();
  });

  test('material finish switcher and bracket tree work cleanly', async ({ page }) => {
    await enterTournament(page);
    await page.locator('#finishPicker [data-finish="chrome"]').click();
    await expect(page.locator('#duelArena .sa-pocket').first()).toHaveAttribute('data-card-style', 'chrome');

    await page.locator('#stageBar [data-bracket-toggle="1"]').click();
    await expect(page.locator('#bracketHost')).toBeVisible();
    await expect(page.locator('#bracketHost .ko-node')).toHaveCount(7);
  });

  test('panels switch from the tab list and the page never scrolls sideways', async ({ page }) => {
    await page.goto('/worlds.html');
    await settlePage(page);
    await expect(page.locator('#sources')).toHaveCount(0);
    await page.locator('#tab-odds').click();
    await expect(page).toHaveURL(/#odds$/);
    await expect(page.locator('#odds')).toBeVisible();
    await expect(page.locator('#cards')).toBeHidden();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
});
