import { randomUUID } from 'node:crypto';
import {
  LAUNCH_RULES as R,
  LaunchAiProduct,
  type AgentTask,
  type AgentUsage,
  type GameAiUsage,
  type GameSummary,
  type LaunchActionResponse,
  type LaunchProduct,
  type LaunchStateResponse,
} from '@chaos-club/shared-contracts';
import { afterEach, describe, expect, it } from 'vitest';
import type { ServerConfig } from '../src/config.js';
import { loadLaunchLibrary } from '../src/games/launch-night/library.js';
import { listEvents } from '../src/persistence/events.js';
import { api, connectBridge, connectPlay, login, pairBridge, startHarness, waitFor, type BridgeSocket, type Harness, type TestPlayer } from './helpers.js';

/**
 * L4: the host's AI writes the product while the team plays the code freeze, and the post-mortem
 * at the end. Same rule as OMEGA: only a bridge on the server's own machine. One retry; if it
 * fails again, or Act 1 ends first, the team launches a built-in product. The post-mortem's
 * template shows at once and the AI's version replaces it.
 */

let h: Harness;
const onLaptop = new Set<string>();
afterEach(async () => {
  onLaptop.clear();
  await h.close();
});

const lib = loadLaunchLibrary();

/** A valid AI product whose every control name starts with "Kettle", so it is easy to spot. */
function kettleProduct(): LaunchProduct {
  const base = lib.products[0]!.product;
  const names = (word: string, n: number) =>
    Array.from({ length: n }, (_, i) => ({ name: `Kettle ${word} ${String.fromCharCode(65 + i)}`, buzz: `the hot beverage ${word.toLowerCase()} unit` }));
  return LaunchAiProduct.parse({
    ...base,
    product: { name: 'KettleCast', company: 'Steam & Co', pitch: 'A kettle that live-streams itself boiling. Tonight it goes worldwide.' },
    actTitles: ['Simmer', 'Boil', 'Whistle'],
    controls: {
      button: names('Push', 12),
      switch: names('Flip', 12),
      dial: names('Dial', 12),
      lever: names('Pull', 10),
      selector: names('Turn', 10).map((c) => ({ ...c, stops: ['LOW', 'MID', 'HIGH'] })),
    },
    incident: { title: 'Every kettle is whistling', symptom: 'Every kettle in the country is whistling at once, and nobody asked them to.' },
  });
}

async function setup(config: Partial<ServerConfig> = {}) {
  h = await startHarness(config, { seed: () => 99, manualLaunchClock: true, isServerMachine: (_address, userId) => !onLaptop.has(userId) });
  return Promise.all(['Ann', 'Ben', 'Cy', 'Dee'].map((n) => login(h, n)));
}

interface FakeBridge {
  socket: BridgeSocket;
  tasks: AgentTask[];
}

async function bridgeFor(player: TestPlayer, providerId = 'mock', where: 'server' | 'laptop' = 'server'): Promise<FakeBridge> {
  if (where === 'laptop') onLaptop.add(player.id);
  const { token } = await pairBridge(h, player);
  const socket = connectBridge(h, token);
  const tasks: AgentTask[] = [];
  socket.on('task:assign', (t) => tasks.push(t));
  socket.on('bridge:welcome', () => socket.emit('bridge:status', { providerId, available: true, detail: null }));
  await waitFor(() => h.server.ctx.bridges.getReady(player.id));
  return { socket, tasks };
}

async function launch(players: TestPlayer[]): Promise<string> {
  const created = await api<GameSummary>(h, players[0]!, 'POST', '/api/games', { name: 'Kettle Night', gameType: 'launch-night' });
  for (const p of players.slice(1)) await api(h, p, 'POST', `/api/games/${created.body.id}/join`);
  await Promise.all(players.map((p) => connectPlay(h, p).timeout(3000).emitWithAck('lobby:watch', { gameId: created.body.id })));
  expect((await api(h, players[0]!, 'POST', `/api/games/${created.body.id}/start`)).status).toBe(200);
  return created.body.id;
}

const state = async (p: TestPlayer, gameId: string) => (await api<LaunchStateResponse>(h, p, 'GET', `/api/games/${gameId}/state`)).body;
const act = (p: TestPlayer, gameId: string, body: Record<string, unknown>) =>
  api<LaunchActionResponse>(h, p, 'POST', `/api/games/${gameId}/actions`, { actionId: randomUUID(), ...body });
const answer = (b: FakeBridge, task: AgentTask, result: unknown, usage?: AgentUsage) =>
  b.socket.timeout(3000).emitWithAck('task:result', { taskId: task.taskId, status: 'completed', result, ...(usage ? { usage } : {}) });
const advance = (ms: number) => {
  h.clock.now += ms;
  h.server.ctx.launchNight.tick();
};

/** Everyone ready, then the team does every order until the code freeze is over. */
async function playActOne(players: TestPlayer[], gameId: string): Promise<void> {
  for (const p of players) await act(p, gameId, { type: 'ready' });
  advance(R.countdownMs);
  for (let i = 0; i < 300; i++) {
    const all = await Promise.all(players.map(async (p) => ({ p, me: (await state(p, gameId)).me })));
    if ((await state(players[0]!, gameId)).view.phase !== 'running') return;
    for (const { me } of all) {
      if (!me.order) continue;
      const owner = all.find(({ me: m }) => m.panel.some((c) => me.order!.text.includes(c.name)));
      if (!owner) continue;
      const c = owner.me.panel.find((x) => me.order!.text.includes(x.name))!;
      await act(owner.p, gameId, { type: 'set', controlId: c.id, value: c.kind === 'button' ? 1 : c.labels.findIndex((l) => me.order!.text.endsWith(l)) });
    }
    advance(500);
  }
}

/** Nobody talks: orders run out until the site goes down. */
async function outage(): Promise<void> {
  for (let i = 0; i < 400; i++) advance(1000);
}

describe('the host’s AI writes the product', () => {
  it("the host's bridge writes it during the code freeze; acts 2+ use it; the host never sees the task", async () => {
    const players = await setup();
    const [ann] = players;
    const bridge = await bridgeFor(ann!);
    const gameId = await launch(players);

    const task = await waitFor(() => bridge.tasks[0]);
    expect(task.taskType).toBe('launch-product');
    expect(task.context).toMatchObject({ teamSize: 4, counts: { button: 12 } });
    expect(typeof task.context['productIdea']).toBe('string');
    const planted = (task.context['plantedFlag'] as { name: string }).name;
    expect(lib.codeFreeze.pack.plantable.map((x) => x.flag)).toContain(planted);
    expect(task.context['avoidNames']).toEqual(expect.arrayContaining([planted, 'Deploy Button', 'FridgeJudge']));
    // Nothing a player typed goes to the AI.
    expect(JSON.stringify(task.context)).not.toMatch(/Ann|Ben|Cy|Dee/);
    let s = await state(players[1]!, gameId);
    expect(s.view.design).toEqual({ status: 'designing', byName: 'Ann' });
    expect(h.server.ctx.tasks.listMine(gameId, ann!.id)).toEqual([]);

    const usage: AgentUsage = { model: 'claude-opus-5-5', inputTokens: 1500, outputTokens: 5200, cacheReadTokens: 0, cacheWriteTokens: 0, costUsd: 0.2, costBasis: 'list' };
    expect(await answer(bridge, task, kettleProduct(), usage)).toEqual({ outcome: 'accepted' });
    s = await state(players[1]!, gameId);
    expect(s.view.design).toEqual({ status: 'ai', byName: 'Ann' });
    expect(s.view.product).toBeNull(); // the code freeze first: no spoilers

    await playActOne(players, gameId);
    s = await state(players[2]!, gameId);
    expect(s.view).toMatchObject({ phase: 'between', act: 2, product: { name: 'KettleCast', source: 'ai' }, actTitle: 'Simmer', speaker: { name: kettleProduct().cto.name } });
    const flagOwner = await Promise.all(players.map((p) => state(p, gameId)));
    for (const v of flagOwner) for (const c of v.me.panel) if (c.name !== planted) expect(c.name.startsWith('Kettle')).toBe(true);

    const ai = (await api<GameAiUsage>(h, players[3]!, 'GET', `/api/games/${gameId}/ai-usage`)).body;
    expect(ai.omega).toMatchObject([{ userId: ann!.id, outputTokens: 5200 }]);
    expect(ai.players).toEqual([]);
  });

  it('an invalid product gets one retry; one reusing a code-freeze name is refused too, then the built-in one', async () => {
    const players = await setup();
    const bridge = await bridgeFor(players[0]!);
    const gameId = await launch(players);
    const first = await waitFor(() => bridge.tasks[0]);
    expect((await answer(bridge, first, { product: 'Nope' })).outcome).toBe('rejected');
    const second = await waitFor(() => bridge.tasks[1]);
    expect(second.taskType).toBe('launch-product');
    const clash = kettleProduct();
    clash.controls.switch[0] = { name: 'Legacy Cron', buzz: 'the heritage scheduling paradigm' };
    await answer(bridge, second, clash); // valid by schema, but the planted flag could collide with it
    const s = await state(players[0]!, gameId);
    expect(s.view.design).toEqual({ status: 'library', byName: null });
    expect(bridge.tasks).toHaveLength(2);
    expect(listEvents(h.server.ctx.db, gameId).map((e) => e.type)).toContain('launch.product.failed');
  });

  it('too slow: when the code freeze ends first, the built-in product launches and a late answer is ignored', async () => {
    const players = await setup();
    const bridge = await bridgeFor(players[0]!);
    const gameId = await launch(players);
    const task = await waitFor(() => bridge.tasks[0]);
    await playActOne(players, gameId);
    const s = await state(players[0]!, gameId);
    expect(s.view).toMatchObject({ act: 2, design: { status: 'library' }, product: { source: 'library' } });
    expect(h.server.ctx.tasks.getRow(task.taskId).status).toBe('cancelled');
    expect((await answer(bridge, task, kettleProduct())).outcome).not.toBe('accepted');
    expect((await state(players[0]!, gameId)).me.panel.some((c) => c.name.startsWith('Kettle'))).toBe(false);
  });

  it('only a bridge on the server’s machine writes it; one that connects later in the code freeze still can', async () => {
    const players = await setup();
    const [ann, ben] = players;
    const laptop = await bridgeFor(ann!, 'mock', 'laptop');
    const gameId = await launch(players);
    expect((await state(ann!, gameId)).view.design).toEqual({ status: 'waiting', byName: null });
    const server = await bridgeFor(ben!);
    const task = await waitFor(() => server.tasks[0]);
    expect(task.taskType).toBe('launch-product');
    expect(laptop.tasks).toEqual([]);
  });

  it('with live AI switched off, a real AI provider is never asked', async () => {
    const players = await setup({ launchLiveAi: false });
    const bridge = await bridgeFor(players[0]!, 'claude');
    const gameId = await launch(players);
    await new Promise((r) => setTimeout(r, 100));
    expect(bridge.tasks).toEqual([]);
    expect((await state(players[0]!, gameId)).view.design.status).toBe('waiting');
  });

  it('a host restart drops the request in flight and asks again when the bridge is back', async () => {
    const players = await setup();
    const bridge = await bridgeFor(players[0]!);
    const gameId = await launch(players);
    const first = await waitFor(() => bridge.tasks[0]);
    bridge.socket.disconnect();
    await h.restart();
    expect(h.server.ctx.tasks.getRow(first.taskId).status).toBe('cancelled');
    expect((await state(players[0]!, gameId)).view.design.status).toBe('waiting');
    const again = await bridgeFor(players[0]!);
    const second = await waitFor(() => again.tasks.find((t) => t.taskType === 'launch-product'));
    expect(second.taskId).not.toBe(first.taskId);
  });
});

describe('the post-mortem', () => {
  it('shows the template at once, then the host’s AI’s version; the AI sees roles, never names', async () => {
    const players = await setup();
    const bridge = await bridgeFor(players[0]!);
    const gameId = await launch(players);
    await waitFor(() => bridge.tasks[0]);
    for (const p of players) await act(p, gameId, { type: 'ready' });
    advance(R.countdownMs);
    await outage();
    let s = await state(players[1]!, gameId);
    expect(s.view.phase).toBe('defeat');
    expect(s.view.postmortem).toMatchObject({ source: 'template', writing: true, byName: 'Ann' });
    expect(s.view.postmortem!.title).toContain('went down in act 1');

    const task = await waitFor(() => bridge.tasks.find((t) => t.taskType === 'launch-postmortem'));
    expect(task.context).toMatchObject({ result: expect.stringContaining('outage'), actsCompleted: 0 });
    expect(JSON.stringify(task.context)).not.toMatch(/Ann|Ben|Cy|Dee/);
    expect((task.context['roles'] as { role: string }[]).map((r) => r.role)).toEqual(['Backend', 'Frontend', 'Database', 'DevOps']);

    const text = {
      title: 'The night the platform went quiet',
      summary: 'The code freeze froze a little too well: nobody said a word and the orders timed out one by one.',
      wentWell: ['Everyone was on the call.'],
      wentWrong: ['Nobody read their orders out.'],
      rootCause: 'Silence on the call, and a planted flag that never got the chance.',
      quote: 'Next time, talk. Please.',
    };
    expect((await answer(bridge, task, text)).outcome).toBe('accepted');
    s = await state(players[1]!, gameId);
    expect(s.view.postmortem).toMatchObject({ ...text, source: 'ai', writing: false });
    expect(listEvents(h.server.ctx.db, gameId).map((e) => e.type)).toContain('launch.postmortem.written');
  });

  it('a bad post-mortem keeps the template; without an AI there is only the template', async () => {
    const players = await setup();
    const bridge = await bridgeFor(players[0]!);
    const gameId = await launch(players);
    await waitFor(() => bridge.tasks[0]);
    for (const p of players) await act(p, gameId, { type: 'ready' });
    advance(R.countdownMs);
    await outage();
    const task = await waitFor(() => bridge.tasks.find((t) => t.taskType === 'launch-postmortem'));
    expect((await answer(bridge, task, { title: '<script>' })).outcome).toBe('rejected');
    const s = await state(players[1]!, gameId);
    expect(s.view.postmortem).toMatchObject({ source: 'template', writing: false });
  });
});
