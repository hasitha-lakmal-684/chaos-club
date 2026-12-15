import { expect, test, type Browser, type Page } from '@playwright/test';

// Each test opens its own browser contexts; close them so later tests don't run beside idle pages.
test.afterEach(async ({ browser }) => {
  for (const c of browser.contexts()) await c.close();
});

const TEAM = ['Ari', 'Bea', 'Cal', 'Dov'];

async function signIn(browser: Browser, name: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/login');
  await page.getByLabel('Your survivor name').fill(name);
  await page.getByRole('button', { name: 'Wake from cryosleep' }).click();
  await expect(page.getByRole('heading', { name: 'Games' })).toBeVisible();
  return page;
}

test('four founders play Ship It to the end: the news, the board, a shortcut, Ship it, the result', async ({ browser }) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  const name = `Garage ${Date.now()}`;
  const pages = await Promise.all(TEAM.map((n) => signIn(browser, n)));
  for (const p of pages) p.on('pageerror', (e) => errors.push(e.message));
  const [host, bea] = pages as [Page, Page, ...Page[]];

  await host.getByLabel('Ship It').check();
  await host.getByLabel('Game name').fill(name);
  await host.getByRole('button', { name: 'Create game' }).click();
  await expect(host.getByTestId('shipit-briefing')).toBeVisible();
  for (const page of pages.slice(1)) {
    await page.locator('li', { hasText: name }).getByRole('button', { name: 'Join', exact: true }).click();
    await expect(page.getByTestId('shipit-briefing')).toBeVisible();
  }
  await host.getByRole('button', { name: 'Found the startup' }).click();

  for (let sprint = 1; sprint <= 10; sprint++) {
    // The news: everyone reads it (and votes on a dilemma).
    for (const page of pages) await expect(page.getByTestId('shipit-news').or(page.getByTestId('shipit-outcome'))).toBeVisible();
    if (await host.getByTestId('shipit-outcome').isVisible()) break;
    await expect(host.getByTestId('shipit-sprint')).toHaveText(`Sprint ${sprint} of 10`);
    if (await host.getByTestId('shipit-vote-yes').isVisible()) await host.getByTestId('shipit-vote-yes').click();
    for (const page of pages) await page.getByTestId('shipit-ready').click();

    // The board: everyone has a private panel; somebody's roles know something about a card.
    for (const page of pages) await expect(page.getByTestId('shipit-board')).toBeVisible();
    for (const page of pages) await expect(page.getByTestId('shipit-private')).toBeVisible();
    if (sprint === 1) {
      let insights = 0;
      for (const page of pages) insights += await page.locator('[data-testid^="shipit-insight-"]').count();
      expect(insights).toBeGreaterThan(0);
      // Bea takes a shortcut: it costs half and goes on the wall when the sprint ships.
      await bea.locator('[data-testid^="shipit-shortcut-"]').first().click();
      await expect(host.locator('.card.rushed')).toHaveCount(1);
    } else {
      await host.locator('[data-testid^="shipit-add-"]').first().click();
      await expect(host.locator('.card.in')).toHaveCount(1);
    }
    await host.getByTestId('shipit-ship').click();
    await bea.getByTestId('shipit-ship').click();

    // The result: every change with its reason.
    for (const page of pages) await expect(page.getByTestId('shipit-result')).toBeVisible();
    await expect(host.getByTestId('shipit-change').first()).toBeVisible();
    if (sprint === 1) await expect(host.getByTestId('shipit-wall')).toContainText('1 sticky note');
    if (await host.getByTestId('shipit-outcome').isVisible()) break;
    for (const page of pages) await page.getByTestId('shipit-ready').click();
  }

  // The end (one card a sprint is not enough to reach Demo Day: the money runs out, or the target is missed).
  for (const page of pages) await expect(page.getByTestId('shipit-outcome')).toBeVisible();
  await expect(host.getByTestId('shipit-outcome')).toContainText(/Out of money|Demo Day|walked out/);
  // Without an AI on the host, the story is the template, at once.
  await expect(host.getByTestId('shipit-story')).toContainText(/Waggle Ltd|Moniker Paws/);
  expect(errors).toEqual([]);
});
