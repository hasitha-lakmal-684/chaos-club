import type { Ack, AgentTask, AgentUsage, GameAiUsage, GameSummary, LobbySnapshot, PlayerTaskView } from '@chaos-club/shared-contracts';
import { afterEach, describe, expect, it } from 'vitest';
import { loadOmegaLibrary } from '../src/games/omega/library.js';
import { buildPilotReport } from '../src/pilot/report.js';
import { api, connectBridge, connectPlay, login, pairBridge, startHarness, waitFor, type Harness, type TestPlayer } from './helpers.js';

/**
 * AI usage: what each bridge's runtime reports per task is stored once, totalled per game
 * (OMEGA's seat and each player's own agent) and shown to everyone in the game.
 */

const SCENARIO = loadOmegaLibrary()[0]!.scenario;
const onServerMachine = new Set<string>();
let h: Harness;
afterEach(async () => {
  onServerMachine.clear();
  await h.close();
});

const usage = (over: Partial<AgentUsage> = {}): AgentUsage => ({
  model: 'claude-opus-5-5',
  inputTokens: 1000,
  outputTokens: 500,
  cacheReadTokens: 2000,
  cacheWriteTokens: 300,
  costUsd: 0.05,
  costBasis: 'list',
  ...over,
});

async function bridgeFor(player: TestPlayer, where: 'server' | 'laptop') {
  if (where === 'server') onServerMachine.add(player.id);
  const { token } = await pairBridge(h, player);
  const socket = connectBridge(h, token);
  const tasks: AgentTask[] = [];
  socket.on('task:assign', (t) => tasks.push(t));
  socket.on('bridge:welcome', () => socket.emit('bridge:status', { providerId: 'claude', available: true, detail: null }));
  await waitFor(() => h.server.ctx.bridges.getReady(player.id));
  return { socket, tasks };
}

describe('AI usage', () => {
  it("records each task's usage once, splits OMEGA from players' own agents, and shows everyone", async () => {
    h = await startHarness({ omegaLinkWaitMs: 0 }, { seed: () => 7, isServerMachine: (_a, userId) => onServerMachine.has(userId) });
    const [ann, ben, cy, dee] = await Promise.all(['Ann', 'Ben', 'Cy', 'Dee'].map((n) => login(h, n)));
    const created = await api<GameSummary>(h, ann!, 'POST', '/api/games', { name: 'Operation Meter', gameType: 'omega' });
    const gameId = created.body.id;
    for (const p of [ben!, cy!, dee!]) await api(h, p, 'POST', `/api/games/${gameId}/join`);
    const annBridge = await bridgeFor(ann!, 'server');
    const benBridge = await bridgeFor(ben!, 'laptop');

    // Cy watches the game and receives usage pushes.
    const cySocket = connectPlay(h, cy!);
    const pushed: GameAiUsage[] = [];
    cySocket.on('ai:usage', (u) => pushed.push(u));
    const watched = (await cySocket.timeout(3000).emitWithAck('lobby:watch', { gameId })) as Ack<LobbySnapshot>;
    expect(watched.ok).toBe(true);

    expect((await api(h, ann!, 'POST', `/api/games/${gameId}/start`)).status).toBe(200);
    const genesis = await waitFor(() => annBridge.tasks[0]);
    const genesisUsage = usage({ outputTokens: 9000, costUsd: 0.9 });
    expect(await annBridge.socket.timeout(3000).emitWithAck('task:result', { taskId: genesis.taskId, status: 'completed', result: SCENARIO, usage: genesisUsage })).toEqual({ outcome: 'accepted' });
    await waitFor(() => pushed.length === 1);

    // Ben asks his own agent twice: one answer, one failure. Failed work still used tokens.
    const ask = () => api<PlayerTaskView>(h, ben!, 'POST', `/api/games/${gameId}/agent/briefing`, {});
    await ask();
    const b1 = await waitFor(() => benBridge.tasks[0]);
    const report = { summary: 'Ask the others first.', findings: ['Nothing yet.'], confidence: 'low' };
    await benBridge.socket.timeout(3000).emitWithAck('task:result', { taskId: b1.taskId, status: 'completed', result: report, usage: usage() });
    // The bridge re-sends the same result (e.g. after a reconnect): counted once.
    expect(await benBridge.socket.timeout(3000).emitWithAck('task:result', { taskId: b1.taskId, status: 'completed', result: report, usage: usage() })).toEqual({ outcome: 'duplicate' });
    await ask();
    const b2 = await waitFor(() => benBridge.tasks[1]);
    await benBridge.socket.timeout(3000).emitWithAck('task:result', { taskId: b2.taskId, status: 'failed', error: 'busy', usage: usage({ costUsd: 0.02, costBasis: 'unknown' }) });

    // Inflated or malformed figures are refused with the whole envelope.
    const bad = await benBridge.socket.timeout(3000).emitWithAck('task:result', { taskId: b2.taskId, status: 'failed', error: 'x', usage: usage({ inputTokens: -5 }) });
    expect(bad.outcome).toBe('rejected');

    const seen = (await api<GameAiUsage>(h, dee!, 'GET', `/api/games/${gameId}/ai-usage`)).body;
    expect(seen.omega).toEqual([expect.objectContaining({ userId: ann!.id, displayName: 'Ann', tasks: 1, outputTokens: 9000, costUsd: 0.9 })]);
    expect(seen.players).toEqual([expect.objectContaining({ userId: ben!.id, displayName: 'Ben', tasks: 2, inputTokens: 2000, costUncertain: true })]);
    expect(seen.players[0]!.costUsd).toBeCloseTo(0.07);
    expect(seen.total).toMatchObject({ tasks: 3, inputTokens: 3000, outputTokens: 10_000, cacheReadTokens: 6000, cacheWriteTokens: 900, totalTokens: 19_900 });
    expect(seen.total.costUsd).toBeCloseTo(0.97);
    expect(seen.models).toEqual(['claude-opus-5-5']);
    // Everyone sees the same figures, and pushes match.
    expect((await api<GameAiUsage>(h, ann!, 'GET', `/api/games/${gameId}/ai-usage`)).body).toEqual(seen);
    await waitFor(() => pushed.length === 3);
    expect(pushed.at(-1)).toEqual(seen);

    // The pilot report adds it up per task type and per game.
    const pilot = buildPilotReport(h.server.ctx.db);
    expect(pilot).toContain('## AI usage (tokens and estimated cost)');
    expect(pilot).toContain('| omega-genesis | 1 | 1000 / 9000 / 2300 | $0.90 |');
    expect(pilot).toContain('| role-briefing | 2 | 2000 / 1000 / 4600 | $0.07 |');
    expect(pilot).toContain('| Operation Meter | 19900 | $0.97 |');

    // Not in the game: no figures.
    const zed = await login(h, 'Zed');
    expect((await api(h, zed, 'GET', `/api/games/${gameId}/ai-usage`)).status).toBe(403);
  });

  it('a task without a usage report (simulated agent) counts nothing', async () => {
    h = await startHarness({ omegaLinkWaitMs: 0 }, { seed: () => 7, isServerMachine: (_a, userId) => onServerMachine.has(userId) });
    const [ann, ben, ...rest] = await Promise.all(['Ann', 'Ben', 'Cy', 'Dee'].map((n) => login(h, n)));
    const created = await api<GameSummary>(h, ann!, 'POST', '/api/games', { name: 'Operation Quiet', gameType: 'omega' });
    for (const p of [ben!, ...rest]) await api(h, p, 'POST', `/api/games/${created.body.id}/join`);
    const annBridge = await bridgeFor(ann!, 'server');
    expect((await api(h, ann!, 'POST', `/api/games/${created.body.id}/start`)).status).toBe(200);
    const genesis = await waitFor(() => annBridge.tasks[0]);
    await annBridge.socket.timeout(3000).emitWithAck('task:result', { taskId: genesis.taskId, status: 'completed', result: SCENARIO });
    const seen = (await api<GameAiUsage>(h, ben!, 'GET', `/api/games/${created.body.id}/ai-usage`)).body;
    expect(seen).toMatchObject({ total: { tasks: 0, totalTokens: 0, costUsd: 0 }, omega: [], players: [], models: [] });
  });
});
