import { expect, test, type Browser, type Page } from '@playwright/test';

// Each test opens its own browser contexts; close them so later tests don't run beside idle pages.
test.afterEach(async ({ browser }) => {
  for (const c of browser.contexts()) await c.close();
});

const PEOPLE = ['Ava', 'Bo', 'Cal', 'Di', 'Ed', 'Flo', 'Gil', 'Hap'];

async function signIn(browser: Browser, name: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/login');
  await page.getByLabel('Your survivor name').fill(name);
  await page.getByRole('button', { name: 'Wake from cryosleep' }).click();
  await expect(page.getByRole('heading', { name: 'Games' })).toBeVisible();
  return page;
}

test('an event: eight people split into two crews, each crew in its own game, one board', async ({ browser }) => {
  test.setTimeout(120_000);
  const name = `Friday Chaos ${Date.now()}`;
  const pages = await Promise.all(PEOPLE.map((n) => signIn(browser, n)));
  const [host, ...others] = pages as [Page, ...Page[]];

  await host.getByLabel('Engine Room Panic').check();
  await host.getByTestId('as-event').check();
  await host.getByLabel('Event name').fill(name);
  await host.getByLabel('Crew size').selectOption({ label: 'About 4 per crew' });
  await host.getByRole('button', { name: 'Create event' }).click();
  await expect(host.getByTestId('event-members')).toBeVisible();

  for (const page of others) {
    await page.reload();
    await page.getByTestId('events').locator('li', { hasText: name }).getByRole('button', { name: 'Join' }).click();
    await expect(page.getByTestId('event-members')).toBeVisible();
  }
  await expect(host.getByTestId('event-members').locator('li')).toHaveCount(8);

  await host.getByTestId('event-split').click();
  await expect(host.getByTestId('event-crew')).toHaveCount(2);
  await expect(others[0]!.getByTestId('event-my-crew')).toBeVisible();
  await host.getByTestId('event-start').click();

  // Everyone is taken to their own crew's game.
  for (const page of pages) {
    await page.waitForURL(/\/games\//);
    await expect(page.getByTestId('engine-between')).toBeVisible();
    await expect(page.getByTestId('event-board-link')).toBeVisible();
  }
  const games = new Set(pages.map((p) => p.url()));
  expect(games.size).toBe(2);

  // The board shows both crews playing.
  await host.getByTestId('event-board-link').click();
  await expect(host.getByTestId('event-crew')).toHaveCount(2);
  await expect(host.getByTestId('event-crew').getByText('Playing')).toHaveCount(2);
  await expect(host.getByTestId('event-crew').first()).toContainText('Getting ready');

  // The host ends the event: every crew game ends.
  host.on('dialog', (d) => void d.accept());
  await host.getByTestId('event-end').click();
  await expect(host.getByText('Ended', { exact: true }).first()).toBeVisible();
  for (const page of others) await expect(page.getByTestId('game-ended')).toBeVisible({ timeout: 10_000 });
});
