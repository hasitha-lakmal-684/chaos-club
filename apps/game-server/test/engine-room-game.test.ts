import { randomUUID } from 'node:crypto';
import {
  ENGINE_RULES as R,
  type EngineActionResponse,
  type EngineMeUpdate,
  type EngineStateResponse,
  type EngineView,
  type GameSummary,
} from '@chaos-club/shared-contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { garble } from '../src/games/engine-room/engine.js';
import { listEvents } from '../src/persistence/events.js';
import { buildPilotReport } from '../src/pilot/report.js';
import { api, connectPlay, login, startHarness, waitFor, type Harness, type PlaySocket, type TestPlayer } from './helpers.js';

/** Engine Room Panic over HTTP and sockets, with the shift clock driven by the test. */

let h: Harness;
beforeEach(async () => {
  h = await startHarness({}, { manualEngineClock: true, seed: () => 99 });
});
afterEach(async () => {
  await h.close();
});

const watch = (s: PlaySocket, gameId: string) => s.timeout(3000).emitWithAck('lobby:watch', { gameId });

async function voyage(n = 4) {
  const players = await Promise.all(['Ann', 'Ben', 'Cy', 'Dee'].slice(0, n).map((x) => login(h, x)));
  const created = await api<GameSummary>(h, players[0]!, 'POST', '/api/games', { name: 'Leaky Tub', gameType: 'engine-room' });
  expect(created.status).toBe(201);
  const gameId = created.body.id;
  for (const p of players.slice(1)) expect((await api(h, p, 'POST', `/api/games/${gameId}/join`)).status).toBe(200);
  const sockets = players.map((p) => connectPlay(h, p));
  await Promise.all(sockets.map((s) => watch(s, gameId)));
  expect((await api(h, players[0]!, 'POST', `/api/games/${gameId}/start`)).status).toBe(200);
  return { players, sockets, gameId };
}

const state = async (p: TestPlayer, gameId: string) => (await api<EngineStateResponse>(h, p, 'GET', `/api/games/${gameId}/state`)).body;
const act = (p: TestPlayer, gameId: string, body: Record<string, unknown>, actionId = randomUUID()) =>
  api<EngineActionResponse>(h, p, 'POST', `/api/games/${gameId}/actions`, { actionId, ...body });
const advance = (ms: number) => {
  h.clock.now += ms;
  h.server.ctx.engineRoom.tick();
};

/** What an emergency alarm asks every panel to do. */
const ALARMS: Record<string, { kind: string; value: number }> = {
  'All switches OFF!': { kind: 'switch', value: 0 },
  'All switches ON!': { kind: 'switch', value: 1 },
  'All levers DOWN!': { kind: 'lever', value: 2 },
  'All dials to 0!': { kind: 'dial', value: 0 },
};

/**
 * Plays like people: read your order out (both halves of a two-hander; static is decoded by ear),
 * whoever has that control sets it. In an emergency everyone fixes their own panel first.
 */
async function shout(players: TestPlayer[], gameId: string): Promise<number> {
  const all = await Promise.all(players.map(async (p) => ({ p, ...(await state(p, gameId)) })));
  let done = 0;
  const alarm = all[0]!.view.emergency ? ALARMS[all[0]!.view.emergency.text]! : null;
  if (alarm) {
    for (const { p, me } of all) {
      for (const c of me.panel.filter((x) => x.kind === alarm.kind && x.value !== alarm.value)) {
        if ((await act(p, gameId, { type: 'set', controlId: c.id, value: alarm.value })).status === 200) done++;
      }
    }
    return done;
  }
  for (const { me } of all) {
    if (!me.order) continue;
    for (const part of me.order.text.split(' AND ')) {
      const heard = (name: string) => part.includes(name) || part.includes(garble(name));
      const owner = all.find(({ me: m }) => m.panel.some((c) => heard(c.name)));
      if (!owner) continue;
      const control = owner.me.panel.find((c) => heard(c.name))!;
      const value = control.kind === 'button' ? 1 : control.labels.findIndex((l) => part.endsWith(l));
      const res = await act(owner.p, gameId, { type: 'set', controlId: control.id, value });
      if (res.status === 200) done++;
    }
  }
  return done;
}

describe('Engine Room Panic over the network', () => {
  it('four players shout their way through all four shifts to port', async () => {
    const { players, sockets, gameId } = await voyage();
    const first = await state(players[0]!, gameId);
    expect(first.view).toMatchObject({ kind: 'engine-room', phase: 'between', shift: 1, hull: R.hullMax });
    expect(first.me.panel).toHaveLength(R.controlsPerShift[0]);

    // Private pushes: each socket only ever sees its own player's panel.
    const pushes = new Map<number, EngineMeUpdate[]>();
    sockets.forEach((s, i) => {
      pushes.set(i, []);
      s.on('engine:me', (u) => pushes.get(i)!.push(u));
    });
    const shared: EngineView[] = [];
    sockets[0]!.on('engine:state', (v) => shared.push(v));

    for (let i = 0; i < 400; i++) {
      const s = await state(players[0]!, gameId);
      if (s.view.phase === 'victory' || s.view.phase === 'defeat') break;
      if (s.view.phase === 'between') {
        for (const p of players) await act(p, gameId, s.view.workshop ? { type: 'vote', repair: 'patch' } : { type: 'ready' });
        continue;
      }
      advance(500);
      await shout(players, gameId);
    }
    const end = await state(players[2]!, gameId);
    expect(end.view.phase).toBe('victory');
    expect(end.view.outcome!.result).toBe('victory');
    const games = await api<GameSummary[]>(h, players[1]!, 'GET', '/api/games');
    expect(games.body.find((g) => g.id === gameId)!.status).toBe('finished');
    const types = new Set(listEvents(h.server.ctx.db, gameId).map((e) => e.type));
    for (const t of [
      'engine.world.created',
      'engine.shift.started',
      'engine.order.issued',
      'engine.order.done',
      'engine.shift.cleared',
      'engine.vote',
      'engine.repair.applied',
      'engine.emergency.started',
      'engine.ended',
      'game.finished',
    ]) {
      expect(types).toContain(t);
    }

    const report = buildPilotReport(h.server.ctx.db);
    expect(report).toContain('| Leaky Tub | engine-room | 4 | victory | 4 | 4 / 0 / 0 |');
    expect(report).toContain('## Engine Room Panic');
    expect(report).toMatch(/\| Leaky Tub \| 4 \| victory \(shift 4\) \| \d+ \/ 100 \| library \| \d+ \/ \d+ \|/);
    expect(report).toMatch(/\| (handled|failed) \| patch, patch, patch \|/);

    await waitFor(() => shared.length > 0 && [...pushes.values()].every((list) => list.length > 0));
    for (const [i, list] of pushes) {
      const mine = await state(players[i]!, gameId);
      expect(list.at(-1)!.me.panel.map((c) => c.id)).toEqual(mine.me.panel.map((c) => c.id));
    }
    const names = end.me.panel.map((c) => c.name);
    for (const v of shared) for (const n of names) expect(JSON.stringify(v)).not.toContain(n);
  });

  it('applies a retried action once, and refuses agent help', async () => {
    const { players, gameId } = await voyage();
    const id = randomUUID();
    expect((await act(players[0]!, gameId, { type: 'ready' }, id)).body.outcome).toBe('applied');
    expect((await act(players[0]!, gameId, { type: 'ready' }, id)).body.outcome).toBe('duplicate');
    const briefing = await api(h, players[1]!, 'POST', `/api/games/${gameId}/agent/briefing`, {});
    expect(briefing.status).toBe(409);
  });

  it('a host restart pauses the running shift; the crew resumes where it left off', async () => {
    const { players, sockets, gameId } = await voyage();
    for (const p of players) await act(p, gameId, { type: 'ready' });
    advance(R.countdownMs);
    advance(3000);
    const before = await state(players[0]!, gameId);
    expect(before.view.phase).toBe('running');
    expect(before.me.order).not.toBeNull();

    await h.restart();
    const after = await state(players[0]!, gameId);
    expect(after.view.paused).toMatchObject({ reason: 'restart' });
    expect(after.me.order!.remainingMs).toBe(before.me.order!.remainingMs);

    for (const s of sockets) s.disconnect();
    const fresh = players.map((p) => connectPlay(h, p));
    await Promise.all(fresh.map((s) => watch(s, gameId)));
    h.clock.now += 60_000; // a long coffee: timers must not have moved
    const resumed = await act(players[1]!, gameId, { type: 'resume' });
    expect(resumed.status).toBe(200);
    expect(resumed.body.view.paused).toBeNull();
    const now = await state(players[0]!, gameId);
    expect(now.me.order!.remainingMs).toBe(before.me.order!.remainingMs);
  });

  it('only crew members can see or touch the engine', async () => {
    const { gameId } = await voyage();
    const outsider = await login(h, 'Zed');
    expect((await api(h, outsider, 'GET', `/api/games/${gameId}/state`)).status).toBe(403);
    expect((await act(outsider, gameId, { type: 'ready' })).status).toBe(403);
  });
});
