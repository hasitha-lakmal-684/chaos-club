import { expect, test, type Browser, type Page } from '@playwright/test';

// Each test opens its own browser contexts; close them so later tests don't run beside idle pages.
test.afterEach(async ({ browser }) => {
  for (const c of browser.contexts()) await c.close();
});

const TEAM = ['Ivy', 'Jay', 'Kai', 'Lea'];

async function signIn(browser: Browser, name: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/login');
  await page.getByLabel('Your survivor name').fill(name);
  await page.getByRole('button', { name: 'Wake from cryosleep' }).click();
  await expect(page.getByRole('heading', { name: 'Games' })).toBeVisible();
  return page;
}

/** Finds whose hand holds a card, by its title. */
async function holder(pages: Page[], title: string): Promise<Page> {
  for (const p of pages) if (await p.getByTestId('my-cards').getByText(title, { exact: true }).count()) return p;
  throw new Error(`nobody holds ${title}`);
}

test('four detectives question the suspects, share evidence and accuse the culprit early', async ({ browser }) => {
  test.setTimeout(120_000);
  const name = `Bake-Off ${Date.now()}`;
  const pages = await Promise.all(TEAM.map((n) => signIn(browser, n)));
  const [host, ...others] = pages as [Page, ...Page[]];
  for (const p of pages) p.on('dialog', (d) => void d.accept());

  await host.getByLabel('The Interrogation').check();
  await host.getByLabel('Game name').fill(name);
  await host.getByRole('button', { name: 'Create game' }).click();
  await expect(host.getByTestId('interrogation-briefing')).toBeVisible();
  for (const page of others) {
    await page.locator('li', { hasText: name }).getByRole('button', { name: 'Join', exact: true }).click();
    await expect(page.getByTestId('interrogation-briefing')).toBeVisible();
  }
  await host.getByRole('button', { name: 'Open the case' }).click();
  for (const page of pages) await expect(page.getByTestId('case-file')).toContainText('The Great Sourdough Heist');

  // Show the lounge camera to Pip: she cracks, on everyone's screen.
  const camera = await holder(pages, 'Lounge camera');
  await camera.getByTestId('suspect').filter({ hasText: 'Pip Crumbsworth' }).click();
  await camera.getByRole('button', { name: 'Where were you?' }).click();
  await camera.getByLabel('Show a card').selectOption({ label: 'Lounge camera' });
  await camera.getByTestId('ask-button').click();
  for (const page of pages) await expect(page.getByTestId('transcript')).toContainText('cracked!');
  await expect(host.getByTestId('questions-left')).toHaveText('7 questions left');

  // Share the two key cards and end round 1.
  for (const title of ['Locker inspection', 'Locker list']) {
    const p = await holder(pages, title);
    await p.getByTestId('my-cards').locator('article', { hasText: title }).getByRole('button', { name: 'Share with the team' }).click();
    await expect(host.getByTestId('board')).toContainText(title);
  }
  await host.getByRole('button', { name: 'End round 1' }).click();
  await expect(host.getByText('Round 2 of 3')).toBeVisible();

  // Sure already: point at Pip in the interview room ("It was you!") and accuse her now.
  await expect(host.getByTestId('interview-room')).toContainText('Pip Crumbsworth');
  await host.getByTestId('room-accuse').click();
  await expect(host.getByTestId('accusation')).toBeVisible();
  await expect(host.getByLabel('Culprit').locator('option:checked')).toHaveText('Pip Crumbsworth');
  await host.getByLabel('Motive').selectOption({ label: 'To stop a rival from using Gerald in the final' });
  await host.getByLabel('Locker inspection').check();
  await host.getByLabel('Locker list').check();
  await host.getByTestId('propose').click();
  await expect(others[0]!.getByTestId('proposal')).toContainText('Pip Crumbsworth');
  await expect(others[0]!.getByTestId('room-accused')).toContainText('It was you, Pip Crumbsworth!');
  await others[0]!.getByTestId('confirm').click();
  for (const page of pages) await expect(page.getByTestId('case-outcome')).toContainText('★★★');
});
