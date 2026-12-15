import { randomUUID } from 'node:crypto';
import type { ActionResponse, CrewView, GameStateResponse, GameSummary } from '@chaos-club/shared-contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { listEvents } from '../src/persistence/events.js';
import { api, connectPlay, createCrew, login, startHarness, waitFor, type Harness, type TestPlayer } from './helpers.js';

const BEST = { source: 'frozen-stream', treatment: 'magnet', expedition: 'two-quick' };

let h: Harness;
beforeEach(async () => {
  h = await startHarness();
});
afterEach(async () => {
  await h.close();
});

interface Seat {
  player: TestPlayer;
  state: GameStateResponse;
}

async function launched(names = ['Ann', 'Ben', 'Cy', 'Dee']) {
  const players = await Promise.all(names.map((n) => login(h, n)));
  const game = await createCrew(h, players);
  expect((await api(h, players[0]!, 'POST', `/api/games/${game.id}/start`)).status).toBe(200);
  const seats: Seat[] = [];
  for (const p of players) {
    const res = await api<GameStateResponse>(h, p, 'GET', `/api/games/${game.id}/state`);
    expect(res.status).toBe(200);
    seats.push({ player: p, state: res.body });
  }
  const byRole = (role: string) => seats.find((s) => s.state.me.role.id === role)!;
  return { players, game, seats, byRole };
}

function action(h: Harness, p: TestPlayer, gameId: string, body: Record<string, unknown>) {
  return api<ActionResponse & { error?: { code: string; message: string } }>(h, p, 'POST', `/api/games/${gameId}/actions`, {
    actionId: randomUUID(),
    ...body,
  });
}

async function shareFirstClue(gameId: string, seat: Seat) {
  const res = await action(h, seat.player, gameId, { type: 'share-clue', clueId: seat.state.me.clues[0]!.clueId });
  expect(res.status).toBe(200);
  return res;
}

describe('game world', () => {
  it('creates the world at launch with distinct private roles for each player', async () => {
    const { seats } = await launched();
    const roles = seats.map((s) => s.state.me.role.id).sort();
    expect(roles).toEqual(['commander', 'engineer', 'explorer', 'scientist']);
    const crew = seats[0]!.state.crew;
    expect(crew.phase).toBe('challenge');
    expect(crew.challenge.title).toBe('Clean Water');
    expect(crew.resources).toMatchObject({ water: 20, oxygen: 60 });
  });

  it("never reveals another player's unshared clues", async () => {
    const { seats } = await launched();
    for (const viewer of seats) {
      const body = JSON.stringify(viewer.state);
      for (const other of seats) {
        if (other === viewer) continue;
        for (const clue of other.state.me.clues) expect(body).not.toContain(clue.text);
      }
    }
  });

  it('denies outsiders and reports a lobby that has not launched', async () => {
    const players = await Promise.all(['Ann', 'Ben'].map((n) => login(h, n)));
    const game = await createCrew(h, players);
    expect((await api(h, players[0]!, 'GET', `/api/games/${game.id}/state`)).status).toBe(404);
    const { game: live } = await launched(['Cy', 'Dee', 'Eve', 'Fay']);
    expect((await api(h, players[0]!, 'GET', `/api/games/${live.id}/state`)).status).toBe(403);
    expect((await action(h, players[0]!, live.id, { type: 'share-clue', clueId: 'sci-ferrozine' })).status).toBe(403);
  });
});

describe('playing the Clean Water challenge', () => {
  it('needs three roles to share before a majority vote resolves it as a team success', async () => {
    const { game, seats, byRole } = await launched();
    const sockets = seats.map((s) => connectPlay(h, s.player));
    await Promise.all(sockets.map((s) => new Promise((r) => s.emit('lobby:watch', { gameId: game.id }, r))));
    const broadcasts: CrewView[] = [];
    sockets[0]!.on('game:state', (c) => broadcasts.push(c));

    const cmd = byRole('commander');
    const proposal = await action(h, cmd.player, game.id, { type: 'propose', choices: BEST });
    const proposalId = proposal.body.crew.challenge.proposals[0]!.proposalId;

    // Voting is locked until the Scientist, Engineer and Explorer have shared.
    const early = await action(h, cmd.player, game.id, { type: 'vote', proposalId });
    expect(early.status).toBe(409);
    for (const role of ['scientist', 'engineer', 'explorer']) await shareFirstClue(game.id, byRole(role));

    const voters = seats.slice(0, 3);
    let last: ActionResponse | undefined;
    for (const v of voters) last = (await action(h, v.player, game.id, { type: 'vote', proposalId })).body;
    expect(last!.crew.phase).toBe('debrief');
    expect(last!.crew.challenge.outcome).toMatchObject({ tier: 'success' });
    expect(last!.crew.resources).toMatchObject({ water: 70 });

    // Everyone watching got live updates, ending in the resolved state.
    await waitFor(() => broadcasts.at(-1)?.phase === 'debrief');
    expect(broadcasts.map((b) => b.version)).toEqual([...broadcasts.map((b) => b.version)].sort((a, b) => a - b));

    // Day 1 is done, but the campaign goes on.
    expect((await api<GameSummary>(h, seats[0]!.player, 'GET', `/api/games/${game.id}`)).body.status).toBe('active');
    const types = listEvents(h.server.ctx.db, game.id).map((e) => e.type);
    expect(types).toContain('world.started');
    expect(types.filter((t) => t === 'clue.shared')).toHaveLength(3);
    expect(types).toContain('challenge.resolved');
    expect(types).not.toContain('game.finished');

    // No more actions once resolved.
    const cmdClue = byRole('commander').state.me.clues[0]!.clueId;
    expect((await action(h, byRole('commander').player, game.id, { type: 'share-clue', clueId: cmdClue })).status).toBe(409);
  });

  it('rejects malformed and illegal actions without changing the world', async () => {
    const { game, seats, byRole } = await launched();
    const before = seats[0]!.state.crew.version;
    const sci = byRole('scientist');
    const eng = byRole('engineer');
    expect((await action(h, sci.player, game.id, { type: 'teleport' })).status).toBe(400);
    expect((await action(h, sci.player, game.id, { type: 'share-clue', clueId: 'sci-ferrozine', admin: true })).status).toBe(400);
    expect((await action(h, eng.player, game.id, { type: 'share-clue', clueId: sci.state.me.clues[0]!.clueId })).status).toBe(400);
    expect((await action(h, sci.player, game.id, { type: 'propose', choices: { source: 'frozen-stream' } })).status).toBe(400);
    const now = await api<GameStateResponse>(h, sci.player, 'GET', `/api/games/${game.id}/state`);
    expect(now.body.crew.version).toBe(before);
    expect(listEvents(h.server.ctx.db, game.id).filter((e) => e.type === 'clue.shared')).toHaveLength(0);
  });

  it('applies a retried action only once', async () => {
    const { game, byRole } = await launched();
    const sci = byRole('scientist');
    const body = { actionId: randomUUID(), type: 'share-clue', clueId: sci.state.me.clues[0]!.clueId };
    const first = await api<ActionResponse>(h, sci.player, 'POST', `/api/games/${game.id}/actions`, body);
    const second = await api<ActionResponse>(h, sci.player, 'POST', `/api/games/${game.id}/actions`, body);
    expect(first.body.outcome).toBe('applied');
    expect(second.body.outcome).toBe('duplicate');
    expect(second.body.crew.version).toBe(first.body.crew.version);
    expect(listEvents(h.server.ctx.db, game.id).filter((e) => e.type === 'clue.shared')).toHaveLength(1);
  });

  it('handles simultaneous votes: exactly one resolution', async () => {
    const { game, seats, byRole } = await launched();
    for (const role of ['scientist', 'engineer', 'explorer']) await shareFirstClue(game.id, byRole(role));
    const proposal = await action(h, seats[0]!.player, game.id, { type: 'propose', choices: BEST });
    const proposalId = proposal.body.crew.challenge.proposals[0]!.proposalId;
    const results = await Promise.all(seats.map((s) => action(h, s.player, game.id, { type: 'vote', proposalId })));
    // Three votes resolve it; the fourth arrives after and is refused.
    expect(results.filter((r) => r.status === 200)).toHaveLength(3);
    expect(results.filter((r) => r.status === 409)).toHaveLength(1);
    expect(listEvents(h.server.ctx.db, game.id).filter((e) => e.type === 'challenge.resolved')).toHaveLength(1);
  });

  it('survives a host restart mid-challenge and carries on', async () => {
    const { game, seats, byRole } = await launched();
    for (const role of ['scientist', 'engineer']) await shareFirstClue(game.id, byRole(role));
    const proposal = await action(h, seats[1]!.player, game.id, { type: 'propose', choices: BEST });
    const proposalId = proposal.body.crew.challenge.proposals[0]!.proposalId;

    await h.restart();

    const after = await api<GameStateResponse>(h, seats[0]!.player, 'GET', `/api/games/${game.id}/state`);
    expect(after.body.crew.challenge.sharedClues).toHaveLength(2);
    expect(after.body.crew.challenge.proposals).toHaveLength(1);
    expect(after.body.me.role.id).toBe(seats[0]!.state.me.role.id);

    await shareFirstClue(game.id, byRole('explorer'));
    let last: ActionResponse | undefined;
    for (const s of seats.slice(0, 3)) last = (await action(h, s.player, game.id, { type: 'vote', proposalId })).body;
    expect(last!.crew.challenge.outcome?.tier).toBe('success');
  });
});
