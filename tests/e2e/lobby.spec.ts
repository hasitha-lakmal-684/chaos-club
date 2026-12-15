import { expect, test, type Browser, type Page } from '@playwright/test';

// Each test opens its own browser contexts; close them so later tests don't run beside idle pages.
test.afterEach(async ({ browser }) => {
  for (const c of browser.contexts()) await c.close();
});

const CREW = ['Ann', 'Ben', 'Cy', 'Dee'];

async function signIn(browser: Browser, name: string): Promise<Page> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto('/login');
  await page.getByLabel('Your survivor name').fill(name);
  await page.getByRole('button', { name: 'Wake from cryosleep' }).click();
  await expect(page.getByRole('heading', { name: 'Games' })).toBeVisible();
  return page;
}

test('opening the app signed out lands on the login page', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().includes('401')) errors.push(m.text());
  });
  await page.goto('/');
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByLabel('Your survivor name')).toBeVisible();
  await page.goto('/games/00000000-0000-4000-8000-000000000000');
  await expect(page).toHaveURL(/\/login$/);
  expect(errors).toEqual([]);
});

const online = (page: Page, name: string) => page.getByTestId(`crew-${name}`).locator('[data-presence="online"]');

test('four survivors gather in a lobby, launch, and pool their findings', async ({ browser }) => {
  const expedition = `E2E Crash ${Date.now()}`;
  const pages = await Promise.all(CREW.map((n) => signIn(browser, n)));
  const [host, ...others] = pages as [Page, ...Page[]];

  // Host creates the expedition.
  await host.getByLabel('Alien Survival').check();
  await host.getByLabel('Game name').fill(expedition);
  await host.getByRole('button', { name: 'Create game' }).click();
  await expect(host.getByRole('heading', { name: expedition })).toBeVisible();

  // Everyone else sees it appear on their home page in real time and joins.
  for (const page of others) {
    const card = page.locator('li', { hasText: expedition });
    await card.getByRole('button', { name: 'Join', exact: true }).click();
    await expect(page.getByRole('heading', { name: expedition })).toBeVisible();
  }

  // All four see all four online.
  for (const page of pages) {
    for (const name of CREW) await expect(online(page, name)).toBeVisible();
  }

  // Presence: Dee drops off, everyone sees it; Dee comes back.
  const dee = pages[3]!;
  const deeUrl = dee.url();
  await dee.goto('about:blank');
  await expect(host.getByTestId('crew-Dee').locator('[data-presence="offline"]')).toBeVisible({ timeout: 15_000 });
  await dee.goto(deeUrl);
  await expect(online(host, 'Dee')).toBeVisible();

  // Launch, then the host sends the scanners out. Nobody has a bridge, so everyone reports manually.
  await host.getByRole('button', { name: 'Launch expedition' }).click();
  await host.getByRole('button', { name: 'Send scanners out' }).click();

  for (const [i, page] of pages.entries()) {
    const task = page.getByTestId('my-task');
    await expect(task).toContainText('Waiting for your agent');
    await task.getByRole('button', { name: 'Report it yourself instead' }).click();
    await task.getByLabel('What do you see?').fill(`${CREW[i]} saw something odd.`);
    await task.getByLabel(/Findings/).fill(`Clue from ${CREW[i]}`);
    await task.getByRole('button', { name: 'Report' }).click();
    await expect(task).toContainText('Scan complete');
    // Private until shared: nobody else has it yet.
    await expect(host.getByTestId('finding').filter({ hasText: `Clue from ${CREW[i]}` })).toHaveCount(0);
    await task.getByRole('button', { name: 'Share with the crew' }).click();
  }

  for (const page of pages) await expect(page.getByTestId('finding')).toHaveCount(4);
});
