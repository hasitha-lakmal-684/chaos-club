import { randomUUID } from 'node:crypto';
import {
  AGENT_LIMITS,
  taskLimits,
  type AgentTask,
  type Ack,
  type GameSummary,
  type LobbySnapshot,
  type OmegaActionResponse,
  type OmegaStateResponse,
  type OmegaTurnResult,
  type PlayerTaskView,
} from '@chaos-club/shared-contracts';
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import type { ServerConfig } from '../src/config.js';
import { decisionStep, type OmegaState } from '../src/games/omega/engine.js';
import { loadOmegaLibrary } from '../src/games/omega/library.js';
import { listEvents } from '../src/persistence/events.js';
import { worldStates } from '../src/persistence/schema.js';
import {
  api,
  connectBridge,
  connectPlay,
  login,
  pairBridge,
  startHarness,
  waitFor,
  type BridgeSocket,
  type Harness,
  type TestPlayer,
} from './helpers.js';

/**
 * The OMEGA link: OMEGA runs only on an agent on the game server's own machine. One retry, a
 * short wait for that agent to come back, then the built-in fallback. Never two requests at once.
 * Every test runs on one machine, so `onLaptop` marks the players whose bridge counts as remote.
 */

const SCENARIO = loadOmegaLibrary()[1]!.scenario;

let h: Harness;
const onLaptop = new Set<string>();
afterEach(async () => {
  onLaptop.clear();
  await h.close();
});

interface FakeBridge {
  socket: BridgeSocket;
  tasks: AgentTask[];
}

async function setup(config: Partial<ServerConfig> = {}) {
  h = await startHarness({ omegaLinkWaitMs: 0, ...config }, { seed: () => 99, isServerMachine: (_address, userId) => !onLaptop.has(userId) });
  const players = await Promise.all(['Ann', 'Ben', 'Cy', 'Dee'].map((n) => login(h, n)));
  return players;
}

/**
 * A paired bridge that reports its provider as ready, again after every reconnect (like the real
 * one). `where` says whether it runs on the server's machine or on the player's own laptop.
 */
async function bridgeFor(player: TestPlayer, providerId = 'mock', where: 'server' | 'laptop' = 'server'): Promise<FakeBridge> {
  if (where === 'laptop') onLaptop.add(player.id);
  const { token } = await pairBridge(h, player);
  const socket = connectBridge(h, token);
  const tasks: AgentTask[] = [];
  socket.on('task:assign', (t) => tasks.push(t));
  socket.on('bridge:welcome', () => socket.emit('bridge:status', { providerId, available: true, detail: null }));
  socket.on('disconnect', (reason) => {
    if (reason === 'io server disconnect') setTimeout(() => socket.connect(), 50); // like the real bridge client
  });
  await waitFor(() => h.server.ctx.bridges.getReady(player.id));
  return { socket, tasks };
}

async function launch(players: TestPlayer[]): Promise<string> {
  const created = await api<GameSummary>(h, players[0]!, 'POST', '/api/games', { name: 'Operation Link', gameType: 'omega' });
  for (const p of players.slice(1)) await api(h, p, 'POST', `/api/games/${created.body.id}/join`);
  expect((await api(h, players[0]!, 'POST', `/api/games/${created.body.id}/start`)).status).toBe(200);
  return created.body.id;
}

const world = (gameId: string) => h.server.ctx.db.select().from(worldStates).where(eq(worldStates.gameId, gameId)).get()!.state as OmegaState;
const view = async (p: TestPlayer, gameId: string) => (await api<OmegaStateResponse>(h, p, 'GET', `/api/games/${gameId}/state`)).body.view;
const decide = (p: TestPlayer, gameId: string, text: string) =>
  api<OmegaActionResponse>(h, p, 'POST', `/api/games/${gameId}/actions`, { actionId: randomUUID(), type: 'decide', step: decisionStep(world(gameId)), text });

const nth = (b: FakeBridge, n: number) => waitFor(() => b.tasks[n - 1]);
const complete = (b: FakeBridge, task: AgentTask, result: unknown) =>
  b.socket.timeout(3000).emitWithAck('task:result', { taskId: task.taskId, status: 'completed', result });
const fail = (b: FakeBridge, task: AgentTask) => b.socket.timeout(3000).emitWithAck('task:result', { taskId: task.taskId, status: 'failed', error: 'busy' });

function judged(gameId: string, over: Partial<OmegaTurnResult> = {}): OmegaTurnResult {
  const n = world(gameId).challenge!.data.criteria.length;
  return { criteriaMet: [...Array(n).keys()], assessment: 'It covered everything.', reaction: 'Impressive. Irritating, but impressive.', adaptation: 'Hide the next relay.', nextChallenge: null, ...over };
}

/** Never more than one OMEGA request in flight for a game. */
const openOmegaRequests = (gameId: string) => h.server.ctx.tasks.openOmegaTasks(gameId).length;

describe('the OMEGA link', () => {
  it("the host's bridge writes the scenario and judges free-text plans; the host never sees OMEGA's tasks", async () => {
    const players = await setup();
    const [ann, ben] = players;
    const hostSocket = connectPlay(h, ann!);
    const hostTaskUpdates: PlayerTaskView[] = [];
    hostSocket.on('task:update', (t) => hostTaskUpdates.push(t));
    const annBridge = await bridgeFor(ann!);
    const benBridge = await bridgeFor(ben!);
    const gameId = await launch(players);

    const genesis = await nth(annBridge, 1);
    expect(genesis.taskType).toBe('omega-genesis');
    expect(genesis.context).toMatchObject({ teamSize: 4, inspiration: expect.any(Object) });
    expect(benBridge.tasks).toHaveLength(0);
    expect(await view(ben!, gameId)).toMatchObject({ phase: 'genesis', omegaThinking: true, mission: null });

    expect(await complete(annBridge, genesis, SCENARIO)).toEqual({ outcome: 'accepted' });
    await waitFor(async () => (await view(ben!, gameId)).phase === 'investigation');
    const v = await view(ben!, gameId);
    expect(v).toMatchObject({ freeTextAllowed: true, omega: { codename: SCENARIO.codename }, challenge: { options: [] } });

    const plan = 'Stall the choir with a fake rehearsal while the Hacker reroutes the sprinklers.';
    const decided = await decide(ben!, gameId, plan);
    expect(decided.body.view).toMatchObject({ phase: 'deliberation', omegaThinking: true, pending: { displayName: 'Ben', text: plan } });
    const turn = await nth(annBridge, 2);
    expect(turn.taskType).toBe('omega-turn');
    expect(turn.context).toMatchObject({ teamDecision: { text: plan }, you: { codename: SCENARIO.codename, core: SCENARIO.core.name } });
    await complete(annBridge, turn, judged(gameId));
    await waitFor(async () => (await view(ann!, gameId)).rounds.length === 1);
    const after = await view(ann!, gameId);
    expect(after.rounds[0]).toMatchObject({ tier: 'success', decision: plan, decidedBy: 'Ben', protocolAfter: 1 });
    expect(after.transmissions.at(-1)).toMatchObject({ kind: 'reaction', text: 'Impressive. Irritating, but impressive.' });

    // OMEGA's tasks ran on Ann's bridge, yet Ann can't see them anywhere.
    const mine = await api<PlayerTaskView[]>(h, ann!, 'GET', `/api/games/${gameId}/tasks/mine`);
    expect(mine.body).toEqual([]);
    expect(hostTaskUpdates).toEqual([]);
    const share = await api(h, ann!, 'POST', `/api/games/${gameId}/tasks/${genesis.taskId}/share`);
    expect(share.status).toBe(404);
  });

  it("retries once on the host's bridge, then never moves OMEGA to another player's laptop", async () => {
    const players = await setup();
    const [ann, ben] = players;
    const annBridge = await bridgeFor(ann!);
    const benBridge = await bridgeFor(ben!, 'mock', 'laptop');
    const gameId = await launch(players);
    await complete(annBridge, await nth(annBridge, 1), SCENARIO);
    await waitFor(() => world(gameId).phase === 'investigation');

    await decide(ben!, gameId, 'Unplug the greenhouse speakers and record the lullaby.');
    const first = await nth(annBridge, 2);
    expect(openOmegaRequests(gameId)).toBe(1);
    await fail(annBridge, first);
    const retry = await nth(annBridge, 3); // same provider, once
    expect(retry.taskType).toBe('omega-turn');
    expect(retry.context).toEqual(first.context); // the complete stored OMEGA state, again
    expect(world(gameId).link.task).toMatchObject({ providerUserId: ann!.id, attempt: 2 });
    expect(openOmegaRequests(gameId)).toBe(1);
    await fail(annBridge, retry);

    // Ben's ready bridge is never asked: the plan is set aside and the team picks an option.
    await waitFor(() => world(gameId).aiMode === false);
    expect(benBridge.tasks).toEqual([]);
    expect(world(gameId)).toMatchObject({ phase: 'investigation', protocol: 0, rounds: [], link: { task: null } });
    expect(world(gameId).transmissions.at(-1)!.kind).toBe('link-lost');
    expect(openOmegaRequests(gameId)).toBe(0);
  });

  it('an answer that breaks the schema or the rules counts as a failure and changes nothing', async () => {
    const players = await setup();
    const [ann, ben] = players;
    const annBridge = await bridgeFor(ann!);
    const gameId = await launch(players);
    await complete(annBridge, await nth(annBridge, 1), SCENARIO);
    await waitFor(() => world(gameId).phase === 'investigation');
    await decide(ben!, gameId, 'Wake the director with an alarm clock.');

    const turn = await nth(annBridge, 2);
    const bad = await complete(annBridge, turn, { ...judged(gameId), protocol: 0 }); // smuggled field
    expect(bad.outcome).toBe('rejected');
    const retry = await nth(annBridge, 3);
    const n = world(gameId).challenge!.data.criteria.length;
    await complete(annBridge, retry, judged(gameId, { criteriaMet: [n] })); // points at a criterion that doesn't exist
    // Both attempts used: the plan is set aside and the team picks an option.
    await waitFor(() => world(gameId).aiMode === false);
    expect(world(gameId)).toMatchObject({ protocol: 0, rounds: [], phase: 'investigation' });
    expect((await view(ben!, gameId)).challenge!.options).toHaveLength(3);
  });

  it("a silent host bridge times out twice, then the game uses the library; other bridges aren't asked", async () => {
    const players = await setup();
    const [ann, ben] = players;
    const annBridge = await bridgeFor(ann!);
    const benBridge = await bridgeFor(ben!, 'mock', 'laptop');
    const gameId = await launch(players);
    await nth(annBridge, 1);

    h.clock.now += taskLimits('omega-genesis').maxExecutionMs + AGENT_LIMITS.deadlineGraceMs + 1;
    h.server.ctx.tasks.sweep();
    await nth(annBridge, 2);
    h.clock.now += taskLimits('omega-genesis').maxExecutionMs + AGENT_LIMITS.deadlineGraceMs + 1;
    h.server.ctx.tasks.sweep();
    await waitFor(() => world(gameId).phase === 'investigation');
    expect(world(gameId)).toMatchObject({ source: 'library', aiMode: false });
    expect(benBridge.tasks).toEqual([]);
  });

  it("agents on players' own laptops never play OMEGA: with none on the server's machine, the library", async () => {
    const players = await setup();
    const annBridge = await bridgeFor(players[0]!, 'claude', 'laptop'); // even the game's creator
    const benBridge = await bridgeFor(players[1]!, 'mock', 'laptop');
    const gameId = await launch(players);
    await waitFor(() => world(gameId).phase === 'investigation');
    expect(world(gameId)).toMatchObject({ source: 'library', aiMode: false });
    expect(annBridge.tasks).toEqual([]);
    expect(benBridge.tasks).toEqual([]);
  });

  it("the agent on the server's machine plays OMEGA even when someone else created the game", async () => {
    const players = await setup();
    const [ann, ben] = players;
    await bridgeFor(ann!, 'mock', 'laptop');
    const serverBridge = await bridgeFor(ben!, 'claude');
    const gameId = await launch(players); // Ann created it
    expect((await nth(serverBridge, 1)).taskType).toBe('omega-genesis');
    expect(world(gameId).link.task).toMatchObject({ providerUserId: ben!.id });
  });

  it("if the host's bridge drops mid-request, OMEGA waits for it and retries on the host", async () => {
    const players = await setup({ omegaLinkWaitMs: 60_000 });
    const [ann, ben] = players;
    const annBridge = await bridgeFor(ann!);
    const gameId = await launch(players);
    await complete(annBridge, await nth(annBridge, 1), SCENARIO);
    await waitFor(() => world(gameId).phase === 'investigation');
    await decide(ben!, gameId, 'Swap the choir sheet music for silence.');
    await nth(annBridge, 2);

    annBridge.socket.disconnect();
    await waitFor(() => !h.server.ctx.bridges.getReady(ann!.id));
    expect(world(gameId)).toMatchObject({ phase: 'deliberation', aiMode: true }); // waiting for the host, no fallback yet
    annBridge.socket.connect();
    const again = await nth(annBridge, 3); // re-delivered or retried, but on the host
    expect(again.taskType).toBe('omega-turn');
    await complete(annBridge, again, judged(gameId));
    await waitFor(() => world(gameId).rounds.length === 1);
    expect(world(gameId)).toMatchObject({ aiMode: true, protocol: 1 });
  });

  it('with no bridge left, the game starts from the built-in library', async () => {
    const players = await setup();
    const annBridge = await bridgeFor(players[0]!);
    const gameId = await launch(players);
    await fail(annBridge, await nth(annBridge, 1));
    await fail(annBridge, await nth(annBridge, 2));
    await waitFor(() => world(gameId).phase === 'investigation');
    expect(world(gameId)).toMatchObject({ source: 'library', aiMode: false });
    expect(listEvents(h.server.ctx.db, gameId).map((e) => e.type)).toContain('omega.link.lost');
  });

  it('if the only bridge drops mid-game, the next plan is set aside and the team switches to options', async () => {
    const players = await setup();
    const [ann, ben] = players;
    const annBridge = await bridgeFor(ann!);
    const gameId = await launch(players);
    await complete(annBridge, await nth(annBridge, 1), SCENARIO);
    await waitFor(() => world(gameId).phase === 'investigation');
    annBridge.socket.disconnect();
    await waitFor(() => !h.server.ctx.bridges.getReady(ann!.id));

    await decide(ben!, gameId, 'Sing louder than the choir.');
    const v = await view(ben!, gameId);
    expect(v).toMatchObject({ phase: 'investigation', freeTextAllowed: false, protocol: 0 });
    expect(v.transmissions.at(-1)!.kind).toBe('link-lost');
    expect(v.challenge!.options).toHaveLength(3);
  });

  it("the host's Claude plays OMEGA by default; CHAOS_OMEGA_LIVE_AI=false switches live AI off", async () => {
    let players = await setup();
    const live = await bridgeFor(players[0]!, 'claude');
    await launch(players);
    expect((await nth(live, 1)).taskType).toBe('omega-genesis');
    await h.close();

    players = await setup({ omegaLiveAi: false });
    const off = await bridgeFor(players[0]!, 'claude');
    const gameId = await launch(players);
    expect(world(gameId)).toMatchObject({ source: 'library' });
    expect(off.tasks).toEqual([]);
  });

  it('waits for a bridge to (re)connect before falling back', async () => {
    const players = await setup({ omegaLinkWaitMs: 60_000 });
    const gameId = await launch(players);
    expect(world(gameId).phase).toBe('genesis'); // nobody to ask yet, still within the wait
    const late = await bridgeFor(players[0]!);
    expect((await nth(late, 1)).taskType).toBe('omega-genesis');
  });

  it('a host restart while OMEGA is thinking resumes the same request', async () => {
    const players = await setup();
    const annBridge = await bridgeFor(players[0]!);
    const gameId = await launch(players);
    const genesis = await nth(annBridge, 1);

    await h.restart();
    const again = await nth(annBridge, 2); // re-delivered once the bridge is back
    expect(again.taskId).toBe(genesis.taskId);
    await complete(annBridge, again, SCENARIO);
    await waitFor(() => world(gameId).phase === 'investigation');
    expect(world(gameId).source).toBe('ai');
  });

  it("the lobby shows whose agent would play OMEGA: only an agent on the server's machine counts", async () => {
    const [ann, ben] = await setup();
    const created = await api<GameSummary>(h, ann!, 'POST', '/api/games', { name: 'Operation Lobby', gameType: 'omega' });
    await api(h, ben!, 'POST', `/api/games/${created.body.id}/join`);
    const alien = await api<GameSummary>(h, ann!, 'POST', '/api/games', { name: 'Old Faithful' });
    const sock = connectPlay(h, ann!);
    const snapshot = async (gameId: string) => {
      const res = (await sock.timeout(3000).emitWithAck('lobby:watch', { gameId })) as Ack<LobbySnapshot>;
      if (!res.ok) throw new Error(res.error.message);
      return res.data;
    };
    expect((await snapshot(created.body.id)).omegaLink).toBeNull();
    await bridgeFor(ben!, 'claude', 'laptop');
    expect((await snapshot(created.body.id)).omegaLink).toBeNull();
    await bridgeFor(ann!);
    expect((await snapshot(created.body.id)).omegaLink).toEqual({ userId: ann!.id, displayName: 'Ann', simulated: true });
    await bridgeFor(ann!, 'claude'); // reconnect with a live provider
    await waitFor(async () => (await snapshot(created.body.id)).omegaLink?.simulated === false);
    expect((await snapshot(alien.body.id)).omegaLink).toBeUndefined();
  });
});
