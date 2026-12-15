import { randomUUID } from 'node:crypto';
import { SHIPIT_RULES as R, type GameSummary, type ShipItActionResponse, type ShipItMeUpdate, type ShipItStateResponse } from '@chaos-club/shared-contracts';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { rolesOf, withDefaults, type ShipItState } from '../src/games/ship-it/engine.js';
import { listEvents } from '../src/persistence/events.js';
import { buildPilotReport } from '../src/pilot/report.js';
import { worldStates } from '../src/persistence/schema.js';
import { api, connectPlay, login, startHarness, waitFor, type Harness, type PlaySocket, type TestPlayer } from './helpers.js';

/** Ship It over HTTP and sockets, with the clock driven by the test. */

let h: Harness;
beforeEach(async () => {
  h = await startHarness({}, { manualShipItClock: true, seed: () => 5 });
});
afterEach(async () => {
  await h.close();
});

const watch = (s: PlaySocket, gameId: string) => s.timeout(3000).emitWithAck('lobby:watch', { gameId });

async function start() {
  const players = await Promise.all(['Ann', 'Ben', 'Cy', 'Dee'].map((x) => login(h, x)));
  const created = await api<GameSummary>(h, players[0]!, 'POST', '/api/games', { name: 'Garage Days', gameType: 'ship-it' });
  expect(created.status).toBe(201);
  const gameId = created.body.id;
  for (const p of players.slice(1)) expect((await api(h, p, 'POST', `/api/games/${gameId}/join`)).status).toBe(200);
  const sockets = players.map((p) => connectPlay(h, p));
  await Promise.all(sockets.map((s) => watch(s, gameId)));
  expect((await api(h, players[0]!, 'POST', `/api/games/${gameId}/start`)).status).toBe(200);
  return { players, sockets, gameId };
}

const state = async (p: TestPlayer, gameId: string) => (await api<ShipItStateResponse>(h, p, 'GET', `/api/games/${gameId}/state`)).body;
const act = (p: TestPlayer, gameId: string, body: Record<string, unknown>, actionId = randomUUID()) =>
  api<ShipItActionResponse>(h, p, 'POST', `/api/games/${gameId}/actions`, { actionId, ...body });
const world = (gameId: string) => withDefaults(h.server.ctx.db.select().from(worldStates).where(eq(worldStates.gameId, gameId)).get()!.state as ShipItState);
const advance = (ms: number) => {
  h.clock.now += ms;
  h.server.ctx.shipIt.tick();
};

describe('Ship It over the network', () => {
  it('four founders play to the end; each sees only their own roles’ secrets', async () => {
    const { players, sockets, gameId } = await start();
    const first = await state(players[0]!, gameId);
    expect(first.view).toMatchObject({ kind: 'ship-it', phase: 'news', sprint: 1, source: 'library', target: R.usersTarget });
    expect(first.view.startup!.investors).toHaveLength(2);
    expect(new Set(first.view.players.flatMap((p) => p.roles)).size).toBe(6);

    const pushes = new Map<number, ShipItMeUpdate[]>();
    sockets.forEach((s, i) => {
      pushes.set(i, []);
      s.on('shipit:me', (u) => pushes.get(i)!.push(u));
    });

    for (let sprint = 1; sprint <= R.sprints; sprint++) {
      if (world(gameId).phase === 'done') break;
      for (const p of players) expect((await act(p, gameId, { type: 'ready', sprint })).status).toBe(200);
      const s = await state(players[1]!, gameId);
      expect(s.view.phase).toBe('plan');
      // Ben plans the cheapest card; a duplicate is applied once.
      const cheapest = [...s.view.board].sort((a, b) => a.cost - b.cost)[0]!;
      const id = randomUUID();
      expect((await act(players[1]!, gameId, { type: 'plan', sprint, card: cheapest.id, mode: 'proper' }, id)).body.outcome).toBe('applied');
      expect((await act(players[1]!, gameId, { type: 'plan', sprint, card: cheapest.id, mode: 'proper' }, id)).body.outcome).toBe('duplicate');
      expect((await act(players[2]!, gameId, { type: 'plan', sprint, card: 'c99', mode: 'proper' })).status).toBe(400);
      // Ann and Cy press Ship it.
      await act(players[0]!, gameId, { type: 'ship', sprint, on: true });
      const shipped = await act(players[2]!, gameId, { type: 'ship', sprint, on: true });
      expect(shipped.body.view.last).toMatchObject({ sprint, shippedBy: 'team', shipped: [{ title: cheapest.title, mode: 'proper' }] });
      if (shipped.body.view.phase === 'done') break;
      advance(R.resultMs);
    }

    const end = world(gameId);
    expect(end.phase).toBe('done');
    expect((await api<GameSummary>(h, players[0]!, 'GET', `/api/games/${gameId}`)).body.status).toBe('finished');
    const events = listEvents(h.server.ctx.db, gameId).map((e) => e.type);
    expect(events.at(-1)).toBe('game.finished');
    expect(events).toContain('shipit.finished');

    // The pilot report: the games table and the Ship It section (one card a sprint, all shipped by the team).
    const report = buildPilotReport(h.server.ctx.db);
    expect(report).toMatch(/\| Garage Days \| ship-it \| 4 \| (victory|defeat) \| \d+ \| \d+ \/ \d+ \/ \d+ \|/);
    expect(report).toContain('## Ship It');
    expect(report).toMatch(/\| Garage Days \| 4 \| (victory|defeat)[^|]* \| [\d,]+ \| \d+ \| built-in [\w-]+ \(no AI on the host\) \| (\d+) \/ 0 \| 0 \/ 0 \/ 0 \| \d of \d \| \d \/ \d \| \d+ \| 0 of \d+ \| template \|/);

    // Privacy: every push carried only insights for that player's own roles.
    await waitFor(() => (pushes.get(3)!.length > 0 ? true : null));
    for (const [i, list] of pushes) {
      const mine = rolesOf(end, players[i]!.id);
      for (const u of list) {
        expect(u.me.roles).toEqual(mine);
        for (const c of u.me.cards) expect(mine).toContain(c.role);
        if (!mine.includes('cto')) expect(u.me.notes).toBeNull();
        if (!mine.includes('ceo')) expect(u.me.nextCheckin).toBeNull();
      }
    }
  });

  it('strangers are refused; the planning timer ships; a restart gives a running timer a little time back', async () => {
    const { players, gameId } = await start();
    const stranger = await login(h, 'Eve');
    expect((await act(stranger, gameId, { type: 'ready', sprint: 1 })).status).toBe(403);

    advance(R.newsMs);
    expect(world(gameId).phase).toBe('plan');
    h.clock.now += R.planMs * 3; // the host was down past the deadline
    await h.restart();
    const after = await state(players[0]!, gameId);
    expect(after.view.phase).toBe('plan');
    expect(after.view.deadline).toBe(h.clock.now + 30_000);
    advance(30_001);
    const shipped = await state(players[0]!, gameId);
    expect(shipped.view).toMatchObject({ phase: 'result', last: { shippedBy: 'timer', shipped: [] } });
  });
});
