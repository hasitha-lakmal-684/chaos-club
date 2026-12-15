import { randomUUID } from 'node:crypto';
import type { GameSummary } from '@chaos-club/shared-contracts';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { listEvents } from '../src/persistence/events.js';
import { agentTasks } from '../src/persistence/schema.js';
import { api, login, startHarness, type Harness, type TestPlayer } from './helpers.js';

/** The host ends a game that is open or in play; it moves to everyone's past games. */

let h: Harness;
beforeEach(async () => {
  h = await startHarness({ omegaLinkWaitMs: 0 }, { seed: () => 1234 });
});
afterEach(async () => {
  await h.close();
});

async function team(gameType: 'omega' | 'alien-survival' = 'omega', start = false) {
  const players = await Promise.all(['Ann', 'Ben', 'Cy', 'Dee'].map((x) => login(h, x)));
  const created = await api<GameSummary>(h, players[0]!, 'POST', '/api/games', { name: 'Stale game', gameType });
  for (const p of players.slice(1)) await api(h, p, 'POST', `/api/games/${created.body.id}/join`);
  if (start) expect((await api(h, players[0]!, 'POST', `/api/games/${created.body.id}/start`)).status).toBe(200);
  return { players, gameId: created.body.id };
}

const listed = async (p: TestPlayer, gameId: string) => (await api<GameSummary[]>(h, p, 'GET', '/api/games')).body.find((g) => g.id === gameId);

describe('ending a game', () => {
  it('only the host can end it; it then shows as ended for members and leaves the open list for others', async () => {
    const { players, gameId } = await team();
    const outsider = await login(h, 'Zed');
    expect(await listed(outsider, gameId)).toBeDefined(); // open lobby: anyone sees it

    const refused = await api(h, players[1]!, 'POST', `/api/games/${gameId}/close`);
    expect(refused.status).toBe(403);

    const ended = await api<GameSummary>(h, players[0]!, 'POST', `/api/games/${gameId}/close`);
    expect(ended.status).toBe(200);
    expect(ended.body.status).toBe('closed');
    expect((await listed(players[2]!, gameId))?.status).toBe('closed');
    expect(await listed(outsider, gameId)).toBeUndefined();

    const again = await api(h, players[0]!, 'POST', `/api/games/${gameId}/close`);
    expect(again.status).toBe(409);
    const closed = listEvents(h.server.ctx.db, gameId).filter((e) => e.type === 'game.closed');
    expect(closed).toHaveLength(1);
    expect(closed[0]!.payload).toMatchObject({ reason: 'ended-by-host', was: 'lobby' });

    // Nobody can join an ended game.
    expect((await api(h, outsider, 'POST', `/api/games/${gameId}/join`)).status).toBe(409);
  });

  it('ending a game in play refuses further moves and cancels open agent work', async () => {
    const { players, gameId } = await team('omega', true);
    const [task] = h.server.ctx.tasks.createTasks(
      gameId,
      [{ userId: players[1]!.id, taskType: 'role-briefing', title: 'Briefing', instructions: 'x', context: {} }],
      players[1]!.id,
      'briefing.requested',
    );

    expect((await api(h, players[0]!, 'POST', `/api/games/${gameId}/close`)).status).toBe(200);

    const row = h.server.ctx.db.select().from(agentTasks).where(eq(agentTasks.id, task!.id)).get()!;
    expect(row.status).toBe('cancelled');
    const move = await api(h, players[2]!, 'POST', `/api/games/${gameId}/actions`, { actionId: randomUUID(), type: 'share-intel' });
    expect(move.status).toBe(409);
    expect(JSON.stringify(move.body)).toMatch(/ended this game/);
    // The state can still be read, for the record.
    expect((await api(h, players[3]!, 'GET', `/api/games/${gameId}/state`)).status).toBe(200);
  });
});
