import { randomUUID } from 'node:crypto';
import { SHIPIT_RULES as R, ShipItStartup, type AgentTask, type GameSummary, type ShipItActionResponse, type ShipItStateResponse } from '@chaos-club/shared-contracts';
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import type { ServerConfig } from '../src/config.js';
import { withDefaults, type ShipItState } from '../src/games/ship-it/engine.js';
import { loadShipItLibrary } from '../src/games/ship-it/library.js';
import { listEvents } from '../src/persistence/events.js';
import { worldStates } from '../src/persistence/schema.js';
import { api, connectBridge, connectPlay, login, pairBridge, startHarness, waitFor, type BridgeSocket, type Harness, type TestPlayer } from './helpers.js';

/**
 * K4: the host's AI founds the startup while the crew waits (3 minutes at most; the game's
 * creator can skip) and tells the Demo Day story from the game's facts. Only a bridge on the
 * server's own machine. A startup that fails its checks is retried once, then a built-in one comes
 * in; a story that fails becomes the template. No player name goes into either prompt.
 */

let h: Harness;
const onLaptop = new Set<string>();
afterEach(async () => {
  onLaptop.clear();
  await h.close();
});

const lib = loadShipItLibrary();

/** A valid AI startup: the built-in one under another name. */
function aiStartup(): ShipItStartup {
  return ShipItStartup.parse({ ...structuredClone(lib.find((l) => l.id === 'walkies')!.startup), company: 'Kettle Corp', product: 'BrewBot' });
}

async function setup(config: Partial<ServerConfig> = {}) {
  h = await startHarness(config, { seed: () => 4, manualShipItClock: true, isServerMachine: (_address, userId) => !onLaptop.has(userId) });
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

async function start(players: TestPlayer[]): Promise<string> {
  const created = await api<GameSummary>(h, players[0]!, 'POST', '/api/games', { name: 'Garage Nine', gameType: 'ship-it' });
  for (const p of players.slice(1)) await api(h, p, 'POST', `/api/games/${created.body.id}/join`);
  await Promise.all(players.map((p) => connectPlay(h, p).timeout(3000).emitWithAck('lobby:watch', { gameId: created.body.id })));
  expect((await api(h, players[0]!, 'POST', `/api/games/${created.body.id}/start`)).status).toBe(200);
  return created.body.id;
}

const state = async (p: TestPlayer, gameId: string) => (await api<ShipItStateResponse>(h, p, 'GET', `/api/games/${gameId}/state`)).body;
const act = (p: TestPlayer, gameId: string, body: Record<string, unknown>) =>
  api<ShipItActionResponse>(h, p, 'POST', `/api/games/${gameId}/actions`, { actionId: randomUUID(), ...body });
const reply = (b: FakeBridge, task: AgentTask, result: unknown, status: 'completed' | 'failed' = 'completed') =>
  b.socket.timeout(3000).emitWithAck('task:result', status === 'completed' ? { taskId: task.taskId, status, result } : { taskId: task.taskId, status, error: 'Simulated failure' });
const world = (gameId: string) => withDefaults(h.server.ctx.db.select().from(worldStates).where(eq(worldStates.gameId, gameId)).get()!.state as ShipItState);
const advance = (ms: number) => {
  h.clock.now += ms;
  h.server.ctx.shipIt.tick();
};
const events = (gameId: string, type: string) =>
  listEvents(h.server.ctx.db, gameId)
    .filter((e) => e.type === type)
    .map((e) => ({ ...e, payload: e.payload as Record<string, unknown> }));
/** The players and the game name, as whole words (the startup itself says "Annual" and "Benedict"). */
const NAMES = /\b(Ann|Ben|Cy|Dee)\b|Garage Nine/;

/** Lets every timer run out until the game ends (shipping nothing: the money runs out). */
function toEnd(gameId: string): void {
  for (let i = 0; i < 60 && world(gameId).phase !== 'done'; i++) advance(R.planMs);
  expect(world(gameId).phase).toBe('done');
}

describe('the startup from the host’s AI', () => {
  it("the host's bridge founds it while the crew waits; the host never sees the task; the crew plays that startup", async () => {
    const players = await setup();
    const bridge = await bridgeFor(players[0]!);
    const gameId = await start(players);
    const task = await waitFor(() => bridge.tasks[0]);
    expect(task.taskType).toBe('shipit-startup');
    expect(typeof task.context['productIdea']).toBe('string');
    expect(task.context['avoidCompanies']).toEqual(lib.map((l) => l.startup.company));
    expect(JSON.stringify(task.context)).not.toMatch(NAMES);
    let s = await state(players[1]!, gameId);
    expect(s.view).toMatchObject({ phase: 'startup', writing: true, aiSeat: 'Ann', startup: null });
    expect(s.view.deadline).toBe(h.clock.now + R.startupWaitMs);
    expect(h.server.ctx.tasks.listMine(gameId, players[0]!.id)).toEqual([]);

    await reply(bridge, task, aiStartup());
    s = await state(players[1]!, gameId);
    expect(s.view).toMatchObject({ phase: 'news', sprint: 1, source: 'ai', writing: false, startup: { company: 'Kettle Corp' } });
  });

  it('a startup that breaks the rules is retried once, then a built-in one comes in', async () => {
    const players = await setup();
    const bridge = await bridgeFor(players[0]!);
    const gameId = await start(players);
    const broken = aiStartup();
    broken.investors[1]!.ask = broken.investors[0]!.ask;
    await reply(bridge, await waitFor(() => bridge.tasks[0]), broken);
    const second = await waitFor(() => bridge.tasks[1]);
    expect(second.taskType).toBe('shipit-startup');
    await reply(bridge, second, { company: 'Half a startup' });
    expect(world(gameId)).toMatchObject({ phase: 'news', source: 'library', aiMode: true });
    expect(events(gameId, 'shipit.startup.rejected')).toHaveLength(2);
    expect(String(events(gameId, 'shipit.startup.skipped')[0]!.payload['reason'])).toMatch(/not usable/);
  });

  it('only the game’s creator can skip the wait; waiting too long brings a built-in startup too', async () => {
    const players = await setup();
    const bridge = await bridgeFor(players[0]!);
    const gameId = await start(players);
    const task = await waitFor(() => bridge.tasks[0]);
    expect((await act(players[1]!, gameId, { type: 'skip', sprint: 1 })).status).toBe(403);
    const skipped = await act(players[0]!, gameId, { type: 'skip', sprint: 1 });
    expect(skipped.status).toBe(200);
    expect(skipped.body.view).toMatchObject({ phase: 'news', source: 'library' });
    expect(h.server.ctx.tasks.listForGame(gameId).find((t) => t.id === task.taskId)?.status).toBe('cancelled');
    await reply(bridge, task, aiStartup());
    expect(world(gameId).source).toBe('library');

    const game2 = await start(players);
    await waitFor(() => bridge.tasks[1]);
    advance(R.startupWaitMs);
    expect(world(game2)).toMatchObject({ phase: 'news', source: 'library' });
    expect(events(game2, 'shipit.startup.skipped')[0]!.payload['reason']).toBe('the AI took too long');
  });

  it('with no AI on the host machine (none, a laptop bridge, the kill switch) the built-in startup comes at once and Demo Day has the template story', async () => {
    for (const [config, where, provider] of [
      [{}, null, 'mock'],
      [{}, 'laptop', 'mock'],
      [{ shipItLiveAi: false }, 'server', 'claude-code'],
    ] as const) {
      const players = await setup(config);
      const bridge = where ? await bridgeFor(players[0]!, provider, where) : null;
      const gameId = await start(players);
      expect(world(gameId)).toMatchObject({ phase: 'news', source: 'library', aiMode: false });
      toEnd(gameId);
      expect(world(gameId).epilogue).toMatchObject({ source: 'template' });
      expect(bridge?.tasks ?? []).toEqual([]);
      await h.close();
    }
    h = await startHarness();
  });

  it('a restart while the startup is being written brings in the built-in one', async () => {
    const players = await setup();
    const bridge = await bridgeFor(players[0]!);
    const gameId = await start(players);
    await waitFor(() => bridge.tasks[0]);
    await h.restart();
    expect(world(gameId)).toMatchObject({ phase: 'news', source: 'library' });
    expect(events(gameId, 'shipit.startup.skipped')[0]!.payload['reason']).toBe('the host restarted');
  });
});

describe('the Demo Day story', () => {
  async function toDemoDay() {
    const players = await setup();
    const bridge = await bridgeFor(players[0]!);
    const gameId = await start(players);
    await reply(bridge, await waitFor(() => bridge.tasks[0]), aiStartup());
    toEnd(gameId);
    return { players, bridge, gameId };
  }

  it('is told from the game’s facts, without player names; the story is shown when it arrives', async () => {
    const { players, bridge, gameId } = await toDemoDay();
    expect(world(gameId).epilogue).toBeNull();
    expect((await state(players[0]!, gameId)).view.epilogue).toBeNull();
    const task = await waitFor(() => bridge.tasks.find((t) => t.taskType === 'shipit-epilogue'));
    expect(task.context).toMatchObject({ company: 'Kettle Corp', outcome: { result: 'defeat', reason: 'out-of-money' } });
    expect(JSON.stringify(task.context)).not.toMatch(NAMES);
    await reply(bridge, task, { headline: 'Kettle Corp boils dry', story: 'Ten sprints of tea and code. The founders shipped nothing and the money ran out. It was a lovely office though.', whereNow: ['BrewBot: in a cupboard.', 'The investors: buying a kettle.'] });
    expect((await state(players[1]!, gameId)).view.epilogue).toMatchObject({ headline: 'Kettle Corp boils dry', source: 'ai' });
  });

  it('a story that fails its checks becomes the template; so does one still waiting at a restart', async () => {
    const first = await toDemoDay();
    await reply(first.bridge, await waitFor(() => first.bridge.tasks.find((t) => t.taskType === 'shipit-epilogue')), { headline: '<b>x</b>' });
    expect(world(first.gameId).epilogue).toMatchObject({ source: 'template', headline: expect.stringContaining('Kettle Corp') });
    await h.close();

    const second = await toDemoDay();
    await waitFor(() => second.bridge.tasks.find((t) => t.taskType === 'shipit-epilogue'));
    await h.restart();
    expect(world(second.gameId).epilogue).toMatchObject({ source: 'template' });
  });
});
