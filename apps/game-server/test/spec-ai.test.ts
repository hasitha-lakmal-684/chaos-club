import { randomUUID } from 'node:crypto';
import {
  describeRequirement,
  SPEC_RULES as R,
  SpecClient,
  type AgentTask,
  type GameSummary,
  type SpecActionResponse,
  type SpecStateResponse,
} from '@chaos-club/shared-contracts';
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import type { ServerConfig } from '../src/config.js';
import { withDefaults, type SpecState } from '../src/games/spec-telephone/engine.js';
import { loadSpecLibrary } from '../src/games/spec-telephone/library.js';
import { listEvents } from '../src/persistence/events.js';
import { worldStates } from '../src/persistence/schema.js';
import { api, connectBridge, connectPlay, login, pairBridge, startHarness, waitFor, type BridgeSocket, type Harness, type TestPlayer } from './helpers.js';

/**
 * S4: the host's AI writes the client while the team waits (90 s at most; the game's creator can
 * skip), and words sprints 2 and 3 during each demo. Only a bridge on the server's own machine.
 * Everything it writes is checked; anything that fails falls back to a built-in client or the
 * client's template lines. Nothing a player wrote goes into a prompt.
 */

let h: Harness;
const onLaptop = new Set<string>();
afterEach(async () => {
  onLaptop.clear();
  await h.close();
});

const lib = loadSpecLibrary();

/** A valid AI client: the first built-in one, renamed, with 4 screens. */
function kettleClient(): SpecClient {
  const base = structuredClone(lib[0]!.client);
  return SpecClient.parse({ ...base, company: 'Kettle Kingdom', contact: 'Kay Kettle, Head Brewer', app: 'BrewBuddy', screens: base.screens.slice(0, 4) });
}

async function setup(config: Partial<ServerConfig> = {}) {
  h = await startHarness(config, { seed: () => 7, manualSpecClock: true, isServerMachine: (_address, userId) => !onLaptop.has(userId) });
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
  const created = await api<GameSummary>(h, players[0]!, 'POST', '/api/games', { name: 'Kettle Sprint', gameType: 'spec-telephone' });
  for (const p of players.slice(1)) await api(h, p, 'POST', `/api/games/${created.body.id}/join`);
  await Promise.all(players.map((p) => connectPlay(h, p).timeout(3000).emitWithAck('lobby:watch', { gameId: created.body.id })));
  expect((await api(h, players[0]!, 'POST', `/api/games/${created.body.id}/start`)).status).toBe(200);
  return created.body.id;
}

const state = async (p: TestPlayer, gameId: string) => (await api<SpecStateResponse>(h, p, 'GET', `/api/games/${gameId}/state`)).body;
const act = (p: TestPlayer, gameId: string, body: Record<string, unknown>) =>
  api<SpecActionResponse>(h, p, 'POST', `/api/games/${gameId}/actions`, { actionId: randomUUID(), ...body });
const answer = (b: FakeBridge, task: AgentTask, result: unknown) => b.socket.timeout(3000).emitWithAck('task:result', { taskId: task.taskId, status: 'completed', result });
const world = (gameId: string) => withDefaults(h.server.ctx.db.select().from(worldStates).where(eq(worldStates.gameId, gameId)).get()!.state as SpecState);
const advance = (ms: number) => {
  h.clock.now += ms;
  h.server.ctx.specTelephone.tick();
};
const events = (gameId: string, type: string) =>
  listEvents(h.server.ctx.db, gameId)
    .filter((e) => e.type === type)
    .map((e) => ({ ...e, payload: e.payload as Record<string, unknown> }));

/** Sprint 1 up to its demo: the PMs write a spec with a word nobody else uses; the rest times out. */
async function toDemo(players: TestPlayer[], gameId: string): Promise<void> {
  advance(R.kickoffMs);
  for (const p of players) {
    const me = (await state(p, gameId)).me;
    if (me.job) await act(p, gameId, { type: 'spec', sprint: 1, screen: me.job.screen, text: 'Zebrafish Quuxly' });
  }
  advance(R.designMs);
  advance(R.buildMs);
  advance(R.qaMs);
  expect(world(gameId).phase).toBe('demo');
}

/** Through the demo and the retro to sprint 2's kickoff. */
function toSprintTwo(): void {
  for (let i = 0; i < 4; i++) advance(R.demoScreenMs);
  advance(R.retroMs);
}

describe('the client from the host’s AI', () => {
  it("the host's bridge writes it while the team waits; the host never sees the task; the team meets that client", async () => {
    const players = await setup();
    const [ann] = players;
    const bridge = await bridgeFor(ann!);
    const gameId = await start(players);

    const task = await waitFor(() => bridge.tasks[0]);
    expect(task.taskType).toBe('spec-client');
    expect(task.context).toMatchObject({ screens: 4, labelMaxChars: R.labelMaxChars });
    expect(typeof task.context['businessIdea']).toBe('string');
    expect(task.context['avoidCompanies']).toEqual(expect.arrayContaining(lib.map((c) => c.client.company)));
    expect(JSON.stringify(task.context)).not.toMatch(/Ann|Ben|Cy|Dee|Kettle Sprint/);
    let s = await state(players[1]!, gameId);
    expect(s.view).toMatchObject({ phase: 'client', writing: true, aiSeat: 'Ann', client: null });
    expect(s.view.deadline).toBe(h.clock.now + R.clientWaitMs);
    expect(h.server.ctx.tasks.listMine(gameId, ann!.id)).toEqual([]);

    expect(await answer(bridge, task, kettleClient())).toEqual({ outcome: 'accepted' });
    s = await state(players[1]!, gameId);
    expect(s.view).toMatchObject({ phase: 'kickoff', source: 'ai', aiSeat: 'Ann', writing: false });
    expect(s.view.client?.company).toBe('Kettle Kingdom');
    expect(s.view.email).toBe(kettleClient().intro);
    expect(events(gameId, 'spec.client.installed')[0]?.payload).toMatchObject({ source: 'ai' });
  });

  it('a client that breaks the rules gets one retry, then a built-in client comes in', async () => {
    const players = await setup();
    const bridge = await bridgeFor(players[0]!);
    const gameId = await start(players);
    const bad = kettleClient();
    bad.screens[0]!.requirements[0]!.line = 'Something vague that names nothing at all.';

    await answer(bridge, await waitFor(() => bridge.tasks[0]), bad);
    const second = await waitFor(() => bridge.tasks[1]);
    expect(second.taskType).toBe('spec-client');
    expect(world(gameId)).toMatchObject({ phase: 'client', writer: { attempt: 2 } });
    expect(String(events(gameId, 'spec.client.rejected')[0]?.payload['reason'])).toMatch(/doesn't/);

    await answer(bridge, second, { nonsense: true });
    const s = await state(players[0]!, gameId);
    expect(s.view).toMatchObject({ phase: 'kickoff', source: 'library' });
    expect(lib.map((c) => c.client.company)).toContain(s.view.client?.company);
    expect(events(gameId, 'spec.client.skipped')[0]?.payload['reason']).toMatch(/not usable/);
  });

  it('too slow: after the wait a built-in client comes in, the task is cancelled and a late answer is ignored', async () => {
    const players = await setup();
    const bridge = await bridgeFor(players[0]!);
    const gameId = await start(players);
    const task = await waitFor(() => bridge.tasks[0]);
    advance(R.clientWaitMs - 1000);
    expect(world(gameId).phase).toBe('client');
    advance(1000);
    expect(world(gameId)).toMatchObject({ phase: 'kickoff', source: 'library' });
    expect(h.server.ctx.tasks.getRow(task.taskId).status).toBe('cancelled');
    await answer(bridge, task, kettleClient());
    expect(world(gameId).source).toBe('library');
  });

  it('only the game’s creator can skip the wait', async () => {
    const players = await setup();
    const bridge = await bridgeFor(players[0]!);
    const gameId = await start(players);
    const task = await waitFor(() => bridge.tasks[0]);
    expect((await act(players[1]!, gameId, { type: 'skip', sprint: 1 })).status).toBe(403);
    const res = await act(players[0]!, gameId, { type: 'skip', sprint: 1 });
    expect(res.status).toBe(200);
    expect(res.body.view).toMatchObject({ phase: 'kickoff', source: 'library' });
    expect(h.server.ctx.tasks.getRow(task.taskId).status).toBe('cancelled');
    expect((await act(players[0]!, gameId, { type: 'skip', sprint: 1 })).status).toBe(409);
  });

  it('no bridge on the server’s machine, or live AI off: a built-in client straight away', async () => {
    let players = await setup();
    const laptop = await bridgeFor(players[0]!, 'mock', 'laptop');
    let gameId = await start(players);
    expect(laptop.tasks).toEqual([]);
    expect(world(gameId)).toMatchObject({ phase: 'kickoff', source: 'library' });
    expect(events(gameId, 'spec.client.skipped')[0]?.payload['reason']).toBe('no AI on the host');
    await h.close();

    players = await setup({ specLiveAi: false });
    const claude = await bridgeFor(players[0]!, 'claude');
    gameId = await start(players);
    await new Promise((r) => setTimeout(r, 100));
    expect(claude.tasks).toEqual([]);
    expect(world(gameId).source).toBe('library');
  });

  it('a host restart while the AI writes: the task is dropped and a built-in client comes in', async () => {
    const players = await setup();
    const bridge = await bridgeFor(players[0]!);
    const gameId = await start(players);
    const task = await waitFor(() => bridge.tasks[0]);
    bridge.socket.disconnect();
    await h.restart();
    expect(h.server.ctx.tasks.getRow(task.taskId).status).toBe('cancelled');
    expect(world(gameId)).toMatchObject({ phase: 'kickoff', source: 'library' });
  });
});

describe('the host’s AI words sprints 2 and 3', () => {
  it('asked when the demo starts, with the plan and scores but nothing a player wrote; good lines are used, bad ones replaced', async () => {
    const players = await setup();
    const bridge = await bridgeFor(players[0]!);
    const gameId = await start(players);
    await answer(bridge, await waitFor(() => bridge.tasks[0]), kettleClient());
    await toDemo(players, gameId);

    const task = await waitFor(() => bridge.tasks.find((t) => t.taskType === 'spec-sprint'));
    const ctx = task.context as { nextSprint: number; lastDemo: { overall: string; screens: unknown[] }; screens: { screen: number; items: { req: number; what: string; requirement: string }[] }[] };
    expect(ctx.nextSprint).toBe(2);
    expect(ctx.lastDemo.screens).toHaveLength(4);
    expect(ctx.screens).toHaveLength(4);
    // Every screen brings up at least the new feature.
    for (const sc of ctx.screens) expect(sc.items.some((i) => i.what === 'new')).toBe(true);
    expect(JSON.stringify(task.context)).not.toMatch(/Zebrafish|Quuxly|Ann|Ben|Cy|Dee/);

    // One good line per item, except screen 0's first item, which misses its attributes.
    const lines = ctx.screens.flatMap((sc) => sc.items.map((it) => ({ screen: sc.screen, req: it.req, line: `Kay insists on ${it.requirement}, darling.` })));
    lines[0] = { ...lines[0]!, line: 'Kay wants something lovely here, darling.' };
    await answer(bridge, task, { email: 'Darlings, the demo was a journey. My notes are below, as always.', lines });
    const installed = events(gameId, 'spec.lines.installed')[0]!.payload;
    expect(installed).toMatchObject({ sprint: 2, rejected: 1, used: lines.length - 1, expected: lines.length });

    toSprintTwo();
    const s = await state(players[0]!, gameId);
    expect(s.view).toMatchObject({ sprint: 2, phase: 'kickoff', aiLines: true, email: 'Darlings, the demo was a journey. My notes are below, as always.' });
    const w = world(gameId);
    for (const [i, work] of w.work.entries()) {
      for (const item of work.items) {
        const req = w.screens[i]!.reqs.find((r) => r.id === item.req)!;
        const line = `Kay insists on ${describeRequirement(req)}, darling.`;
        if (i === lines[0]!.screen && item.req === lines[0]!.req) expect(work.request).not.toContain(line);
        else expect(work.request).toContain(line);
      }
    }
  });

  it('lines that arrive once the steps have started are too late; a failed task keeps the templates', async () => {
    const players = await setup();
    const bridge = await bridgeFor(players[0]!);
    const gameId = await start(players);
    await answer(bridge, await waitFor(() => bridge.tasks[0]), kettleClient());
    await toDemo(players, gameId);
    const task = await waitFor(() => bridge.tasks.find((t) => t.taskType === 'spec-sprint'));
    toSprintTwo();
    advance(R.kickoffMs);
    const before = world(gameId).work.map((x) => x.request);
    await answer(bridge, task, { email: 'Darlings, too late again, but here are my notes anyway.', lines: [] });
    expect(world(gameId)).toMatchObject({ phase: 'spec', lines: { status: 'failed' } });
    expect(world(gameId).work.map((x) => x.request)).toEqual(before);
    expect(events(gameId, 'spec.lines.failed')[0]?.payload['reason']).toMatch(/too late/);
    expect((await state(players[0]!, gameId)).view.aiLines).toBe(false);
  });
});
