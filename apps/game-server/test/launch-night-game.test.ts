import { randomUUID } from 'node:crypto';
import {
  LAUNCH_RULES as R,
  launchUptimeMax,
  type GameSummary,
  type LaunchActionResponse,
  type LaunchMeUpdate,
  type LaunchStateResponse,
  type LaunchView,
} from '@chaos-club/shared-contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { withDefaults, type LaunchState } from '../src/games/launch-night/engine.js';
import { listEvents } from '../src/persistence/events.js';
import { buildPilotReport } from '../src/pilot/report.js';
import { worldStates } from '../src/persistence/schema.js';
import { api, connectPlay, login, startHarness, waitFor, type Harness, type PlaySocket, type TestPlayer } from './helpers.js';

/** Launch Night over HTTP and sockets, with the act clock driven by the test. */

let h: Harness;
beforeEach(async () => {
  h = await startHarness({}, { manualLaunchClock: true, seed: () => 99 });
});
afterEach(async () => {
  await h.close();
});

const watch = (s: PlaySocket, gameId: string) => s.timeout(3000).emitWithAck('lobby:watch', { gameId });

async function launch(n = 4) {
  const players = await Promise.all(['Ann', 'Ben', 'Cy', 'Dee'].slice(0, n).map((x) => login(h, x)));
  const created = await api<GameSummary>(h, players[0]!, 'POST', '/api/games', { name: 'Night Shift', gameType: 'launch-night' });
  expect(created.status).toBe(201);
  const gameId = created.body.id;
  for (const p of players.slice(1)) expect((await api(h, p, 'POST', `/api/games/${gameId}/join`)).status).toBe(200);
  const sockets = players.map((p) => connectPlay(h, p));
  await Promise.all(sockets.map((s) => watch(s, gameId)));
  expect((await api(h, players[0]!, 'POST', `/api/games/${gameId}/start`)).status).toBe(200);
  return { players, sockets, gameId };
}

const state = async (p: TestPlayer, gameId: string) => (await api<LaunchStateResponse>(h, p, 'GET', `/api/games/${gameId}/state`)).body;
const act = (p: TestPlayer, gameId: string, body: Record<string, unknown>, actionId = randomUUID()) =>
  api<LaunchActionResponse>(h, p, 'POST', `/api/games/${gameId}/actions`, { actionId, ...body });
const advance = (ms: number) => {
  h.clock.now += ms;
  h.server.ctx.launchNight.tick();
};

/** What a pager storm asks every panel to do. */
const STORMS: Record<string, { kind: string; value: number }> = {
  'All flags OFF!': { kind: 'switch', value: 0 },
  'All flags ON!': { kind: 'switch', value: 1 },
  'All sliders to LOW!': { kind: 'lever', value: 0 },
  'All replicas to 0!': { kind: 'dial', value: 0 },
};

/** The host's world state: the test team uses it to "decode" CEO speak and to find the incident's cause. */
const world = (gameId: string) => withDefaults(h.server.ctx.db.select().from(worldStates).where(eq(worldStates.gameId, gameId)).get()!.state as LaunchState);

/** Plays like people: read your order out (both halves of a merge conflict); whoever has that control sets it. */
async function shout(players: TestPlayer[], gameId: string): Promise<void> {
  const all = await Promise.all(players.map(async (p) => ({ p, ...(await state(p, gameId)) })));
  // The incident: the team reads the change log, agrees on the culprit, and its owner flips it back.
  if (all[0]!.view.incident?.status === 'active') {
    const w = world(gameId);
    const owner = all.find(({ me }) => me.panel.some((c) => c.id === w.plant.controlId));
    if (owner) await act(owner.p, gameId, { type: 'set', controlId: w.plant.controlId, value: 0 });
  }
  const storm = all[0]!.view.storm ? STORMS[all[0]!.view.storm.text]! : null;
  if (storm) {
    for (const { p, me } of all) {
      for (const c of me.panel.filter((x) => x.kind === storm.kind && x.value !== storm.value)) {
        await act(p, gameId, { type: 'set', controlId: c.id, value: storm.value });
      }
    }
    return;
  }
  for (const { me } of all) {
    if (!me.order) continue;
    if (me.order.kind === 'ceo') {
      // Jargon: the team works out which control it means (here: the host's state says).
      const o = world(gameId).orders.find((x) => x.id === me.order!.id);
      const owner = o && all.find(({ me: m }) => m.panel.some((c) => c.id === o.controlId));
      if (o && owner) await act(owner.p, gameId, { type: 'set', controlId: o.controlId, value: o.target });
      continue;
    }
    for (const part of me.order.text.split(' AND ')) {
      const owner = all.find(({ me: m }) => m.panel.some((c) => part.includes(c.name)));
      if (!owner) continue;
      const control = owner.me.panel.find((c) => part.includes(c.name))!;
      const value = control.kind === 'button' ? 1 : control.labels.findIndex((l) => part.endsWith(l));
      await act(owner.p, gameId, { type: 'set', controlId: control.id, value });
    }
  }
}

describe('Launch Night over the network', () => {
  it('four players shout their way through all four acts, with a stand-up before each', async () => {
    const { players, sockets, gameId } = await launch();
    const first = await state(players[0]!, gameId);
    expect(first.view).toMatchObject({ kind: 'launch-night', phase: 'between', act: 1, uptime: launchUptimeMax(4), product: null });
    expect(first.me).toMatchObject({ role: 'Backend' });
    expect(first.me.panel).toHaveLength(R.controlsPerAct[0]);

    // Private pushes: each socket only ever sees its own player's panel.
    const pushes = new Map<number, LaunchMeUpdate[]>();
    sockets.forEach((s, i) => {
      pushes.set(i, []);
      s.on('launch:me', (u) => pushes.get(i)!.push(u));
    });
    const shared: LaunchView[] = [];
    sockets[0]!.on('launch:state', (v) => shared.push(v));

    const standups: string[] = [];
    for (let i = 0; i < 400; i++) {
      const s = await state(players[0]!, gameId);
      if (s.view.phase === 'victory' || s.view.phase === 'defeat') break;
      if (s.view.phase === 'between') {
        if (s.view.standup) standups.push(s.view.standup.situation);
        for (const p of players) await act(p, gameId, s.view.standup ? { type: 'vote', option: 'hotfix' } : { type: 'ready' });
        continue;
      }
      advance(500);
      await shout(players, gameId);
    }
    const end = await state(players[2]!, gameId);
    expect(end.view.phase).toBe('victory');
    expect(end.view.product).toMatchObject({ name: 'PlantMatch', source: 'library' });
    // The incident stays on the record: what it was, the suspects, and who found it.
    expect(end.view.incident).toMatchObject({ status: 'resolved', cause: { flag: world(gameId).plant.flag } });
    expect(end.view.incident!.changeLog.some((e) => e.flag === world(gameId).plant.flag && e.value === 'ON')).toBe(true);
    expect(standups).toHaveLength(3);
    const games = await api<GameSummary[]>(h, players[1]!, 'GET', '/api/games');
    expect(games.body.find((g) => g.id === gameId)!.status).toBe('finished');
    const types = new Set(listEvents(h.server.ctx.db, gameId).map((e) => e.type));
    for (const t of [
      'launch.world.created',
      'launch.act.started',
      'launch.order.issued',
      'launch.order.done',
      'launch.act.cleared',
      'launch.vote',
      'launch.standup.decided',
      'launch.storm.started',
      'launch.flag.planted',
      'launch.incident.started',
      'launch.incident.resolved',
      'launch.ended',
      'game.finished',
    ]) {
      expect(types).toContain(t);
    }

    const report = buildPilotReport(h.server.ctx.db);
    expect(report).toContain('| Night Shift | launch-night | 4 | victory | 4 | 4 / 0 / 0 |');
    expect(report).toContain('## Launch Night');
    expect(report).toMatch(/\| Night Shift \| 4 \| victory \(act 4\) \| \d+ \/ 100 \| library \| \d+ \/ \d+ \|/);
    expect(report).toMatch(/\| found in \d+ s by (Backend|Frontend|Database|DevOps), \d hints? \| hotfix, hotfix, hotfix \| (handled|failed) \|/);
    expect(report).toMatch(/\| template \|$/m);

    await waitFor(() => shared.length > 0 && [...pushes.values()].every((list) => list.length > 0));
    for (const [i, list] of pushes) {
      const mine = await state(players[i]!, gameId);
      expect(list.at(-1)!.me.panel.map((c) => c.id)).toEqual(mine.me.panel.map((c) => c.id));
    }
    const names = end.me.panel.map((c) => c.name);
    for (const v of shared) for (const n of names) expect(JSON.stringify(v)).not.toContain(n);
  });

  it('applies a retried action once, and refuses agent help', async () => {
    const { players, gameId } = await launch();
    const id = randomUUID();
    expect((await act(players[0]!, gameId, { type: 'ready' }, id)).body.outcome).toBe('applied');
    expect((await act(players[0]!, gameId, { type: 'ready' }, id)).body.outcome).toBe('duplicate');
    const briefing = await api(h, players[1]!, 'POST', `/api/games/${gameId}/agent/briefing`, {});
    expect(briefing.status).toBe(409);
  });

  it('a host restart pauses the running act; the team resumes where it left off', async () => {
    const { players, sockets, gameId } = await launch();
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

  it('only team members can see or touch the launch, and bad actions are refused', async () => {
    const { players, gameId } = await launch();
    const outsider = await login(h, 'Zed');
    expect((await api(h, outsider, 'GET', `/api/games/${gameId}/state`)).status).toBe(403);
    expect((await act(outsider, gameId, { type: 'ready' })).status).toBe(403);
    expect((await act(players[0]!, gameId, { type: 'vote', option: 'hotfix' })).status).toBe(409);
    expect((await act(players[0]!, gameId, { type: 'set', controlId: 'c1', value: 9 })).status).toBe(400);
    expect((await act(players[0]!, gameId, { type: 'launch-rockets' })).status).toBe(400);
  });
});
