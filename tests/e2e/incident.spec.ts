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

/** The built-in weeks: each night's system, action and the change that caused it, and the culprit. */
const WEEKS = {
  dunkly: {
    pitch: 'Dunkly delivers',
    fixes: [
      { system: '5', action: 'rollback', change: 'n1d4' },
      { system: '4', action: 'flag-off', change: 'n2d2' },
      { system: '1', action: 'flush-cache', change: 'n3d5' },
    ],
    culprit: { staff: '4', name: 'Wendell Crumb', motive: 'side-project' },
  },
  'morning-ditty': {
    pitch: 'Morning Ditty wakes you',
    fixes: [
      { system: '1', action: 'rollback', change: 'n1d4' },
      { system: '0', action: 'flag-off', change: 'n2d3' },
      { system: '4', action: 'flush-cache', change: 'n3d4' },
    ],
    culprit: { staff: '3', name: 'Tilly Trill', motive: 'side-project' },
  },
};

test('four players get through the on-call week: share, page the staff, fix three nights, name the culprit', async ({ browser }) => {
  test.setTimeout(150_000);
  const errors: string[] = [];
  const name = `On Call ${Date.now()}`;
  const pages = await Promise.all(TEAM.map((n) => signIn(browser, n)));
  for (const p of pages) p.on('pageerror', (e) => errors.push(e.message));
  const [host, ...others] = pages as [Page, ...Page[]];

  await host.getByLabel('3 AM Incident').check();
  await host.getByLabel('Game name').fill(name);
  await host.getByRole('button', { name: 'Create game' }).click();
  await expect(host.getByTestId('incident-briefing')).toBeVisible();
  for (const page of others) {
    await page.locator('li', { hasText: name }).getByRole('button', { name: 'Join', exact: true }).click();
    await expect(page.getByTestId('incident-briefing')).toBeVisible();
  }
  await host.getByRole('button', { name: 'Start the week' }).click();

  // The host's seed picks one of the built-in weeks.
  await expect(host.getByTestId('incident-page')).toBeVisible();
  const head = await host.getByTestId('incident-head').innerText();
  const week = Object.values(WEEKS).find((w) => head.includes(w.pitch))!;
  expect(week).toBeTruthy();

  for (const [i, fix] of week.fixes.entries()) {
    const night = i + 1;
    // The page: everyone reads the symptom and their dashboards.
    for (const page of pages) {
      await expect(page.getByTestId('incident-page')).toBeVisible();
      await expect(page.getByTestId('incident-dashboards').locator('li').first()).toBeVisible();
      await page.getByTestId('incident-ready').click();
    }
    await expect(host.getByTestId('incident-fix')).toBeVisible();
    await expect(host.getByTestId('incident-night')).toHaveText(`Night ${night} of 3`);
    // The war room: the graph runs during the night.
    await expect(host.getByTestId('incident-room')).toHaveAttribute('data-phase', 'night');
    await expect(host.getByTestId('incident-graph')).toBeVisible();

    // Bo shares a clue; it reaches everyone's board.
    const bo = pages[1]!;
    await bo.locator('[data-testid^="incident-share-"]').first().click();
    await expect(host.getByTestId('incident-board').locator('li')).toHaveCount(1);

    if (night === 1) {
      // The counter climbs.
      const read = async () => Number((await host.getByTestId('incident-counter').locator('.num').innerText()).replace(/\D/g, ''));
      const before = await read();
      await expect.poll(read, { timeout: 5000 }).toBeGreaterThan(before);
      // Cass pages a member of staff by clicking their face.
      const cass = pages[2]!;
      await cass.getByTestId('incident-person-1').click();
      await expect(cass.getByTestId('incident-ask-staff')).toHaveValue('1');
      await cass.getByTestId('incident-ask').click();
      await expect(host.getByTestId('incident-transcript')).toContainText('What happened tonight?');
    }

    // Ada proposes the fix; Dev backs it.
    await host.getByTestId('incident-fix-system').selectOption(fix.system);
    await host.getByTestId('incident-fix-action').selectOption(fix.action);
    await host.getByTestId('incident-fix-change').selectOption(fix.change);
    await host.getByTestId('incident-propose').click();
    const dev = pages[3]!;
    await dev.locator('[data-testid^="incident-back-"]').first().click();

    // The debrief: the cause and the odd detail; everyone back to bed.
    for (const page of pages) {
      await expect(page.getByTestId('incident-debrief')).toBeVisible();
      await expect(page.getByTestId('incident-odd')).toBeVisible();
      await expect(page.getByTestId('incident-stamp')).toContainText('Resolved');
      await page.getByTestId('incident-ready').click();
    }
  }

  // Friday morning: the odd details from Monday and Wednesday point at the culprit; a side project.
  await expect(host.getByTestId('incident-postmortem')).toBeVisible();
  await host.getByTestId('incident-evidence-o1').check();
  await host.getByTestId('incident-evidence-o2').check();
  // Red string from each ticked card to the suspect's photo.
  await expect(host.getByTestId('incident-corkboard').locator('svg.threads path')).toHaveCount(2);
  await host.getByTestId('incident-find-culprit').selectOption(week.culprit.staff);
  await host.getByTestId('incident-find-motive').selectOption(week.culprit.motive);
  await host.getByTestId('incident-find').click();
  await pages[1]!.locator('[data-testid^="incident-back-f"]').first().click();

  for (const page of pages) {
    await expect(page.getByTestId('incident-outcome')).toContainText('Culprit found');
    await expect(page.getByTestId('incident-outcome')).toContainText(week.culprit.name);
  }
  expect(errors).toEqual([]);
});
