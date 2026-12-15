import { randomUUID } from 'node:crypto';
import {
  ENGINE_RULES as R,
  EngineAiVoyage,
  type AgentTask,
  type AgentUsage,
  type EngineActionResponse,
  type EngineStateResponse,
  type EngineVoyage,
  type GameAiUsage,
  type GameSummary,
} from '@chaos-club/shared-contracts';
import { afterEach, describe, expect, it } from 'vitest';
import type { ServerConfig } from '../src/config.js';
import { loadEngineLibrary } from '../src/games/engine-room/library.js';
import { listEvents } from '../src/persistence/events.js';
import { api, connectBridge, connectPlay, login, pairBridge, startHarness, waitFor, type BridgeSocket, type Harness, type TestPlayer } from './helpers.js';

/**
 * E4: the host's AI designs the voyage while the crew plays shift 1. Same rule as OMEGA: only a
 * bridge on the server's own machine, the game's creator first. One retry; if it fails again, or
 * shift 1 ends first, the crew sails on with a built-in voyage.
 */

let h: Harness;
const onLaptop = new Set<string>();
afterEach(async () => {
  onLaptop.clear();
  await h.close();
});

/** A valid AI voyage whose every control name starts with "Kettle", so it is easy to spot. */
function kettleVoyage(): EngineVoyage {
  const base = loadEngineLibrary().voyages[0]!.voyage;
  const names = (word: string, n: number) => Array.from({ length: n }, (_, i) => `Kettle ${word} ${String.fromCharCode(65 + i)}`);
  return EngineAiVoyage.parse({
    ...base,
    ship: 'SS Test Kettle',
    shiftTitles: ['Simmer', 'Boil', 'Whistle'],
    controls: {
      button: names('Push', 12),
      switch: names('Flip', 12),
      dial: names('Dial', 12),
      lever: names('Pull', 10),
      selector: names('Turn', 10).map((name) => ({ name, stops: ['LOW', 'MID', 'HIGH'] })),
    },
  });
}

async function setup(config: Partial<ServerConfig> = {}) {
  h = await startHarness(config, { seed: () => 99, manualEngineClock: true, isServerMachine: (_address, userId) => !onLaptop.has(userId) });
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
  const created = await api<GameSummary>(h, players[0]!, 'POST', '/api/games', { name: 'Kettle Run', gameType: 'engine-room' });
  for (const p of players.slice(1)) await api(h, p, 'POST', `/api/games/${created.body.id}/join`);
  // Everyone is on the game page (online), as on a real call.
  await Promise.all(players.map((p) => connectPlay(h, p).timeout(3000).emitWithAck('lobby:watch', { gameId: created.body.id })));
  expect((await api(h, players[0]!, 'POST', `/api/games/${created.body.id}/start`)).status).toBe(200);
  return created.body.id;
}

const state = async (p: TestPlayer, gameId: string) => (await api<EngineStateResponse>(h, p, 'GET', `/api/games/${gameId}/state`)).body;
const act = (p: TestPlayer, gameId: string, body: Record<string, unknown>) =>
  api<EngineActionResponse>(h, p, 'POST', `/api/games/${gameId}/actions`, { actionId: randomUUID(), ...body });
const answer = (b: FakeBridge, task: AgentTask, result: unknown, usage?: AgentUsage) =>
  b.socket.timeout(3000).emitWithAck('task:result', { taskId: task.taskId, status: 'completed', result, ...(usage ? { usage } : {}) });

/** Everyone ready, then the crew does every order until shift 1 is cleared. */
async function playShiftOne(players: TestPlayer[], gameId: string): Promise<void> {
  for (const p of players) await act(p, gameId, { type: 'ready' });
  h.clock.now += R.countdownMs;
  h.server.ctx.engineRoom.tick();
  for (let i = 0; i < 200; i++) {
    const all = await Promise.all(players.map(async (p) => ({ p, me: (await state(p, gameId)).me })));
    if ((await state(players[0]!, gameId)).view.phase !== 'running') return;
    for (const { me } of all) {
      if (!me.order) continue;
      const owner = all.find(({ me: m }) => m.panel.some((c) => me.order!.text.includes(c.name)))!;
      const c = owner.me.panel.find((x) => me.order!.text.includes(x.name))!;
      await act(owner.p, gameId, { type: 'set', controlId: c.id, value: c.kind === 'button' ? 1 : c.labels.findIndex((l) => me.order!.text.endsWith(l)) });
    }
    h.clock.now += 500;
    h.server.ctx.engineRoom.tick();
  }
}

describe('the host’s AI designs the voyage', () => {
  it("the host's bridge designs it during shift 1; shifts 2+ use it; the host never sees the task", async () => {
    const players = await setup();
    const [ann] = players;
    const bridge = await bridgeFor(ann!);
    const gameId = await launch(players);

    const task = await waitFor(() => bridge.tasks[0]);
    expect(task.taskType).toBe('engine-voyage');
    expect(task.context).toMatchObject({ crewSize: 4, counts: { button: 12 } });
    expect(typeof task.context['themeIdea']).toBe('string');
    let s = await state(players[1]!, gameId);
    expect(s.view.design).toEqual({ status: 'designing', byName: 'Ann' });
    expect(h.server.ctx.tasks.listMine(gameId, ann!.id)).toEqual([]); // the host plays too: no peeking

    const usage: AgentUsage = { model: 'claude-opus-5-5', inputTokens: 900, outputTokens: 2400, cacheReadTokens: 0, cacheWriteTokens: 0, costUsd: 0.2, costBasis: 'list' };
    expect(await answer(bridge, task, kettleVoyage(), usage)).toEqual({ outcome: 'accepted' });
    s = await state(players[1]!, gameId);
    expect(s.view.design).toEqual({ status: 'ai', byName: 'Ann' });
    expect(s.view.ship.name).not.toBe('SS Test Kettle'); // shift 1 is still the shakedown: no spoilers

    await playShiftOne(players, gameId);
    s = await state(players[2]!, gameId);
    expect(s.view).toMatchObject({ phase: 'between', shift: 2, ship: { name: 'SS Test Kettle', source: 'ai' }, shiftTitle: 'Simmer' });
    expect(s.me.panel.every((c) => c.name.startsWith('Kettle'))).toBe(true);

    const ai = (await api<GameAiUsage>(h, players[3]!, 'GET', `/api/games/${gameId}/ai-usage`)).body;
    expect(ai.omega).toMatchObject([{ userId: ann!.id, outputTokens: 2400 }]);
    expect(ai.players).toEqual([]);
  });

  it('an invalid voyage gets one retry; a second invalid one means the built-in voyage at once', async () => {
    const players = await setup();
    const bridge = await bridgeFor(players[0]!);
    const gameId = await launch(players);
    const first = await waitFor(() => bridge.tasks[0]);
    expect((await answer(bridge, first, { ship: 'Nope' })).outcome).toBe('rejected');
    const second = await waitFor(() => bridge.tasks[1]);
    expect(second.taskType).toBe('engine-voyage');
    expect((await state(players[0]!, gameId)).view.design.status).toBe('designing');
    const dupes = { ...kettleVoyage(), controls: { ...kettleVoyage().controls, switch: kettleVoyage().controls.button } };
    expect((await answer(bridge, second, dupes)).outcome).toBe('rejected'); // names must be unique
    const s = await state(players[0]!, gameId);
    expect(s.view.design).toEqual({ status: 'library', byName: null });
    expect(bridge.tasks).toHaveLength(2);
    expect(listEvents(h.server.ctx.db, gameId).map((e) => e.type)).toContain('engine.voyage.failed');
  });

  it('too slow: when shift 1 ends first, the crew sails on with the built-in voyage and a late answer is ignored', async () => {
    const players = await setup();
    const bridge = await bridgeFor(players[0]!);
    const gameId = await launch(players);
    const task = await waitFor(() => bridge.tasks[0]);
    await playShiftOne(players, gameId);
    const s = await state(players[0]!, gameId);
    expect(s.view).toMatchObject({ shift: 2, design: { status: 'library' }, ship: { source: 'library' } });
    expect(h.server.ctx.tasks.getRow(task.taskId).status).toBe('cancelled');
    expect((await answer(bridge, task, kettleVoyage())).outcome).not.toBe('accepted');
    expect((await state(players[0]!, gameId)).me.panel.some((c) => c.name.startsWith('Kettle'))).toBe(false);
  });

  it('only a bridge on the server’s machine designs it; one that connects later in shift 1 still can', async () => {
    const players = await setup();
    const [ann, ben] = players;
    const laptop = await bridgeFor(ann!, 'mock', 'laptop');
    const gameId = await launch(players);
    expect((await state(ann!, gameId)).view.design).toEqual({ status: 'waiting', byName: null });
    const server = await bridgeFor(ben!);
    const task = await waitFor(() => server.tasks[0]);
    expect(task.taskType).toBe('engine-voyage');
    expect(laptop.tasks).toEqual([]);
    expect((await state(ann!, gameId)).view.design).toEqual({ status: 'designing', byName: 'Ben' });
  });

  it('with live AI switched off, a real AI provider is never asked', async () => {
    const players = await setup({ engineLiveAi: false });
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
    const second = await waitFor(() => again.tasks.find((t) => t.taskType === 'engine-voyage'));
    expect(second.taskId).not.toBe(first.taskId);
  });
});
