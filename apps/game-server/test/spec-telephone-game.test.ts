import { randomUUID } from 'node:crypto';
import {
  SPEC_RULES as R,
  SPEC_STEPS,
  type GameSummary,
  type SpecActionResponse,
  type SpecMeUpdate,
  type SpecStateResponse,
  type SpecView,
  type SpecWidget,
} from '@chaos-club/shared-contracts';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { withDefaults, type SpecState } from '../src/games/spec-telephone/engine.js';
import { listEvents } from '../src/persistence/events.js';
import { buildPilotReport } from '../src/pilot/report.js';
import { worldStates } from '../src/persistence/schema.js';
import { api, connectPlay, login, startHarness, waitFor, type Harness, type PlaySocket, type TestPlayer } from './helpers.js';

/** Spec Telephone over HTTP and sockets, with the clock driven by the test. */

let h: Harness;
beforeEach(async () => {
  h = await startHarness({}, { manualSpecClock: true, seed: () => 5 });
});
afterEach(async () => {
  await h.close();
});

const watch = (s: PlaySocket, gameId: string) => s.timeout(3000).emitWithAck('lobby:watch', { gameId });

async function start(n = 4) {
  const players = await Promise.all(['Ann', 'Ben', 'Cy', 'Dee'].slice(0, n).map((x) => login(h, x)));
  const created = await api<GameSummary>(h, players[0]!, 'POST', '/api/games', { name: 'Sprint Zero', gameType: 'spec-telephone' });
  expect(created.status).toBe(201);
  const gameId = created.body.id;
  for (const p of players.slice(1)) expect((await api(h, p, 'POST', `/api/games/${gameId}/join`)).status).toBe(200);
  const sockets = players.map((p) => connectPlay(h, p));
  await Promise.all(sockets.map((s) => watch(s, gameId)));
  expect((await api(h, players[0]!, 'POST', `/api/games/${gameId}/start`)).status).toBe(200);
  return { players, sockets, gameId };
}

const state = async (p: TestPlayer, gameId: string) => (await api<SpecStateResponse>(h, p, 'GET', `/api/games/${gameId}/state`)).body;
const act = (p: TestPlayer, gameId: string, body: Record<string, unknown>, actionId = randomUUID()) =>
  api<SpecActionResponse>(h, p, 'POST', `/api/games/${gameId}/actions`, { actionId, ...body });
const world = (gameId: string) => withDefaults(h.server.ctx.db.select().from(worldStates).where(eq(worldStates.gameId, gameId)).get()!.state as SpecState);
const advance = (ms: number) => {
  h.clock.now += ms;
  h.server.ctx.specTelephone.tick();
};

/** A build straight from the host's requirements (a team that understood everything). */
function perfect(gameId: string, screen: number): SpecWidget[] {
  const reqs = world(gameId).screens[screen]!.reqs;
  const w = (r: (typeof reqs)[number]): SpecWidget => ({ kind: r.kind, color: r.color ?? 'red', icon: r.icon ?? null, label: r.label ?? '' });
  return [...reqs.filter((r) => r.where === 'top'), ...reqs.filter((r) => !r.where), ...reqs.filter((r) => r.where === 'bottom')].map(w);
}

/** Every player does their job for the current step, through the API. */
async function doStep(players: TestPlayer[], gameId: string, good: boolean): Promise<void> {
  for (const p of players) {
    const { view, me } = await state(p, gameId);
    const job = me.job;
    if (!job || job.submitted) continue;
    const base = { sprint: view.sprint, screen: job.screen };
    let res;
    if (job.step === 'spec') res = await act(p, gameId, { type: 'spec', ...base, text: `Spec for ${job.title}` });
    else if (job.step === 'design') res = await act(p, gameId, { type: 'sketch', ...base, strokes: [{ c: 3, w: 1, p: [20, 30, 200, 30, 200, 90] }] });
    else if (job.step === 'build') res = await act(p, gameId, { type: 'build', ...base, widgets: good ? perfect(gameId, job.screen) : job.before });
    else res = await act(p, gameId, { type: 'fix', ...base, fixes: [] });
    expect(res.status).toBe(200);
  }
}

describe('Spec Telephone over the network', () => {
  it('four players take a project through three sprints, each seeing only their own job', async () => {
    const { players, sockets, gameId } = await start();
    const first = await state(players[0]!, gameId);
    expect(first.view).toMatchObject({ kind: 'spec-telephone', phase: 'kickoff', sprint: 1, source: 'library' });
    expect(first.view.screens).toHaveLength(4);
    expect(first.view.email).toBeTruthy();
    expect(first.me.job).toBeNull();

    // Private pushes: each socket only ever sees its own player's job.
    const pushes = new Map<number, SpecMeUpdate[]>();
    sockets.forEach((s, i) => {
      pushes.set(i, []);
      s.on('spec:me', (u) => pushes.get(i)!.push(u));
    });
    const shared: SpecView[] = [];
    sockets[0]!.on('spec:state', (v) => shared.push(v));

    for (const p of players) expect((await act(p, gameId, { type: 'ready', sprint: 1 })).status).toBe(200);
    const pm = await state(players[1]!, gameId);
    expect(pm.view.phase).toBe('spec');
    expect(pm.me.job).toMatchObject({ step: 'spec', specMaxChars: R.specMaxChars, submitted: false });
    expect(pm.me.job!.request!.length).toBeGreaterThan(40);

    // A job that isn't yours is refused; a retried action is applied once.
    const other = pm.view.screens.find((s) => s.chain[0]!.userId !== players[1]!.id)!;
    expect((await act(players[1]!, gameId, { type: 'spec', sprint: 1, screen: other.index, text: 'mine now' })).status).toBe(403);
    const id = randomUUID();
    expect((await act(players[1]!, gameId, { type: 'spec', sprint: 1, screen: pm.me.job!.screen, text: 'Purple. Ghost. Boo.' }, id)).body.outcome).toBe('applied');
    expect((await act(players[1]!, gameId, { type: 'spec', sprint: 1, screen: pm.me.job!.screen, text: 'Purple. Ghost. Boo.' }, id)).body.outcome).toBe('duplicate');

    for (let sprint = 1; sprint <= R.sprints; sprint++) {
      if (sprint > 1) for (const p of players) expect((await act(p, gameId, { type: 'ready', sprint })).status).toBe(200);
      for (const step of SPEC_STEPS) {
        expect((await state(players[0]!, gameId)).view.phase).toBe(step);
        await doStep(players, gameId, true);
      }
      const demo = await state(players[2]!, gameId);
      expect(demo.view.phase).toBe('demo');
      expect(demo.view.reveals).toHaveLength(1);
      for (let i = 0; i < 4; i++) {
        const res = await act(players[i % 4]!, gameId, { type: 'next', sprint, screen: i });
        expect(res.status).toBe(200);
      }
      const after = await state(players[0]!, gameId);
      if (sprint < R.sprints) {
        expect(after.view.phase).toBe('retro');
        expect(after.view.history.at(-1)!.reveals).toHaveLength(4);
        for (const p of players) expect((await act(p, gameId, { type: 'vote', sprint, option: after.view.retro!.options[0] })).status).toBe(200);
        expect((await state(players[0]!, gameId)).view).toMatchObject({ phase: 'kickoff', sprint: sprint + 1, boost: after.view.retro!.options[0] });
      }
    }

    const end = await state(players[3]!, gameId);
    expect(end.view.phase).toBe('done');
    expect(end.view.outcome).toMatchObject({ result: 'victory', stars: 3 });
    expect(end.view.history).toHaveLength(3);
    const game = await api<GameSummary>(h, players[0]!, 'GET', `/api/games/${gameId}`);
    expect(game.body.status).toBe('finished');

    // Privacy: while the steps ran, nobody's push carried anyone else's job.
    await waitFor(() => (pushes.get(3)!.length > 0 ? true : null));
    const w = world(gameId);
    for (const [i, list] of pushes) {
      const jobs = list.flatMap((u) => (u.me.job ? [u.me.job] : []));
      expect(jobs.length).toBeGreaterThan(0);
      for (const job of jobs) {
        // Some sprint's chain for that screen has this player in that step.
        const theirs = w.records.some((recs) => recs[job.screen]!.chain[SPEC_STEPS.indexOf(job.step)] === players[i]!.id);
        expect(theirs).toBe(true);
      }
    }
    // Before its demo, the shared view never held a spec (afterwards the chain is the crew's to see).
    const beforeDemo = shared.filter((x) => x.sprint === 1 && x.history.length === 0 && x.phase !== 'demo');
    expect(beforeDemo.length).toBeGreaterThan(4);
    for (const v of beforeDemo) {
      expect(JSON.stringify(v)).not.toContain('Purple. Ghost. Boo.');
    }
    const events = listEvents(h.server.ctx.db, gameId).map((e) => e.type);
    expect(events).toContain('spec.demo.started');
    expect(events.filter((e) => e === 'spec.retro.decided')).toHaveLength(2);
    expect(events.at(-1)).toBe('game.finished');

    // The pilot report: the games table and the Spec Telephone section.
    const report = buildPilotReport(h.server.ctx.db);
    expect(report).toMatch(/\| Sprint Zero \| spec-telephone \| 4 \| victory \| 3 \| 3 \/ 0 \/ 0 \|/);
    expect(report).toContain('## Spec Telephone');
    expect(report).toMatch(/\| Sprint Zero \| 4 \| victory ★★★ \| 100 \/ 100 \/ 100 \| built-in \(no AI on the host\) \| templates; templates \| \d+ \| 0 \/ 0 \/ 0 \/ 0 \| \d+ \| \w+, \w+ \|/);
    expect(report).toMatch(/Specs overall: 12, median \d+ characters/);
  });

  it('time running out moves the steps on; a host restart gives a running step a little time back', async () => {
    const { players, gameId } = await start();
    advance(R.kickoffMs + 1);
    expect((await state(players[0]!, gameId)).view.phase).toBe('spec');
    advance(R.specMs + 1);
    expect((await state(players[0]!, gameId)).view.phase).toBe('design');
    expect(world(gameId).work.every((w) => w.spec === '')).toBe(true);

    h.clock.now += R.designMs * 2; // the host was down past the deadline
    await h.restart();
    const after = await state(players[0]!, gameId);
    expect(after.view.phase).toBe('design');
    expect(after.view.deadline).toBe(h.clock.now + 15_000);
    h.clock.now += 15_001;
    h.server.ctx.specTelephone.tick();
    expect((await state(players[0]!, gameId)).view.phase).toBe('build');
  });
});
