import { expect, test, type Browser, type Page } from '@playwright/test';

// Runs against the second host (admin-only creation on): see playwright.config.ts, project "admin".
test.afterEach(async ({ browser }) => {
  for (const c of browser.contexts()) await c.close();
});

async function signIn(browser: Browser, name: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/login');
  await page.getByLabel('Your survivor name').fill(name);
  await page.getByRole('button', { name: 'Wake from cryosleep' }).click();
  await expect(page.getByRole('heading', { name: 'Games' })).toBeVisible();
  return page;
}

test('only the admin creates games; players connect their agent from the home page and join', async ({ browser }) => {
  const errors: string[] = [];

  // A player: no "New game" form, but "Connect your agent" right on the home page.
  const pia = await signIn(browser, 'Pia');
  pia.on('pageerror', (e) => errors.push(e.message));
  await expect(pia.getByTestId('admin-only-note')).toBeVisible();
  await expect(pia.getByRole('button', { name: 'Create game' })).toHaveCount(0);
  await pia.getByRole('button', { name: 'Connect your agent' }).click();
  await expect(pia.getByTestId('pairing-code')).toBeVisible();
  await expect(pia.getByTestId('bridge-command')).toContainText('/bridge/chaos-bridge.mjs');
  await expect(pia.getByTestId('bridge-command')).toContainText('connect --host');

  // Nobody can sign in as a player called "admin".
  const sneaky = await (await browser.newContext()).newPage();
  await sneaky.goto('/login');
  await sneaky.getByLabel('Your survivor name').fill('Admin');
  await sneaky.getByRole('button', { name: 'Wake from cryosleep' }).click();
  await expect(sneaky.getByRole('alert')).toContainText('admin');

  // The admin signs in with the default password, is told to change it, and does.
  const admin = await (await browser.newContext()).newPage();
  admin.on('pageerror', (e) => errors.push(e.message));
  await admin.goto('/login');
  await admin.getByTestId('admin-open').click();
  await admin.getByLabel('Admin name').fill('admin');
  await admin.getByLabel('Password', { exact: true }).fill('wrong');
  await admin.getByRole('button', { name: 'Sign in as admin' }).click();
  await expect(admin.getByRole('alert')).toContainText('Wrong admin name or password');
  await admin.getByLabel('Password', { exact: true }).fill('chaosclub');
  await admin.getByRole('button', { name: 'Sign in as admin' }).click();
  await expect(admin.getByRole('heading', { name: 'Games' })).toBeVisible();
  await expect(admin.getByTestId('admin-default-warning')).toBeVisible();
  // The admin's agent is the one that writes the AI games, on the host computer.
  await expect(admin.getByTestId('agent-panel')).toContainText('writes the games');
  await expect(admin.getByTestId('agent-panel')).toContainText('on this host computer');
  await expect(pia.getByTestId('agent-panel')).toContainText('Your field agent');
  await admin.getByTestId('admin-change-password').click();
  await admin.getByLabel('Current password').fill('chaosclub');
  await admin.getByLabel('New password (8 characters or more)').fill('a-better-one');
  await admin.getByLabel('New password again').fill('a-better-one');
  await admin.getByRole('button', { name: 'Change password' }).click();
  await expect(admin.getByText('Password changed.')).toBeVisible();
  await expect(admin.getByTestId('admin-default-warning')).toHaveCount(0);

  // The admin creates a game; the player sees it and joins.
  const name = `Admin Game ${Date.now()}`;
  await admin.getByLabel('Ship It').check();
  await admin.getByLabel('Game name').fill(name);
  await admin.getByRole('button', { name: 'Create game' }).click();
  await expect(admin.getByTestId('shipit-briefing')).toBeVisible();
  await pia.locator('li', { hasText: name }).getByRole('button', { name: 'Join', exact: true }).click();
  await expect(pia.getByTestId('shipit-briefing')).toBeVisible();

  // The admin removes the game (whoever created it): it leaves both home pages.
  await pia.goto('/');
  await expect(pia.locator('li', { hasText: name })).toBeVisible();
  await expect(pia.getByRole('button', { name: 'Remove' })).toHaveCount(0);
  await admin.goto('/');
  admin.once('dialog', (d) => d.accept());
  await admin.locator('li', { hasText: name }).getByRole('button', { name: 'Remove' }).click();
  await expect(admin.locator('li', { hasText: name })).toHaveCount(0);
  await pia.reload();
  await expect(pia.getByRole('heading', { name: 'Games' })).toBeVisible();
  await expect(pia.locator('li', { hasText: name })).toHaveCount(0);
  expect(errors).toEqual([]);
});
