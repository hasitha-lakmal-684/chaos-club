import type { AgentTask, PlayerTaskView, ResultAck, SharedFinding } from '@chaos-club/shared-contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { listEvents } from '../src/persistence/events.js';
import { bridges } from '../src/persistence/schema.js';
import {
  api,
  connectBridge,
  connectPlay,
  createCrew,
  login,
  once,
  pairBridge,
  startHarness,
  waitFor,
  type BridgeSocket,
  type Harness,
  type TestPlayer,
} from './helpers.js';

const GOOD = { summary: 'Warm ice hides a buried power cell.', findings: ['Power cell, half charged'], confidence: 'medium' as const };

let h: Harness;
beforeEach(async () => {
  h = await startHarness();
});
afterEach(async () => {
  await h.close();
});

async function readyBridge(player: TestPlayer): Promise<{ socket: BridgeSocket; tasks: AgentTask[]; bridgeId: string; token: string }> {
  const { token, bridgeId } = await pairBridge(h, player);
  const socket = connectBridge(h, token);
  const tasks: AgentTask[] = [];
  socket.on('task:assign', (t) => tasks.push(t));
  await once(socket, 'bridge:welcome');
  socket.emit('bridge:status', { providerId: 'test', available: true, detail: null });
  return { socket, tasks, bridgeId, token };
}

function submit(socket: BridgeSocket, result: unknown): Promise<ResultAck> {
  return socket.timeout(3000).emitWithAck('task:result', result as never);
}

async function launchedCrew(names = ['Ann', 'Ben', 'Cy', 'Dee']) {
  const players = await Promise.all(names.map((n) => login(h, n)));
  const game = await createCrew(h, players);
  await api(h, players[0]!, 'POST', `/api/games/${game.id}/start`);
  return { players, game };
}

describe('bridge pairing', () => {
  it('pairs once per code; reused codes are rejected', async () => {
    const a = await login(h, 'Ann');
    const code = await api<{ code: string; expiresAt: string }>(h, a, 'POST', '/api/bridges/pairing-codes');
    expect(code.body.code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    const first = await api(h, null, 'POST', '/api/bridges/pair', { code: code.body.code, bridgeName: 'laptop' });
    expect(first.status).toBe(201);
    const second = await api(h, null, 'POST', '/api/bridges/pair', { code: code.body.code, bridgeName: 'other' });
    expect(second.status).toBe(401);
  });

  it('expires codes after two minutes', async () => {
    const a = await login(h, 'Ann');
    const code = await api<{ code: string }>(h, a, 'POST', '/api/bridges/pairing-codes');
    h.clock.now += 121_000;
    const res = await api(h, null, 'POST', '/api/bridges/pair', { code: code.body.code, bridgeName: 'laptop' });
    expect(res.status).toBe(401);
  });

  it('accepts codes typed in lower case without the dash', async () => {
    const a = await login(h, 'Ann');
    const code = await api<{ code: string }>(h, a, 'POST', '/api/bridges/pairing-codes');
    const res = await api(h, null, 'POST', '/api/bridges/pair', { code: code.body.code.replace('-', '').toLowerCase(), bridgeName: 'laptop' });
    expect(res.status).toBe(201);
  });

  it('rate-limits pairing attempts', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++) {
      statuses.push((await api(h, null, 'POST', '/api/bridges/pair', { code: 'AAAA-BBBB', bridgeName: 'x' })).status);
    }
    expect(statuses.slice(0, 10).every((s) => s === 401)).toBe(true);
    expect(statuses.slice(10)).toEqual([429, 429]);
  });

  it('stores only a hash of the bridge token', async () => {
    const a = await login(h, 'Ann');
    const { token } = await pairBridge(h, a);
    const rows = h.server.ctx.db.select().from(bridges).all();
    expect(rows[0]!.tokenHash).not.toContain(token);
  });

  it('rejects unknown tokens and disconnects revoked bridges', async () => {
    const bogus = connectBridge(h, 'x'.repeat(43));
    expect((await once<Error>(bogus, 'connect_error')).message).toBe('unauthenticated');
    bogus.disconnect();

    const a = await login(h, 'Ann');
    const { socket, bridgeId, token } = await readyBridge(a);
    const list = await api<{ id: string; online: boolean }[]>(h, a, 'GET', '/api/bridges');
    expect(list.body).toEqual([expect.objectContaining({ id: bridgeId, online: true })]);

    const closing = once<{ reason: string }>(socket, 'bridge:closing');
    expect((await api(h, a, 'DELETE', `/api/bridges/${bridgeId}`)).status).toBe(200);
    expect((await closing).reason).toBe('revoked');
    socket.disconnect();
    const again = connectBridge(h, token);
    expect((await once<Error>(again, 'connect_error')).message).toBe('unauthenticated');
  });

  it("cannot revoke someone else's bridge", async () => {
    const [a, b] = await Promise.all(['Ann', 'Ben'].map((n) => login(h, n)));
    const { bridgeId } = await pairBridge(h, a!);
    expect((await api(h, b!, 'DELETE', `/api/bridges/${bridgeId}`)).status).toBe(404);
  });

  it('shows agent status in the lobby snapshot', async () => {
    const [a, b] = await Promise.all(['Ann', 'Ben'].map((n) => login(h, n)));
    const game = await createCrew(h, [a!, b!]);
    const play = connectPlay(h, b!);
    await new Promise((r) => play.emit('lobby:watch', { gameId: game.id }, r));
    const snapshots: { players: { displayName: string; agent: { available: boolean; providerId: string | null } }[] }[] = [];
    play.on('lobby:state', (s) => snapshots.push(s));
    await readyBridge(a!);
    const ann = await waitFor(() =>
      snapshots.map((s) => s.players.find((p) => p.displayName === 'Ann')).find((p) => p?.agent.available),
    );
    expect(ann.agent).toMatchObject({ available: true, providerId: 'test' });
  });
});

describe('agent tasks', () => {
  it('requires the host and a launched game to dispatch', async () => {
    const players = await Promise.all(['Ann', 'Ben', 'Cy', 'Dee'].map((n) => login(h, n)));
    const game = await createCrew(h, players);
    expect((await api(h, players[0]!, 'POST', `/api/games/${game.id}/survey`)).status).toBe(409);
    await api(h, players[0]!, 'POST', `/api/games/${game.id}/start`);
    expect((await api(h, players[1]!, 'POST', `/api/games/${game.id}/survey`)).status).toBe(403);
    expect((await api(h, players[0]!, 'POST', `/api/games/${game.id}/survey`)).status).toBe(201);
    // Only one survey at a time.
    expect((await api(h, players[0]!, 'POST', `/api/games/${game.id}/survey`)).status).toBe(409);
  });

  it('gives each of four bridges a different task and collects every result exactly once', async () => {
    const { players, game } = await launchedCrew();
    const bridges = await Promise.all(players.map((p) => readyBridge(p)));
    await api(h, players[0]!, 'POST', `/api/games/${game.id}/survey`);
    await waitFor(() => bridges.every((b) => b.tasks.length === 1));

    const targets = bridges.map((b) => b.tasks[0]!.context['targetId']);
    expect(new Set(targets).size).toBe(4);
    bridges.forEach((b, i) => expect(b.tasks[0]!.playerId).toBe(players[i]!.id));

    for (const b of bridges) {
      expect(await submit(b.socket, { taskId: b.tasks[0]!.taskId, status: 'completed', result: GOOD })).toEqual({ outcome: 'accepted' });
    }
    // Duplicate submission changes nothing.
    expect(await submit(bridges[0]!.socket, { taskId: bridges[0]!.tasks[0]!.taskId, status: 'completed', result: GOOD })).toEqual({
      outcome: 'duplicate',
    });
    const completed = listEvents(h.server.ctx.db, game.id).filter((e) => e.type === 'task.completed');
    expect(completed).toHaveLength(4);

    for (const p of players) {
      const mine = await api<PlayerTaskView[]>(h, p, 'GET', `/api/games/${game.id}/tasks/mine`);
      expect(mine.body).toHaveLength(1);
      expect(mine.body[0]).toMatchObject({ status: 'completed', source: 'agent', result: GOOD, sharedAt: null });
    }
  });

  it('keeps results private until shared, then shows them to the whole crew', async () => {
    const { players, game } = await launchedCrew();
    const [ann, ben] = players;
    const plays = players.map((p) => connectPlay(h, p));
    await Promise.all(plays.map((s) => new Promise((r) => s.emit('lobby:watch', { gameId: game.id }, r))));
    const updates: PlayerTaskView[][] = plays.map(() => []);
    plays.forEach((s, i) => s.on('task:update', (v) => updates[i]!.push(v)));

    const annBridge = await readyBridge(ann!);
    await api(h, ann!, 'POST', `/api/games/${game.id}/survey`);
    await waitFor(() => annBridge.tasks.length === 1);
    const taskId = annBridge.tasks[0]!.taskId;
    await submit(annBridge.socket, { taskId, status: 'completed', result: GOOD });
    await waitFor(() => updates[0]!.some((u) => u.taskId === taskId && u.status === 'completed'));

    // Nobody else ever received Ann's task.
    for (let i = 1; i < 4; i++) expect(updates[i]!.some((u) => u.taskId === taskId)).toBe(false);
    // Others can't read, answer, or share it.
    expect((await api(h, ben!, 'POST', `/api/games/${game.id}/tasks/${taskId}/share`)).status).toBe(404);
    expect((await api(h, ben!, 'POST', `/api/games/${game.id}/tasks/${taskId}/manual`, GOOD)).status).toBe(404);
    expect((await api<SharedFinding[]>(h, ben!, 'GET', `/api/games/${game.id}/findings`)).body).toEqual([]);

    const shared = plays.map((s) => once<SharedFinding>(s, 'finding:shared'));
    const res = await api<SharedFinding>(h, ann!, 'POST', `/api/games/${game.id}/tasks/${taskId}/share`);
    expect(res.status).toBe(200);
    for (const f of await Promise.all(shared)) expect(f).toMatchObject({ taskId, displayName: 'Ann', result: GOOD });
    // Sharing twice is idempotent.
    await api(h, ann!, 'POST', `/api/games/${game.id}/tasks/${taskId}/share`);
    expect(listEvents(h.server.ctx.db, game.id).filter((e) => e.type === 'finding.shared')).toHaveLength(1);
    expect((await api<SharedFinding[]>(h, ben!, 'GET', `/api/games/${game.id}/findings`)).body).toHaveLength(1);
  });

  it("rejects a bridge submitting results for another player's task", async () => {
    const { players, game } = await launchedCrew();
    const [ann, ben] = await Promise.all([readyBridge(players[0]!), readyBridge(players[1]!)]);
    await api(h, players[0]!, 'POST', `/api/games/${game.id}/survey`);
    await waitFor(() => ann.tasks.length === 1);
    const ack = await submit(ben.socket, { taskId: ann.tasks[0]!.taskId, status: 'completed', result: GOOD });
    expect(ack).toEqual({ outcome: 'rejected', reason: 'unknown task' });
  });

  it('rejects invalid and oversized results without changing state beyond "failed", then allows manual fallback', async () => {
    const { players, game } = await launchedCrew();
    const ann = await readyBridge(players[0]!);
    await api(h, players[0]!, 'POST', `/api/games/${game.id}/survey`);
    await waitFor(() => ann.tasks.length === 1);
    const taskId = ann.tasks[0]!.taskId;

    expect((await submit(ann.socket, { taskId, status: 'completed', result: { ...GOOD, hack: 1 } })).outcome).toBe('rejected');
    expect((await submit(ann.socket, { taskId, status: 'completed', result: { ...GOOD, summary: 'x'.repeat(9000) } })).outcome).toBe('rejected');
    expect((await submit(ann.socket, { taskId, status: 'bogus' })).outcome).toBe('rejected');
    let mine = await api<PlayerTaskView[]>(h, players[0]!, 'GET', `/api/games/${game.id}/tasks/mine`);
    expect(mine.body[0]).toMatchObject({ status: 'failed', result: null });

    // Manual fallback is validated with the same schema.
    expect((await api(h, players[0]!, 'POST', `/api/games/${game.id}/tasks/${taskId}/manual`, { summary: '' })).status).toBe(400);
    const manual = await api<PlayerTaskView>(h, players[0]!, 'POST', `/api/games/${game.id}/tasks/${taskId}/manual`, GOOD);
    expect(manual.body).toMatchObject({ status: 'completed', source: 'manual' });
    // A late agent result after the manual answer is a duplicate.
    expect((await submit(ann.socket, { taskId, status: 'completed', result: GOOD })).outcome).toBe('duplicate');
    mine = await api<PlayerTaskView[]>(h, players[0]!, 'GET', `/api/games/${game.id}/tasks/mine`);
    expect(mine.body[0]!.source).toBe('manual');
  });

  it('records provider failures reported by the bridge', async () => {
    const { players, game } = await launchedCrew();
    const ann = await readyBridge(players[0]!);
    await api(h, players[0]!, 'POST', `/api/games/${game.id}/survey`);
    await waitFor(() => ann.tasks.length === 1);
    await submit(ann.socket, { taskId: ann.tasks[0]!.taskId, status: 'failed', error: 'Provider error: overloaded' });
    const mine = await api<PlayerTaskView[]>(h, players[0]!, 'GET', `/api/games/${game.id}/tasks/mine`);
    expect(mine.body[0]).toMatchObject({ status: 'failed', error: 'Agent failed: Provider error: overloaded' });
  });

  it('times out tasks whose bridge never answers and cancels them on the bridge', async () => {
    const { players, game } = await launchedCrew();
    const ann = await readyBridge(players[0]!);
    const cancelled = once<{ taskId: string }>(ann.socket, 'task:cancel');
    await api(h, players[0]!, 'POST', `/api/games/${game.id}/survey`);
    await waitFor(() => ann.tasks.length === 1);
    h.clock.now += 44_000;
    expect(h.server.ctx.tasks.sweep()).toBe(0);
    h.clock.now += 7_000;
    expect(h.server.ctx.tasks.sweep()).toBe(1);
    expect((await cancelled).taskId).toBe(ann.tasks[0]!.taskId);
    const mine = await api<PlayerTaskView[]>(h, players[0]!, 'GET', `/api/games/${game.id}/tasks/mine`);
    expect(mine.body[0]!.status).toBe('timed_out');
  });

  it('holds tasks for players without a bridge and delivers them when the bridge connects', async () => {
    const { players, game } = await launchedCrew();
    await api(h, players[0]!, 'POST', `/api/games/${game.id}/survey`);
    const before = await api<PlayerTaskView[]>(h, players[2]!, 'GET', `/api/games/${game.id}/tasks/mine`);
    expect(before.body[0]!.status).toBe('pending');
    const cy = await readyBridge(players[2]!);
    await waitFor(() => cy.tasks.length === 1);
    expect(cy.tasks[0]!.taskId).toBe(before.body[0]!.taskId);
  });

  it('does not deliver tasks to a bridge whose provider is unavailable', async () => {
    const { players, game } = await launchedCrew();
    const { token } = await pairBridge(h, players[0]!);
    const socket = connectBridge(h, token);
    const tasks: AgentTask[] = [];
    socket.on('task:assign', (t) => tasks.push(t));
    await once(socket, 'bridge:welcome');
    socket.emit('bridge:status', { providerId: 'test', available: false, detail: 'not configured' });
    await api(h, players[0]!, 'POST', `/api/games/${game.id}/survey`);
    await new Promise((r) => setTimeout(r, 200));
    expect(tasks).toHaveLength(0);
  });

  it('re-delivers open tasks after a host restart and accepts the result', async () => {
    const { players, game } = await launchedCrew();
    let ann = await readyBridge(players[0]!);
    await api(h, players[0]!, 'POST', `/api/games/${game.id}/survey`);
    await waitFor(() => ann.tasks.length === 1);
    const taskId = ann.tasks[0]!.taskId;
    ann.socket.disconnect();

    await h.restart();

    // The lobby and tasks survived.
    const summary = await api<{ status: string; playerCount: number }>(h, players[1]!, 'GET', `/api/games/${game.id}`);
    expect(summary.body).toMatchObject({ status: 'active', playerCount: 4 });
    const socket = connectBridge(h, ann.token);
    const tasks: AgentTask[] = [];
    socket.on('task:assign', (t) => tasks.push(t));
    await once(socket, 'bridge:welcome');
    socket.emit('bridge:status', { providerId: 'test', available: true, detail: null });
    await waitFor(() => tasks.length === 1);
    expect(tasks[0]!.taskId).toBe(taskId);
    ann = { ...ann, socket, tasks };
    expect((await submit(socket, { taskId, status: 'completed', result: GOOD })).outcome).toBe('accepted');
  });
});
