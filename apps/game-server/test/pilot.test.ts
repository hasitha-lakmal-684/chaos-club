import { randomUUID } from 'node:crypto';
import type { ActionResponse, GameStateResponse } from '@chaos-club/shared-contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { connectionEvents } from '../src/persistence/schema.js';
import { buildPilotReport } from '../src/pilot/report.js';
import { api, connectPlay, createCrew, login, once, startHarness, waitFor, type Harness } from './helpers.js';

let h: Harness;
beforeEach(async () => {
  h = await startHarness();
});
afterEach(async () => {
  await h.close();
});

describe('pilot report', () => {
  it('covers duration, participation, AI reliability, connections, host resources and feedback', async () => {
    const players = await Promise.all(['Ann', 'Ben', 'Cy', 'Dee'].map((n) => login(h, n)));
    const game = await createCrew(h, players, 'Pilot Run 1');
    const sock = connectPlay(h, players[0]!);
    await once(sock, 'connect');
    await api(h, players[0]!, 'POST', `/api/games/${game.id}/start`);

    // A careless crew loses in two days (a finished game with a duration).
    const plans = [
      { source: 'crater-pool', treatment: 'none', expedition: 'whole-crew' },
      { shelter: 'cave-mouth', seal: 'none', power: 'generator' },
    ];
    for (const plan of plans) {
      for (const p of players) {
        const s = (await api<GameStateResponse>(h, p, 'GET', `/api/games/${game.id}/state`)).body;
        await api(h, p, 'POST', `/api/games/${game.id}/actions`, { actionId: randomUUID(), type: 'share-clue', clueId: s.me.clues[0]!.clueId });
      }
      const res = await api<ActionResponse>(h, players[0]!, 'POST', `/api/games/${game.id}/actions`, { actionId: randomUUID(), type: 'propose', choices: plan });
      const pid = res.body.crew.challenge.proposals.at(-1)!.proposalId;
      let crew = res.body.crew;
      for (const p of players) if (crew.phase === 'challenge') crew = (await api<ActionResponse>(h, p, 'POST', `/api/games/${game.id}/actions`, { actionId: randomUUID(), type: 'vote', proposalId: pid })).body.crew;
      for (const p of players) if (crew.phase === 'debrief') crew = (await api<ActionResponse>(h, p, 'POST', `/api/games/${game.id}/actions`, { actionId: randomUUID(), type: 'ready' })).body.crew;
    }
    await api(h, players[0]!, 'POST', `/api/games/${game.id}/feedback`, { fun: 5, difficulty: 4, collaboration: 5, comment: 'Chaotic in the best way' });
    await api(h, players[1]!, 'POST', `/api/games/${game.id}/feedback`, { fun: 3, difficulty: 4, collaboration: 3 });

    sock.disconnect();
    h.server.ctx.metrics.sample(3);
    await waitFor(() => h.server.ctx.db.select().from(connectionEvents).all().some((e) => e.event === 'disconnect'));

    const report = buildPilotReport(h.server.ctx.db);
    expect(report).toContain('# Chaos Club: internal pilot report');
    expect(report).toMatch(/\| Pilot Run 1 \| alien-survival \| 4 \| defeat \| 2 \| 0 \/ 0 \/ 2 \|/);
    expect(report).toContain('## Participation balance');
    expect(report).toMatch(/\*\*Pilot Run 1\*\*: Ann \d+%/);
    expect(report).toContain('## AI reliability and latency');
    expect(report).toMatch(/Browsers\*\*: \d+ connects/);
    expect(report).toMatch(/Memory \(RSS\) avg \d+ MB/);
    expect(report).toContain('2 responses. Fun 4.0 / 5 · Difficulty 4.0 / 5');
    expect(report).toContain('> Chaotic in the best way (Ann)');
  });
});
