import type { EventCrewView, EventStanding, EventView, GameSummary } from '@chaos-club/shared-contracts';
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import { rankCrews } from '../src/events/event-service.js';
import { crewCount, splitIntoCrews } from '../src/events/split.js';
import type { EngineState } from '../src/games/engine-room/engine.js';
import type { OmegaState } from '../src/games/omega/engine.js';
import { worldStates } from '../src/persistence/schema.js';
import { buildPilotReport } from '../src/pilot/report.js';
import { api, connectPlay, login, startHarness, waitFor, type Harness, type TestPlayer } from './helpers.js';

/** Events: 20–30 people split into crews that all play the same game (docs/events-plan.md). */

describe('splitting into crews', () => {
  it('picks the crew count closest to the wish that keeps every crew within limits', () => {
    expect(crewCount(25, 6, 4, 8)).toBe(4); // 6,6,6,7
    expect(crewCount(30, 6, 4, 8)).toBe(5);
    expect(crewCount(13, 4, 4, 8)).toBe(3); // 5,4,4
    expect(crewCount(9, 6, 4, 8)).toBe(2); // 5,4 (one crew of 9 would be too big)
    expect(crewCount(40, 8, 4, 8)).toBe(5);
    expect(crewCount(7, 8, 4, 8)).toBe(1);
    expect(crewCount(3, 6, 4, 8)).toBeNull();
  });

  it('deals people out so crew sizes differ by at most one, and nobody twice', () => {
    let seed = 7;
    const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    const people = Array.from({ length: 27 }, (_, i) => `p${i}`);
    const crews = splitIntoCrews(people, 4, rand);
    const sizes = crews.map((c) => c.length);
    expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(1);
    expect(new Set(crews.flat()).size).toBe(27);
  });
});

describe('ranking crews', () => {
  const crew = (index: number, standing: Partial<EventStanding> | null): EventCrewView => ({
    index,
    name: `c${index}`,
    members: [],
    gameId: standing ? `g${index}` : null,
    gameStatus: null,
    rank: null,
    standing: standing ? { finished: false, won: null, score: 0, label: '', progress: 0, finishedAt: null, ...standing } : null,
  });

  it('winners first (score, then faster), then losers, then crews still playing', () => {
    const crews = [
      crew(0, { finished: false, score: 900 }),
      crew(1, { finished: true, won: false, score: 500 }),
      crew(2, { finished: true, won: true, score: 40, finishedAt: '2026-11-15T10:05:00Z' }),
      crew(3, { finished: true, won: true, score: 70, finishedAt: '2026-11-15T10:09:00Z' }),
      crew(4, { finished: true, won: true, score: 40, finishedAt: '2026-11-15T10:03:00Z' }),
      crew(5, null),
    ];
    rankCrews(crews);
    expect(crews.map((c) => c.rank)).toEqual([5, 4, 3, 1, 2, null]);
  });
});

let h: Harness;

const NAMES = ['Ann', 'Ben', 'Cy', 'Dee', 'Eve', 'Fay', 'Gus', 'Hal', 'Ida', 'Jon', 'Kit', 'Lou', 'Max'];

async function crowd(n = NAMES.length): Promise<TestPlayer[]> {
  h = await startHarness();
  return Promise.all(NAMES.slice(0, n).map((x) => login(h, x)));
}

const ev = (p: TestPlayer, id: string) => api<EventView>(h, p, 'GET', `/api/events/${id}`);
const post = (p: TestPlayer, id: string, path: string, body?: unknown) => api<EventView>(h, p, 'POST', `/api/events/${id}/${path}`, body ?? {});

describe('an event', { timeout: 30_000 }, () => {
  afterEach(async () => {
    await h.close();
  });

  it('13 people: join, split into 3 crews, move one, start 3 games with the same seed, end', async () => {
    const people = await crowd();
    const [host, ...rest] = people;
    const created = await api<EventView>(h, host!, 'POST', '/api/events', { name: 'Friday Chaos', gameType: 'omega', crewSize: 4 });
    expect(created.status).toBe(201);
    const id = created.body.id;

    // Everyone on the event page hears about changes.
    const watcher = connectPlay(h, rest[0]!);
    let pushes = 0;
    watcher.on('event:changed', () => pushes++);
    expect(await watcher.timeout(3000).emitWithAck('event:watch', { eventId: id })).toEqual({ ok: true });

    for (const p of rest) expect((await post(p, id, 'join')).status).toBe(200);
    expect((await post(rest[0]!, id, 'join')).status).toBe(200); // idempotent
    let view = (await ev(rest[3]!, id)).body;
    expect(view.members).toHaveLength(13);
    expect(view.me).toMatchObject({ isMember: true, isHost: false, crew: null });
    await waitFor(() => pushes >= 12);

    expect((await post(rest[0]!, id, 'split')).status).toBe(403);
    view = (await post(host!, id, 'split')).body;
    expect(view.crews.map((c) => c.members.length).sort()).toEqual([4, 4, 5]);
    expect(view.crews.map((c) => c.name)).toEqual(['Crew Otter', 'Crew Comet', 'Crew Kraken']);

    // Move someone from the crew of five to a crew of four.
    const five = view.crews.find((c) => c.members.length === 5)!;
    const four = view.crews.find((c) => c.members.length === 4)!;
    view = (await post(host!, id, 'move', { userId: five.members[0]!.userId, crew: four.index })).body;
    expect(view.crews[four.index]!.members).toHaveLength(5);
    expect((await post(host!, id, 'move', { userId: five.members[0]!.userId, crew: 9 })).status).toBe(400);

    view = (await post(host!, id, 'start')).body;
    expect(view.status).toBe('running');
    expect(view.crews.every((c) => c.gameId && c.gameStatus === 'active')).toBe(true);
    expect((await post(host!, id, 'start')).status).toBe(409);
    const latecomer = await login(h, 'Zed');
    expect((await post(latecomer, id, 'join')).status).toBe(409);

    // Each player lands in their own crew's game, with exactly their crew.
    for (const p of people) {
      const mine = (await ev(p, id)).body;
      const crew = mine.crews[mine.me.crew!]!;
      expect(mine.me.gameId).toBe(crew.gameId);
      const game = (await api<GameSummary>(h, p, 'GET', `/api/games/${crew.gameId}`)).body;
      expect(game).toMatchObject({ status: 'active', eventId: id, isMember: true, playerCount: crew.members.length });
    }
    const other = view.crews.find((c) => !c.members.some((m) => m.userId === rest[5]!.id))!;
    expect((await api(h, rest[5]!, 'GET', `/api/games/${other.gameId}/state`)).status).toBe(403);

    // Same seed for every crew: same built-in content.
    const seeds = view.crews.map((c) => (h.server.ctx.db.select().from(worldStates).where(eq(worldStates.gameId, c.gameId!)).get()!.state as OmegaState).seed);
    expect(new Set(seeds).size).toBe(1);

    expect((await post(rest[0]!, id, 'end')).status).toBe(403);
    view = (await post(host!, id, 'end')).body;
    expect(view.status).toBe('closed');
    expect(view.crews.every((c) => c.gameStatus === 'closed')).toBe(true);
    const listed = (await api<{ id: string; status: string }[]>(h, rest[2]!, 'GET', '/api/events')).body;
    expect(listed.find((e) => e.id === id)?.status).toBe('closed');
  });

  it('refuses to split too few people, and to start with someone left out', async () => {
    const people = await crowd(9);
    const [host, ...rest] = people;
    const id = (await api<EventView>(h, host!, 'POST', '/api/events', { name: 'Small', gameType: 'engine-room', crewSize: 4, hostPlays: false })).body.id;
    for (const p of rest.slice(0, 2)) await post(p, id, 'join');
    expect((await post(host!, id, 'split')).status).toBe(409); // two players (the host isn't playing)
    for (const p of rest.slice(2)) await post(p, id, 'join');
    let view = (await post(host!, id, 'split')).body;
    expect(view.crews.map((c) => c.members.length)).toEqual([4, 4]);
    expect(view.crews.flatMap((c) => c.members).some((m) => m.userId === host!.id)).toBe(false);
    const late = await login(h, 'Zed');
    await post(late, id, 'join');
    expect((await post(host!, id, 'start')).status).toBe(409); // Zed has no crew
    view = (await post(host!, id, 'move', { userId: late.id, crew: 0 })).body;
    expect(view.crews[0]!.members).toHaveLength(5);
    view = (await post(host!, id, 'start')).body;
    expect(view.status).toBe('running');
    expect(view.me).toMatchObject({ isHost: true, crew: null, gameId: null });
  });

  it('shows each crew how it is doing, and ranks Engine Room crews by result and hull', async () => {
    const people = await crowd(12);
    const [host, ...rest] = people;
    const id = (await api<EventView>(h, host!, 'POST', '/api/events', { name: 'Race', gameType: 'engine-room', crewSize: 4 })).body.id;
    for (const p of rest) await post(p, id, 'join');
    await post(host!, id, 'split');
    let view = (await post(host!, id, 'start')).body;
    expect(view.crews.every((c) => c.standing?.label === 'Getting ready' && c.standing.finished === false)).toBe(true);

    // Three different endings: a win with 80% hull, a win with 40%, a defeat.
    const finish = (gameId: string, phase: 'victory' | 'defeat', hull: number) => {
      const row = h.server.ctx.db.select().from(worldStates).where(eq(worldStates.gameId, gameId)).get()!;
      const state = { ...(row.state as EngineState), phase, hull, shift: phase === 'victory' ? 4 : 2 };
      h.server.ctx.db.update(worldStates).set({ state }).where(eq(worldStates.gameId, gameId)).run();
    };
    const [a, b, c] = view.crews;
    finish(a!.gameId!, 'victory', 40);
    finish(b!.gameId!, 'defeat', 0);
    finish(c!.gameId!, 'victory', 80);
    view = (await ev(rest[0]!, id)).body;
    expect(view.crews.map((x) => x.rank)).toEqual([2, 3, 1]);
    expect(view.crews[2]!.standing).toMatchObject({ finished: true, won: true, label: 'Reached port · hull 80%', progress: 1 });
    expect(view.crews[1]!.standing!.label).toBe('Sank in shift 2');
  });

  it('OMEGA and Alien Survival crews report a standing too', async () => {
    const people = await crowd(8);
    const [host, ...rest] = people;
    for (const gameType of ['omega', 'alien-survival'] as const) {
      const id = (await api<EventView>(h, host!, 'POST', '/api/events', { name: gameType, gameType, crewSize: 4 })).body.id;
      for (const p of rest) await post(p, id, 'join');
      await post(host!, id, 'split');
      const view = (await post(host!, id, 'start')).body;
      for (const c of view.crews) {
        expect(c.standing).toMatchObject({ finished: false, won: null });
        expect(c.standing!.label).toMatch(gameType === 'omega' ? /Round 1|waking up/ : /Day 1 of \d+ · health \d+/);
      }
      await post(host!, id, 'end');
    }
  });

  it('is finished once every crew game is over', async () => {
    const people = await crowd(8);
    const [host, ...rest] = people;
    const id = (await api<EventView>(h, host!, 'POST', '/api/events', { name: 'Quick', gameType: 'alien-survival', crewSize: 4 })).body.id;
    for (const p of rest) await post(p, id, 'join');
    await post(host!, id, 'split');
    const view = (await post(host!, id, 'start')).body;
    for (const c of view.crews) h.server.ctx.lobby.closeAsSystem(c.gameId!, host!.id, 'test');
    expect((await ev(host!, id)).body.status).toBe('finished');
    const report = buildPilotReport(h.server.ctx.db);
    expect(report).toContain('## Events');
    expect(report).toContain('| Quick | alien-survival | 8 | 2 | Crew ');
  });
});
