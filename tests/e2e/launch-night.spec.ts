import { expect, test, type Browser, type Page } from '@playwright/test';

// Each test opens its own browser contexts; close them so later tests don't run beside idle pages.
test.afterEach(async ({ browser }) => {
  for (const c of browser.contexts()) await c.close();
});

const TEAM = ['Mo', 'Nia', 'Oz', 'Pip'];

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
async function shoutOnce(pages: Page[]): Promise<void> {
  for (const page of pages) {
    const order = page.getByTestId('launch-order').locator('.order-text');
    if (!(await order.isVisible())) continue;
    const text = (await order.innerText()).trim().toUpperCase();
    for (const part of text.split(' AND ')) {
      for (const owner of pages) {
        const controls = owner.getByTestId('engine-control');
        const count = await controls.count();
        for (let i = 0; i < count; i++) {
          const control = controls.nth(i);
          const name = (await control.locator('.name').innerText()).trim().toUpperCase();
          if (!part.includes(name)) continue;
          const push = control.locator('button.push');
          if (await push.count()) await push.click();
          else if (await control.locator('button.toggle').count()) await control.locator('button.toggle').click();
          else {
            const stops = control.locator('button.stop');
            const n = await stops.count();
            for (let j = 0; j < n; j++) {
              const label = (await stops.nth(j).innerText()).trim().toUpperCase();
              if (part.endsWith(label)) {
                await stops.nth(j).click();
                break;
              }
            }
          }
        }
      }
    }
  }
}

test('four players get through the code freeze, meet the product at the stand-up and vote', async ({ browser }) => {
  test.setTimeout(150_000);
  const name = `Night Shift ${Date.now()}`;
  const pages = await Promise.all(TEAM.map((n) => signIn(browser, n)));
  const [host, ...others] = pages as [Page, ...Page[]];

  await host.getByLabel('Launch Night').check();
  await host.getByLabel('Game name').fill(name);
  await host.getByRole('button', { name: 'Create game' }).click();
  await expect(host.getByTestId('launch-briefing')).toBeVisible();
  for (const page of others) {
    await page.locator('li', { hasText: name }).getByRole('button', { name: 'Join', exact: true }).click();
    await expect(page.getByTestId('launch-briefing')).toBeVisible();
  }
  await host.getByRole('button', { name: 'Start the night' }).click();

  for (const page of pages) {
    await expect(page.getByTestId('launch-between')).toBeVisible();
    await expect(page.getByTestId('engine-control')).toHaveCount(5);
  }
  // Everyone has their own part of the system.
  await expect(host.getByTestId('launch-panel')).toContainText('Backend');
  await expect(pages[1]!.getByTestId('launch-panel')).toContainText('Frontend');
  await expect(host.getByTestId('launch-status')).toContainText('Code freeze');

  for (const page of pages) await page.getByRole('button', { name: 'Ready', exact: true }).click();
  await expect(host.getByTestId('launch-order').locator('.order-text')).toBeVisible({ timeout: 10_000 });

  // Shout until the code freeze is over.
  await expect(async () => {
    await shoutOnce(pages);
    await expect(host.getByTestId('launch-between')).toBeVisible({ timeout: 500 });
  }).toPass({ timeout: 120_000, intervals: [100] });

  // The first stand-up: the product is revealed, and the team votes.
  await expect(host.getByTestId('launch-status')).toContainText('Act 2 of 4');
  await expect(host.getByTestId('launch-reveal')).toBeVisible();
  await expect(host.getByTestId('launch-option')).toHaveCount(3);
  for (const page of pages) await expect(page.getByTestId('engine-control')).toHaveCount(6);
  for (const page of pages) await page.getByTestId('launch-option').nth(1).click();
  await expect(host.getByTestId('launch-boosts')).toContainText('Pushed back');
  await expect(host.getByTestId('launch-order').locator('.order-text')).toBeVisible({ timeout: 10_000 });
});
