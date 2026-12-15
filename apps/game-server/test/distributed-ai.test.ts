import { randomUUID } from 'node:crypto';
import type {
  ActionResponse,
  AgentTask,
  CrewView,
  GameStateResponse,
  GameSummary,
  GameSummaryView,
  PlayerTaskView,
  SharedFinding,
} from '@chaos-club/shared-contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { listEvents } from '../src/persistence/events.js';
import {
  api,
  connectBridge,
  connectPlay,
  createCrew,
  login,
  once,
  pairBridge,
  startHarness,
  waitFor,
  type BridgeSocket,
  type Harness,
  type TestPlayer,
} from './helpers.js';

/** The plan pooled knowledge points to, each day. */
const BEST: Record<string, string>[] = [
  { source: 'frozen-stream', treatment: 'magnet', expedition: 'two-quick' },
  { shelter: 'wreck-hull', seal: 'foam', power: 'lightning-rod' },
  { approach: 'send-team', response: 'mimic-pattern', offering: 'minerals' },
  { priority: 'reactor', parts: 'alien-alloy', crew: 'shifts' },
  { route: 'main-tunnel', light: 'chem-lights', harvest: 'blue-fungus' },
  { suspect: 'fuel', evidence: 'fuel-samples', fix: 'filter-fuel' },
  { site: 'ridge', travel: 'repair-and-drive', fuel: 'as-is' },
];

let h: Harness;
beforeEach(async () => {
  // The real clock: bridge deadlines compare against Date.now().
  h = await startHarness({}, { now: Date.now });
});
afterEach(async () => {
  await h.close();
});

async function launched() {
  const players = await Promise.all(['Ann', 'Ben', 'Cy', 'Dee'].map((n) => login(h, n)));
  const game = await createCrew(h, players);
  await api(h, players[0]!, 'POST', `/api/games/${game.id}/start`);
  return { players, game };
}

const act = (p: TestPlayer, gameId: string, body: Record<string, unknown>) =>
  api<ActionResponse>(h, p, 'POST', `/api/games/${gameId}/actions`, { actionId: randomUUID(), ...body });

const state = async (p: TestPlayer, gameId: string) => (await api<GameStateResponse>(h, p, 'GET', `/api/games/${gameId}/state`)).body;

/** Everyone shares a clue, Ann proposes, everyone votes (until resolved), then everyone gets ready. */
async function playDay(players: TestPlayer[], gameId: string, plan: Record<string, string>): Promise<CrewView> {
  for (const p of players) {
    const s = await state(p, gameId);
    await act(p, gameId, { type: 'share-clue', clueId: s.me.clues[0]!.clueId });
  }
  const proposed = await act(players[0]!, gameId, { type: 'propose', choices: plan });
  const pid = proposed.body.crew.challenge.proposals.at(-1)!.proposalId;
  let crew = proposed.body.crew;
  for (const p of players) {
    if (crew.phase !== 'challenge') break;
    crew = (await act(p, gameId, { type: 'vote', proposalId: pid })).body.crew;
  }
  for (const p of players) {
    if (crew.phase !== 'debrief') break;
    crew = (await act(p, gameId, { type: 'ready' })).body.crew;
  }
  return crew;
}

async function readyBridge(player: TestPlayer): Promise<{ socket: BridgeSocket; tasks: AgentTask[] }> {
  const { token } = await pairBridge(h, player);
  const socket = connectBridge(h, token);
  const tasks: AgentTask[] = [];
  socket.on('task:assign', (t) => tasks.push(t));
  await once(socket, 'bridge:welcome');
  socket.emit('bridge:status', { providerId: 'test', available: true, detail: null });
  await waitFor(() => h.server.ctx.bridges.getReady(player.id));
  return { socket, tasks };
}

describe('the seven-day campaign over HTTP', () => {
  it('can be played from launch to victory, then summarised and rated', async () => {
    const { players, game } = await launched();
    let crew: CrewView | undefined;
    for (const [i, plan] of BEST.entries()) {
      crew = await playDay(players, game.id, plan);
      if (i < 6) expect(crew.day, `after day ${i + 1}`).toBe(i + 2);
    }
    expect(crew!.phase).toBe('victory');
    expect(crew!.endReason).toMatch(/cleared the atmosphere/);
    expect(crew!.history).toHaveLength(7);
    expect(crew!.story.filter((s) => s.kind === 'night')).toHaveLength(6);
    // No agents connected: every event kept its built-in text, nothing is left pending.
    expect(crew!.story.every((s) => !s.narrationPending)).toBe(true);

    expect((await api<GameSummary>(h, players[0]!, 'GET', `/api/games/${game.id}`)).body.status).toBe('finished');
    const summary = (await api<GameSummaryView>(h, players[1]!, 'GET', `/api/games/${game.id}/summary`)).body;
    expect(summary).toMatchObject({ result: 'victory', daysSurvived: 7, totalDays: 7 });
    expect(summary.players.map((p) => p.cluesShared)).toEqual([7, 7, 7, 7]);
    expect(summary.players[0]).toMatchObject({ proposals: 7, adopted: 7 });
    expect(summary.history.map((d) => d.tier)).toEqual(Array(7).fill('success'));

    // Further actions are refused; feedback is accepted (and can be revised).
    const late = await act(players[0]!, game.id, { type: 'ready' });
    expect(late.status).toBe(409);
    expect((await api(h, players[0]!, 'POST', `/api/games/${game.id}/feedback`, { fun: 5, difficulty: 3, collaboration: 4 })).status).toBe(200);
    expect((await api(h, players[0]!, 'POST', `/api/games/${game.id}/feedback`, { fun: 4, difficulty: 3, collaboration: 4, comment: 'More caves!' })).status).toBe(200);
    expect((await api(h, players[0]!, 'POST', `/api/games/${game.id}/feedback`, { fun: 9, difficulty: 3, collaboration: 4 })).status).toBe(400);
  });

  it('a careless crew is defeated, and the game reports why', async () => {
    const { players, game } = await launched();
    let crew = await playDay(players, game.id, { source: 'crater-pool', treatment: 'none', expedition: 'whole-crew' });
    crew = await playDay(players, game.id, { shelter: 'cave-mouth', seal: 'none', power: 'generator' });
    expect(crew.phase).toBe('defeat');
    expect(crew.endReason).toMatch(/health/);
    expect((await api<GameSummaryView>(h, players[0]!, 'GET', `/api/games/${game.id}/summary`)).body.result).toBe('defeat');
  });
});

describe('World Director narration by player agents', () => {
  it("rotates narration to a player's own agent, and its text replaces the built-in event text", async () => {
    const { players, game } = await launched();
    // Only Ann has an agent, so Ann narrates (day 1 starts the rotation at the first player anyway).
    const ann = await readyBridge(players[0]!);
    const play = connectPlay(h, players[2]!);
    await new Promise((r) => play.emit('lobby:watch', { gameId: game.id }, r));
    const states: CrewView[] = [];
    play.on('game:state', (c) => states.push(c));

    for (const p of players) {
      const s = await state(p, game.id);
      await act(p, game.id, { type: 'share-clue', clueId: s.me.clues[0]!.clueId });
    }
    const pid = (await act(players[0]!, game.id, { type: 'propose', choices: BEST[0]! })).body.crew.challenge.proposals[0]!.proposalId;
    let crew: CrewView | undefined;
    for (const p of players.slice(0, 3)) crew = (await act(p, game.id, { type: 'vote', proposalId: pid })).body.crew;
    const event = crew!.story.find((s) => s.kind === 'event');
    expect(event).toBeDefined();
    expect(event!.narrationPending).toBe(true);

    const task = await waitFor(() => ann.tasks.find((t) => t.taskType === 'narrate-event'));
    expect(task.context).toMatchObject({ entryId: expect.any(String), event: event!.title });
    const resourcesBefore = crew!.resources;
    const ack = await ann.socket.timeout(3000).emitWithAck('task:result', {
      taskId: task.taskId,
      status: 'completed',
      result: { narrative: 'Iron rain hissed against the hull until dawn.' },
    });
    expect(ack.outcome).toBe('accepted');

    const narrated = await waitFor(() => states.find((s) => s.story.some((e) => e.id === event!.id && !e.narrationPending)));
    expect(narrated.story.find((e) => e.id === event!.id)).toMatchObject({
      text: 'Iron rain hissed against the hull until dawn.',
      narratedByName: 'Ann',
    });
    expect(narrated.resources).toEqual(resourcesBefore);
  });

  it('a narration that tries to smuggle in game effects is rejected and the built-in text stays', async () => {
    const { players, game } = await launched();
    const ann = await readyBridge(players[0]!);
    for (const p of players) {
      const s = await state(p, game.id);
      await act(p, game.id, { type: 'share-clue', clueId: s.me.clues[0]!.clueId });
    }
    const pid = (await act(players[0]!, game.id, { type: 'propose', choices: BEST[0]! })).body.crew.challenge.proposals[0]!.proposalId;
    let crew: CrewView | undefined;
    for (const p of players.slice(0, 3)) crew = (await act(p, game.id, { type: 'vote', proposalId: pid })).body.crew;
    const event = crew!.story.find((s) => s.kind === 'event')!;
    const task = await waitFor(() => ann.tasks.find((t) => t.taskType === 'narrate-event'));
    const ack = await ann.socket.timeout(3000).emitWithAck('task:result', {
      taskId: task.taskId,
      status: 'completed',
      result: { narrative: 'A friendly ship drops supplies.', effects: { oxygen: 100 } },
    });
    expect(ack.outcome).toBe('rejected');
    const after = await waitFor(async () => {
      const s = await state(players[1]!, game.id);
      return s.crew.story.find((e) => e.id === event.id && !e.narrationPending) ? s : null;
    });
    expect(after.crew.story.find((e) => e.id === event.id)).toMatchObject({ text: event.text, narratedByName: null });
    expect(after.crew.resources).toEqual(crew!.resources);
  });
});

describe('Ask your field agent', () => {
  it("needs a connected agent, sends only the player's own clues, stays private, and can be shared", async () => {
    const { players, game } = await launched();
    const [ann, ben] = players;
    expect((await api(h, ann!, 'POST', `/api/games/${game.id}/agent/briefing`, {})).status).toBe(409);

    const bridge = await readyBridge(ann!);
    const benSocket = connectPlay(h, ben!);
    await new Promise((r) => benSocket.emit('lobby:watch', { gameId: game.id }, r));
    const benUpdates: PlayerTaskView[] = [];
    benSocket.on('task:update', (v) => benUpdates.push(v));

    const created = await api<PlayerTaskView>(h, ann!, 'POST', `/api/games/${game.id}/agent/briefing`, { question: 'Is the stream safe?' });
    expect(created.status).toBe(201);
    expect((await api(h, ann!, 'POST', `/api/games/${game.id}/agent/briefing`, {})).status).toBe(409); // one at a time

    const task = await waitFor(() => bridge.tasks.find((t) => t.taskType === 'role-briefing'));
    const annState = await state(ann!, game.id);
    const benState = await state(ben!, game.id);
    expect(task.context['myClues']).toEqual(annState.me.clues.map((c) => c.text));
    for (const clue of benState.me.clues) expect(JSON.stringify(task.context)).not.toContain(clue.text);
    expect(task.context['question']).toBe('Is the stream safe?');

    const report = { summary: 'Your notes point at the stream.', findings: ['Ask the Engineer about filters'], confidence: 'medium' };
    await bridge.socket.timeout(3000).emitWithAck('task:result', { taskId: task.taskId, status: 'completed', result: report });
    const mine = await waitFor(async () => {
      const list = (await api<PlayerTaskView[]>(h, ann!, 'GET', `/api/games/${game.id}/tasks/mine`)).body;
      return list.find((t) => t.taskId === task.taskId && t.status === 'completed');
    });
    expect(mine.result).toEqual(report);
    expect(benUpdates.some((u) => u.taskId === task.taskId)).toBe(false);

    const shared = await api<SharedFinding>(h, ann!, 'POST', `/api/games/${game.id}/tasks/${task.taskId}/share`);
    expect(shared.body).toMatchObject({ taskType: 'role-briefing', displayName: 'Ann', result: report });
    expect(listEvents(h.server.ctx.db, game.id).map((e) => e.type)).toContain('briefing.requested');
  });

  it('limits briefings per day', async () => {
    const { players, game } = await launched();
    const bridge = await readyBridge(players[0]!);
    for (let i = 0; i < 3; i++) {
      expect((await api(h, players[0]!, 'POST', `/api/games/${game.id}/agent/briefing`, {})).status).toBe(201);
      const task = await waitFor(() => bridge.tasks.filter((t) => t.taskType === 'role-briefing')[i]);
      await bridge.socket.timeout(3000).emitWithAck('task:result', { taskId: task.taskId, status: 'failed', error: 'busy' });
    }
    expect((await api(h, players[0]!, 'POST', `/api/games/${game.id}/agent/briefing`, {})).status).toBe(429);
  });

  it('cannot be used to answer narration tasks by hand or share them', async () => {
    const { players, game } = await launched();
    const bridge = await readyBridge(players[0]!);
    await api(h, players[0]!, 'POST', `/api/games/${game.id}/agent/briefing`, {});
    const task = await waitFor(() => bridge.tasks.find((t) => t.taskType === 'role-briefing'));
    const manual = await api(h, players[0]!, 'POST', `/api/games/${game.id}/tasks/${task.taskId}/manual`, {
      summary: 'x',
      findings: ['y'],
      confidence: 'low',
    });
    expect(manual.status).toBe(409);
  });
});
