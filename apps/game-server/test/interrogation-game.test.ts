import { randomUUID } from 'node:crypto';
import type { GameSummary, InterrogationActionResponse, InterrogationStateResponse } from '@chaos-club/shared-contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildPilotReport } from '../src/pilot/report.js';
import { api, login, startHarness, type Harness, type TestPlayer } from './helpers.js';

/** The Interrogation over HTTP: a built-in case played to the end. */

let h: Harness;
beforeEach(async () => {
  h = await startHarness({}, { seed: () => 0 });
});
afterEach(async () => {
  await h.close();
});

async function caseFile() {
  const players = await Promise.all(['Ann', 'Ben', 'Cy', 'Dee'].map((n) => login(h, n)));
  const created = await api<GameSummary>(h, players[0]!, 'POST', '/api/games', { name: 'Bake-Off Case', gameType: 'interrogation' });
  expect(created.status).toBe(201);
  const gameId = created.body.id;
  for (const p of players.slice(1)) await api(h, p, 'POST', `/api/games/${gameId}/join`);
  expect((await api(h, players[0]!, 'POST', `/api/games/${gameId}/start`)).status).toBe(200);
  return { players, gameId };
}

const state = async (p: TestPlayer, gameId: string) => (await api<InterrogationStateResponse>(h, p, 'GET', `/api/games/${gameId}/state`)).body;
const act = (p: TestPlayer, gameId: string, body: Record<string, unknown>, actionId = randomUUID()) =>
  api<InterrogationActionResponse>(h, p, 'POST', `/api/games/${gameId}/actions`, { actionId, ...body });

describe('The Interrogation over the network', () => {
  it('four detectives question, share, and solve the built-in case with three stars', async () => {
    const { players, gameId } = await caseFile();
    const [ann, ben, cy, dee] = players as [TestPlayer, TestPlayer, TestPlayer, TestPlayer];
    const first = await state(ann, gameId);
    expect(first.view).toMatchObject({ kind: 'interrogation', phase: 'interview', round: 1, questionsLeft: 8, aiMode: false });
    expect(first.view.suspects).toHaveLength(4);

    // Hands are private: the shared view only has counts; each player only sees their own cards.
    const hands = await Promise.all(players.map(async (p) => (await state(p, gameId)).me.hand));
    expect(hands.flat()).toHaveLength(14);
    expect(JSON.stringify(first.view)).not.toContain(hands[1]![0]!.text);
    expect(first.view.outcome).toBeNull();
    expect(JSON.stringify(first.view)).not.toContain('locker'); // no secrets before the end

    const whoHas = (id: string) => players[hands.findIndex((h) => h.some((c) => c.id === id))]!;
    const asked = await act(whoHas('e2'), gameId, { type: 'ask', suspectId: 's3', topic: 'alibi', evidenceId: 'e2' });
    expect(asked.status).toBe(200);
    expect(asked.body.view.suspects.find((s) => s.id === 's3')).toMatchObject({ cracked: true, stress: 3 });
    expect(asked.body.view.transcript.at(-1)).toMatchObject({ cracked: true, shownEvidence: { id: 'e2' } });

    // Share the two key cards, then three rounds, then the accusation.
    for (const id of ['e3', 'e4']) expect((await act(whoHas(id), gameId, { type: 'share', evidenceId: id })).status).toBe(200);
    for (let r = 1; r <= 3; r++) expect((await act(ben, gameId, { type: 'end-round', round: r })).status).toBe(200);
    const proposed = await act(cy, gameId, { type: 'propose', suspectId: 's3', motiveId: 'm2', evidenceIds: ['e3', 'e4'] });
    expect(proposed.body.view.accusation).toMatchObject({ proposedBy: 'Cy', needed: 2, confirmedBy: ['Cy'] });
    const done = await act(dee, gameId, { type: 'confirm', proposalId: proposed.body.view.accusation!.proposalId });
    expect(done.body.view.phase).toBe('solved');
    expect(done.body.view.outcome).toMatchObject({ solved: true, stars: 3, culpritId: 's3' });
    expect(done.body.view.outcome!.secrets).toHaveLength(4);

    const games = await api<GameSummary[]>(h, ann, 'GET', '/api/games');
    expect(games.body.find((g) => g.id === gameId)!.status).toBe('finished');
    const report = buildPilotReport(h.server.ctx.db);
    expect(report).toContain('| Bake-Off Case | interrogation | 4 | victory | 3 | 1 / 0 / 0 |');
    expect(report).toContain('## The Interrogation');
    expect(report).toContain('| Bake-Off Case | 4 | solved ★★★ | library | 0 / 1 | 1 | n/a | 0 | no | after round 3 |');
    expect(h.server.ctx.games.standing(gameId)).toMatchObject({ finished: true, won: true, label: 'Case solved · ★★★' });
  });

  it('applies a retried action once; refuses wrong moves; outsiders get nothing', async () => {
    const { players, gameId } = await caseFile();
    const id = randomUUID();
    expect((await act(players[0]!, gameId, { type: 'ask', suspectId: 's1', topic: 'others' }, id)).body.outcome).toBe('applied');
    expect((await act(players[0]!, gameId, { type: 'ask', suspectId: 's1', topic: 'others' }, id)).body.outcome).toBe('duplicate');
    expect((await state(players[0]!, gameId)).view.questionsLeft).toBe(7);
    expect((await act(players[0]!, gameId, { type: 'ask', suspectId: 's1', question: 'Typed, but there is no AI' })).status).toBe(400);
    expect((await act(players[0]!, gameId, { type: 'confirm', proposalId: 99 })).status).toBe(409); // nothing proposed
    const outsider = await login(h, 'Zed');
    expect((await api(h, outsider, 'GET', `/api/games/${gameId}/state`)).status).toBe(403);
    expect((await api(h, players[1]!, 'POST', `/api/games/${gameId}/agent/briefing`, {})).status).toBe(409);
  });
});
