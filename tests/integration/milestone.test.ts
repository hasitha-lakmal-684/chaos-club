/**
 * First milestone (CLAUDE.md §19), minus the real AI runtime:
 * one host, four players, four independently paired bridges, each gets a different task,
 * results flow back, and the crew pools their findings.
 */
import type { LobbySnapshot, PlayerTaskView, SharedFinding } from '@chaos-club/shared-contracts';
import { afterEach, describe, expect, it } from 'vitest';
import { BridgeClient } from '../../apps/agent-bridge/src/connection/bridge-client.js';
import { MockProvider } from '../../apps/agent-bridge/src/providers/mock-provider.js';
import { api, connectPlay, createCrew, login, pairBridge, startHarness, waitFor, type Harness } from '../../apps/game-server/test/helpers.js';

let h: Harness | undefined;
const clients: BridgeClient[] = [];
afterEach(async () => {
  await Promise.all(clients.map((c) => c.stop()));
  clients.length = 0;
  await h?.close();
});

describe('first milestone', () => {
  it('four players with four bridges complete different tasks and share findings', async () => {
    // The real clock is needed here: bridges compare deadlines with Date.now().
    h = await startHarness({}, { now: Date.now });
    const harness = h;
    const players = await Promise.all(['Ann', 'Ben', 'Cy', 'Dee'].map((n) => login(harness, n)));
    const game = await createCrew(harness, players, 'Milestone Run');

    const plays = players.map((p) => connectPlay(harness, p));
    const snapshots: (LobbySnapshot | undefined)[] = [];
    const updates: PlayerTaskView[][] = players.map(() => []);
    const shared: SharedFinding[][] = players.map(() => []);
    plays.forEach((s, i) => {
      s.on('lobby:state', (snap) => (snapshots[i] = snap));
      s.on('task:update', (v) => updates[i]!.push(v));
      s.on('finding:shared', (f) => shared[i]!.push(f));
    });
    await Promise.all(plays.map((s) => new Promise((r) => s.emit('lobby:watch', { gameId: game.id }, r))));

    // Each player pairs their own bridge and starts it.
    for (const p of players) {
      const { token } = await pairBridge(harness, p, `${p.name}-laptop`);
      const client = new BridgeClient({
        host: harness.url,
        token,
        provider: new MockProvider({ latencyMs: 30 }),
        reconnectionDelayMs: 50,
      });
      clients.push(client);
      client.start();
    }
    // Everyone sees four online players with ready agents.
    await waitFor(() =>
      snapshots.every((s) => s?.players.length === 4 && s.players.every((p) => p.presence === 'online' && p.agent.available)),
    );

    await api(harness, players[0]!, 'POST', `/api/games/${game.id}/start`);
    const dispatched = await api<{ taskCount: number }>(harness, players[0]!, 'POST', `/api/games/${game.id}/survey`);
    expect(dispatched.body.taskCount).toBe(4);

    // Every player's own agent completes their own task.
    const finals = await waitFor(() => {
      const done = updates.map((u) => u.find((v) => v.status === 'completed'));
      return done.every(Boolean) ? (done as PlayerTaskView[]) : null;
    }, 5000);
    expect(new Set(finals.map((f) => f.title)).size).toBe(4);
    expect(finals.every((f) => f.source === 'agent')).toBe(true);

    // The crew pools what they found.
    for (let i = 0; i < 4; i++) {
      await api(harness, players[i]!, 'POST', `/api/games/${game.id}/tasks/${finals[i]!.taskId}/share`);
    }
    await waitFor(() => shared.every((s) => s.length === 4));
    expect(shared[3]!.map((f) => f.displayName).sort()).toEqual(['Ann', 'Ben', 'Cy', 'Dee']);
  });
});
