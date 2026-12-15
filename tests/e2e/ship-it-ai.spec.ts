import { expect, test, type Browser, type Page } from '@playwright/test';
import { BridgeClient } from '../../apps/agent-bridge/src/connection/bridge-client.js';
import { MockProvider } from '../../apps/agent-bridge/src/providers/mock-provider.js';

// Each test opens its own browser contexts; close them so later tests don't run beside idle pages.
test.afterEach(async ({ browser }) => {
  for (const c of browser.contexts()) await c.close();
});

const TEAM = ['Kip', 'Lou', 'Mo', 'Ned'];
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
async function connectMockBridge(page: Page, baseURL: string, latencyMs: number): Promise<void> {
  const token = await page.evaluate(async () => {
    const post = async <T,>(url: string, body: unknown): Promise<T> =>
      (await fetch(url, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json() as Promise<T>;
    const { code } = await post<{ code: string }>('/api/bridges/pairing-codes', {});
    const paired = await post<{ token: string }>('/api/bridges/pair', { code, bridgeName: 'e2e-host' });
    return paired.token;
  });
  const client = new BridgeClient({ host: baseURL, token, provider: new MockProvider({ latencyMs }), reconnectionDelayMs: 100 });
  clients.push(client);
  client.start();
}

async function found(browser: Browser, baseURL: string, latencyMs: number) {
  const name = `AI Garage ${Date.now()}`;
  const pages = await Promise.all(TEAM.map((n) => signIn(browser, n)));
  const [host, ...others] = pages as [Page, ...Page[]];
  await connectMockBridge(host, baseURL, latencyMs);
  await host.getByLabel('Ship It').check();
  await host.getByLabel('Game name').fill(name);
  await host.getByRole('button', { name: 'Create game' }).click();
  await expect(host.getByTestId('shipit-briefing')).toBeVisible();
  for (const page of others) await page.locator('li', { hasText: name }).getByRole('button', { name: 'Join', exact: true }).click();
  await host.getByRole('button', { name: 'Found the startup' }).click();
  return { pages, host };
}

test("the host's AI founds the startup while the team waits, and tells the Demo Day story", async ({ browser, baseURL }) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  const { pages, host } = await found(browser, baseURL!, 2000);
  for (const p of pages) p.on('pageerror', (e) => errors.push(e.message));

  await expect(pages[1]!.getByTestId('shipit-waiting')).toContainText('Kip’s AI is founding your startup');
  await expect(pages[1]!.getByTestId('shipit-skip')).toHaveCount(0);
  await expect(host.getByTestId('shipit-skip')).toBeVisible();
  for (const page of pages) await expect(page.getByTestId('shipit-head')).toContainText('Simulated startup: no AI.', { timeout: 15_000 });

  // Ship nothing, sprint after sprint, until the money runs out.
  for (let sprint = 1; sprint <= 10; sprint++) {
    for (const page of pages) await expect(page.getByTestId('shipit-news').or(page.getByTestId('shipit-outcome'))).toBeVisible();
    if (await host.getByTestId('shipit-outcome').isVisible()) break;
    if (await host.getByTestId('shipit-vote-no').isVisible()) await host.getByTestId('shipit-vote-no').click();
    for (const page of pages) await page.getByTestId('shipit-ready').click();
    await expect(host.getByTestId('shipit-board')).toBeVisible();
    await host.getByTestId('shipit-ship').click();
    await pages[1]!.getByTestId('shipit-ship').click();
    for (const page of pages) await expect(page.getByTestId('shipit-result')).toBeVisible();
    if (await host.getByTestId('shipit-outcome').isVisible()) break;
    for (const page of pages) await page.getByTestId('shipit-ready').click();
  }

  // The story: "being written" first, then the (simulated) storyteller's.
  await expect(host.getByTestId('shipit-outcome')).toContainText('Out of money');
  await expect(host.getByTestId('shipit-story')).toContainText('simulated storyteller', { timeout: 15_000 });
  for (const page of pages) await expect(page.getByTestId('shipit-story')).toBeVisible();
  expect(errors).toEqual([]);
});

test('the game’s creator can skip the wait and play a built-in startup', async ({ browser, baseURL }) => {
  test.setTimeout(60_000);
  const { pages, host } = await found(browser, baseURL!, 60_000);
  await host.getByTestId('shipit-skip').click();
  for (const page of pages) await expect(page.getByTestId('shipit-head')).toContainText(/Walkies|Pawtograph/);
});
