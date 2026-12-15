import { randomUUID } from 'node:crypto';
import type { AgentTask, GameSummary, PlayerTaskView, SharedFinding } from '@chaos-club/shared-contracts';
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import { OMEGA_BRIEFINGS_PER_ROUND } from '../src/games/omega/module.js';
import { decisionStep, OPTION_IDS, type OmegaState } from '../src/games/omega/engine.js';
import { worldStates } from '../src/persistence/schema.js';
import { api, connectBridge, login, pairBridge, startHarness, waitFor, type Harness, type TestPlayer } from './helpers.js';

/**
 * "Ask my agent" in OMEGA: a player's own agent helps with their own intel. It is the player's
 * own help, not OMEGA: it runs on their bridge, sees no secrets and no other role's private intel.
 */

let h: Harness;
afterEach(async () => {
  await h.close();
});

async function bridgeFor(player: TestPlayer, providerId = 'mock') {
  const { token } = await pairBridge(h, player);
  const socket = connectBridge(h, token);
  const tasks: AgentTask[] = [];
  socket.on('task:assign', (t) => tasks.push(t));
  socket.on('bridge:welcome', () => socket.emit('bridge:status', { providerId, available: true, detail: null }));
  await waitFor(() => h.server.ctx.bridges.getReady(player.id));
  return { socket, tasks };
}

/** Every bridge here is on a player's own laptop, so OMEGA uses the library and the test controls everything. */
async function mission() {
  h = await startHarness({ omegaLinkWaitMs: 0 }, { seed: () => 4321, isServerMachine: () => false });
  const players = await Promise.all(['Ann', 'Ben', 'Cy', 'Dee'].map((n) => login(h, n)));
  const created = await api<GameSummary>(h, players[0]!, 'POST', '/api/games', { name: 'Operation Helper', gameType: 'omega' });
  for (const p of players.slice(1)) await api(h, p, 'POST', `/api/games/${created.body.id}/join`);
  return { players, gameId: created.body.id };
}
const start = async (p: TestPlayer, gameId: string) => expect((await api(h, p, 'POST', `/api/games/${gameId}/start`)).status).toBe(200);
const world = (gameId: string) => h.server.ctx.db.select().from(worldStates).where(eq(worldStates.gameId, gameId)).get()!.state as OmegaState;
const ask = (p: TestPlayer, gameId: string, body: Record<string, unknown> = {}) =>
  api<PlayerTaskView>(h, p, 'POST', `/api/games/${gameId}/agent/briefing`, body);

describe('Ask my agent (OMEGA)', () => {
  it("runs on the asker's own agent, with their intel and none of OMEGA's secrets", async () => {
    const { players, gameId } = await mission();
    const [ann, ben, cy] = players;
    // Ben's agent is a real Claude on his own laptop: it helps him, it never plays OMEGA.
    const benBridge = await bridgeFor(ben!, 'claude');
    const cyBridge = await bridgeFor(cy!);
    await start(ann!, gameId);
    await api(h, cy!, 'POST', `/api/games/${gameId}/actions`, { actionId: randomUUID(), type: 'share-intel' });

    const res = await ask(ben!, gameId, { question: 'What does my intel rule out?' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ taskType: 'role-briefing', status: 'assigned' });
    const task = await waitFor(() => benBridge.tasks[0]);
    expect(cyBridge.tasks).toEqual([]);

    const s = world(gameId);
    const role = (u: TestPlayer) => s.players.find((p) => p.userId === u.id)!.roleId;
    const c = s.challenge!.data;
    expect(task.context).toMatchObject({
      round: 1,
      challengeTitle: c.title,
      myIntel: [c.intel[role(ben!)]],
      question: 'What does my intel rule out?',
      teamBoard: [{ intel: c.intel[role(cy!)] }],
    });
    const everything = JSON.stringify(task);
    const sc = s.scenario!;
    for (const secret of [sc.core.name, sc.objective, sc.strategy, c.solution, ...c.criteria, ...c.options.map((o) => o.text)]) {
      expect(everything).not.toContain(secret);
    }
    for (const other of [ann!, players[3]!]) expect(everything).not.toContain(c.intel[role(other)]);
  });

  it('is private until shared, then lands on the team board; limited per round', async () => {
    const { players, gameId } = await mission();
    const [ann, ben] = players;
    const benBridge = await bridgeFor(ben!);
    await start(ann!, gameId);

    const first = await ask(ben!, gameId);
    const task = await waitFor(() => benBridge.tasks[0]);
    expect((await ask(ben!, gameId)).status).toBe(409); // one at a time
    const report = { summary: 'Your intel points at the north dish.', findings: ['Ask the Hacker about the timestamps.'], confidence: 'medium' };
    await benBridge.socket.timeout(3000).emitWithAck('task:result', { taskId: task.taskId, status: 'completed', result: report });

    const annFindings = async () => (await api<SharedFinding[]>(h, ann!, 'GET', `/api/games/${gameId}/findings`)).body;
    expect(await annFindings()).toEqual([]);
    expect((await api<PlayerTaskView[]>(h, ann!, 'GET', `/api/games/${gameId}/tasks/mine`)).body).toEqual([]);
    expect((await api(h, ben!, 'POST', `/api/games/${gameId}/tasks/${first.body.taskId}/share`)).status).toBe(200);
    expect(await annFindings()).toMatchObject([{ displayName: 'Ben', title: `Briefing: Round 1 · ${world(gameId).challenge!.data.title}`, result: report }]);

    for (let i = 1; i < OMEGA_BRIEFINGS_PER_ROUND; i++) {
      const again = await ask(ben!, gameId);
      expect(again.status).toBe(201);
      await benBridge.socket.timeout(3000).emitWithAck('task:result', { taskId: again.body.taskId, status: 'failed', error: 'busy' });
    }
    expect((await ask(ben!, gameId)).status).toBe(429);

    // A new round resets the allowance.
    await api(h, ann!, 'POST', `/api/games/${gameId}/actions`, { actionId: randomUUID(), type: 'choose', step: decisionStep(world(gameId)), optionId: OPTION_IDS[0] });
    expect((await ask(ben!, gameId)).status).toBe(201);
  });

  it('needs a connected agent, a live challenge and a team member', async () => {
    const { players, gameId } = await mission();
    const [ann, ben] = players;
    expect((await ask(ben!, gameId)).status).toBe(404); // not started
    await start(ann!, gameId);
    expect((await ask(ben!, gameId)).status).toBe(409); // no agent
    const zed = await login(h, 'Zed');
    await bridgeFor(zed);
    expect((await ask(zed, gameId)).status).toBe(403);
    expect((await ask(ben!, gameId, { question: 'x'.repeat(301) })).status).toBe(400);
  });
});
