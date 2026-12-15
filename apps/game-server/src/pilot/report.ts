import { TaskType } from '@chaos-club/shared-contracts';
import { and, asc, eq, gte, inArray } from 'drizzle-orm';
import type { WorldState } from '../games/alien-survival/engine.js';
import { normalizeWorld } from '../games/alien-survival/engine.js';
import type { OmegaState } from '../games/omega/engine.js';
import type { EngineState } from '../games/engine-room/engine.js';
import { withDefaults as launchWithDefaults, type LaunchState } from '../games/launch-night/engine.js';
import type { InterrogationState } from '../games/interrogation/engine.js';
import { withDefaults as creatureDefaults, type CreatureState } from '../games/creature-lab/engine.js';
import { withDefaults as specDefaults, type SpecState } from '../games/spec-telephone/engine.js';
import { withDefaults as incidentDefaults, type IncidentState } from '../games/incident/engine.js';
import { withDefaults as shipItDefaults, type ShipItState } from '../games/ship-it/engine.js';
import type { Db } from '../persistence/db.js';
import { agentTasks, connectionEvents, eventMembers, events, gameActions, gameEvents, gameFeedback, games, hostSamples, users, worldStates } from '../persistence/schema.js';
import { crewName, CREATURE_RULES, INCIDENT_MOTIVE_TEXT, INCIDENT_RULES, SHIPIT_RULES, SPEC_RULES, specMood } from '@chaos-club/shared-contracts';

/**
 * Builds the internal-pilot report (Markdown) from the host database. Covers every criterion in
 * CLAUDE.md Phase 6: connection stability, AI reliability, response latency, gameplay duration,
 * participation balance, difficulty, enjoyment and host resource use.
 */
export function buildPilotReport(db: Db, opts: { since?: number } = {}): string {
  const since = opts.since ?? 0;
  const out: string[] = [];
  const line = (s = '') => out.push(s);
  const pct = (n: number, d: number) => (d === 0 ? 'n/a' : `${Math.round((n / d) * 100)}%`);
  const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
  const fmt = (x: number, digits = 1) => (Number.isFinite(x) ? x.toFixed(digits) : 'n/a');
  const pctl = (xs: number[], p: number) => {
    if (!xs.length) return NaN;
    const s = [...xs].sort((a, b) => a - b);
    return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]!;
  };
  const name = new Map(db.select({ id: users.id, n: users.displayName }).from(users).all().map((u) => [u.id, u.n]));
  const who = (id: string) => name.get(id) ?? id.slice(0, 8);

  const played = db
    .select()
    .from(games)
    .where(and(inArray(games.status, ['active', 'finished']), gte(games.createdAt, since)))
    .orderBy(asc(games.createdAt))
    .all();

  line('# Chaos Club: internal pilot report');
  line();
  line(`Generated ${new Date().toISOString()}. Games launched: ${played.length}.`);
  line();

  // --- Games: duration, result, difficulty --------------------------------------------
  line('## Games');
  line();
  line('| Game | Type | Crew | Result | Days / rounds | Successes / partial / failures | Duration (min) |');
  line('|---|---|---|---|---|---|---|');
  const durations: number[] = [];
  for (const g of played) {
    const world = db.select().from(worldStates).where(eq(worldStates.gameId, g.id)).get();
    if (!world) continue;
    // Each game type keeps its own world shape; the report only needs players, phase and per-round tiers.
    const gs =
      g.gameType === 'creature-lab'
        ? ((c: { players: string[]; phase: string; creature: number; outcome: { stars: number } | null }) => ({
            players: c.players.length,
            phase: c.phase === 'done' ? ((c.outcome?.stars ?? 0) >= 1 ? 'victory' : 'defeat') : c.phase,
            steps: c.creature,
            tiers: c.phase === 'done' ? [(c.outcome?.stars ?? 0) >= 1 ? 'success' : 'failure'] : [],
          }))(world.state as never)
        : g.gameType === 'incident'
        ? ((n: IncidentState) => ({
            players: n.players.length,
            phase: n.phase === 'done' ? (n.outcome?.result ?? 'defeat') : n.phase,
            steps: n.night,
            // Each night: fixed by the team, or by the CTO after 10 minutes.
            tiers: n.nights.flatMap((x) => (x.result === 'fixed' ? ['success'] : x.result === 'cto' ? ['failure'] : [])),
          }))(incidentDefaults(world.state as IncidentState))
        : g.gameType === 'ship-it'
        ? ((k: ShipItState) => ({
            players: k.players.length,
            phase: k.phase === 'done' ? (k.outcome?.result ?? 'defeat') : k.phase,
            steps: k.sprint,
            // Each sprint by its users gained: up is a success, flat a partial, down a failure.
            tiers: k.history.slice(1).map((h, i) => {
              const gained = h.meters.users - k.history[i]!.meters.users;
              return gained > 0 ? 'success' : gained === 0 ? 'partial' : 'failure';
            }),
          }))(shipItDefaults(world.state as ShipItState))
        : g.gameType === 'spec-telephone'
        ? ((t: SpecState) => ({
            players: t.players.length,
            phase: t.phase === 'done' ? (t.outcome?.result ?? 'defeat') : t.phase,
            steps: t.sprint,
            // Each finished sprint by the client's mood: delighted, fine, upset.
            tiers: t.moods.map((m) => ({ delighted: 'success', fine: 'partial', upset: 'failure' })[specMood(m)]),
          }))(specDefaults(world.state as SpecState))
        : g.gameType === 'interrogation'
        ? ((i: { players: string[]; phase: string; round: number; outcome: { stars: number } | null }) => ({
            players: i.players.length,
            phase: i.phase === 'solved' ? 'victory' : i.phase === 'unsolved' ? 'defeat' : i.phase,
            steps: i.round,
            tiers: i.phase === 'solved' ? ['success'] : i.phase === 'unsolved' ? ['failure'] : [],
          }))(world.state as never)
        : g.gameType === 'launch-night'
        ? ((l: LaunchState) => ({
            players: l.players.length,
            phase: l.phase,
            // Acts cleared count as successes; the act the outage happened in as a failure.
            steps: l.act,
            tiers: [...Array<string>(l.phase === 'victory' ? l.act : l.act - 1).fill('success'), ...(l.phase === 'defeat' ? ['failure'] : [])],
          }))(world.state as LaunchState)
        : g.gameType === 'engine-room'
        ? ((e: EngineState) => ({
            players: e.players.length,
            phase: e.phase,
            // Shifts cleared count as successes; a lost shift as a failure.
            steps: e.shift,
            tiers: [...Array<string>(e.phase === 'victory' ? e.shift : e.shift - 1).fill('success'), ...(e.phase === 'defeat' ? ['failure'] : [])],
          }))(world.state as EngineState)
        : g.gameType === 'omega'
        ? ((o: OmegaState) => ({ players: o.players.length, phase: o.phase, steps: o.rounds.length, tiers: o.rounds.map((r) => r.tier) }))(
            world.state as OmegaState,
          )
        : ((a: WorldState) => ({ players: a.players.length, phase: a.phase, steps: a.day, tiers: a.history.map((h) => h.tier) }))(
            normalizeWorld(world.state as WorldState),
          );
    const ev = db.select().from(gameEvents).where(eq(gameEvents.gameId, g.id)).all();
    const start = ev.find((e) => e.type === 'game.started')?.createdAt;
    const end = ev.find((e) => e.type === 'game.ended')?.createdAt ?? ev.at(-1)?.createdAt;
    const minutes = start && end ? (end - start) / 60000 : NaN;
    const finished = gs.phase === 'victory' || gs.phase === 'defeat';
    if (Number.isFinite(minutes) && finished) durations.push(minutes);
    const tiers = ['success', 'partial', 'failure'].map((t) => gs.tiers.filter((x) => x === t).length).join(' / ');
    line(`| ${g.name} | ${g.gameType} | ${gs.players} | ${finished ? gs.phase : 'unfinished'} | ${gs.steps} | ${tiers} | ${fmt(minutes, 0)} |`);
  }
  line();
  line(`Finished games: ${durations.length}; median duration ${fmt(pctl(durations, 50), 0)} min (target 30–60).`);
  line();

  // --- Participation balance -----------------------------------------------------------
  line('## Participation balance');
  line();
  line('Share of each game\'s player actions (clues, proposals, votes, ready). An even crew of 4 would be about 25% each.');
  line();
  for (const g of played) {
    const actions = db.select().from(gameActions).where(eq(gameActions.gameId, g.id)).all();
    if (!actions.length) continue;
    const per = new Map<string, number>();
    for (const a of actions) per.set(a.userId, (per.get(a.userId) ?? 0) + 1);
    const parts = [...per.entries()].sort((a, b) => b[1] - a[1]).map(([u, n]) => `${who(u)} ${pct(n, actions.length)}`);
    const shares = [...per.values()].map((n) => n / actions.length);
    line(`- **${g.name}**: ${parts.join(', ')} (spread max/min ${fmt(Math.max(...shares) / Math.min(...shares), 1)}×)`);
  }
  line();

  // --- Engine Room Panic ----------------------------------------------------------------------
  const engineGames = played.filter((g) => g.gameType === 'engine-room');
  if (engineGames.length) {
    const voyageTasks = db
      .select()
      .from(agentTasks)
      .where(and(inArray(agentTasks.gameId, engineGames.map((g) => g.id)), eq(agentTasks.taskType, 'engine-voyage')))
      .all();
    line('## Engine Room Panic');
    line();
    line('Per voyage. Two-handers and static are the twists from shift 2 and 3; the emergency comes once in shift 4.');
    line();
    line('| Voyage | Crew | Result | Hull left | Voyage from | Orders done / missed | Two-handers done / missed | Static done / missed | Emergency | Repairs | Strays | Shift times (min) |');
    line('|---|---|---|---|---|---|---|---|---|---|---|---|');
    for (const g of engineGames) {
      const world = db.select().from(worldStates).where(eq(worldStates.gameId, g.id)).get();
      if (!world) continue;
      const e = world.state as EngineState;
      const ev = db.select().from(gameEvents).where(eq(gameEvents.gameId, g.id)).orderBy(asc(gameEvents.seq)).all();
      const payload = (x: (typeof ev)[number]) => (x.payload ?? {}) as Record<string, unknown>;
      const kind = new Map<unknown, 'two' | 'static' | 'plain'>();
      for (const x of ev.filter((x) => x.type === 'engine.order.issued')) {
        const p = payload(x);
        kind.set(p['orderId'], p['second'] ? 'two' : p['garbled'] ? 'static' : 'plain');
      }
      const count = (type: string, k?: 'two' | 'static') =>
        ev.filter((x) => x.type === type && (!k || kind.get(payload(x)['orderId']) === k)).length;
      const installed = ev.filter((x) => x.type === 'engine.voyage.installed').at(-1);
      const voyageTask = voyageTasks.find((t) => t.gameId === g.id && t.status === 'completed');
      const source = installed
        ? String(payload(installed)['source']) + (voyageTask ? ` (${fmt((voyageTask.updatedAt - voyageTask.createdAt) / 1000, 0)} s)` : '')
        : 'n/a';
      const emergency = ev.some((x) => x.type === 'engine.emergency.handled')
        ? 'handled'
        : ev.some((x) => x.type === 'engine.emergency.failed')
          ? 'failed'
          : ev.some((x) => x.type === 'engine.emergency.started')
            ? 'open'
            : 'none';
      const repairs = ev.filter((x) => x.type === 'engine.repair.applied').map((x) => String(payload(x)['repair'])).join(', ') || 'none';
      const starts = ev.filter((x) => x.type === 'engine.shift.started');
      const times = starts
        .map((st) => {
          const shift = payload(st)['shift'];
          const cleared = ev.find((x) => x.type === 'engine.shift.cleared' && payload(x)['shift'] === shift && x.seq > st.seq);
          return cleared ? fmt((cleared.createdAt - st.createdAt) / 60000, 1) : '…';
        })
        .join(' / ');
      const finished = e.phase === 'victory' || e.phase === 'defeat';
      line(
        `| ${g.name} | ${e.players.length} | ${finished ? `${e.phase} (shift ${e.shift})` : 'unfinished'} | ${e.hull} / ${e.hullMax ?? 100} | ${source} | ${count('engine.order.done')} / ${count('engine.order.missed')} | ${count('engine.order.done', 'two')} / ${count('engine.order.missed', 'two')} | ${count('engine.order.done', 'static')} / ${count('engine.order.missed', 'static')} | ${emergency} | ${repairs} | ${count('engine.stray')} | ${times || 'n/a'} |`,
      );
    }
    line();
    line('Tuning knobs: `ENGINE_RULES` in `packages/shared-contracts/src/engine-room.ts` (timers, orders per player, penalties, twist shares); check a change with `engine-room-balance.test.ts` first.');
    line();
  }

  // --- Launch Night ---------------------------------------------------------------------------
  const launchGames = played.filter((g) => g.gameType === 'launch-night');
  if (launchGames.length) {
    const aiTasks = db
      .select()
      .from(agentTasks)
      .where(and(inArray(agentTasks.gameId, launchGames.map((g) => g.id)), inArray(agentTasks.taskType, ['launch-product', 'launch-postmortem'])))
      .all();
    line('## Launch Night');
    line();
    line('Per night. Merge conflicts start in act 2 and CEO speak in act 3; the incident is in act 3 and the pager storm in act 4.');
    line();
    line('| Night | Team | Result | Uptime left | Product from | Orders done / missed | Merge done / missed | CEO speak done / missed | Incident | Stand-ups | Storm | Strays | Act times (min) | Post-mortem |');
    line('|---|---|---|---|---|---|---|---|---|---|---|---|---|---|');
    for (const g of launchGames) {
      const world = db.select().from(worldStates).where(eq(worldStates.gameId, g.id)).get();
      if (!world) continue;
      const l = launchWithDefaults(world.state as LaunchState);
      const ev = db.select().from(gameEvents).where(eq(gameEvents.gameId, g.id)).orderBy(asc(gameEvents.seq)).all();
      const payload = (x: (typeof ev)[number]) => (x.payload ?? {}) as Record<string, unknown>;
      const kind = new Map<unknown, 'merge' | 'ceo' | 'plain'>();
      for (const x of ev.filter((x) => x.type === 'launch.order.issued')) {
        const p = payload(x);
        kind.set(p['orderId'], p['second'] ? 'merge' : p['ceo'] ? 'ceo' : 'plain');
      }
      const count = (type: string, k?: 'merge' | 'ceo') => ev.filter((x) => x.type === type && (!k || kind.get(payload(x)['orderId']) === k)).length;
      const productTask = aiTasks.find((t) => t.gameId === g.id && t.taskType === 'launch-product' && t.status === 'completed');
      const source = l.product
        ? l.product.source + (productTask ? ` (${fmt((productTask.updatedAt - productTask.createdAt) / 1000, 0)} s)` : '')
        : 'n/a';
      const inc = l.incident;
      const incident =
        inc.status === 'resolved'
          ? `found in ${fmt(((inc.resolvedAt ?? 0) - (inc.startedAt ?? 0)) / 1000, 0)} s by ${l.roles[inc.resolvedBy ?? ''] ?? '?'}, ${inc.hints} hint${inc.hints === 1 ? '' : 's'}`
          : inc.status === 'active'
            ? 'still open'
            : inc.status === 'prevented'
              ? 'prevented'
              : 'not reached';
      const storm = ev.some((x) => x.type === 'launch.storm.handled')
        ? 'handled'
        : ev.some((x) => x.type === 'launch.storm.failed')
          ? 'failed'
          : ev.some((x) => x.type === 'launch.storm.started')
            ? 'open'
            : 'none';
      const standups = l.decisions.map((d) => d.option).join(', ') || 'none';
      const starts = ev.filter((x) => x.type === 'launch.act.started');
      const times = starts
        .map((st) => {
          const actNo = payload(st)['act'];
          const cleared = ev.find((x) => x.type === 'launch.act.cleared' && payload(x)['act'] === actNo && x.seq > st.seq);
          return cleared ? fmt((cleared.createdAt - st.createdAt) / 60000, 1) : '…';
        })
        .join(' / ');
      const pmTask = aiTasks.find((t) => t.gameId === g.id && t.taskType === 'launch-postmortem' && t.status === 'completed');
      const pm = l.postmortem ? l.postmortem.source + (pmTask && l.postmortem.source === 'ai' ? ` (${fmt((pmTask.updatedAt - pmTask.createdAt) / 1000, 0)} s)` : '') : 'n/a';
      const finished = l.phase === 'victory' || l.phase === 'defeat';
      line(
        `| ${g.name} | ${l.players.length} | ${finished ? `${l.phase} (act ${l.act})` : 'unfinished'} | ${l.uptime} / ${l.uptimeMax} | ${source} | ${count('launch.order.done')} / ${count('launch.order.missed')} | ${count('launch.order.done', 'merge')} / ${count('launch.order.missed', 'merge')} | ${count('launch.order.done', 'ceo')} / ${count('launch.order.missed', 'ceo')} | ${incident} | ${standups} | ${storm} | ${count('launch.stray')} | ${times || 'n/a'} | ${pm} |`,
      );
    }
    line();
    line('Tuning knobs: `LAUNCH_RULES` in `packages/shared-contracts/src/launch-night.ts` (timers, orders per player, penalties, twist shares, the incident drain and hints); check a change with `launch-night-balance.test.ts` first.');
    line();
  }

  // --- The Interrogation ----------------------------------------------------------------------
  const caseGames = played.filter((g) => g.gameType === 'interrogation');
  if (caseGames.length) {
    const aiTasks = db
      .select()
      .from(agentTasks)
      .where(and(inArray(agentTasks.gameId, caseGames.map((g) => g.id)), inArray(agentTasks.taskType, ['interrogation-case', 'interrogation-answer'])))
      .all();
    line('## The Interrogation');
    line();
    line('Per case. "Accused" says in which round the team made its accusation (early = before round 3 ended).');
    line();
    line('| Case | Crew | Result | Case from | Typed / topic questions | Cracks | AI answer s (p50 / p90) | Answers dropped | Topics only after | Accused | Duration (min) |');
    line('|---|---|---|---|---|---|---|---|---|---|---|');
    const allAnswers: number[] = [];
    for (const g of caseGames) {
      const world = db.select().from(worldStates).where(eq(worldStates.gameId, g.id)).get();
      if (!world) continue;
      const s = world.state as InterrogationState;
      const ev = db.select().from(gameEvents).where(eq(gameEvents.gameId, g.id)).orderBy(asc(gameEvents.seq)).all();
      const tasksHere = aiTasks.filter((t) => t.gameId === g.id);
      const caseTask = tasksHere.find((t) => t.taskType === 'interrogation-case' && t.status === 'completed');
      const answerSecs = tasksHere.filter((t) => t.taskType === 'interrogation-answer' && t.status === 'completed').map((t) => (t.updatedAt - t.createdAt) / 1000);
      allAnswers.push(...answerSecs);
      const typed = s.transcript.filter((x) => x.source === 'ai').length;
      const topics = s.transcript.length - typed;
      const cracks = s.transcript.filter((x) => x.cracked).length;
      const dropped = ev.filter((x) => x.type === 'interrogation.question.dropped').length;
      const toTopics = ev.find((x) => x.type === 'interrogation.mode.topics');
      const roundsEnded = ev.filter((x) => x.type === 'interrogation.round.ended').length;
      const finished = s.phase === 'solved' || s.phase === 'unsolved';
      const result = s.phase === 'solved' ? `solved ${'★'.repeat(s.outcome?.stars ?? 0)}` : s.phase === 'unsolved' ? 'unsolved' : 'unfinished';
      const from = `${s.source ?? 'n/a'}${caseTask && s.source === 'ai' ? ` (${fmt((caseTask.updatedAt - caseTask.createdAt) / 1000, 0)} s)` : ''}`;
      const accused = finished ? (roundsEnded < 3 ? `round ${roundsEnded + 1} (early)` : 'after round 3') : 'n/a';
      const start = ev.find((x) => x.type === 'game.started')?.createdAt;
      const end = ev.find((x) => x.type === 'game.finished')?.createdAt ?? ev.at(-1)?.createdAt;
      const answerCol = answerSecs.length ? `${fmt(pctl(answerSecs, 50))} / ${fmt(pctl(answerSecs, 90))}` : 'n/a';
      const topicsAfter = toTopics ? `${typed} typed answers` : 'no';
      line(
        `| ${g.name} | ${s.players.length} | ${result} | ${from} | ${typed} / ${topics} | ${cracks} | ${answerCol} | ${dropped} | ${topicsAfter} | ${accused} | ${fmt(start && end ? (end - start) / 60000 : NaN, 0)} |`,
      );
    }
    line();
    line(
      `AI answers overall: ${allAnswers.length}, p50 ${fmt(pctl(allAnswers, 50))} s, p90 ${fmt(pctl(allAnswers, 90))} s (target under 6 s; the first answer of a game has no spare Claude Code process yet).`,
    );
    line('Tuning knobs: `INTERROGATION_RULES` in `packages/shared-contracts/src/interrogation.ts` (rounds, questions per player, confirmations); the prompts in `apps/game-server/src/games/interrogation/prompts.ts`.');
    line();
  }

  // --- Creature Lab ---------------------------------------------------------------------------
  const labGames = played.filter((g) => g.gameType === 'creature-lab');
  if (labGames.length) {
    const labTasks = db
      .select()
      .from(agentTasks)
      .where(and(inArray(agentTasks.gameId, labGames.map((g) => g.id)), inArray(agentTasks.taskType, ['creature-commission', 'creature-guide', 'creature-verdict'])))
      .all();
    line('## Creature Lab');
    line();
    line('Per game. "Decoded" is per creature (1 / 2). "Timed out" counts parts locked by the clock rather than by agreement.');
    line();
    line('| Game | Crew | Result | Commission | Decoded | Decode s per part (p50 / p90) | Timed out | Stumps | Veiled | Reactions | Interview answers | AI texts | Duration (min) |');
    line('|---|---|---|---|---|---|---|---|---|---|---|---|---|');
    const allDecodes: number[] = [];
    for (const g of labGames) {
      const row = db.select().from(worldStates).where(eq(worldStates.gameId, g.id)).get();
      if (!row) continue;
      const s = creatureDefaults(row.state as CreatureState);
      const ev = db.select().from(gameEvents).where(eq(gameEvents.gameId, g.id)).orderBy(asc(gameEvents.seq)).all();
      const pay = (x: { payload: unknown }) => (x.payload ?? {}) as Record<string, unknown>;
      const decodes = ev.filter((x) => x.type === 'creature.part.decoded').map((x) => Number(pay(x)['ms']) / 1000);
      allDecodes.push(...decodes);
      const timedOut = ev.filter((x) => x.type === 'creature.part.decoded' && Number(pay(x)['ms']) >= CREATURE_RULES.spotlightMs - 100).length;
      const stumps = ev.filter((x) => x.type === 'creature.decode.started').reduce((n, x) => n + ((pay(x)['stumps'] as unknown[] | undefined)?.length ?? 0), 0);
      const veiled = ev.filter((x) => x.type === 'creature.part.veiled').length;
      const reactions = ev.filter((x) => x.type === 'creature.reaction').length;
      const answers = ev.filter((x) => x.type === 'creature.interview.answered').length;
      const skipped = ev.some((x) => x.type === 'creature.commission.skipped');
      const tasksHere = labTasks.filter((t) => t.gameId === g.id);
      const commissionTask = tasksHere.find((t) => t.taskType === 'creature-commission' && t.status === 'completed');
      const from =
        s.source === 'ai' && commissionTask
          ? `ai (${fmt((commissionTask.updatedAt - commissionTask.createdAt) / 1000, 0)} s)`
          : `${s.source ?? 'n/a'}${skipped ? ' (skipped the wait)' : ''}`;
      const aiTexts = `${s.history.filter((h) => h.guide.source === 'ai').length} guides${s.outcome?.verdict?.source === 'ai' ? ' + letter' : ''}`;
      const perCreature = s.history.map((h) => `${h.results.filter((r) => r.correct).length}/${h.results.length}`).join(' · ') || 'n/a';
      const result =
        s.phase === 'done' ? `${'★'.repeat(s.outcome?.stars ?? 0) || '0 stars'}${s.outcome?.verdict ? (s.outcome.verdict.hired ? ', hired' : ', not hired') : ''}` : 'unfinished';
      const start = ev.find((x) => x.type === 'game.started')?.createdAt;
      const end = ev.find((x) => x.type === 'game.finished')?.createdAt ?? ev.at(-1)?.createdAt;
      const decodeCol = decodes.length ? `${fmt(pctl(decodes, 50))} / ${fmt(pctl(decodes, 90))}` : 'n/a';
      line(
        `| ${g.name} | ${s.players.length} | ${result} | ${from} | ${perCreature} | ${decodeCol} | ${timedOut} | ${stumps} | ${veiled} | ${reactions} | ${answers} / ${s.players.length} | ${aiTexts} | ${fmt(start && end ? (end - start) / 60000 : NaN, 0)} |`,
      );
    }
    line();
    line(`Decode time overall: ${allDecodes.length} parts, p50 ${fmt(pctl(allDecodes, 50))} s, p90 ${fmt(pctl(allDecodes, 90))} s (the spotlight lasts ${CREATURE_RULES.spotlightMs / 1000} s).`);
    line(
      'Tuning knobs: `CREATURE_RULES` in `packages/shared-contracts/src/creature-lab.ts` (drawing time, spotlight time, share that must agree, decoys come from the crew size in `dealAll`); the commissions in `games/creature-lab/commissions/`; the prompts in `apps/game-server/src/games/creature-lab/prompts.ts`.',
    );
    line();
  }

  // --- Spec Telephone -------------------------------------------------------------------------
  const specGames = played.filter((g) => g.gameType === 'spec-telephone');
  if (specGames.length) {
    const aiTasks = db
      .select()
      .from(agentTasks)
      .where(and(inArray(agentTasks.gameId, specGames.map((g) => g.id)), inArray(agentTasks.taskType, ['spec-client', 'spec-sprint'])))
      .all();
    line('## Spec Telephone');
    line();
    line(
      'Per project. Moods are the share of what the client asked for, per sprint (the demo average). Missing work is what the deadline filled in (an empty spec, a blank sketch, the screen unchanged, no fixes).',
    );
    line();
    line('| Project | Team | Result | Moods (%) | Client from | Notes (sprints 2, 3) | Spec length (avg chars) | Missing: spec / sketch / build / QA | QA won back (points) | Retro picks | Sprint times (min) |');
    line('|---|---|---|---|---|---|---|---|---|---|---|');
    const allSpecLengths: number[] = [];
    for (const g of specGames) {
      const world = db.select().from(worldStates).where(eq(worldStates.gameId, g.id)).get();
      if (!world) continue;
      const t = specDefaults(world.state as SpecState);
      const ev = db.select().from(gameEvents).where(eq(gameEvents.gameId, g.id)).orderBy(asc(gameEvents.seq)).all();
      const payload = (x: (typeof ev)[number]) => (x.payload ?? {}) as Record<string, unknown>;
      const result = t.phase === 'done' && t.outcome ? `${t.outcome.result} ${'★'.repeat(t.outcome.stars)}` : `unfinished (sprint ${t.sprint}, ${t.phase})`;
      const moods = t.moods.map((m) => Math.round(m * 100)).join(' / ') || 'n/a';
      const clientTask = aiTasks.find((x) => x.gameId === g.id && x.taskType === 'spec-client' && x.status === 'completed');
      const skipped = ev.find((x) => x.type === 'spec.client.skipped');
      const from =
        t.source === 'ai'
          ? `ai${clientTask ? ` (${fmt((clientTask.updatedAt - clientTask.createdAt) / 1000, 0)} s)` : ' (the event’s)'}`
          : t.source === 'library'
            ? `built-in${skipped ? ` (${String(payload(skipped)['reason'] ?? '')})` : ''}`
            : 'n/a';
      const notes = [2, 3]
        .filter((n) => n <= t.sprint)
        .map((n) => {
          const done = ev.find((x) => x.type === 'spec.lines.installed' && payload(x)['sprint'] === n);
          if (done) return `ai ${String(payload(done)['used'])}/${String(payload(done)['expected'])}`;
          const failed = ev.find((x) => x.type === 'spec.lines.failed' && payload(x)['sprint'] === n);
          return failed ? `templates (${String(payload(failed)['reason'] ?? '')})` : 'templates';
        })
        .join('; ');
      const lengths = ev.filter((x) => x.type === 'spec.handed.in' && payload(x)['step'] === 'spec').map((x) => Number(payload(x)['chars'] ?? 0));
      allSpecLengths.push(...lengths);
      const missing = (['spec', 'design', 'build', 'qa'] as const)
        .map((step) => ev.filter((x) => x.type === 'spec.step.ended' && payload(x)['step'] === step).reduce((n, x) => n + ((payload(x)['missing'] as unknown[]) ?? []).length, 0))
        .join(' / ');
      const qaGain = Math.round(t.records.flat().reduce((n, r) => n + (r.score - r.scoreBeforeQa), 0) * 100);
      const retros = ev.filter((x) => x.type === 'spec.retro.decided').map((x) => String(payload(x)['chosen'])).join(', ') || 'none';
      const starts = ev.filter((x) => x.type === 'spec.sprint.started');
      const times = starts
        .map((st, i) => {
          const end = starts[i + 1] ?? ev.find((x) => x.type === 'spec.finished');
          return end ? fmt((end.createdAt - st.createdAt) / 60000, 1) : '…';
        })
        .join(' / ');
      line(
        `| ${g.name} | ${t.players.length} | ${result} | ${moods} | ${from} | ${notes || 'n/a'} | ${fmt(avg(lengths), 0)} | ${missing} | ${qaGain} | ${retros} | ${times || 'n/a'} |`,
      );
    }
    line();
    line(
      `Specs overall: ${allSpecLengths.length}, median ${fmt(pctl(allSpecLengths, 50), 0)} characters (the limit is ${SPEC_RULES.specMaxChars}, ${SPEC_RULES.specBoostChars} with the boost). Specs near the limit mean the squeeze bites; short ones mean the request is easy to copy.`,
    );
    line(
      'Tuning knobs: `SPEC_RULES` in `packages/shared-contracts/src/spec-telephone.ts` (step times, spec length, QA fixes, star thresholds, the scope-creep weight); check a change with `spec-telephone-balance.test.ts` first. The built-in clients are in `games/spec-telephone/clients/`; the prompts in `apps/game-server/src/games/spec-telephone/prompts.ts`.',
    );
    line();
  }

  // --- 3 AM Incident --------------------------------------------------------------------------
  const incidentGames = played.filter((g) => g.gameType === 'incident');
  if (incidentGames.length) {
    const aiTasks = db
      .select()
      .from(agentTasks)
      .where(and(inArray(agentTasks.gameId, incidentGames.map((g) => g.id)), inArray(agentTasks.taskType, ['incident-week', 'incident-answer'])))
      .all();
    const k = (n: number) => `${fmt(n / 1000, 0)}k`;
    line('## 3 AM Incident');
    line();
    line(
      `Per week. Users are the week's total against the SLA (${k(INCIDENT_RULES.slaBudget)}). Each night: minutes to the fix (or "CTO" when she took over at ten minutes), wrong fixes, users, and ✓ when the crew named the change that caused it. Pages: typed (answered by the host's AI) / by topic / typed but answered from the script because the AI couldn't.`,
    );
    line();
    line('| Week | Crew | Result | Users (SLA) | Week from | Nights | Pages: typed / topic / script | Answer time p50 (s) | Clues shared | Admissions | Post-mortem pick |');
    line('|---|---|---|---|---|---|---|---|---|---|---|');
    const allAnswers: number[] = [];
    for (const g of incidentGames) {
      const world = db.select().from(worldStates).where(eq(worldStates.gameId, g.id)).get();
      if (!world) continue;
      const n = incidentDefaults(world.state as IncidentState);
      const ev = db.select().from(gameEvents).where(eq(gameEvents.gameId, g.id)).orderBy(asc(gameEvents.seq)).all();
      const payload = (x: (typeof ev)[number]) => (x.payload ?? {}) as Record<string, unknown>;
      const affected = n.nights.reduce((sum, x) => sum + (x.affected ?? 0), 0);
      const result = n.phase === 'done' && n.outcome ? `${n.outcome.result} ${'★'.repeat(n.outcome.stars)}` : `unfinished (night ${n.night}, ${n.phase})`;
      const weekTask = aiTasks.find((x) => x.gameId === g.id && x.taskType === 'incident-week' && x.status === 'completed');
      const skipped = ev.find((x) => x.type === 'incident.week.skipped');
      const from =
        n.source === 'ai'
          ? `ai${weekTask ? ` (${fmt((weekTask.updatedAt - weekTask.createdAt) / 1000, 0)} s)` : ' (the event’s)'}`
          : n.source === 'library'
            ? `built-in ${n.libraryId ?? ''}${skipped ? ` (${String(payload(skipped)['reason'] ?? '')})` : ''}`
            : 'n/a';
      const nights = ev
        .filter((x) => x.type === 'incident.night.fixed' || x.type === 'incident.night.lost')
        .map((x) => {
          const p = payload(x);
          const when = x.type === 'incident.night.lost' ? 'CTO' : `${fmt(Number(p['minutes']), 1)} min`;
          return `${when}, ${Number(p['wrongFixes'] ?? 0)} wrong, ${k(Number(p['affected'] ?? 0))}${p['rightChange'] ? ' ✓' : ''}`;
        })
        .join(' · ');
      const asked = ev.filter((x) => x.type === 'incident.asked').map(payload);
      const typed = asked.filter((p) => p['typed'] && !p['builtIn']).length;
      const script = asked.filter((p) => p['typed'] && p['builtIn']).length;
      const topics = asked.filter((p) => !p['typed']).length;
      const answers = aiTasks.filter((x) => x.gameId === g.id && x.taskType === 'incident-answer' && x.status === 'completed').map((x) => (x.updatedAt - x.createdAt) / 1000);
      allAnswers.push(...answers);
      const dealt = n.week ? n.week.nights.slice(0, n.nights.filter((x) => x.startedAt !== null).length).reduce((sum, x) => sum + x.clues.length, 0) : 0;
      const shared = n.nights.reduce((sum, x) => sum + x.shared.length, 0);
      const admitted = asked.filter((p) => p['admitted']).length;
      const f = n.outcome?.finding ?? null;
      const pick = !n.outcome ? 'n/a' : f && n.week ? `${n.week.staff[f.culprit]?.name ?? '?'}, ${INCIDENT_MOTIVE_TEXT[f.motive].toLowerCase()}${n.outcome.evidenceRight ? '' : ' (evidence off)'}` : 'none agreed';
      line(`| ${g.name} | ${n.players.length} | ${result} | ${k(affected)}${n.outcome ? (n.outcome.slaHeld ? ' ✓' : ' ✗') : ''} | ${from} | ${nights || 'n/a'} | ${typed} / ${topics} / ${script} | ${fmt(pctl(answers, 50))} | ${shared} of ${dealt} | ${admitted} | ${pick} |`);
    }
    line();
    line(`Answers overall: ${allAnswers.length}, p50 ${fmt(pctl(allAnswers, 50))} s, p90 ${fmt(pctl(allAnswers, 90))} s (the crew waits with the counter climbing; over 10 s feels slow).`);
    line(
      'Tuning knobs: `INCIDENT_RULES` in `packages/shared-contracts/src/incident.ts` (the counter, wrong-fix and CTO penalties, the SLA, pages per player, the share that must agree, the timers); check a change with `incident-balance.test.ts` first. The built-in weeks are in `games/incident/weeks/`; the prompts in `apps/game-server/src/games/incident/prompts.ts`.',
    );
    line();
  }

  // --- Ship It --------------------------------------------------------------------------------
  const shipItGames = played.filter((g) => g.gameType === 'ship-it');
  if (shipItGames.length) {
    const aiTasks = db
      .select()
      .from(agentTasks)
      .where(and(inArray(agentTasks.gameId, shipItGames.map((g) => g.id)), inArray(agentTasks.taskType, ['shipit-startup', 'shipit-epilogue'])))
      .all();
    line('## Ship It');
    line();
    line(
      `Per startup. Users are where the team ended against the Demo Day target (${SHIPIT_RULES.usersTarget.toLocaleString('en-GB')}). Shortcuts: taken / went off / taken down by a refactor. Planning: how long the team took to ship each sprint (the timer ships at ${SHIPIT_RULES.planMs / 60_000} minutes), and how many sprints the timer shipped.`,
    );
    line();
    line('| Startup | Team | Result | Users | Sprints | Startup from | Cards shipped (proper / shortcut) | Shortcuts: taken / off / defused | Check-ins met | Dilemmas (yes / no) | Planning p50 (s) | Timer shipped | Story |');
    line('|---|---|---|---|---|---|---|---|---|---|---|---|---|');
    const allPlans: number[] = [];
    for (const g of shipItGames) {
      const world = db.select().from(worldStates).where(eq(worldStates.gameId, g.id)).get();
      if (!world) continue;
      const k = shipItDefaults(world.state as ShipItState);
      const ev = db.select().from(gameEvents).where(eq(gameEvents.gameId, g.id)).orderBy(asc(gameEvents.seq)).all();
      const payload = (x: (typeof ev)[number]) => (x.payload ?? {}) as Record<string, unknown>;
      const result =
        k.phase === 'done' && k.outcome
          ? `${k.outcome.result} ${'★'.repeat(k.outcome.stars)}${k.outcome.reason === 'demo-day' ? '' : ` (${k.outcome.reason})`}`
          : `unfinished (sprint ${k.sprint}, ${k.phase})`;
      const startupTask = aiTasks.find((x) => x.gameId === g.id && x.taskType === 'shipit-startup' && x.status === 'completed');
      const skipped = ev.find((x) => x.type === 'shipit.startup.skipped');
      const from =
        k.source === 'ai'
          ? `ai${startupTask ? ` (${fmt((startupTask.updatedAt - startupTask.createdAt) / 1000, 0)} s)` : ' (the event’s)'}`
          : k.source === 'library'
            ? `built-in ${k.libraryId ?? ''}${skipped ? ` (${String(payload(skipped)['reason'] ?? '')})` : ''}`
            : 'n/a';
      const shipped = ev.filter((x) => x.type === 'shipit.sprint.shipped');
      const cards = shipped.flatMap((x) => (payload(x)['shipped'] as { mode: string }[] | undefined) ?? []);
      const proper = cards.filter((c) => c.mode === 'proper').length;
      const plans = ev
        .filter((x) => x.type === 'shipit.planning')
        .flatMap((x) => {
          const sprint = payload(x)['sprint'];
          const done = shipped.find((y) => payload(y)['sprint'] === sprint);
          return done ? [(done.createdAt - x.createdAt) / 1000] : [];
        });
      allPlans.push(...plans);
      const timer = shipped.filter((x) => payload(x)['shippedBy'] === 'timer').length;
      const dilemmas = ev.filter((x) => x.type === 'shipit.event.applied' && payload(x)['kind'] === 'dilemma');
      const yes = dilemmas.filter((x) => payload(x)['decided'] === 'yes').length;
      const story = k.epilogue ? k.epilogue.source : k.phase === 'done' ? 'writing' : 'n/a';
      line(
        `| ${g.name} | ${k.players.length} | ${result} | ${k.meters.users.toLocaleString('en-GB')} | ${k.history.length - 1} | ${from} | ${proper} / ${cards.length - proper} | ${k.notes.length} / ${k.notes.filter((n) => n.status === 'off').length} / ${k.notes.filter((n) => n.status === 'defused').length} | ${k.checkins.filter((c) => c.met).length} of ${k.checkins.length} | ${yes} / ${dilemmas.length - yes} | ${fmt(pctl(plans, 50), 0)} | ${timer} of ${shipped.length} | ${story} |`,
      );
    }
    line();
    line(`Planning overall: ${allPlans.length} sprints, p50 ${fmt(pctl(allPlans, 50), 0)} s, p90 ${fmt(pctl(allPlans, 90), 0)} s. Near ${SHIPIT_RULES.planMs / 1000} s means the board is too much to read; very short means nobody is talking.`);
    line(
      'Tuning knobs: `SHIPIT_RULES` in `packages/shared-contracts/src/ship-it.ts` (the timers, capacity, the starting meters, burn, growth and churn, the target, the notes’ delay) and the tables in `apps/game-server/src/games/ship-it/engine.ts` (what each kind of card and event does, the investors’ bars); check a change with `ship-it-balance.test.ts` first. The built-in startups are in `games/ship-it/startups/`; the prompts in `apps/game-server/src/games/ship-it/prompts.ts`.',
    );
    line();
  }

  // --- Events ---------------------------------------------------------------------------------
  const eventRows = db.select().from(events).where(gte(events.createdAt, since)).orderBy(asc(events.createdAt)).all();
  const startedEvents = eventRows.filter((e) => e.status !== 'lobby');
  if (startedEvents.length) {
    line('## Events');
    line();
    line('Bigger groups split into crews that all played the same game. Crews in finishing order: winners first, then by when they finished.');
    line();
    line('| Event | Game | People | Crews | Crew results (in order of finishing) |');
    line('|---|---|---|---|---|');
    for (const e of startedEvents) {
      const people = db.select().from(eventMembers).where(eq(eventMembers.eventId, e.id)).all().filter((m) => m.leftAt === null).length;
      const crewGames = db.select().from(games).where(eq(games.eventId, e.id)).orderBy(asc(games.crew)).all();
      const results = crewGames
        .map((g) => {
          const w = db.select().from(worldStates).where(eq(worldStates.gameId, g.id)).get();
          const phase = (w?.state as { phase?: string } | undefined)?.phase ?? 'unknown';
          return { name: crewName(g.crew ?? 0), phase, won: phase === 'victory', at: w?.updatedAt ?? 0, status: g.status };
        })
        .sort((a, b) => Number(b.won) - Number(a.won) || a.at - b.at)
        .map((c) => `${c.name}: ${c.phase === 'victory' || c.phase === 'defeat' ? c.phase : c.status === 'closed' ? 'ended early' : 'unfinished'}`)
        .join('; ');
      line(`| ${e.name} | ${e.gameType} | ${people} | ${crewGames.length} | ${results || 'n/a'} |`);
    }
    line();
  }

  // --- AI reliability and latency ---------------------------------------------------------
  line('## AI reliability and latency');
  line();
  const gameIds = played.map((g) => g.id);
  const tasks = gameIds.length ? db.select().from(agentTasks).where(inArray(agentTasks.gameId, gameIds)).all() : [];
  line('| Task type | Created | Completed by agent | Manual | Failed | Timed out | Never delivered | Latency p50 / p90 (s) |');
  line('|---|---|---|---|---|---|---|---|');
  for (const type of TaskType.options) {
    const ts = tasks.filter((t) => t.taskType === type);
    if (!ts.length) continue;
    const agent = ts.filter((t) => t.status === 'completed' && t.source === 'agent');
    const lat = agent.map((t) => (t.updatedAt - t.createdAt) / 1000);
    line(
      `| ${type} | ${ts.length} | ${agent.length} (${pct(agent.length, ts.length)}) | ${ts.filter((t) => t.source === 'manual').length} | ${ts.filter((t) => t.status === 'failed').length} | ${ts.filter((t) => t.status === 'timed_out').length} | ${ts.filter((t) => t.deliveries === 0).length} | ${fmt(pctl(lat, 50))} / ${fmt(pctl(lat, 90))} |`,
    );
  }
  if (!tasks.length) line('| (no agent tasks) | | | | | | | |');
  const failures = tasks.filter((t) => t.error).map((t) => t.error!.slice(0, 120));
  if (failures.length) {
    line();
    line('Most common errors:');
    const counts = new Map<string, number>();
    for (const f of failures) counts.set(f, (counts.get(f) ?? 0) + 1);
    for (const [msg, n] of [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5)) line(`- ${n}× ${msg}`);
  }
  line();

  // --- AI usage ------------------------------------------------------------------------------
  line('## AI usage (tokens and estimated cost)');
  line();
  line("Reported by each player's Claude Code per task, failed attempts included. Costs are Claude Code's");
  line('estimates at list prices (or the organization rates), not bills.');
  line();
  const metered = tasks.filter((t) => t.usageInputTokens !== null);
  const tokensOf = (t: (typeof tasks)[number]) =>
    (t.usageInputTokens ?? 0) + (t.usageOutputTokens ?? 0) + (t.usageCacheReadTokens ?? 0) + (t.usageCacheWriteTokens ?? 0);
  const usd = (n: number) => `$${n.toFixed(2)}`;
  if (!metered.length) {
    line('No live AI usage was reported.');
  } else {
    line('| Task type | Tasks | Tokens (in / out / cache) | Est. cost | Per task |');
    line('|---|---|---|---|---|');
    for (const type of TaskType.options) {
      const ts = metered.filter((t) => t.taskType === type);
      if (!ts.length) continue;
      const sum = (f: (t: (typeof ts)[number]) => number | null) => ts.reduce((n, t) => n + (f(t) ?? 0), 0);
      const cost = sum((t) => t.usageCostUsd);
      line(
        `| ${type} | ${ts.length} | ${sum((t) => t.usageInputTokens)} / ${sum((t) => t.usageOutputTokens)} / ${sum((t) => (t.usageCacheReadTokens ?? 0) + (t.usageCacheWriteTokens ?? 0))} | ${usd(cost)} | ${Math.round(ts.reduce((n, t) => n + tokensOf(t), 0) / ts.length)} tokens, ${usd(cost / ts.length)} |`,
      );
    }
    line();
    line('| Game | Tokens | Est. cost |');
    line('|---|---|---|');
    for (const g of played) {
      const ts = metered.filter((t) => t.gameId === g.id);
      if (ts.length) line(`| ${g.name} | ${ts.reduce((n, t) => n + tokensOf(t), 0)} | ${usd(ts.reduce((n, t) => n + (t.usageCostUsd ?? 0), 0))} |`);
    }
  }
  line();

  // --- Connection stability ----------------------------------------------------------------
  line('## Connection stability');
  line();
  const conns = db.select().from(connectionEvents).where(gte(connectionEvents.at, since)).all();
  for (const kind of ['play', 'bridge'] as const) {
    const ks = conns.filter((c) => c.kind === kind);
    const drops = ks.filter((c) => c.event === 'disconnect' && c.reason !== 'client namespace disconnect' && c.reason !== 'io client disconnect');
    const reasons = new Map<string, number>();
    for (const d of drops) reasons.set(d.reason ?? 'unknown', (reasons.get(d.reason ?? 'unknown') ?? 0) + 1);
    line(
      `- **${kind === 'play' ? 'Browsers' : 'Agent bridges'}**: ${ks.filter((c) => c.event === 'connect').length} connects, ${drops.length} unexpected drops` +
        (reasons.size ? ` (${[...reasons.entries()].map(([r, n]) => `${r}: ${n}`).join(', ')})` : ''),
    );
  }
  line();

  // --- Host resources ----------------------------------------------------------------------
  line('## Host laptop resources');
  line();
  const samples = db.select().from(hostSamples).where(gte(hostSamples.at, since)).all();
  if (samples.length) {
    line(`${samples.length} samples. Memory (RSS) avg ${fmt(avg(samples.map((s) => s.rssMb)), 0)} MB, max ${Math.max(...samples.map((s) => s.rssMb))} MB.`);
    line(`CPU avg ${fmt(avg(samples.map((s) => s.cpuPct)), 0)}% of one core, max ${Math.max(...samples.map((s) => s.cpuPct))}%. Peak sockets ${Math.max(...samples.map((s) => s.sockets))}.`);
  } else {
    line('No samples yet (the host records one per minute while running).');
  }
  line();

  // --- Enjoyment, difficulty, collaboration ---------------------------------------------------
  line('## Player feedback');
  line();
  const fb = gameIds.length ? db.select().from(gameFeedback).where(inArray(gameFeedback.gameId, gameIds)).all() : [];
  if (fb.length) {
    line(`${fb.length} responses. Fun ${fmt(avg(fb.map((f) => f.fun)))} / 5 · Difficulty ${fmt(avg(fb.map((f) => f.difficulty)))} / 5 (3 = just right) · "Needed each other" ${fmt(avg(fb.map((f) => f.collaboration)))} / 5.`);
    const comments = fb.filter((f) => f.comment);
    if (comments.length) {
      line();
      for (const c of comments) line(`> ${c.comment!.replace(/\n/g, ' ')} (${who(c.userId)})`);
    }
  } else {
    line('No feedback yet.');
  }
  line();
  return out.join('\n');
}
