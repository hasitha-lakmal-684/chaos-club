import { randomUUID } from 'node:crypto';
import { EngineAiVoyage, type AgentTask, type EngineVoyage, type EventView } from '@chaos-club/shared-contracts';
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import type { EngineState } from '../src/games/engine-room/engine.js';
import { loadEngineLibrary } from '../src/games/engine-room/library.js';
import type { CreatureState } from '../src/games/creature-lab/engine.js';
import { loadCreatureLibrary } from '../src/games/creature-lab/library.js';
import type { InterrogationState } from '../src/games/interrogation/engine.js';
import { loadInterrogationLibrary } from '../src/games/interrogation/library.js';
import type { LaunchState } from '../src/games/launch-night/engine.js';
import { loadLaunchLibrary } from '../src/games/launch-night/library.js';
import type { OmegaState } from '../src/games/omega/engine.js';
import { loadOmegaLibrary } from '../src/games/omega/library.js';
import type { IncidentState } from '../src/games/incident/engine.js';
import type { ShipItState } from '../src/games/ship-it/engine.js';
import { loadShipItLibrary } from '../src/games/ship-it/library.js';
import { loadIncidentLibrary } from '../src/games/incident/library.js';
import type { SpecState } from '../src/games/spec-telephone/engine.js';
import { loadSpecLibrary } from '../src/games/spec-telephone/library.js';
import { worldStates } from '../src/persistence/schema.js';
import { api, connectBridge, login, pairBridge, startHarness, waitFor, type BridgeSocket, type Harness, type TestPlayer } from './helpers.js';

/**
 * Events share the host's AI work (docs/events-plan.md#fairness-every-crew-plays-the-same-thing):
 * one design request per event, made for the lead crew on the event host's bridge, and every crew
 * gets the same result (or the same built-in content).
 */

let h: Harness;
afterEach(async () => {
  await h.close();
});

function kettleVoyage(): EngineVoyage {
  const base = loadEngineLibrary().voyages[0]!.voyage;
  const names = (word: string, n: number) => Array.from({ length: n }, (_, i) => `Kettle ${word} ${String.fromCharCode(65 + i)}`);
  return EngineAiVoyage.parse({
    ...base,
    ship: 'SS Test Kettle',
    shiftTitles: ['Simmer', 'Boil', 'Whistle'],
    controls: {
      button: names('Push', 12),
      switch: names('Flip', 12),
      dial: names('Dial', 12),
      lever: names('Pull', 10),
      selector: names('Turn', 10).map((name) => ({ name, stops: ['LOW', 'MID', 'HIGH'] })),
    },
  });
}

async function hostBridge(player: TestPlayer): Promise<{ socket: BridgeSocket; tasks: AgentTask[] }> {
  const { token } = await pairBridge(h, player);
  const socket = connectBridge(h, token);
  const tasks: AgentTask[] = [];
  socket.on('task:assign', (t) => tasks.push(t));
  socket.on('bridge:welcome', () => socket.emit('bridge:status', { providerId: 'mock', available: true, detail: null }));
  await waitFor(() => h.server.ctx.bridges.getReady(player.id));
  return { socket, tasks };
}

/** The event host runs the event (not playing) from the server machine; eight players in two crews. */
async function event(gameType: 'engine-room' | 'omega' | 'interrogation' | 'creature-lab' | 'launch-night' | 'spec-telephone' | 'incident' | 'ship-it', extra: string[] = []) {
  h = await startHarness({ omegaLinkWaitMs: 0 }, { manualEngineClock: true, manualCreatureClock: true, manualLaunchClock: true, manualSpecClock: true, manualIncidentClock: true, manualShipItClock: true, seed: () => 7 });
  const people = await Promise.all(['Ann', 'Ben', 'Cy', 'Dee', 'Eve', 'Fay', 'Gus', 'Hal', 'Ida', ...extra].map((n) => login(h, n)));
  const [host, ...rest] = people;
  const bridge = await hostBridge(host!);
  const id = (await api<EventView>(h, host!, 'POST', '/api/events', { name: 'Shared', gameType, crewSize: 4, hostPlays: false })).body.id;
  for (const p of rest) await api(h, p, 'POST', `/api/events/${id}/join`, {});
  await api(h, host!, 'POST', `/api/events/${id}/split`, {});
  const view = (await api<EventView>(h, host!, 'POST', `/api/events/${id}/start`, {})).body;
  return { host: host!, rest, bridge, view, gameIds: view.crews.map((c) => c.gameId!) };
}

const world = <T>(gameId: string) => h.server.ctx.db.select().from(worldStates).where(eq(worldStates.gameId, gameId)).get()!.state as T;
const answer = (b: { socket: BridgeSocket }, task: AgentTask, result: unknown) =>
  b.socket.timeout(3000).emitWithAck('task:result', { taskId: task.taskId, status: 'completed', result });

describe('events share the host’s AI work', () => {
  it('Engine Room: one voyage request on the event host’s bridge; every crew sails the same AI voyage', async () => {
    const { bridge, gameIds } = await event('engine-room');
    expect(gameIds).toHaveLength(2);
    const task = await waitFor(() => bridge.tasks[0]);
    expect(task.taskType).toBe('engine-voyage');
    expect(task.gameId).toBe(gameIds[0]); // the lead crew's game
    await new Promise((r) => setTimeout(r, 100));
    expect(bridge.tasks).toHaveLength(1);
    for (const id of gameIds) expect(world<EngineState>(id).design.status).toBe('designing');

    expect((await answer(bridge, task, kettleVoyage())).outcome).toBe('accepted');
    for (const id of gameIds) {
      const s = world<EngineState>(id);
      expect(s.design.status).toBe('ai');
      expect(s.voyage).toMatchObject({ source: 'ai', voyage: { ship: 'SS Test Kettle' } });
    }
  });

  it('Launch Night: one product request on the event host’s bridge; every crew launches the same product', async () => {
    const { bridge, gameIds } = await event('launch-night');
    const task = await waitFor(() => bridge.tasks[0]);
    expect(task.taskType).toBe('launch-product');
    expect(task.gameId).toBe(gameIds[0]);
    await new Promise((r) => setTimeout(r, 100));
    expect(bridge.tasks).toHaveLength(1);
    for (const id of gameIds) expect(world<LaunchState>(id).design.status).toBe('designing');
    // Every crew planted the same flag (same seed), so the product's incident fits them all.
    expect(new Set(gameIds.map((id) => world<LaunchState>(id).plant.flag)).size).toBe(1);

    const product = { ...loadLaunchLibrary().products[0]!.product, incident: { title: 'Shared trouble', symptom: 'Every crew sees the same strange symptom tonight.' } };
    expect((await answer(bridge, task, product)).outcome).toBe('accepted');
    for (const id of gameIds) expect(world<LaunchState>(id)).toMatchObject({ design: { status: 'ai' }, product: { source: 'ai' } });
  });

  it('Engine Room: when the design fails, every crew gets the same built-in voyage', async () => {
    const { bridge, gameIds } = await event('engine-room');
    const first = await waitFor(() => bridge.tasks[0]);
    await answer(bridge, first, { nope: true });
    const second = await waitFor(() => bridge.tasks[1]);
    await answer(bridge, second, { nope: true });
    const voyages = gameIds.map((id) => world<EngineState>(id).voyage);
    expect(voyages.every((v) => v?.source === 'library')).toBe(true);
    expect(new Set(voyages.map((v) => v!.id)).size).toBe(1);
  });

  it('OMEGA: one scenario for the whole event, written on the event host’s bridge', async () => {
    const { bridge, gameIds, host } = await event('omega');
    const genesis = await waitFor(() => bridge.tasks.find((t) => t.taskType === 'omega-genesis'));
    expect(genesis.gameId).toBe(gameIds[0]);
    expect(world<OmegaState>(gameIds[1]!).phase).toBe('genesis'); // waiting for the lead crew
    const scenario = loadOmegaLibrary()[1]!.scenario;
    expect((await answer(bridge, genesis, scenario)).outcome).toBe('accepted');
    for (const id of gameIds) {
      const s = world<OmegaState>(id);
      expect(s.phase).not.toBe('genesis');
      expect(s.scenario?.codename).toBe(scenario.codename);
      expect(s.scenario?.mission.name).toBe(scenario.mission.name);
    }
    expect(bridge.tasks.filter((t) => t.taskType === 'omega-genesis')).toHaveLength(1);
    // The host's agent plays OMEGA for every crew, including the one they aren't in.
    for (const id of gameIds) expect(h.server.ctx.games.standing(id)).not.toBeNull();
    void host;
  });

  it('The Interrogation: one case for the whole event, written on the event host’s bridge; every crew’s suspects answer there too', async () => {
    const { bridge, gameIds, view, rest } = await event('interrogation');
    const write = await waitFor(() => bridge.tasks.find((t) => t.taskType === 'interrogation-case'));
    expect(write.gameId).toBe(gameIds[0]);
    expect(world<InterrogationState>(gameIds[1]!).phase).toBe('case'); // waiting for the lead crew
    const written = { ...loadInterrogationLibrary()[0]!.case, title: 'The Shared Caper' };
    expect((await answer(bridge, write, written)).outcome).toBe('accepted');
    for (const id of gameIds) {
      const s = world<InterrogationState>(id);
      expect(s).toMatchObject({ phase: 'interview', source: 'ai', aiMode: true, case: { title: 'The Shared Caper' } });
    }
    expect(bridge.tasks.filter((t) => t.taskType === 'interrogation-case')).toHaveLength(1);

    // A typed question in the second crew goes to the event host's bridge, for that crew's game.
    const member = rest.find((p) => view.crews[1]!.members.some((m) => m.userId === p.id))!;
    const res = await api(h, member, 'POST', `/api/games/${gameIds[1]}/actions`, { actionId: randomUUID(), type: 'ask', suspectId: 's2', question: 'Where were you?' });
    expect(res.status).toBe(200);
    const ask = await waitFor(() => bridge.tasks.find((t) => t.taskType === 'interrogation-answer'));
    expect(ask.gameId).toBe(gameIds[1]);
  });

  it('The Interrogation: when the case fails, every crew gets the same built-in case', async () => {
    const { bridge, gameIds } = await event('interrogation');
    const first = await waitFor(() => bridge.tasks[0]);
    await answer(bridge, first, { nope: true });
    const second = await waitFor(() => bridge.tasks[1]);
    await answer(bridge, second, { nope: true });
    const states = gameIds.map((id) => world<InterrogationState>(id));
    expect(states.every((s) => s.phase === 'interview' && s.source === 'library')).toBe(true);
    expect(new Set(states.map((s) => s.libraryId)).size).toBe(1);
  });

  it('Creature Lab: one commission for the whole event, on the event host’s bridge; the same words on the same parts', async () => {
    const { bridge, gameIds, rest, view } = await event('creature-lab');
    const write = await waitFor(() => bridge.tasks.find((t) => t.taskType === 'creature-commission'));
    expect(write.gameId).toBe(gameIds[0]);
    expect(world<CreatureState>(gameIds[1]!).phase).toBe('commission'); // waiting for the lead crew
    // A follower crew can't skip: the whole event plays one commission.
    const member = rest.find((p) => view.crews[1]!.members.some((m) => m.userId === p.id))!;
    expect((await api(h, member, 'POST', `/api/games/${gameIds[1]}/actions`, { actionId: randomUUID(), type: 'skip', creature: 1 })).status).toBe(409);
    const written = { ...loadCreatureLibrary()[0]!.commission, title: 'The Shared Beast' };
    expect((await answer(bridge, write, written)).outcome).toBe('accepted');
    const states = gameIds.map((id) => world<CreatureState>(id));
    for (const st of states) expect(st).toMatchObject({ phase: 'drawing', source: 'ai', commission: { title: 'The Shared Beast' } });
    const shape = (st: CreatureState) => st.deals.map((d) => d.parts.map((p) => [p.part, p.word]));
    expect(shape(states[1]!)).toEqual(shape(states[0]!));
    expect(bridge.tasks.filter((t) => t.taskType === 'creature-commission')).toHaveLength(1);
  });

  it('Spec Telephone: one client request on the event host’s bridge, sized for the biggest crew; every crew meets the same client', async () => {
    const { host, rest, bridge, gameIds } = await event('spec-telephone', ['Jo']); // 9 players: crews of 5 and 4
    const sizes = gameIds.map((id) => world<SpecState>(id).players.length);
    expect([...sizes].sort()).toEqual([4, 5]);
    const task = await waitFor(() => bridge.tasks[0]);
    expect(task.taskType).toBe('spec-client');
    expect(task.gameId).toBe(gameIds[0]);
    expect(task.context['screens']).toBe(5);
    await new Promise((r) => setTimeout(r, 100));
    expect(bridge.tasks).toHaveLength(1);
    for (const id of gameIds) expect(world<SpecState>(id).phase).toBe('client');
    // Only the lead crew's creator could skip; the other crews wait for the lead's client.
    const crewTwo = rest.find((p) => world<SpecState>(gameIds[1]!).players.includes(p.id))!;
    const skip = await api(h, crewTwo, 'POST', `/api/games/${gameIds[1]}/actions`, { actionId: randomUUID(), type: 'skip', sprint: 1 });
    expect(skip.status).toBe(409);
    void host;

    const base = structuredClone(loadSpecLibrary()[0]!.client);
    const client = { ...base, company: 'Kettle Kingdom', screens: base.screens.slice(0, 5) };
    expect((await answer(bridge, task, client)).outcome).toBe('accepted');
    for (const id of gameIds) {
      const s = world<SpecState>(id);
      expect(s).toMatchObject({ phase: 'kickoff', source: 'ai', client: { company: 'Kettle Kingdom' } });
      expect(s.screens).toHaveLength(s.players.length);
    }
  });

  it('3 AM Incident: one week request on the event host’s bridge; every crew plays the same week; each crew’s typed pages are answered on that bridge too', async () => {
    const { rest, bridge, gameIds } = await event('incident');
    const task = await waitFor(() => bridge.tasks[0]);
    expect(task.taskType).toBe('incident-week');
    expect(task.gameId).toBe(gameIds[0]);
    await new Promise((r) => setTimeout(r, 100));
    expect(bridge.tasks).toHaveLength(1);
    for (const id of gameIds) expect(world<IncidentState>(id).phase).toBe('week');
    // Only the lead crew's creator could skip; the other crews wait for the lead's week.
    const crewTwo = rest.filter((p) => world<IncidentState>(gameIds[1]!).players.includes(p.id));
    expect((await api(h, crewTwo[0]!, 'POST', `/api/games/${gameIds[1]}/actions`, { actionId: randomUUID(), type: 'skip', night: 1 })).status).toBe(409);

    const week = { ...structuredClone(loadIncidentLibrary()[0]!.week), company: 'Kettle Corp' };
    expect((await answer(bridge, task, week)).outcome).toBe('accepted');
    for (const id of gameIds) expect(world<IncidentState>(id)).toMatchObject({ phase: 'page', source: 'ai', aiMode: true, week: { company: 'Kettle Corp' } });

    // Crew two's night: a typed page goes to the event host's bridge, for crew two's game.
    for (const p of crewTwo) await api(h, p, 'POST', `/api/games/${gameIds[1]}/actions`, { actionId: randomUUID(), type: 'ready', night: 1 });
    expect(world<IncidentState>(gameIds[1]!).phase).toBe('night');
    const asked = await api(h, crewTwo[0]!, 'POST', `/api/games/${gameIds[1]}/actions`, { actionId: randomUUID(), type: 'ask', night: 1, staff: 2, topic: 'tonight', question: 'Are you awake?' });
    expect(asked.status).toBe(200);
    const page = await waitFor(() => bridge.tasks.find((t) => t.taskType === 'incident-answer'));
    expect(page.gameId).toBe(gameIds[1]);
  });

  it('Ship It: one startup request on the event host’s bridge; every crew plays the same startup; each crew’s Demo Day story is its own', async () => {
    const { rest, bridge, gameIds } = await event('ship-it');
    const task = await waitFor(() => bridge.tasks[0]);
    expect(task.taskType).toBe('shipit-startup');
    expect(task.gameId).toBe(gameIds[0]);
    await new Promise((r) => setTimeout(r, 100));
    expect(bridge.tasks).toHaveLength(1);
    for (const id of gameIds) expect(world<ShipItState>(id).phase).toBe('startup');
    const crewTwo = rest.filter((p) => world<ShipItState>(gameIds[1]!).players.includes(p.id));
    expect((await api(h, crewTwo[0]!, 'POST', `/api/games/${gameIds[1]}/actions`, { actionId: randomUUID(), type: 'skip', sprint: 1 })).status).toBe(409);

    const startup = { ...structuredClone(loadShipItLibrary().find((l) => l.id === 'walkies')!.startup), company: 'Kettle Corp' };
    expect((await answer(bridge, task, startup)).outcome).toBe('accepted');
    for (const id of gameIds) expect(world<ShipItState>(id)).toMatchObject({ phase: 'news', source: 'ai', aiMode: true, startup: { company: 'Kettle Corp' } });

    // Crew two runs out of money: its own story, asked for on the event host's bridge.
    for (let i = 0; i < 60 && world<ShipItState>(gameIds[1]!).phase !== 'done'; i++) {
      h.clock.now += 120_000;
      h.server.ctx.shipIt.tick();
    }
    const story = await waitFor(() => bridge.tasks.find((t) => t.taskType === 'shipit-epilogue' && t.gameId === gameIds[1]));
    expect(story.context).toMatchObject({ company: 'Kettle Corp' });
  });

  it('Ship It: when the lead crew’s wait runs out, every crew plays the same built-in startup', async () => {
    const { bridge, gameIds } = await event('ship-it');
    await waitFor(() => bridge.tasks[0]);
    h.clock.now += 180_000;
    h.server.ctx.shipIt.tick();
    const states = gameIds.map((id) => world<ShipItState>(id));
    expect(states.every((st) => st.phase === 'news' && st.source === 'library')).toBe(true);
    expect(new Set(states.map((st) => st.libraryId)).size).toBe(1);
  });

  it('3 AM Incident: when the lead crew’s wait runs out, every crew plays the same built-in week', async () => {
    const { bridge, gameIds } = await event('incident');
    await waitFor(() => bridge.tasks[0]);
    h.clock.now += 180_000;
    h.server.ctx.incident.tick();
    const states = gameIds.map((id) => world<IncidentState>(id));
    expect(states.every((st) => st.phase === 'page' && st.source === 'library')).toBe(true);
    expect(new Set(states.map((st) => st.libraryId)).size).toBe(1);
  });

  it('Spec Telephone: when the lead crew’s wait runs out, every crew meets the same built-in client', async () => {
    const { bridge, gameIds } = await event('spec-telephone');
    await waitFor(() => bridge.tasks[0]);
    h.clock.now += 90_000;
    h.server.ctx.specTelephone.tick();
    const states = gameIds.map((id) => world<SpecState>(id));
    expect(states.every((st) => st.phase === 'kickoff' && st.source === 'library')).toBe(true);
    expect(new Set(states.map((st) => st.libraryId)).size).toBe(1);
  });

  it('Creature Lab: when the lead crew’s wait runs out, every crew gets the same built-in commission', async () => {
    const { bridge, gameIds } = await event('creature-lab');
    await waitFor(() => bridge.tasks[0]);
    h.clock.now += 90_000;
    h.server.ctx.creatureLab.tick();
    const states = gameIds.map((id) => world<CreatureState>(id));
    expect(states.every((st) => st.phase === 'drawing' && st.source === 'library')).toBe(true);
    expect(new Set(states.map((st) => st.libraryId)).size).toBe(1);
  });
});
