/**
 * OMEGA end to end with real bridge clients and the simulated (mock) OMEGA: four players, the
 * host's bridge plays OMEGA, the team decides in free text, the host restarts mid-game and the
 * bridges come back by themselves, and the team finishes the mission.
 */
import { randomUUID } from 'node:crypto';
import type { GameSummary, OmegaActionResponse, OmegaStateResponse, OmegaView } from '@chaos-club/shared-contracts';
import { afterEach, describe, expect, it } from 'vitest';
import { BridgeClient } from '../../apps/agent-bridge/src/connection/bridge-client.js';
import { MOCK_OMEGA_SCENARIO } from '../../apps/agent-bridge/src/providers/mock-omega.js';
import { MockProvider } from '../../apps/agent-bridge/src/providers/mock-provider.js';
import { parseScenario } from '../../apps/game-server/src/games/omega/validation.js';
import { api, login, pairBridge, startHarness, waitFor, type Harness, type TestPlayer } from '../../apps/game-server/test/helpers.js';

let h: Harness | undefined;
const clients: BridgeClient[] = [];
afterEach(async () => {
  await Promise.all(clients.map((c) => c.stop()));
  clients.length = 0;
  await h?.close();
});

describe('OMEGA milestone', () => {
  it("the bridge's simulated OMEGA scenario passes the host's fairness validator", () => {
    expect(parseScenario(MOCK_OMEGA_SCENARIO)).toMatchObject({ ok: true });
  });

  it('the host bridge runs OMEGA, the team plays in free text, and everything survives a host restart', async () => {
    h = await startHarness({ omegaLinkWaitMs: 0 }, { now: Date.now });
    const harness = h;
    const players = await Promise.all(['Ann', 'Ben', 'Cy', 'Dee'].map((n) => login(harness, n)));
    for (const p of players) {
      const { token } = await pairBridge(harness, p, `${p.name}-laptop`);
      const client = new BridgeClient({ host: harness.url, token, provider: new MockProvider({ latencyMs: 20 }), reconnectionDelayMs: 50 });
      clients.push(client);
      client.start();
    }
    await waitFor(() => players.every((p) => harness.server.ctx.bridges.getReady(p.id)));

    const created = await api<GameSummary>(harness, players[0]!, 'POST', '/api/games', { name: 'Operation Rehearsal', gameType: 'omega' });
    const gameId = created.body.id;
    for (const p of players.slice(1)) await api(harness, p, 'POST', `/api/games/${gameId}/join`);
    await api(harness, players[0]!, 'POST', `/api/games/${gameId}/start`);

    const view = async (p: TestPlayer) => (await api<OmegaStateResponse>(harness, p, 'GET', `/api/games/${gameId}/state`)).body;
    const ready = (v: OmegaView) => !v.omegaThinking;
    let v = (await waitFor(async () => {
      const s = await view(players[1]!);
      return ready(s.view) ? s : null;
    })).view;
    expect(v).toMatchObject({ phase: 'investigation', freeTextAllowed: true, omega: { codename: MOCK_OMEGA_SCENARIO.codename } });

    /** Submit a plan naming the keywords from everyone's intel (the simulated judge looks for them). */
    const play = async (p: TestPlayer) => {
      const intel = (await Promise.all(players.map(view))).flatMap((s) => s.me.intel).join(' ');
      const words = [...intel.matchAll(/(?:mentions the|the word|when the) (\w+)/g)].map((m) => m[1]).join(', ');
      const before = (await view(p)).view;
      const res = await api<OmegaActionResponse>(harness, p, 'POST', `/api/games/${gameId}/actions`, {
        actionId: randomUUID(),
        type: 'decide',
        step: before.step,
        text: `Talk about the ${words} and do all of it at once.`,
      });
      expect(res.status).toBe(200);
      return waitFor(async () => {
        const s = (await view(p)).view;
        return s.rounds.length > before.rounds.length && ready(s) ? s : null;
      });
    };

    v = await play(players[1]!);
    expect(v.rounds[0]).toMatchObject({ tier: 'success', protocolAfter: 1, weaknessFound: MOCK_OMEGA_SCENARIO.weaknesses[0]!.name });

    // The host restarts cleanly. Bridges reconnect on their own and OMEGA carries on.
    await harness.restart();
    await waitFor(() => players.every((p) => harness.server.ctx.bridges.getReady(p.id)), 5000);
    v = await play(players[2]!);
    v = await play(players[3]!);
    expect(v).toMatchObject({ phase: 'confrontation', protocol: 3, weaknessesFound: 3 });

    const core = v.final!.candidates.find((c) => c.name === MOCK_OMEGA_SCENARIO.core.name)!;
    const won = await api<OmegaActionResponse>(harness, players[0]!, 'POST', `/api/games/${gameId}/actions`, {
      actionId: randomUUID(),
      type: 'confront',
      step: v.step,
      candidateId: core.id,
    });
    expect(won.body.view).toMatchObject({ phase: 'victory', dossier: { source: 'ai' } });
  });
});
