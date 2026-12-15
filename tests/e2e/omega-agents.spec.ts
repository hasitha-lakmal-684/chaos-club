import type { AgentTask, AgentUsage } from '@chaos-club/shared-contracts';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { BridgeClient } from '../../apps/agent-bridge/src/connection/bridge-client.js';
import { MockProvider } from '../../apps/agent-bridge/src/providers/mock-provider.js';

// Each test opens its own browser contexts; close them so later tests don't run beside idle pages.
test.afterEach(async ({ browser }) => {
  for (const c of browser.contexts()) await c.close();
});

const TEAM = ['Ivo', 'Jun', 'Kit', 'Lux'];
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

/** A simulated agent that reports AI usage like a real Claude Code would (the plain mock reports none). */
class MeteredMock extends MockProvider {
  override executeTask(task: AgentTask, signal: AbortSignal, onUsage?: (u: AgentUsage) => void): Promise<unknown> {
    onUsage?.({ model: 'claude-opus-5-5', inputTokens: 3000, outputTokens: 1200, cacheReadTokens: 8000, cacheWriteTokens: 300, costUsd: 0.12, costBasis: 'list' });
    return super.executeTask(task, signal);
  }
}

/** Pairs a simulated (mock) bridge for the signed-in player of this page, like `chaos-bridge pair`. */
async function connectMockBridge(page: Page, baseURL: string, metered = false): Promise<void> {
  const token = await page.evaluate(async () => {
    const post = async <T,>(url: string, body: unknown): Promise<T> =>
      (await fetch(url, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json() as Promise<T>;
    const { code } = await post<{ code: string }>('/api/bridges/pairing-codes', {});
    const paired = await post<{ token: string }>('/api/bridges/pair', { code, bridgeName: 'e2e-laptop' });
    return paired.token;
  });
  const provider = metered ? new MeteredMock({ latencyMs: 50 }) : new MockProvider({ latencyMs: 50 });
  const client = new BridgeClient({ host: baseURL, token, provider, reconnectionDelayMs: 100 });
  clients.push(client);
  client.start();
}

/**
 * OMEGA with agents: the host's simulated agent plays OMEGA (free-text plans), and a player asks
 * their own agent about their intel and shares the report.
 */
test("the host's agent plays OMEGA and a player's own agent helps with their intel", async ({ browser, baseURL }) => {
  const errors: string[] = [];
  const name = `Agents ${Date.now()}`;
  const pages = await Promise.all(TEAM.map((n) => signIn(browser, n)));
  for (const p of pages) p.on('pageerror', (e) => errors.push(e.message));
  const [host, jun, ...rest] = pages as [Page, Page, ...Page[]];

  await host.getByLabel('Game name').fill(name);
  await host.getByRole('button', { name: 'Create game' }).click();
  await expect(host.getByTestId('omega-briefing')).toBeVisible();
  for (const page of [jun, ...rest]) {
    await page.locator('li', { hasText: name }).getByRole('button', { name: 'Join', exact: true }).click();
    await expect(page.getByTestId('omega-briefing')).toBeVisible();
  }
  await connectMockBridge(host, baseURL!);
  await connectMockBridge(jun, baseURL!, true);
  // Only the host's agent may play OMEGA; Jun's agent is just Jun's helper.
  for (const page of pages) await expect(page.getByTestId('omega-link')).toContainText("Ivo's agent will play OMEGA (simulated, no AI)");
  await host.getByRole('button', { name: 'Start mission' }).click();

  // OMEGA is live, so the team writes its own plan.
  for (const page of pages) await expect(page.getByLabel(/write the plan you agreed on/)).toBeVisible();
  await expect(host.getByTestId('omega-transmission')).toContainText(/\S/);

  // The simulated OMEGA reports no usage.
  await expect(host.getByTestId('ai-usage')).toContainText('No live AI used yet');

  // Jun asks their own agent; the report is private until shared.
  const mine = jun.getByTestId('omega-my-intel');
  await mine.getByLabel('Question (optional)').fill('What does my intel rule out?');
  await mine.getByRole('button', { name: 'Ask my agent' }).click();
  const report = mine.getByTestId('agent-report');
  await expect(report).toContainText('Simulated agent');
  await expect(host.getByTestId('omega-board-report')).toHaveCount(0);
  await report.getByRole('button', { name: 'Share with the team' }).click();
  await expect(host.getByTestId('omega-board-report')).toContainText("Jun's agent");
  // Everyone sees what Jun's agent used, live.
  for (const page of [host, rest[1]!]) {
    await expect(page.getByTestId('ai-usage')).toContainText('12.5k');
    await expect(page.getByTestId('ai-usage-player')).toContainText("Jun's agent");
    await expect(page.getByTestId('ai-usage-player')).toContainText('$0.12');
  }

  // Everyone's intel holds a keyword the simulated OMEGA looks for; a plan naming them all wins the round.
  const intel = (await Promise.all(pages.map((p) => p.getByTestId('omega-my-intel').locator('.line').allInnerTexts()))).flat().join(' ');
  const words = [...intel.matchAll(/(?:mentions the|the word|when the) (\w+)/g)].map((m) => m[1]).join(', ');
  await rest[0]!.getByLabel(/write the plan you agreed on/).fill(`Talk about the ${words} and do all of it at once.`);
  await rest[0]!.getByRole('button', { name: 'Submit for the team' }).click();
  await rest[0]!.getByRole('button', { name: 'Yes, send it to OMEGA' }).click();
  for (const page of pages) await expect(page.getByTestId('omega-last-round')).toContainText('Weakness found');
  await expect(host.getByTestId('omega-last-round')).toContainText('Success');
  expect(errors).toEqual([]);
});
