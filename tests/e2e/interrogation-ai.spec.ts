import { expect, test, type Browser, type Page } from '@playwright/test';
import { BridgeClient } from '../../apps/agent-bridge/src/connection/bridge-client.js';
import { MockProvider } from '../../apps/agent-bridge/src/providers/mock-provider.js';

// Each test opens its own browser contexts; close them so later tests don't run beside idle pages.
test.afterEach(async ({ browser }) => {
  for (const c of browser.contexts()) await c.close();
});

const TEAM = ['Ona', 'Pat', 'Quin', 'Rae'];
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
  const client = new BridgeClient({ host: baseURL, token, provider: new MockProvider({ latencyMs: 300 }), reconnectionDelayMs: 100 });
  clients.push(client);
  client.start();
}

async function holder(pages: Page[], title: string): Promise<Page> {
  for (const p of pages) if (await p.getByTestId('my-cards').getByText(title, { exact: true }).count()) return p;
  throw new Error(`nobody holds ${title}`);
}

/** The host's (simulated) AI writes the case and plays the suspects; typed questions and topics both work. */
test("the host's AI writes the case and answers typed questions as the suspects", async ({ browser, baseURL }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  const name = `Stapler ${Date.now()}`;
  const pages = await Promise.all(TEAM.map((n) => signIn(browser, n)));
  for (const p of pages) {
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('dialog', (d) => void d.accept());
  }
  const [host, ...others] = pages as [Page, ...Page[]];
  await connectMockBridge(host, baseURL!);

  await host.getByLabel('The Interrogation').check();
  await host.getByLabel('Game name').fill(name);
  await host.getByRole('button', { name: 'Create game' }).click();
  await expect(host.getByTestId('interrogation-briefing')).toBeVisible();
  for (const page of others) {
    await page.locator('li', { hasText: name }).getByRole('button', { name: 'Join', exact: true }).click();
    await expect(page.getByTestId('interrogation-briefing')).toBeVisible();
  }
  await host.getByRole('button', { name: 'Open the case' }).click();
  for (const page of pages) await expect(page.getByTestId('case-file')).toContainText('The Vanishing Stapler');
  await expect(others[0]!.getByTestId('case-credits')).toContainText('Case written by Ona’s AI');
  await expect(others[0]!.getByTestId('case-credits')).toContainText('Suspects played by Ona’s AI');

  // A typed question: Gus answers through the host's AI, on everyone's screen.
  const pat = others[0]!;
  await pat.getByTestId('suspect').filter({ hasText: 'Gus Laminate' }).click();
  await pat.getByLabel('Your question').fill('Where were you at half past nine?');
  await pat.getByTestId('ask-button').click();
  for (const page of pages) await expect(page.getByTestId('transcript')).toContainText('Simulated suspect');
  await expect(host.getByTestId('questions-left')).toHaveText('7 questions left');

  // A quick topic question still works, at once.
  await pat.getByRole('button', { name: 'Where were you?' }).click();
  await pat.getByTestId('ask-button').click();
  await expect(host.getByTestId('questions-left')).toHaveText('6 questions left');

  // The gym sign-in sheet breaks Gus's story: he cracks, whatever the AI writes.
  const gym = await holder(pages, 'Gym sign-in sheet');
  await gym.getByTestId('suspect').filter({ hasText: 'Gus Laminate' }).click();
  await gym.getByLabel('Your question').fill('Then explain this sign-in sheet.');
  await gym.getByLabel('Show a card').selectOption({ label: 'Gym sign-in sheet' });
  await gym.getByTestId('ask-button').click();
  for (const page of pages) await expect(page.getByTestId('transcript')).toContainText('cracked!');

  // Share the key cards and accuse Gus now.
  for (const title of ['Key hook', 'Sock drawer']) {
    const p = await holder(pages, title);
    await p.getByTestId('my-cards').locator('article', { hasText: title }).getByRole('button', { name: 'Share with the team' }).click();
    await expect(host.getByTestId('board')).toContainText(title);
  }
  await host.getByTestId('accuse-now').click();
  await host.getByLabel('Culprit').selectOption({ label: 'Gus Laminate' });
  await host.getByLabel('Motive').selectOption({ label: 'To finish a giant poster for the station fair' });
  await host.getByLabel('Key hook').check();
  await host.getByLabel('Sock drawer').check();
  await host.getByTestId('propose').click();
  await others[1]!.getByTestId('confirm').click();
  for (const page of pages) await expect(page.getByTestId('case-outcome')).toContainText('★★★');
  expect(errors).toEqual([]);
});
