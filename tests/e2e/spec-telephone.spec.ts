import { expect, test, type Browser, type Page } from '@playwright/test';

// Each test opens its own browser contexts; close them so later tests don't run beside idle pages.
test.afterEach(async ({ browser }) => {
  for (const c of browser.contexts()) await c.close();
});

const TEAM = ['Ada', 'Bo', 'Cass', 'Dev'];

async function signIn(browser: Browser, name: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/login');
  await page.getByLabel('Your survivor name').fill(name);
  await page.getByRole('button', { name: 'Wake from cryosleep' }).click();
  await expect(page.getByRole('heading', { name: 'Games' })).toBeVisible();
  return page;
}

/** Waits until every page shows its job for the step (or has handed it in). */
async function eachJob(pages: Page[], step: string, work: (page: Page, i: number) => Promise<void>): Promise<void> {
  for (const [i, page] of pages.entries()) {
    await expect(page.getByTestId('spec-job')).toContainText(step);
    await work(page, i);
  }
}

test('four players take one sprint from the client’s email through the chain to the demo and the retro', async ({ browser }) => {
  test.setTimeout(150_000);
  const name = `Sprint Zero ${Date.now()}`;
  const pages = await Promise.all(TEAM.map((n) => signIn(browser, n)));
  const [host, ...others] = pages as [Page, ...Page[]];

  await host.getByLabel('Spec Telephone').check();
  await host.getByLabel('Game name').fill(name);
  await host.getByRole('button', { name: 'Create game' }).click();
  await expect(host.getByTestId('spec-briefing')).toBeVisible();
  for (const page of others) {
    await page.locator('li', { hasText: name }).getByRole('button', { name: 'Join', exact: true }).click();
    await expect(page.getByTestId('spec-briefing')).toBeVisible();
  }
  await host.getByRole('button', { name: 'Start the project' }).click();

  // The kickoff: everyone reads the client's email, in the office with the client watching.
  await expect(host.getByTestId('spec-office')).toBeVisible();
  await expect(host.getByTestId('spec-client-face').first()).toBeVisible();
  for (const page of pages) {
    await expect(page.getByTestId('spec-email')).toBeVisible();
    await page.getByTestId('spec-ready').click();
  }

  // PM: read the request, write a spec.
  await eachJob(pages, 'PM', async (page, i) => {
    await expect(page.getByTestId('spec-request')).not.toBeEmpty();
    await page.getByTestId('spec-text').fill(`Screen ${i}: a big purple button that says Boo`);
    await page.getByTestId('spec-hand-in').click();
    // Your desk in the office shows you've handed in (the last hand-in moves everyone on).
    if (i === 0) await expect(page.locator('[data-testid^="spec-desk-"].me')).toContainText('handed in');
  });

  // Designer: only the spec, then a sketch.
  await eachJob(pages, 'Designer', async (page) => {
    await expect(page.getByTestId('spec-for-designer')).toContainText('purple button');
    const box = (await page.getByTestId('spec-sketch').boundingBox())!;
    await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.3);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.3, { steps: 8 });
    await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.4, { steps: 4 });
    await page.mouse.up();
    await page.getByTestId('spec-hand-in').click();
  });

  // Developer: only the sketch, then a build from the kit.
  await eachJob(pages, 'Developer', async (page) => {
    await expect(page.getByTestId('spec-sketch-view')).toBeVisible();
    await page.getByTestId('spec-add-button').click();
    const widget = page.getByTestId('spec-widget-0');
    await widget.getByRole('radio', { name: 'purple' }).click();
    await widget.getByLabel('Label of widget 1').fill('Boo');
    await expect(page.getByTestId('spec-phone').last()).toContainText('Boo');
    if (page === host) {
      // A reload mid-build keeps the work.
      await page.reload();
      await expect(page.getByTestId('spec-widget-0').getByLabel('Label of widget 1')).toHaveValue('Boo');
    }
    await page.getByTestId('spec-hand-in').click();
  });

  // QA: the original request, the build, and a fix.
  await eachJob(pages, 'QA', async (page, i) => {
    await expect(page.getByTestId('spec-request')).not.toBeEmpty();
    if (i === 0) {
      await page.getByTestId('spec-fix-type').selectOption('label');
      await page.getByTestId('spec-fix-label').fill('Boo!');
      await page.getByTestId('spec-add-fix').click();
      await expect(page.getByTestId('spec-phone').last()).toContainText('Boo!');
    }
    await page.getByTestId('spec-hand-in').click();
  });

  // The demo: the whole chain of each screen, the checklist and the client's reaction.
  for (const page of pages) await expect(page.getByTestId('spec-demo')).toBeVisible();
  await expect(host.getByTestId('spec-demo-spec')).toContainText('purple button');
  await expect(host.getByTestId('spec-checks').locator('li').first()).toBeVisible();
  await expect(host.getByTestId('spec-reaction')).not.toBeEmpty();
  for (let i = 0; i < 4; i++) {
    const page = pages[i]!;
    await expect(page.getByTestId('spec-demo')).toContainText(`Screen ${i + 1} of 4`);
    await page.getByTestId('spec-next').click();
  }

  // The retro: everyone votes, and sprint 2 starts with the client's reply.
  for (const page of pages) {
    await expect(page.getByTestId('spec-retro')).toBeVisible();
    await page.locator('[data-testid^="spec-vote-"]').first().click();
  }
  for (const page of pages) {
    await expect(page.getByTestId('spec-sprint')).toHaveText('Sprint 2 of 3');
    await expect(page.getByTestId('spec-email')).toBeVisible();
    await expect(page.getByTestId('spec-boost')).toBeVisible();
  }
});
