import { expect, test, type Browser, type Page } from '@playwright/test';

// Each test opens its own browser contexts; close them so later tests don't run beside idle pages.
test.afterEach(async ({ browser }) => {
  for (const c of browser.contexts()) await c.close();
});

const CREW = ['Ana', 'Bo', 'Cid', 'Dot'];

async function signIn(browser: Browser, name: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/login');
  await page.getByLabel('Your survivor name').fill(name);
  await page.getByRole('button', { name: 'Wake from cryosleep' }).click();
  await expect(page.getByRole('heading', { name: 'Games' })).toBeVisible();
  return page;
}

async function roleOf(page: Page): Promise<string> {
  return (await page.getByTestId('my-role').getByRole('heading', { level: 2 }).innerText()).split(' ')[0]!;
}

test('four survivors pool private clues, agree on a plan and win the Clean Water challenge', async ({ browser }) => {
  const name = `Water Run ${Date.now()}`;
  const pages = await Promise.all(CREW.map((n) => signIn(browser, n)));
  const [host, ...others] = pages as [Page, ...Page[]];

  await host.getByLabel('Alien Survival').check();
  await host.getByLabel('Game name').fill(name);
  await host.getByRole('button', { name: 'Create game' }).click();
  await expect(host.getByRole('heading', { name })).toBeVisible();
  for (const page of others) {
    await page.locator('li', { hasText: name }).getByRole('button', { name: 'Join', exact: true }).click();
    await expect(page.getByRole('heading', { name })).toBeVisible();
  }
  await host.getByRole('button', { name: 'Launch expedition' }).click();

  // Everyone gets a private role card with clues nobody else can see.
  const roles = new Map<string, Page>();
  for (const page of pages) {
    await expect(page.getByTestId('my-role')).toBeVisible();
    roles.set(await roleOf(page), page);
  }
  expect([...roles.keys()].sort()).toEqual(['Commander', 'Engineer', 'Explorer', 'Scientist']);
  const sciClue = await roles.get('Scientist')!.getByTestId('my-clue').first().locator('p').innerText();
  await expect(roles.get('Engineer')!.getByText(sciClue)).toHaveCount(0);

  // Voting stays closed until the key roles share.
  await expect(host.getByTestId('intel')).toContainText('Voting opens');
  for (const role of ['Scientist', 'Engineer', 'Explorer', 'Commander']) {
    const page = roles.get(role)!;
    await page.getByTestId('my-clue').first().getByRole('button', { name: 'Share with crew' }).click();
    await expect(page.getByTestId('my-clue').first()).toContainText('Shared');
  }
  // Now everyone sees the Scientist's clue on the shared board.
  for (const page of pages) await expect(page.getByTestId('shared-clue').filter({ hasText: sciClue })).toBeVisible();
  await expect(host.getByTestId('intel')).toContainText('Voting is open');

  // The Commander proposes the plan the pooled clues point to.
  const cmd = roles.get('Commander')!;
  await cmd.getByLabel('Water source').selectOption('frozen-stream');
  await cmd.getByLabel('Treatment').selectOption('magnet');
  await cmd.getByLabel('Who goes').selectOption('two-quick');
  await cmd.getByRole('button', { name: 'Propose plan' }).click();

  for (const page of pages.slice(0, 3)) {
    await expect(page.getByTestId('proposal')).toHaveCount(1);
    await page.getByTestId('proposal').getByRole('button', { name: 'Vote for this' }).click();
  }

  // The whole crew sees the same outcome, and the World Director's event for the night.
  for (const page of pages) {
    await expect(page.getByTestId('debrief')).toContainText('The crew pulled it off');
    await expect(page.getByTestId('res-water')).toContainText('70');
    await expect(page.getByTestId('director-event')).toBeVisible();
  }

  // A majority readies up; night falls and day 2 begins for everyone.
  for (const page of pages.slice(0, 3)) {
    await page.getByRole('button', { name: 'Ready for the night' }).click();
  }
  for (const page of pages) {
    await expect(page.getByRole('heading', { name: 'Toxic Storm' })).toBeVisible();
    await expect(page.getByText('Day 2 of 7')).toBeVisible();
  }
});
