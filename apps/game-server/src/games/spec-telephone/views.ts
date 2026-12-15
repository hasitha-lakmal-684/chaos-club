import { SPEC_RULES, SPEC_STEPS, type SpecJob, type SpecPrivateView, type SpecReveal, type SpecStep, type SpecView } from '@chaos-club/shared-contracts';
import { assignee, awardViews, fixLimit, handedIn, jobOf, specLimit, type RevealRecord, type SpecState } from './engine.js';

/**
 * What each player may see. During the steps the shared view says only who has handed in; a
 * screen's spec, sketch and build reach the next step's player alone (the private view). At the
 * demo a screen's whole chain becomes visible to the crew.
 */

const isStep = (phase: string): phase is SpecStep => (SPEC_STEPS as readonly string[]).includes(phase);

export function revealView(s: SpecState, r: RevealRecord, name: (id: string) => string): SpecReveal {
  return {
    screen: r.screen,
    title: s.screens[r.screen]?.title ?? `Screen ${r.screen + 1}`,
    sprint: r.sprint,
    chain: SPEC_STEPS.map((step, i) => ({ step, userId: r.chain[i]!, name: name(r.chain[i]!) })),
    request: r.request,
    spec: r.spec,
    sketch: r.veiled ? null : r.sketch,
    before: r.before,
    built: r.built,
    fixes: r.fixes,
    final: r.final,
    checks: r.checks,
    scoreBeforeQa: r.scoreBeforeQa,
    score: r.score,
    creep: r.creep,
    mood: r.mood,
    reaction: r.reaction,
    veiled: r.veiled,
  };
}

export function specView(gameId: string, s: SpecState, names: Map<string, string>, now: number): SpecView {
  const name = (id: string) => names.get(id) ?? 'Someone';
  const step = isStep(s.phase) ? s.phase : null;
  const current = s.records[s.sprint - 1] ?? [];
  const finished = s.moods.length; // sprints whose demo is over
  return {
    kind: 'spec-telephone',
    gameId,
    version: s.version,
    serverNow: now,
    phase: s.phase,
    sprint: s.sprint,
    sprints: SPEC_RULES.sprints,
    deadline: s.deadline,
    client: s.client ? { company: s.client.company, contact: s.client.contact, app: s.client.app, pitch: s.client.pitch } : null,
    source: s.source,
    aiSeat: s.aiSeat ? name(s.aiSeat) : null,
    writing: s.phase === 'client' && !!s.writer,
    aiLines: s.sprint > 1 && s.lines?.sprint === s.sprint && s.lines.status === 'ai',
    email: s.phase === 'client' ? null : s.email,
    players: s.players.map((userId) => ({ userId, displayName: name(userId) })),
    screens: s.screens.map((sc, i) => ({
      index: i,
      title: sc.title,
      chain: SPEC_STEPS.map((st) => {
        const userId = assignee(s, i, st);
        return { step: st, userId, name: name(userId) };
      }),
      done: step ? handedIn(s.work[i]!, step) : false,
    })),
    ready: s.phase === 'kickoff' ? [...s.ready] : [],
    boost: s.boost,
    demo: s.phase === 'demo' ? { index: s.demo, of: s.screens.length } : null,
    reveals: s.phase === 'demo' ? current.slice(0, s.demo + 1).map((r) => revealView(s, r, name)) : [],
    history: s.records.slice(0, finished).map((recs, i) => ({ sprint: i + 1, mood: s.moods[i]!, reveals: recs.map((r) => revealView(s, r, name)) })),
    retro: s.retro
      ? {
          options: s.retro.options,
          votes: Object.fromEntries(s.retro.options.map((o) => [o, Object.values(s.retro!.votes).filter((v) => v === o).length])),
          voted: Object.keys(s.retro.votes),
          chosen: null,
        }
      : null,
    moods: [...s.moods],
    outcome: s.outcome ? { result: s.outcome.result, stars: s.outcome.stars, mood: s.outcome.mood, letter: s.outcome.letter, awards: awardViews(s, name) } : null,
    hostId: s.hostId,
  };
}

export function specPrivateView(s: SpecState, userId: string): SpecPrivateView {
  const vote = s.retro?.votes[userId] ?? null;
  if (!isStep(s.phase)) return { job: null, vote };
  const step = s.phase;
  const screen = jobOf(s, userId, step);
  const w = s.work[screen];
  if (screen < 0 || !w) return { job: null, vote };
  const job: SpecJob = {
    step,
    screen,
    title: s.screens[screen]!.title,
    request: step === 'spec' || step === 'qa' ? w.request : null,
    spec: step === 'design' ? (w.spec ?? '') : null,
    sketch: step === 'build' ? (w.sketch ?? []) : null,
    before: w.before,
    built: step === 'qa' ? (w.built ?? w.before) : null,
    specMaxChars: specLimit(s),
    fixes: fixLimit(s),
    submitted: handedIn(w, step),
  };
  return { job, vote };
}
