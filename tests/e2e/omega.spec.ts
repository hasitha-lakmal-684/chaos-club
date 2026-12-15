import { expect, test, type Browser, type Page } from '@playwright/test';

// Each test opens its own browser contexts; close them so later tests don't run beside idle pages.
test.afterEach(async ({ browser }) => {
  for (const c of browser.contexts()) await c.close();
});

const TEAM = ['Ava', 'Bix', 'Cato', 'Dru'];

async function signIn(browser: Browser, name: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/login');
  await page.getByLabel('Your survivor name').fill(name);
  await page.getByRole('button', { name: 'Wake from cryosleep' }).click();
  await expect(page.getByRole('heading', { name: 'Games' })).toBeVisible();
  return page;
}

/**
 * OMEGA in the browser with no agents connected: the built-in scenario and fixed options.
 * The test can't know which option is right (that's secret), so it plays until the game ends
 * either way and then checks the declassified file.
 */
test('four players play OMEGA from the lobby to the declassified file', async ({ browser }) => {
  const errors: string[] = [];
  const name = `Operation ${Date.now()}`;
  const pages = await Promise.all(TEAM.map((n) => signIn(browser, n)));
  for (const p of pages) p.on('pageerror', (e) => errors.push(e.message));
  const [host, ...others] = pages as [Page, ...Page[]];

  // OMEGA is the default game.
  await expect(host.getByLabel('OMEGA: The Last Protocol')).toBeChecked();
  await host.getByLabel('Game name').fill(name);
  await host.getByRole('button', { name: 'Create game' }).click();
  await expect(host.getByRole('heading', { name })).toBeVisible();
  await expect(host.getByTestId('omega-link')).toContainText('No agent on the host computer can play OMEGA');
  for (const page of others) {
    await page.locator('li', { hasText: name }).getByRole('button', { name: 'Join', exact: true }).click();
    await expect(page.getByTestId('omega-briefing')).toBeVisible();
  }
  await host.getByRole('button', { name: 'Start mission' }).click();

  // Everyone gets a different role and private intel nobody else sees.
  const intel: string[] = [];
  for (const page of pages) {
    await expect(page.getByTestId('omega-challenge')).toBeVisible();
    const mine = page.getByTestId('omega-my-intel');
    await expect(mine.locator('.line')).toHaveCount(1);
    intel.push(await mine.locator('.line').innerText());
  }
  expect(new Set(intel).size).toBe(4);
  await expect(others[0]!.getByText(intel[0]!, { exact: true })).toHaveCount(0);

  // Pinning intel puts it on everyone's team board.
  await host.getByRole('button', { name: 'Pin to team board' }).click();
  for (const page of pages) await expect(page.getByTestId('omega-board')).toContainText(intel[0]!);

  // Presenter view hides private intel for screen sharing.
  await others[1]!.getByRole('button', { name: 'Presenter view' }).click();
  await expect(others[1]!.getByTestId('omega-my-intel')).toContainText('Hidden while presenting');
  await expect(others[1]!.getByTestId('omega-my-intel')).not.toContainText(intel[2]!);

  // Without an AI link the team picks options, always behind a confirmation step.
  const decision = host.getByTestId('omega-decision');
  await expect(decision).toContainText("OMEGA's link is down");
  let rounds = 0;
  while (!(await host.getByTestId('omega-outcome').isVisible())) {
    expect(rounds++).toBeLessThan(14);
    const step = await decision.getAttribute('data-step');
    const candidates = host.getByTestId('omega-candidate');
    if (await candidates.count()) {
      await candidates.and(host.locator(':enabled')).first().click();
      await host.getByRole('button', { name: 'Yes, shut it down' }).click();
    } else {
      await host.getByTestId('omega-option').first().click();
      await host.getByRole('button', { name: 'Yes, lock it in' }).click();
    }
    await expect(async () => {
      const over = await host.getByTestId('omega-outcome').isVisible();
      // If the game ends between the two checks the decision panel is gone, and a plain
      // getAttribute would wait for it until the test times out.
      const now = over ? null : await decision.getAttribute('data-step', { timeout: 1000 }).catch(() => null);
      expect(over || now !== step).toBe(true);
    }).toPass();
  }

  // Everyone sees the result and OMEGA's file, including the core it was hiding.
  for (const page of pages) {
    await expect(page.getByTestId('omega-outcome')).toBeVisible();
    await expect(page.getByTestId('omega-dossier')).toContainText('The core');
  }
  await expect(host.getByRole('button', { name: 'Send feedback' })).toBeVisible();
  expect(errors).toEqual([]);
});
