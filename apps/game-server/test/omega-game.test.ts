import { randomUUID } from 'node:crypto';
import type { GameSummary, OmegaActionResponse, OmegaStateResponse, OmegaTier, OmegaView } from '@chaos-club/shared-contracts';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { decisionStep, OPTION_IDS, type OmegaState } from '../src/games/omega/engine.js';
import { listEvents } from '../src/persistence/events.js';
import { worldStates } from '../src/persistence/schema.js';
import { buildPilotReport } from '../src/pilot/report.js';
import { api, connectPlay, login, startHarness, waitFor, type Harness, type TestPlayer } from './helpers.js';

/**
 * OMEGA over HTTP and sockets without any AI: the built-in library and fixed options.
 * (Bridges, failover and free text: omega-link.test.ts.)
 */

let h: Harness;
beforeEach(async () => {
  h = await startHarness({ omegaLinkWaitMs: 0 }, { seed: () => 1234 });
});
afterEach(async () => {
  await h.close();
});

async function mission(n = 4) {
  const players = await Promise.all(['Ann', 'Ben', 'Cy', 'Dee', 'Eve', 'Fay'].slice(0, n).map((x) => login(h, x)));
  const created = await api<GameSummary>(h, players[0]!, 'POST', '/api/games', { name: 'Operation Test', gameType: 'omega' });
  expect(created.status).toBe(201);
  const game = created.body;
  for (const p of players.slice(1)) expect((await api(h, p, 'POST', `/api/games/${game.id}/join`)).status).toBe(200);
  expect((await api(h, players[0]!, 'POST', `/api/games/${game.id}/start`)).status).toBe(200);
  return { players, game };
}

const world = (gameId: string) => h.server.ctx.db.select().from(worldStates).where(eq(worldStates.gameId, gameId)).get()!.state as OmegaState;
const state = async (p: TestPlayer, gameId: string) => (await api<OmegaStateResponse>(h, p, 'GET', `/api/games/${gameId}/state`)).body;
/** Team decisions carry the step the player saw (the current one unless the test says otherwise). */
const act = (p: TestPlayer, gameId: string, body: Record<string, unknown>, actionId: string = randomUUID()) =>
  api<OmegaActionResponse>(h, p, 'POST', `/api/games/${gameId}/actions`, {
    actionId,
    ...(body['type'] === 'share-intel' ? {} : { step: decisionStep(world(gameId)) }),
    ...body,
  });

/** Reads the secret tiers from the host's own database (as only the test can) to steer the team. */
function optionWith(gameId: string, tier: OmegaTier): string {
  const c = world(gameId).challenge!;
  return OPTION_IDS.find((_, i) => c.data.options[c.optionOrder[i]!]!.tier === tier)!;
}
const choose = (p: TestPlayer, gameId: string, tier: OmegaTier) => act(p, gameId, { type: 'choose', optionId: optionWith(gameId, tier) });

function secretsOf(s: OmegaState): string[] {
  const sc = s.scenario!;
  return [sc.objective, sc.strategy, sc.core.name, ...sc.challenges.flat().flatMap((c) => [c.solution, ...c.criteria])];
}

describe('OMEGA without AI', () => {
  it('four players play the built-in scenario to victory, then see the dossier', async () => {
    const { players, game } = await mission();
    const first = await state(players[1]!, game.id);
    expect(first.view).toMatchObject({ kind: 'omega', phase: 'investigation', round: 1, protocol: 0, freeTextAllowed: false, omegaThinking: false });
    expect(first.view.challenge!.options).toHaveLength(3);
    expect(first.view.transmissions[0]!.kind).toBe('opening');
    expect(new Set(first.view.crew.map((c) => c.roleId)).size).toBe(4);

    for (let i = 0; i < 3; i++) expect((await choose(players[i]!, game.id, 'success')).status).toBe(200);
    const final = (await state(players[0]!, game.id)).view;
    expect(final).toMatchObject({ phase: 'confrontation', protocol: 3, weaknessesFound: 3 });
    expect(final.discoveries).toHaveLength(3);

    const core = OPTION_IDS[world(game.id).final!.order.indexOf(0)]!;
    const won = await act(players[3]!, game.id, { type: 'confront', candidateId: core });
    expect(won.body.view).toMatchObject({ phase: 'victory', outcome: { result: 'victory' } });
    expect(won.body.view.dossier!.source).toBe('library');

    const summary = await api<OmegaView>(h, players[2]!, 'GET', `/api/games/${game.id}/summary`);
    expect(summary.body.dossier!.weaknesses.every((w) => w.found)).toBe(true);
    const games = await api<GameSummary[]>(h, players[0]!, 'GET', '/api/games');
    expect(games.body.find((g) => g.id === game.id)!.status).toBe('finished');
    const types = listEvents(h.server.ctx.db, game.id).map((e) => e.type);
    expect(types).toEqual(expect.arrayContaining(['omega.world.created', 'omega.scenario.installed', 'omega.weakness.found', 'omega.confrontation.started', 'game.ended', 'game.finished']));
  });

  it('a team that keeps failing loses when the protocol reaches 10', async () => {
    const { players, game } = await mission();
    for (let i = 0; i < 4; i++) await choose(players[i]!, game.id, 'failure');
    const v = (await state(players[0]!, game.id)).view;
    expect(v).toMatchObject({ phase: 'defeat', protocol: 10, outcome: { result: 'defeat' } });
    expect((await act(players[0]!, game.id, { type: 'choose', optionId: 'a' })).status).toBe(409);
  });

  it('six players: pairs share role intel, and nobody receives another role’s intel', async () => {
    const { players, game } = await mission(6);
    const s = world(game.id);
    for (const p of players) {
      const me = (await state(p, game.id)).me;
      const role = s.players.find((x) => x.userId === p.id)!.roleId;
      expect(me.intel).toEqual([s.challenge!.data.intel[role]]);
      const others = Object.entries(s.challenge!.data.intel).filter(([r]) => r !== role);
      for (const [, line] of others) expect(JSON.stringify(me)).not.toContain(line);
      expect(me.partners.length).toBe(s.players.filter((x) => x.roleId === role).length - 1);
    }
  });

  it('shared state and broadcasts never carry OMEGA secrets', async () => {
    const { players, game } = await mission();
    const sockets = players.map((p) => connectPlay(h, p));
    const seen: OmegaView[] = [];
    for (const s of sockets) {
      s.on('omega:state', (v) => seen.push(v));
      await new Promise((r) => s.emit('lobby:watch', { gameId: game.id }, r));
    }
    await act(players[2]!, game.id, { type: 'share-intel' });
    await choose(players[0]!, game.id, 'partial');
    await waitFor(() => seen.length >= 8);
    const secrets = secretsOf(world(game.id));
    const everything = JSON.stringify([seen, (await state(players[1]!, game.id)).view]);
    for (const secret of secrets) expect(everything).not.toContain(secret);
    // The shared intel is visible to all; the others' private intel is not.
    const cy = world(game.id).players.find((p) => p.userId === players[2]!.id)!;
    expect(JSON.stringify(seen.at(-1))).toContain(world(game.id).rounds[0]!.decision);
    expect(seen.at(-1)!.sharedIntel[0]!.userId).toBe(cy.userId);
  });

  it('a retried request is applied once, and two simultaneous decisions resolve one round', async () => {
    const { players, game } = await mission();
    const id = randomUUID();
    const optionId = optionWith(game.id, 'failure');
    const a = await act(players[0]!, game.id, { type: 'choose', optionId }, id);
    const b = await act(players[0]!, game.id, { type: 'choose', optionId }, id);
    expect([a.body.outcome, b.body.outcome]).toEqual(['applied', 'duplicate']);
    expect(world(game.id).rounds).toHaveLength(1);

    // Two players submit for the same challenge at the same moment: one wins, the other is refused.
    const step = decisionStep(world(game.id));
    const option = optionWith(game.id, 'success');
    const both = await Promise.all([players[1]!, players[2]!].map((p) => act(p, game.id, { type: 'choose', optionId: option, step })));
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(world(game.id).rounds).toHaveLength(2);
  });

  it('invalid actions change nothing', async () => {
    const { players, game } = await mission();
    const before = world(game.id).version;
    const stranger = await login(h, 'Zed');
    const attempts = [
      await act(players[0]!, game.id, { type: 'decide', text: 'Free text needs OMEGA online.' }),
      await act(players[0]!, game.id, { type: 'confront', candidateId: 'a' }),
      await act(players[0]!, game.id, { type: 'choose', optionId: 'd' }),
      await act(players[0]!, game.id, { type: 'share-intel', extra: 1 }),
      await act(stranger, game.id, { type: 'share-intel' }),
    ];
    expect(attempts.map((r) => r.status)).toEqual([409, 409, 400, 400, 403]);
    expect(world(game.id).version).toBe(before);
  });

  it('survives a host restart mid-mission', async () => {
    const { players, game } = await mission();
    await choose(players[0]!, game.id, 'success');
    const before = world(game.id);
    await h.restart();
    expect(world(game.id)).toEqual(before);
    await choose(players[1]!, game.id, 'success');
    await choose(players[2]!, game.id, 'success');
    const core = OPTION_IDS[world(game.id).final!.order.indexOf(0)]!;
    expect((await act(players[3]!, game.id, { type: 'confront', candidateId: core })).body.view.phase).toBe('victory');
  });

  it('the pilot report includes OMEGA games', async () => {
    const { players, game } = await mission();
    for (let i = 0; i < 4; i++) await choose(players[i]!, game.id, 'failure');
    const report = buildPilotReport(h.server.ctx.db);
    expect(report).toMatch(/\| Operation Test \| omega \| 4 \| defeat \| 4 \| 0 \/ 0 \/ 4 \|/);
  });

  it('Alien Survival is still the default game type', async () => {
    const ann = await login(h, 'Ann');
    const created = await api<GameSummary>(h, ann, 'POST', '/api/games', { name: 'Old Faithful' });
    expect(created.body.gameType).toBe('alien-survival');
  });
});
