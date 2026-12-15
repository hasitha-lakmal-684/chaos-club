import { expect, test, type Browser, type Page } from '@playwright/test';
import { BridgeClient } from '../../apps/agent-bridge/src/connection/bridge-client.js';
import { MockProvider } from '../../apps/agent-bridge/src/providers/mock-provider.js';

// Each test opens its own browser contexts; close them so later tests don't run beside idle pages.
test.afterEach(async ({ browser }) => {
  for (const c of browser.contexts()) await c.close();
});

const TEAM = ['Sol', 'Tam', 'Uma', 'Vic'];
const clients: BridgeClient[] = [];

test.afterEach(async () => {
  await Promise.all(clients.map((c) => c.stop()));
  clients.length = 0;
});

async function signIn(browser: Browser, name: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/login');
  await page.getByLabel('Your survivor name').fill(name);
  await page.getByRole('button', { name: 'Wake from cryosleep' }).click();
  await expect(page.getByRole('heading', { name: 'Games' })).toBeVisible();
  return page;
}

/** Pairs a simulated (mock) bridge for the signed-in player of this page, like `chaos-bridge pair`. */
async function connectMockBridge(page: Page, baseURL: string): Promise<void> {
  const token = await page.evaluate(async () => {
    const post = async <T,>(url: string, body: unknown): Promise<T> =>
      (await fetch(url, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json() as Promise<T>;
    const { code } = await post<{ code: string }>('/api/bridges/pairing-codes', {});
    const paired = await post<{ token: string }>('/api/bridges/pair', { code, bridgeName: 'e2e-host' });
    return paired.token;
  });
  const client = new BridgeClient({ host: baseURL, token, provider: new MockProvider({ latencyMs: 2500 }), reconnectionDelayMs: 100 });
  clients.push(client);
  client.start();
}

/** The host's (simulated) AI invents the client while the team waits; the creator may skip the wait. */
test("the host's AI invents the client while the team waits", async ({ browser, baseURL }) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  const name = `Client Call ${Date.now()}`;
  const pages = await Promise.all(TEAM.map((n) => signIn(browser, n)));
  for (const p of pages) p.on('pageerror', (e) => errors.push(e.message));
  const [host, ...others] = pages as [Page, ...Page[]];
  await connectMockBridge(host, baseURL!);

  await host.getByLabel('Spec Telephone').check();
  await host.getByLabel('Game name').fill(name);
  await host.getByRole('button', { name: 'Create game' }).click();
  await expect(host.getByTestId('spec-briefing')).toBeVisible();
  for (const page of others) {
    await page.locator('li', { hasText: name }).getByRole('button', { name: 'Join', exact: true }).click();
    await expect(page.getByTestId('spec-briefing')).toBeVisible();
  }
  await host.getByRole('button', { name: 'Start the project' }).click();

  // The wait: who is writing, and only the game's creator may skip it.
  await expect(others[0]!.getByTestId('spec-waiting-client')).toContainText('Sol’s AI');
  await expect(host.getByTestId('spec-skip')).toBeVisible();
  await expect(others[0]!.getByTestId('spec-skip')).toHaveCount(0);

  // The (simulated) client walks in, credited to the host's AI.
  for (const page of pages) {
    await expect(page.getByTestId('spec-email')).toContainText('simulated client', { timeout: 15_000 });
    await expect(page.getByTestId('spec-ai-credit')).toContainText('invented by Sol’s AI');
  }
  await expect(host.getByTestId('spec-client-line')).toBeVisible();
  expect(errors).toEqual([]);
});
