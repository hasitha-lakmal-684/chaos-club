import { randomUUID } from 'node:crypto';
import { CREATURE_RULES as R, type CreatureActionResponse, type CreatureStateResponse, type GameSummary } from '@chaos-club/shared-contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { CreatureState } from '../src/games/creature-lab/engine.js';
import { loadCreatureLibrary } from '../src/games/creature-lab/library.js';
import { buildPilotReport } from '../src/pilot/report.js';
import { api, login, startHarness, type Harness, type TestPlayer } from './helpers.js';

/** Creature Lab over HTTP: two creatures drawn and decoded, with a manual clock. */

let h: Harness;
beforeEach(async () => {
  h = await startHarness({}, { seed: () => 0, manualCreatureClock: true });
});
afterEach(async () => {
  await h.close();
});

const SCRIBBLE = [{ c: 1, w: 1, p: [20, 20, 150, 200, 280, 40] }];
const FIRST = loadCreatureLibrary()[0]!.commission; // seed 0 picks the first commission
const WORDS = FIRST.words;

async function lab() {
  const players = await Promise.all(['Ann', 'Ben', 'Cy', 'Dee'].map((n) => login(h, n)));
  const created = await api<GameSummary>(h, players[0]!, 'POST', '/api/games', { name: 'Monday Lab', gameType: 'creature-lab' });
  expect(created.status).toBe(201);
  const gameId = created.body.id;
  for (const p of players.slice(1)) await api(h, p, 'POST', `/api/games/${gameId}/join`);
  expect((await api(h, players[0]!, 'POST', `/api/games/${gameId}/start`)).status).toBe(200);
  return { players, gameId };
}

const state = async (p: TestPlayer, gameId: string) => (await api<CreatureStateResponse>(h, p, 'GET', `/api/games/${gameId}/state`)).body;
const act = (p: TestPlayer, gameId: string, body: Record<string, unknown>, actionId = randomUUID()) =>
  api<CreatureActionResponse>(h, p, 'POST', `/api/games/${gameId}/actions`, { actionId, ...body });
const world = (gameId: string) => h.server.ctx.db.query.worldStates.findFirst({ where: (w, { eq }) => eq(w.gameId, gameId) }).sync()!.state as CreatureState;

/** The real word of the part in the spotlight (test-only: read from the server's world). */
function answer(gameId: string): string {
  const s = world(gameId);
  const d = s.deals[s.creature - 1]!;
  const part = d.parts.find((p) => p.part === s.order[s.spot])!;
  return d.options.find((o) => o.word === part.word)!.id;
}

async function decodeAll(players: TestPlayer[], gameId: string, creature: number) {
  for (let i = 0; i < 4; i++) {
    const v = (await state(players[0]!, gameId)).view;
    const spot = v.spotlight!;
    const artistId = v.parts.find((p) => p.part === spot.part)!.artistId;
    const [a, b] = players.filter((p) => p.id !== artistId);
    const optionId = answer(gameId);
    expect((await act(a!, gameId, { type: 'pin', creature, part: spot.part, optionId })).status).toBe(200);
    const locked = await act(b!, gameId, { type: 'pin', creature, part: spot.part, optionId });
    expect(locked.body.view.spotlight).toMatchObject({ stage: 'revealed' });
    h.clock.now += R.revealMs;
    h.server.ctx.creatureLab.tick();
  }
}

describe('Creature Lab over the network', () => {
  it('four players draw in secret, decode two creatures, and get three stars', async () => {
    const { players, gameId } = await lab();
    const first = await state(players[0]!, gameId);
    expect(first.view).toMatchObject({ kind: 'creature-lab', phase: 'drawing', creature: 1, creaturesTotal: 2, source: 'library' });
    expect(first.view.commission?.client).toBe(FIRST.client);

    // Each player sees only their own word and part.
    const mine = await Promise.all(players.map(async (p) => (await state(p, gameId)).me));
    expect(new Set(mine.map((m) => m.part)).size).toBe(4);
    for (const m of mine) expect(WORDS).toContain(m.word);
    const shared = JSON.stringify(first.view);
    for (const m of mine) expect(shared).not.toContain(m.word!);

    // Drawing: a retry is applied once; a second drawing is refused.
    const id = randomUUID();
    expect((await act(players[0]!, gameId, { type: 'draw', creature: 1, strokes: SCRIBBLE }, id)).body.outcome).toBe('applied');
    expect((await act(players[0]!, gameId, { type: 'draw', creature: 1, strokes: SCRIBBLE }, id)).body.outcome).toBe('duplicate');
    expect((await act(players[0]!, gameId, { type: 'draw', creature: 1, strokes: SCRIBBLE })).status).toBe(409);
    expect((await act(players[1]!, gameId, { type: 'draw', creature: 1, strokes: [{ c: 0, w: 0, p: [999, 1] }] })).status).toBe(400);
    // Others can't see Ann's drawing yet.
    expect((await state(players[1]!, gameId)).view.parts.find((p) => p.artistId === players[0]!.id)).toMatchObject({ submitted: true, strokes: null });

    for (const p of players.slice(1)) expect((await act(p, gameId, { type: 'draw', creature: 1, strokes: SCRIBBLE })).status).toBe(200);
    const decoding = (await state(players[1]!, gameId)).view;
    expect(decoding.phase).toBe('decode');
    expect(decoding.options).toHaveLength(6);
    expect(decoding.parts.every((p) => p.strokes?.length === 1)).toBe(true);

    // The artist can't pin their own part.
    const spot = decoding.spotlight!;
    const artist = players.find((p) => p.id === decoding.parts.find((x) => x.part === spot.part)!.artistId)!;
    expect((await act(artist, gameId, { type: 'pin', creature: 1, part: spot.part, optionId: 'o1' })).status).toBe(403);
    expect((await act(artist, gameId, { type: 'react', creature: 1, part: spot.part, reaction: 'agony' })).status).toBe(200);

    await decodeAll(players, gameId, 1);
    expect((await state(players[0]!, gameId)).view).toMatchObject({ phase: 'review', score: { decoded: 4, total: 4 } });
    expect((await act(players[2]!, gameId, { type: 'next', creature: 1 })).status).toBe(200);
    for (const p of players) expect((await act(p, gameId, { type: 'draw', creature: 2, strokes: SCRIBBLE })).status).toBe(200);
    await decodeAll(players, gameId, 2);

    // The finale: creature 1 applies, everyone answers, everyone votes.
    expect((await state(players[0]!, gameId)).view).toMatchObject({ phase: 'interview', interview: { stage: 'apply', job: FIRST.job.title } });
    expect((await act(players[1]!, gameId, { type: 'apply', creature: 2, pick: 1 })).status).toBe(200);
    for (const [i, p] of players.entries()) {
      const me = (await state(p, gameId)).me;
      expect(FIRST.job.questions).toContain(me.question);
      expect((await act(p, gameId, { type: 'answer', creature: 2, text: `Answer from ${p.name} #${i}` })).status).toBe(200);
    }
    const voting = (await state(players[0]!, gameId)).view.interview!;
    expect(voting.stage).toBe('vote');
    expect(voting.answers).toHaveLength(4);
    for (const p of players) {
      const target = p.id === players[0]!.id ? players[1]! : players[0]!;
      expect((await act(p, gameId, { type: 'vote', creature: 2, userId: target.id })).status).toBe(200);
    }

    const done = (await state(players[0]!, gameId)).view;
    expect(done.outcome!.verdict).toMatchObject({ applicant: 1, hired: true, best: { name: 'Ann', votes: 3 } });
    expect(done).toMatchObject({ phase: 'done', outcome: { stars: 3, decoded: 8, total: 8 } });
    expect(done.history).toHaveLength(2);
    const games = await api<GameSummary[]>(h, players[0]!, 'GET', '/api/games');
    expect(games.body.find((g) => g.id === gameId)!.status).toBe('finished');
    expect(h.server.ctx.games.standing(gameId)).toMatchObject({ finished: true, won: true, label: '8 of 8 parts decoded · ★★★' });
    const report = buildPilotReport(h.server.ctx.db);
    expect(report).toContain('| Monday Lab | creature-lab | 4 | victory |');
    expect(report).toContain('## Creature Lab');
    expect(report).toMatch(/\| Monday Lab \| 4 \| ★★★, hired \| library \| 4\/4 · 4\/4 \| [\d.]+ \/ [\d.]+ \| 0 \| 0 \| 0 \| 1 \| 4 \/ 4 \| 0 guides \| \d+ \|/);

    // The gallery: both creatures for the players, nothing for someone who wasn't there.
    const gallery = await api<{ gameName: string; creature: number; name: string | null }[]>(h, players[2]!, 'GET', '/api/creature-lab/gallery');
    expect(gallery.body.map((g) => [g.gameName, g.creature])).toEqual([
      ['Monday Lab', 2],
      ['Monday Lab', 1],
    ]);
    expect(gallery.body[0]!.name).toMatch(/^The /);
    const stranger = await login(h, 'Zed');
    expect((await api<unknown[]>(h, stranger, 'GET', '/api/creature-lab/gallery')).body).toEqual([]);
  });

  it('drawing time runs out on the clock; outsiders get nothing', async () => {
    const { players, gameId } = await lab();
    await act(players[0]!, gameId, { type: 'draw', creature: 1, strokes: SCRIBBLE });
    h.clock.now += R.drawMs;
    h.server.ctx.creatureLab.tick();
    const v = (await state(players[0]!, gameId)).view;
    expect(v.phase).toBe('decode');
    expect(v.parts.filter((p) => p.strokes?.length === 0)).toHaveLength(3); // stumps
    const outsider = await login(h, 'Zed');
    expect((await api(h, outsider, 'GET', `/api/games/${gameId}/state`)).status).toBe(403);
    expect((await api(h, players[1]!, 'POST', `/api/games/${gameId}/agent/briefing`, {})).status).toBe(409);
  });

  it('survives a host restart mid-drawing, with time given back', async () => {
    const { players, gameId } = await lab();
    await act(players[0]!, gameId, { type: 'draw', creature: 1, strokes: SCRIBBLE });
    h.clock.now += R.drawMs + 60_000; // the host was down past the deadline
    await h.restart();
    const s = world(gameId);
    expect(s.phase).toBe('drawing');
    expect(s.deadline).toBe(h.clock.now + 15_000);
    expect((await state(players[0]!, gameId)).me.submitted).toBe(true);
    expect((await act(players[1]!, gameId, { type: 'draw', creature: 1, strokes: SCRIBBLE })).status).toBe(200);
  });
});
