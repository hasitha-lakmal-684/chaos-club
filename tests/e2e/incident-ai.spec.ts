import { expect, test, type Browser, type Page } from '@playwright/test';
import { BridgeClient } from '../../apps/agent-bridge/src/connection/bridge-client.js';
import { MockProvider } from '../../apps/agent-bridge/src/providers/mock-provider.js';

// Each test opens its own browser contexts; close them so later tests don't run beside idle pages.
test.afterEach(async ({ browser }) => {
  for (const c of browser.contexts()) await c.close();
});

const TEAM = ['Wes', 'Xan', 'Yul', 'Zed'];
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

async function startWeek(browser: Browser, baseURL: string, latencyMs: number) {
  const name = `AI Rota ${Date.now()}`;
  const pages = await Promise.all(TEAM.map((n) => signIn(browser, n)));
  const [host, ...others] = pages as [Page, ...Page[]];
  await connectMockBridge(host, baseURL, latencyMs);
  await host.getByLabel('3 AM Incident').check();
  await host.getByLabel('Game name').fill(name);
  await host.getByRole('button', { name: 'Create game' }).click();
  await expect(host.getByTestId('incident-briefing')).toBeVisible();
  for (const page of others) await page.locator('li', { hasText: name }).getByRole('button', { name: 'Join', exact: true }).click();
  await host.getByRole('button', { name: 'Start the week' }).click();
  return { pages, host, others };
}

test("the host's AI writes the week while the crew waits, then answers a typed page as the staff", async ({ browser, baseURL }) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  const { pages, host } = await startWeek(browser, baseURL!, 2500);
  for (const p of pages) p.on('pageerror', (e) => errors.push(e.message));

  // The wait: everyone sees whose AI is writing; only the creator may skip.
  await expect(pages[1]!.getByTestId('incident-waiting-week')).toContainText('Wes’s AI is writing');
  await expect(pages[1]!.getByTestId('incident-skip')).toHaveCount(0);
  await expect(host.getByTestId('incident-skip')).toBeVisible();

  // The simulated AI's week arrives.
  for (const page of pages) {
    await expect(page.getByTestId('incident-page')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('incident-head')).toContainText('Simulated week: no AI.');
    await page.getByTestId('incident-ready').click();
  }

  // Xan types a question to Effie; the face shows she is waking up; her answer lands in the pages.
  const xan = pages[1]!;
  await xan.getByTestId('incident-person-4').click();
  await xan.getByTestId('incident-question').fill('Why is your laptop talking to the database at 3 AM?');
  await xan.getByTestId('incident-ask').click();
  await expect(host.getByTestId('incident-pending')).toContainText('Effie Scone is waking up');
  await expect(host.getByTestId('incident-transcript')).toContainText('Why is your laptop talking to the database at 3 AM?', { timeout: 15_000 });
  await expect(host.getByTestId('incident-transcript')).toContainText('Simulated staff: no AI.');
  await expect(xan.getByTestId('incident-question')).toHaveValue('');
  expect(errors).toEqual([]);
});

test('the game’s creator can skip the wait and play a built-in week', async ({ browser, baseURL }) => {
  test.setTimeout(60_000);
  const { pages, host } = await startWeek(browser, baseURL!, 60_000);
  await host.getByTestId('incident-skip').click();
  for (const page of pages) await expect(page.getByTestId('incident-head')).toContainText(/Dunkly delivers|Morning Ditty wakes you/);
  // The AI still answers typed pages, so the question box is there.
  for (const page of pages) await page.getByTestId('incident-ready').click();
  await expect(host.getByTestId('incident-question')).toBeVisible();
});
