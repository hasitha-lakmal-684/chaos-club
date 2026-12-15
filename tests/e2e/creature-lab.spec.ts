import { expect, test, type Browser, type Page } from '@playwright/test';

// Each test opens its own browser contexts; close them so later tests don't run beside idle pages.
test.afterEach(async ({ browser }) => {
  for (const c of browser.contexts()) await c.close();
});

const TEAM = ['Mia', 'Ned', 'Oli', 'Pam'];

async function signIn(browser: Browser, name: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/login');
  await page.getByLabel('Your survivor name').fill(name);
  await page.getByRole('button', { name: 'Wake from cryosleep' }).click();
  await expect(page.getByRole('heading', { name: 'Games' })).toBeVisible();
  return page;
}

/** Scribbles a zig-zag on the drawing board with the mouse. */
async function scribble(page: Page): Promise<void> {
  const box = (await page.getByTestId('creature-canvas').boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.3);
  await page.mouse.down();
  for (const [x, y] of [
    [0.4, 0.7],
    [0.6, 0.3],
    [0.8, 0.7],
  ]) {
    await page.mouse.move(box.x + box.width * x!, box.y + box.height * y!, { steps: 6 });
  }
  await page.mouse.up();
}

/** Every part: two non-artists agree on a word (right or wrong), the answer shows, next part. */
async function decode(pages: Page[], parts: number): Promise<void> {
  for (let i = 1; i <= parts; i++) {
    const spot = pages[0]!.getByTestId('creature-spotlight');
    await expect(spot).toContainText(`Part ${i} of ${parts}`, { timeout: 10_000 });
    // The artist's panel shows the reactions; everyone else is asked which word it is.
    for (const page of pages) await expect(page.getByTestId('creature-spotlight')).toContainText(`Part ${i} of ${parts}`, { timeout: 10_000 });
    let artist = -1;
    for (let j = 0; j < pages.length; j++) if (await pages[j]!.getByTestId('artist-sees').count()) artist = j;
    expect(artist).toBeGreaterThanOrEqual(0);
    await pages[artist]!.getByTestId('react-agony').click();
    const [a, b] = pages.filter((_, j) => j !== artist);
    await expect(a!.getByTestId('creature-question')).toContainText('Which word is the');
    await a!.getByTestId('creature-words').getByRole('button').and(a!.locator(':enabled')).first().click();
    await expect(b!.getByTestId('figure-suggestion')).toBeVisible(); // the suggestion floats on the creature
    await expect(pages[artist]!.getByTestId('artist-sees')).toContainText('They suggest');
    await b!.getByTestId('creature-agree').click();
    await expect(pages[0]!.getByTestId('creature-reveal')).toBeVisible();
  }
}

test('four players draw two creatures in secret, decode them part by part, and send one to a job interview', async ({ browser }) => {
  test.setTimeout(150_000);
  const name = `Lab ${Date.now()}`;
  const pages = await Promise.all(TEAM.map((n) => signIn(browser, n)));
  const [host, ...others] = pages as [Page, ...Page[]];

  await host.getByLabel('Creature Lab').check();
  await host.getByLabel('Game name').fill(name);
  await host.getByRole('button', { name: 'Create game' }).click();
  await expect(host.getByTestId('creature-briefing')).toBeVisible();
  for (const page of others) {
    await page.locator('li', { hasText: name }).getByRole('button', { name: 'Join', exact: true }).click();
    await expect(page.getByTestId('creature-briefing')).toBeVisible();
  }
  await host.getByRole('button', { name: 'Open the lab' }).click();

  for (let creature = 1; creature <= 2; creature++) {
    // Everyone sees a different secret word, then draws and hands in.
    const words = new Set<string>();
    for (const page of pages) {
      await expect(page.getByTestId('creature-secret')).toBeVisible();
      words.add((await page.getByTestId('creature-secret').locator('.word').textContent()) ?? '');
    }
    expect(words.size).toBe(4);
    for (const page of pages) {
      await scribble(page);
      await page.getByTestId('creature-hand-in').click();
    }
    for (const page of pages) await expect(page.getByTestId('creature-figure')).toBeVisible();
    await decode(pages, 4);
    if (creature === 1) {
      await expect(host.getByTestId('creature-review')).toContainText('Creature 1 decoded', { timeout: 10_000 });
      await others[1]!.getByTestId('creature-next').click();
    }
  }
  // The finale: send creature 1 to the job interview, everyone answers, everyone votes.
  await expect(host.getByTestId('creature-interview')).toBeVisible({ timeout: 10_000 });
  await others[0]!.getByTestId('creature-apply-1').click();
  for (const [i, page] of pages.entries()) {
    await expect(page.getByTestId('creature-my-question')).toBeVisible();
    await page.getByTestId('creature-answer-input').fill(`I am very good at things, number ${i}.`);
    await page.getByTestId('creature-answer').click();
  }
  for (const page of pages) {
    await expect(page.getByTestId('creature-vote').first()).toBeVisible();
    await page.getByTestId('creature-vote').first().click();
  }
  for (const page of pages) {
    await expect(page.getByTestId('creature-outcome')).toContainText('parts decoded', { timeout: 10_000 });
    await expect(page.getByTestId('creature-verdict')).toContainText('Dear');
    await expect(page.getByTestId('creature-guide').first()).toContainText('Field guide');
  }
});
