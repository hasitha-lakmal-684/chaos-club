import { randomUUID } from 'node:crypto';
import { INCIDENT_RULES as R, type GameSummary, type IncidentActionResponse, type IncidentMeUpdate, type IncidentStateResponse, type IncidentView } from '@chaos-club/shared-contracts';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cluesOf, withDefaults, type IncidentState } from '../src/games/incident/engine.js';
import { listEvents } from '../src/persistence/events.js';
import { buildPilotReport } from '../src/pilot/report.js';
import { worldStates } from '../src/persistence/schema.js';
import { api, connectPlay, login, startHarness, waitFor, type Harness, type PlaySocket, type TestPlayer } from './helpers.js';

/** 3 AM Incident over HTTP and sockets, with the clock driven by the test. */

let h: Harness;
beforeEach(async () => {
  // An even seed picks the Dunkly week (the assertions below name its culprit).
  h = await startHarness({}, { manualIncidentClock: true, seed: () => 4 });
});
afterEach(async () => {
  await h.close();
});

const watch = (s: PlaySocket, gameId: string) => s.timeout(3000).emitWithAck('lobby:watch', { gameId });

async function start() {
  const players = await Promise.all(['Ann', 'Ben', 'Cy', 'Dee'].map((x) => login(h, x)));
  const created = await api<GameSummary>(h, players[0]!, 'POST', '/api/games', { name: 'On Call', gameType: 'incident' });
  expect(created.status).toBe(201);
  const gameId = created.body.id;
  for (const p of players.slice(1)) expect((await api(h, p, 'POST', `/api/games/${gameId}/join`)).status).toBe(200);
  const sockets = players.map((p) => connectPlay(h, p));
  await Promise.all(sockets.map((s) => watch(s, gameId)));
  expect((await api(h, players[0]!, 'POST', `/api/games/${gameId}/start`)).status).toBe(200);
  return { players, sockets, gameId };
}

const state = async (p: TestPlayer, gameId: string) => (await api<IncidentStateResponse>(h, p, 'GET', `/api/games/${gameId}/state`)).body;
const act = (p: TestPlayer, gameId: string, body: Record<string, unknown>, actionId = randomUUID()) =>
  api<IncidentActionResponse>(h, p, 'POST', `/api/games/${gameId}/actions`, { actionId, ...body });
const world = (gameId: string) => withDefaults(h.server.ctx.db.select().from(worldStates).where(eq(worldStates.gameId, gameId)).get()!.state as IncidentState);
const advance = (ms: number) => {
  h.clock.now += ms;
  h.server.ctx.incident.tick();
};

describe('3 AM Incident over the network', () => {
  it('four players get through the week; clues reach only their holders until shared', async () => {
    const { players, sockets, gameId } = await start();
    const first = await state(players[0]!, gameId);
    expect(first.view).toMatchObject({ kind: 'incident', phase: 'page', night: 1, source: 'library' });
    expect(first.view.week!.staff).toHaveLength(5);
    expect(first.view.current!.changes.length).toBeGreaterThanOrEqual(5);
    expect(new Set(first.view.players.flatMap((p) => p.roles)).size).toBe(6);

    const pushes = new Map<number, IncidentMeUpdate[]>();
    sockets.forEach((s, i) => {
      pushes.set(i, []);
      s.on('incident:me', (u) => pushes.get(i)!.push(u));
    });
    const shared: IncidentView[] = [];
    sockets[0]!.on('incident:state', (v) => shared.push(v));

    const w = world(gameId);
    for (let night = 1; night <= R.nights; night++) {
      for (const p of players) expect((await act(p, gameId, { type: 'ready', night })).status).toBe(200);
      expect((await state(players[0]!, gameId)).view.phase).toBe('night');

      // Ben shares a clue, then pages a member of staff about it; a duplicate page is applied once.
      const ben = (await state(players[1]!, gameId)).me;
      expect(ben.clues.length).toBeGreaterThan(0);
      expect((await act(players[1]!, gameId, { type: 'share', night, clue: ben.clues[0]!.id })).status).toBe(200);
      const id = randomUUID();
      const asked = await act(players[2]!, gameId, { type: 'ask', night, staff: 0, topic: 'clue', clue: ben.clues[0]!.id }, id);
      expect(asked.body.outcome).toBe('applied');
      expect((await act(players[2]!, gameId, { type: 'ask', night, staff: 0, topic: 'clue', clue: ben.clues[0]!.id }, id)).body.outcome).toBe('duplicate');
      expect(asked.body.view.current!.questionsLeft).toBe(R.questionsPerPlayer * 4 - 1);
      // Somebody else's clue that isn't on the board can't be shown.
      const hidden = (await state(players[3]!, gameId)).me.clues.find((c) => !c.shared)!;
      expect((await act(players[2]!, gameId, { type: 'ask', night, staff: 0, topic: 'clue', clue: hidden.id })).status).toBe(403);

      // The right fix with the right change, proposed by Ann, backed by Dee.
      advance(90_000);
      const cause = w.week!.nights[night - 1]!.cause;
      const proposed = await act(players[0]!, gameId, { type: 'propose', night, system: cause.system, action: cause.action, change: cause.change });
      const done = await act(players[3]!, gameId, { type: 'agree', night, proposal: proposed.body.view.current!.proposals[0]!.id });
      expect(done.body.view.phase).toBe('debrief');
      expect(done.body.view.nightsDone.at(-1)).toMatchObject({ night, result: 'fixed', rightChange: true });
      for (const p of players) expect((await act(p, gameId, { type: 'ready', night })).status).toBe(200);
    }

    // The post-mortem: the odd details from nights 1 and 2 point at the culprit.
    let s = await state(players[0]!, gameId);
    expect(s.view.phase).toBe('postmortem');
    expect(s.view.weekBoard.filter((x) => x.kind === 'odd')).toHaveLength(3);
    const found = await act(players[0]!, gameId, { type: 'find', night: 3, culprit: w.week!.culprit.staff, motive: w.week!.culprit.motive, evidence: ['o1', 'o2'] });
    await act(players[1]!, gameId, { type: 'agree', night: 3, proposal: found.body.view.findings[0]!.id });
    s = await state(players[2]!, gameId);
    expect(s.view.phase).toBe('done');
    expect(s.view.outcome).toMatchObject({ result: 'victory', stars: 3, culpritRight: true, slaHeld: true, culprit: 'Wendell Crumb' });
    expect((await api<GameSummary>(h, players[0]!, 'GET', `/api/games/${gameId}`)).body.status).toBe('finished');

    // Privacy: each player's pushes only ever carried their own roles' clues.
    await waitFor(() => (pushes.get(3)!.length > 0 ? true : null));
    const end = world(gameId);
    for (const [i, list] of pushes) {
      for (const u of list) for (const c of u.me.clues) expect(end.week!.nights.some((n, k) => n.clues.some((x) => x.id === c.id) && cluesOf(end, players[i]!.id, k + 1).some((x) => x.id === c.id))).toBe(true);
    }
    // Before the debrief, the shared view never held the night's cause.
    const nightViews = shared.filter((v) => v.phase === 'night' && v.night === 1);
    expect(nightViews.length).toBeGreaterThan(0);
    for (const v of nightViews) expect(JSON.stringify(v)).not.toContain(end.week!.nights[0]!.cause.explanation);

    const events = listEvents(h.server.ctx.db, gameId).map((e) => e.type);
    expect(events.filter((e) => e === 'incident.night.fixed')).toHaveLength(3);
    expect(events.at(-1)).toBe('game.finished');

    // The pilot report: the games table and the 3 AM Incident section.
    const report = buildPilotReport(h.server.ctx.db);
    expect(report).toMatch(/\| On Call \| incident \| 4 \| victory \| 3 \| 3 \/ 0 \/ 0 \|/);
    expect(report).toContain('## 3 AM Incident');
    expect(report).toMatch(/\| On Call \| 4 \| victory ★★★ \| \d+k ✓ \| built-in dunkly \(no AI on the host\) \| 1\.5 min, 0 wrong, \d+k ✓ · 1\.5 min, 0 wrong, \d+k ✓ · 1\.5 min, 0 wrong, \d+k ✓ \| 0 \/ 3 \/ 0 \| n\/a \| 3 of 36 \| \d \| Wendell Crumb, a secret side project \|/);
  });

  it('strangers are refused; the CTO takes over at ten minutes; a restart gives the night a little time back', async () => {
    const { players, gameId } = await start();
    const stranger = await login(h, 'Eve');
    expect((await act(stranger, gameId, { type: 'ready', night: 1 })).status).toBe(403);

    advance(R.pageMs + 1);
    expect((await state(players[0]!, gameId)).view.phase).toBe('night');
    h.clock.now += R.nightMs * 2; // the host was down past the deadline
    await h.restart();
    const after = await state(players[0]!, gameId);
    expect(after.view.phase).toBe('night');
    expect(after.view.deadline).toBe(h.clock.now + 30_000);
    advance(30_001);
    const lost = await state(players[0]!, gameId);
    expect(lost.view.phase).toBe('debrief');
    expect(lost.view.nightsDone[0]).toMatchObject({ result: 'cto' });
  });
});

