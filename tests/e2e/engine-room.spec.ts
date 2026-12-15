import { expect, test, type Browser, type Page } from '@playwright/test';

// Each test opens its own browser contexts; close them so later tests don't run beside idle pages.
test.afterEach(async ({ browser }) => {
  for (const c of browser.contexts()) await c.close();
});

const CREW = ['Ida', 'Jon', 'Kit', 'Lou'];

async function signIn(browser: Browser, name: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/login');
  await page.getByLabel('Your survivor name').fill(name);
  await page.getByRole('button', { name: 'Wake from cryosleep' }).click();
  await expect(page.getByRole('heading', { name: 'Games' })).toBeVisible();
  return page;
}

/**
 * Plays like people on a call: read your order out, whoever has that control on their panel
 * clicks it. The test is the "voice": it reads every screen and clicks on the owner's.
 */
async function shoutOnce(pages: Page[]): Promise<number> {
  let done = 0;
  for (const page of pages) {
    const order = page.getByTestId('engine-order').locator('.order-text');
    if (!(await order.isVisible())) continue;
    const text = (await order.innerText()).trim();
    for (const owner of pages) {
      const controls = owner.getByTestId('engine-control');
      const count = await controls.count();
      for (let i = 0; i < count; i++) {
        const control = controls.nth(i);
        const name = (await control.locator('.name').innerText()).trim();
        if (!text.toUpperCase().includes(name.toUpperCase())) continue;
        const push = control.locator('button.push');
        if (await push.count()) await push.click();
        else if (await control.locator('button.toggle').count()) await control.locator('button.toggle').click();
        else {
          const stops = control.locator('button.stop');
          const n = await stops.count();
          for (let j = 0; j < n; j++) {
            const label = (await stops.nth(j).innerText()).trim();
            if (text.toUpperCase().endsWith(label.toUpperCase())) {
              await stops.nth(j).click();
              break;
            }
          }
        }
        done++;
      }
    }
  }
  return done;
}

test('four players shout their way through the first shift of Engine Room Panic', async ({ browser }) => {
  test.setTimeout(150_000);
  const name = `Leaky Tub ${Date.now()}`;
  const pages = await Promise.all(CREW.map((n) => signIn(browser, n)));
  const [host, ...others] = pages as [Page, ...Page[]];

  await host.getByLabel('Engine Room Panic').check();
  await host.getByLabel('Game name').fill(name);
  await host.getByRole('button', { name: 'Create game' }).click();
  await expect(host.getByTestId('engine-briefing')).toBeVisible();
  for (const page of others) {
    await page.locator('li', { hasText: name }).getByRole('button', { name: 'Join', exact: true }).click();
    await expect(page.getByTestId('engine-briefing')).toBeVisible();
  }
  await host.getByRole('button', { name: 'Start the engine' }).click();

  for (const page of pages) {
    await expect(page.getByTestId('engine-between')).toBeVisible();
    await expect(page.getByTestId('engine-control')).toHaveCount(5);
  }
  // Every panel is different.
  const firstNames = await Promise.all(pages.map((p) => p.getByTestId('engine-control').first().locator('.name').innerText()));
  expect(new Set(firstNames).size).toBe(4);

  for (const page of pages) await page.getByRole('button', { name: 'Ready', exact: true }).click();
  await expect(host.getByTestId('engine-order').locator('.order-text')).toBeVisible({ timeout: 10_000 });

  // Shout until the first shift is cleared.
  await expect(async () => {
    await shoutOnce(pages);
    await expect(host.getByTestId('engine-between')).toBeVisible({ timeout: 500 });
  }).toPass({ timeout: 120_000, intervals: [100] });
  await expect(host.getByTestId('engine-status')).toContainText('Shift 2 of 4');
  for (const page of pages) await expect(page.getByTestId('engine-control')).toHaveCount(6);

  // The workshop: everyone votes for a repair, and voting starts the next shift.
  await expect(host.getByTestId('engine-repair')).toHaveCount(3);
  for (const page of pages) await page.getByRole('button', { name: /Slower clocks/ }).click();
  await expect(host.getByTestId('engine-boosts')).toContainText('Slower clocks');
  await expect(host.getByTestId('engine-order').locator('.order-text')).toBeVisible({ timeout: 10_000 });
});
