import {
  clientProblems,
  describeRequirement,
  extrasOf,
  lineProblems,
  SpecClient,
  specMood,
  specStars,
  SPEC_COLORS,
  SPEC_ICONS,
  SPEC_KINDS,
  SPEC_RETROS,
  SPEC_RULES as R,
  SPEC_STEPS,
  type SpecAction,
  type SpecAiSprint,
  type SpecAward,
  type SpecCheck,
  type SpecFix,
  type SpecMood,
  type SpecPhase,
  type SpecRequirementShape,
  type SpecRetro,
  type SpecStep,
  type SpecStroke,
  type SpecWidget,
} from '@chaos-club/shared-contracts';

/**
 * Spec Telephone rules. Pure: (state, input, now) -> { state, events }, seeded, no I/O. The
 * client's requirements are content; whether a build meets them is decided here alone
 * (`scoreScreen`). Sprints 2 and 3 are planned here too: which requirement changes, and the new
 * one. Time only moves through `tickSpec`. Every function clones the state first.
 */

export type SpecEventType =
  | 'spec.world.created'
  | 'spec.client.requested'
  | 'spec.client.installed'
  | 'spec.client.rejected'
  | 'spec.client.skipped'
  | 'spec.lines.requested'
  | 'spec.lines.installed'
  | 'spec.lines.failed'
  | 'spec.sprint.started'
  | 'spec.ready'
  | 'spec.step.started'
  | 'spec.handed.in'
  | 'spec.step.ended'
  | 'spec.demo.started'
  | 'spec.screen.demoed'
  | 'spec.sketch.veiled'
  | 'spec.retro.started'
  | 'spec.retro.voted'
  | 'spec.retro.decided'
  | 'spec.finished'
  | 'spec.resumed';

export interface SpecEvent {
  type: SpecEventType;
  actorUserId: string | null;
  payload: Record<string, unknown>;
}

export interface SpecResult {
  state: SpecState;
  events: SpecEvent[];
}

export class SpecTelephoneError extends Error {
  constructor(
    readonly code: 'invalid_action' | 'invalid_state' | 'forbidden',
    message: string,
  ) {
    super(message);
  }
}

/** A requirement as the game keeps it. */
export interface SpecReq extends SpecRequirementShape {
  id: number;
  /** The sprint it was added in. */
  since: number;
  /** The sprint it was last changed in (null: never). */
  changedIn: number | null;
}

export interface ScreenState {
  title: string;
  opener: string;
  aside: string | null;
  /** Sprint-1 lines, by requirement id (the client's own words). */
  lines: Record<string, string>;
  /** Spare labels for later sprints (used ones are removed). */
  labels: string[];
  reqs: SpecReq[];
  /** The screen as it stands (after the last QA). */
  build: SpecWidget[];
}

/** One screen's work in the current sprint. Null: not handed in (yet). */
export interface Work {
  request: string;
  spec: string | null;
  sketch: SpecStroke[] | null;
  built: SpecWidget[] | null;
  fixes: SpecFix[] | null;
  /** The screen before this sprint. */
  before: SpecWidget[];
  added: number | null;
  changed: number | null;
  /** Sprints 2 and 3: what the client brings up about this screen, in order. */
  items: PlanItem[];
}

/** One thing the client brings up in sprints 2 and 3: a requirement still unmet, changed, or new. */
export interface PlanItem {
  req: number;
  what: 'unmet' | 'changed' | 'new';
  /** Changed: the requirement as it was, in plain words. */
  old: string | null;
}

/** The next sprint, planned: the screens with their changes, and what the client brings up. */
export interface SprintPlan {
  sprint: number;
  screens: ScreenState[];
  items: PlanItem[][];
  nextReqId: number;
}

/** The host's AI wording a sprint's notes and email (sprints 2 and 3). */
export interface SprintLines {
  sprint: number;
  status: 'writing' | 'ai' | 'failed';
  taskId: string | null;
  email: string | null;
  /** By "screen:req". Only lines that passed the checks. */
  byReq: Record<string, string>;
  rejected: number;
}

/** One screen's chain in one sprint, scored (what the demo shows). */
export interface RevealRecord {
  screen: number;
  sprint: number;
  /** User ids, one per step (PM, Designer, Developer, QA). */
  chain: string[];
  request: string;
  spec: string;
  sketch: SpecStroke[];
  before: SpecWidget[];
  built: SpecWidget[];
  fixes: SpecFix[];
  final: SpecWidget[];
  checks: SpecCheck[];
  scoreBeforeQa: number;
  score: number;
  creep: number;
  mood: SpecMood;
  reaction: string;
  veiled: boolean;
}

export interface SpecOutcome {
  result: 'victory' | 'defeat';
  stars: number;
  mood: number;
  letter: string;
  awards: { title: string; text: string; userIds: string[] }[];
}

export interface SpecState {
  kind: 'spec-telephone';
  version: number;
  seed: number;
  /** In join order. */
  players: string[];
  /** The game's creator (may veil sketches). */
  hostId: string | null;
  phase: SpecPhase;
  /** 1-based. */
  sprint: number;
  client: SpecClient | null;
  source: 'ai' | 'library' | null;
  libraryId: string | null;
  /** Whose seat's AI writes for this game, and the task writing the client (S4). */
  aiSeat: string | null;
  writer: { taskId: string; attempt: number } | null;
  /** The next (or current) sprint's lines from the host's AI. */
  lines: SprintLines | null;
  screens: ScreenState[];
  work: Work[];
  deadline: number | null;
  ready: string[];
  email: string | null;
  /** Demo: the screen showing. */
  demo: number;
  /** Scored chains, by sprint (index sprint - 1). */
  records: RevealRecord[][];
  /** The client's mood per finished sprint (0..1). */
  moods: number[];
  retro: { options: SpecRetro[]; votes: Record<string, SpecRetro> } | null;
  /** This sprint's retro boost. */
  boost: SpecRetro | null;
  nextReqId: number;
  outcome: SpecOutcome | null;
}

// ---------------------------------------------------------------------------
// Creation and the client
// ---------------------------------------------------------------------------

export function screensFor(players: number): number {
  return Math.max(1, Math.min(R.maxScreens, players));
}

export function createSpecWorld(players: string[], seed: number, hostId: string | null): SpecResult {
  if (players.length === 0) throw new SpecTelephoneError('invalid_state', 'Nobody to play');
  const state: SpecState = {
    kind: 'spec-telephone',
    version: 1,
    seed,
    players: [...players],
    hostId,
    phase: 'client',
    sprint: 1,
    client: null,
    source: null,
    libraryId: null,
    aiSeat: null,
    writer: null,
    lines: null,
    screens: [],
    work: [],
    deadline: null,
    ready: [],
    email: null,
    demo: 0,
    records: [],
    moods: [],
    retro: null,
    boost: null,
    nextReqId: 1,
    outcome: null,
  };
  return { state, events: [{ type: 'spec.world.created', actorUserId: null, payload: { players: players.length, seed } }] };
}

/** Validates a client (schema and rules) and starts sprint 1 with it. Throws on a bad one. */
export function installClient(state: SpecState, raw: unknown, source: 'ai' | 'library', libraryId: string | null, now: number, seat: string | null = state.aiSeat): SpecResult {
  if (state.phase !== 'client') throw new SpecTelephoneError('invalid_state', 'The client is already here');
  const parsed = SpecClient.safeParse(raw);
  if (!parsed.success) {
    throw new SpecTelephoneError('invalid_action', `The client is malformed: ${parsed.error.issues.slice(0, 3).map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
  }
  const client = parsed.data;
  const problems = clientProblems(client);
  const need = screensFor(state.players.length);
  if (client.screens.length < need) problems.push(`needs ${need} screens, has ${client.screens.length}`);
  if (problems.length) throw new SpecTelephoneError('invalid_action', `The client breaks the rules: ${problems.slice(0, 3).join('; ')}`);

  const s = clone(state);
  // A smaller crew gets a seeded pick of the screens, in the client's order.
  const keep = shuffle(
    client.screens.map((_, i) => i),
    mulberry32(mix(s.seed, 1)),
  )
    .slice(0, need)
    .sort((a, b) => a - b);
  s.screens = keep.map((i) => {
    const brief = client.screens[i]!;
    const reqs: SpecReq[] = [];
    const lines: Record<string, string> = {};
    for (const r of brief.requirements) {
      const { line, ...shape } = r;
      const id = s.nextReqId++;
      reqs.push({ ...shape, id, since: 1, changedIn: null });
      lines[String(id)] = line;
    }
    return { title: brief.title, opener: brief.opener, aside: brief.aside ?? null, lines, labels: [...brief.labels], reqs, build: [] };
  });
  s.client = client;
  s.source = source;
  s.libraryId = libraryId;
  s.aiSeat = seat;
  s.writer = null;
  const events: SpecEvent[] = [{ type: 'spec.client.installed', actorUserId: null, payload: { source, libraryId, company: client.company, screens: need } }];
  const started = startSprint(s, 1, now);
  return { state: { ...started.state, version: state.version + 1 }, events: [...events, ...started.events] };
}

/** The host's AI started writing the client (S4): wait for it until the deadline. */
export function startWriting(state: SpecState, taskId: string, seat: string, attempt: number, now: number): SpecResult {
  const s = clone(state);
  s.writer = { taskId, attempt };
  s.aiSeat = seat;
  s.deadline = s.deadline ?? now + R.clientWaitMs;
  s.version++;
  return { state: s, events: [] }; // the task's creation logs 'spec.client.requested'
}

/** No AI client (none on the host, too slow, skipped, or rejected twice): a built-in one comes in. */
export function useLibraryClient(state: SpecState, raw: unknown, libraryId: string, reason: string, now: number, actor: string | null = null): SpecResult {
  const installed = installClient(state, raw, 'library', libraryId, now, null);
  return { state: installed.state, events: [{ type: 'spec.client.skipped', actorUserId: actor, payload: { reason: reason.slice(0, 300), libraryId } }, ...installed.events] };
}

/** The AI's client failed its checks: forget the task (the module retries or uses a built-in one). */
export function rejectClient(state: SpecState, reason: string): SpecResult {
  const s = clone(state);
  s.writer = null;
  s.version++;
  return { state: s, events: [{ type: 'spec.client.rejected', actorUserId: null, payload: { reason: reason.slice(0, 300) } }] };
}

// ---------------------------------------------------------------------------
// Sprints
// ---------------------------------------------------------------------------

/** Who works on a screen in a step this sprint: everyone does one job per step, each on a different screen. */
export function assignee(state: SpecState, screen: number, step: SpecStep, sprint = state.sprint): string {
  const n = state.players.length;
  return state.players[(screen + SPEC_STEPS.indexOf(step) + sprint - 1) % n]!;
}

/** The screen a player works on in a step this sprint (-1: none). */
export function jobOf(state: SpecState, userId: string, step: SpecStep): number {
  return state.screens.findIndex((_, i) => assignee(state, i, step) === userId);
}

/**
 * Plans a sprint (2 or 3): which requirement changes, the new one, and what the client brings up
 * about each screen. Pure and seeded: planning during the demo (for the host's AI) and again when
 * the sprint starts gives the same plan, because nothing it reads changes in between.
 */
export function planSprint(state: SpecState, sprint: number): SprintPlan {
  let nextReqId = state.nextReqId;
  const last = state.records[sprint - 2] ?? [];
  const screens: ScreenState[] = [];
  const items: PlanItem[][] = [];
  state.screens.forEach((screen, i) => {
    const rand = mulberry32(mix(state.seed, 1000 * sprint + i));
    const metBefore = new Set((last[i]?.checks ?? []).flatMap((c, k) => (c.met ? [screen.reqs[k]?.id ?? -1] : [])));
    const planned = planChanges(screen, sprint, metBefore, rand, () => nextReqId++);
    screens.push(planned.screen);
    items.push([
      ...planned.screen.reqs
        .filter((r) => r.id !== planned.added && r.id !== planned.changed && !metBefore.has(r.id))
        .map((r): PlanItem => ({ req: r.id, what: 'unmet', old: null })),
      ...(planned.changed !== null ? [{ req: planned.changed, what: 'changed' as const, old: planned.oldText }] : []),
      ...(planned.added !== null ? [{ req: planned.added, what: 'new' as const, old: null }] : []),
    ]);
  });
  return { sprint, screens, items, nextReqId };
}

/** The template line for one thing the client brings up. */
function templateLine(voice: SpecClient['voice'], req: SpecReq, item: PlanItem, rand: () => number): string {
  if (item.what === 'unmet') return fill(pick(voice.nags, rand), { req: describeRequirement(req) });
  if (item.what === 'changed') return fill(pick(voice.changes, rand), { old: item.old ?? 'the old one', new: describeRequirement(req) });
  return fill(pick(voice.additions, rand), { req: describeRequirement(req) });
}

/** A sprint-2/3 request: the AI's line where it passed the checks, the template line otherwise. */
function composeRequest(s: SpecState, i: number): string {
  const screen = s.screens[i]!;
  const rand = mulberry32(mix(s.seed, 3000 * s.sprint + i));
  const ai = s.lines?.sprint === s.sprint && s.lines.status === 'ai' ? s.lines.byReq : {};
  const parts = (s.work[i]?.items ?? []).map((item) => {
    const req = screen.reqs.find((r) => r.id === item.req)!;
    const template = templateLine(s.client!.voice, req, item, rand); // always drawn, so picks don't shift
    return ai[`${i}:${item.req}`] ?? template;
  });
  return [`About ${screen.title}:`, ...parts].join(' ');
}

function sprintEmail(s: SpecState): string {
  const client = s.client!;
  const lastMood = s.moods.at(-1);
  if (s.sprint === 1 || lastMood === undefined) return client.intro;
  if (s.lines?.sprint === s.sprint && s.lines.status === 'ai' && s.lines.email) return s.lines.email;
  return client.voice.emails[specMood(lastMood)];
}

function startSprint(state: SpecState, sprint: number, now: number): SpecResult {
  const s = clone(state);
  s.sprint = sprint;
  if (sprint === 1) {
    s.work = s.screens.map((screen, i) => {
      const rand = mulberry32(mix(s.seed, 1000 * sprint + i));
      const lines = screen.reqs.map((r) => screen.lines[String(r.id)] ?? describeRequirement(r));
      if (screen.aside) lines.splice(Math.floor(rand() * (lines.length + 1)), 0, screen.aside);
      return { request: [screen.opener, ...lines].join(' '), spec: null, sketch: null, built: null, fixes: null, before: [], added: null, changed: null, items: [] };
    });
  } else {
    const plan = planSprint(s, sprint);
    s.screens = plan.screens;
    s.nextReqId = plan.nextReqId;
    s.work = s.screens.map((screen, i) => {
      const items = plan.items[i]!;
      return {
        request: '',
        spec: null,
        sketch: null,
        built: null,
        fixes: null,
        before: structuredClone(screen.build),
        added: items.find((x) => x.what === 'new')?.req ?? null,
        changed: items.find((x) => x.what === 'changed')?.req ?? null,
        items,
      };
    });
    s.work.forEach((w, i) => (w.request = composeRequest(s, i)));
  }
  s.email = sprintEmail(s);
  s.phase = 'kickoff';
  s.ready = [];
  s.demo = 0;
  s.retro = null;
  s.deadline = now + R.kickoffMs;
  s.version++;
  return { state: s, events: [{ type: 'spec.sprint.started', actorUserId: null, payload: { sprint, boost: s.boost, aiLines: s.lines?.sprint === sprint && s.lines.status === 'ai' } }] };
}

// ---------------------------------------------------------------------------
// The host's AI words sprints 2 and 3 (asked when a demo starts)
// ---------------------------------------------------------------------------

/** The sprint the AI may write lines for now: during sprint n's demo or retro, sprint n + 1. */
export function linesWanted(state: SpecState): number | null {
  if ((state.phase !== 'demo' && state.phase !== 'retro') || state.sprint >= R.sprints || !state.client) return null;
  const next = state.sprint + 1;
  return state.lines?.sprint === next ? null : next;
}

export function linesAsked(state: SpecState, sprint: number, taskId: string, seat: string): SpecResult {
  const s = clone(state);
  s.lines = { sprint, status: 'writing', taskId, email: null, byReq: {}, rejected: 0 };
  s.aiSeat = s.aiSeat ?? seat;
  s.version++;
  return { state: s, events: [] }; // the task's creation logs 'spec.lines.requested'
}

/**
 * The AI's lines arrived: each must be about something the client brings up and name all of that
 * requirement's attributes, or it is dropped (the template line stays). Before the sprint's steps
 * start the request is re-worded; the email only while nobody has read it yet. Null: stale.
 */
export function installLines(state: SpecState, taskId: string, answer: SpecAiSprint): SpecResult | null {
  const lines = state.lines;
  if (!lines || lines.taskId !== taskId || lines.status !== 'writing') return null;
  const started = state.sprint === lines.sprint;
  // The steps already started: the team has the template lines; too late to change them.
  if (state.sprint > lines.sprint || state.phase === 'done' || (started && state.phase !== 'kickoff')) return linesFailed(state, taskId, 'too late: the sprint had started');
  const plan: { screens: ScreenState[]; items: PlanItem[][] } = started ? { screens: state.screens, items: state.work.map((w) => w.items) } : planSprint(state, lines.sprint);
  const byReq: Record<string, string> = {};
  let rejected = 0;
  for (const l of answer.lines) {
    const key = `${l.screen}:${l.req}`;
    const item = plan.items[l.screen]?.find((x) => x.req === l.req);
    const req = plan.screens[l.screen]?.reqs.find((r) => r.id === l.req);
    if (!item || !req || byReq[key] || lineProblems(req, l.line).length) {
      rejected++;
      continue;
    }
    byReq[key] = l.line;
  }
  const s = clone(state);
  s.lines = { ...lines, status: 'ai', email: answer.email, byReq, rejected };
  if (started && s.phase === 'kickoff') {
    s.work.forEach((w, i) => (w.request = composeRequest(s, i)));
    if (s.ready.length === 0) s.email = sprintEmail(s);
  }
  s.version++;
  const expected = plan.items.reduce((n, x) => n + x.length, 0);
  return { state: s, events: [{ type: 'spec.lines.installed', actorUserId: null, payload: { sprint: lines.sprint, used: Object.keys(byReq).length, expected, rejected } }] };
}

export function linesFailed(state: SpecState, taskId: string | null, reason: string): SpecResult | null {
  const lines = state.lines;
  if (!lines || lines.status !== 'writing' || (taskId !== null && lines.taskId !== taskId)) return null;
  const s = clone(state);
  s.lines = { ...lines, status: 'failed' };
  s.version++;
  return { state: s, events: [{ type: 'spec.lines.failed', actorUserId: null, payload: { sprint: lines.sprint, reason: reason.slice(0, 300) } }] };
}

/**
 * Sprint 2 and 3: the client changes their mind about one requirement (one that was met, if any)
 * and adds one. Seeded; spare labels come from the screen's own list.
 */
export function planChanges(
  screen: ScreenState,
  sprint: number,
  met: Set<number>,
  rand: () => number,
  nextId: () => number,
): { screen: ScreenState; added: number | null; changed: number | null; oldText: string | null } {
  const sc = structuredClone(screen);
  const takenWhere = (except?: number) => new Set(sc.reqs.filter((r) => r.id !== except && r.where).map((r) => r.where!));
  const takeLabel = (): string | null => (sc.labels.length ? sc.labels.splice(Math.floor(rand() * sc.labels.length), 1)[0]! : null);

  // The change: prefer a requirement the team got right.
  let changed: number | null = null;
  let oldText: string | null = null;
  const candidates = shuffle(sc.reqs, rand).sort((a, b) => Number(met.has(b.id)) - Number(met.has(a.id)));
  outer: for (const req of candidates) {
    for (const attr of shuffle(extrasOf(req), rand)) {
      const before = describeRequirement(req);
      if (attr === 'color') req.color = other(SPEC_COLORS, req.color!, rand);
      else if (attr === 'icon') req.icon = other(SPEC_ICONS, req.icon!, rand);
      else if (attr === 'label') {
        const label = takeLabel();
        if (!label) continue;
        req.label = label;
      } else {
        const flip = req.where === 'top' ? 'bottom' : 'top';
        if (takenWhere(req.id).has(flip)) continue;
        req.where = flip;
      }
      req.changedIn = sprint;
      changed = req.id;
      oldText = before;
      break outer;
    }
  }

  // The new feature: a kind and two extras.
  const kind = SPEC_KINDS[Math.floor(rand() * SPEC_KINDS.length)]!;
  const extras = shuffle(['color', 'icon', 'label', 'where'] as const, rand);
  const req: SpecReq = { kind, id: nextId(), since: sprint, changedIn: null };
  let n = 0;
  for (const attr of extras) {
    if (n === 2) break;
    if (attr === 'color') req.color = SPEC_COLORS[Math.floor(rand() * SPEC_COLORS.length)]!;
    else if (attr === 'icon') req.icon = SPEC_ICONS[Math.floor(rand() * SPEC_ICONS.length)]!;
    else if (attr === 'label') {
      const label = takeLabel();
      if (!label) continue;
      req.label = label;
    } else {
      const free = (['top', 'bottom'] as const).filter((w) => !takenWhere().has(w));
      if (!free.length) continue;
      req.where = free[Math.floor(rand() * free.length)]!;
    }
    n++;
  }
  sc.reqs.push(req);
  return { screen: sc, added: req.id, changed, oldText };
}

function stepMs(step: SpecStep, boost: SpecRetro | null): number {
  if (step === 'spec') return R.specMs + (boost === 'specs' ? R.specBoostMs : 0);
  if (step === 'design') return R.designMs + (boost === 'whiteboard' ? R.designBoostMs : 0);
  if (step === 'build') return R.buildMs + (boost === 'pairing' ? R.buildBoostMs : 0);
  return R.qaMs;
}

export function specLimit(state: SpecState): number {
  return state.boost === 'specs' ? R.specBoostChars : R.specMaxChars;
}

export function fixLimit(state: SpecState): number {
  return state.boost === 'qa' ? R.qaBoostFixes : R.qaFixes;
}

function startStep(state: SpecState, step: SpecStep, now: number): SpecResult {
  const s = clone(state);
  s.phase = step;
  s.deadline = now + stepMs(step, s.boost);
  s.version++;
  return { state: s, events: [{ type: 'spec.step.started', actorUserId: null, payload: { sprint: s.sprint, step } }] };
}

/** Whether a screen's current step has been handed in. */
export function handedIn(w: Work, step: SpecStep): boolean {
  return (step === 'spec' ? w.spec : step === 'design' ? w.sketch : step === 'build' ? w.built : w.fixes) !== null;
}

/** Time is up (or everyone handed in): fill the gaps, then the next step or the demo. */
function endStep(state: SpecState, now: number): SpecResult {
  const s = clone(state);
  const step = s.phase as SpecStep;
  const missing: number[] = [];
  s.work.forEach((w, i) => {
    if (handedIn(w, step)) return;
    missing.push(i);
    if (step === 'spec') w.spec = '';
    else if (step === 'design') w.sketch = [];
    else if (step === 'build') w.built = structuredClone(w.before);
    else w.fixes = [];
  });
  const events: SpecEvent[] = [{ type: 'spec.step.ended', actorUserId: null, payload: { sprint: s.sprint, step, missing } }];
  const next = SPEC_STEPS[SPEC_STEPS.indexOf(step) + 1];
  const r = next ? startStep(s, next, now) : startDemo(s, now);
  return { state: r.state, events: [...events, ...r.events] };
}

function startDemo(state: SpecState, now: number): SpecResult {
  const s = clone(state);
  const voice = s.client!.voice;
  s.records[s.sprint - 1] = s.work.map((w, i) => {
    const screen = s.screens[i]!;
    const built = w.built ?? structuredClone(w.before);
    const fixes = w.fixes ?? [];
    const final = applyFixes(built, fixes);
    const before = scoreScreen(screen.reqs, built);
    const after = scoreScreen(screen.reqs, final);
    const mood = specMood(after.score);
    const rand = mulberry32(mix(s.seed, 5000 + 100 * s.sprint + i));
    const checks: SpecCheck[] = screen.reqs.map((r, k) => ({
      ...after.checks[k]!,
      status: r.id === w.added || r.since === s.sprint ? 'new' : r.id === w.changed ? 'changed' : 'carried',
    }));
    screen.build = structuredClone(final);
    return {
      screen: i,
      sprint: s.sprint,
      chain: SPEC_STEPS.map((step) => assignee(s, i, step)),
      request: w.request,
      spec: w.spec ?? '',
      sketch: w.sketch ?? [],
      before: w.before,
      built,
      fixes,
      final,
      checks,
      scoreBeforeQa: before.score,
      score: after.score,
      creep: after.creep,
      mood,
      reaction: pick(voice.reactions[mood], rand),
      veiled: false,
    };
  });
  s.phase = 'demo';
  s.demo = 0;
  s.deadline = now + R.demoScreenMs;
  s.version++;
  const scores = s.records[s.sprint - 1]!.map((r) => Math.round(r.score * 100));
  return { state: s, events: [{ type: 'spec.demo.started', actorUserId: null, payload: { sprint: s.sprint, scores } }] };
}

/** On to the next screen of the demo; after the last, the retro or the end. */
function nextScreen(state: SpecState, now: number, actor: string | null): SpecResult {
  const s = clone(state);
  const events: SpecEvent[] = [{ type: 'spec.screen.demoed', actorUserId: actor, payload: { sprint: s.sprint, screen: s.demo } }];
  s.demo++;
  if (s.demo < s.screens.length) {
    s.deadline = now + R.demoScreenMs;
    s.version++;
    return { state: s, events };
  }
  const records = s.records[s.sprint - 1]!;
  const mood = records.reduce((n, r) => n + r.score, 0) / Math.max(1, records.length);
  s.moods.push(mood);
  if (s.sprint >= R.sprints) {
    const done = finish(s);
    return { state: done.state, events: [...events, ...done.events] };
  }
  const options = shuffle([...SPEC_RETROS], mulberry32(mix(s.seed, 7000 + s.sprint))).slice(0, 3);
  s.phase = 'retro';
  s.retro = { options, votes: {} };
  s.deadline = now + R.retroMs;
  s.version++;
  events.push({ type: 'spec.retro.started', actorUserId: null, payload: { sprint: s.sprint, mood: Math.round(mood * 100), options } });
  return { state: s, events };
}

function decideRetro(state: SpecState, now: number): SpecResult {
  const s = clone(state);
  const retro = s.retro!;
  const counts = retro.options.map((o) => Object.values(retro.votes).filter((v) => v === o).length);
  const best = Math.max(...counts);
  const chosen = retro.options[counts.indexOf(best)]!;
  s.boost = chosen;
  const events: SpecEvent[] = [{ type: 'spec.retro.decided', actorUserId: null, payload: { sprint: s.sprint, chosen, votes: counts } }];
  const next = startSprint(s, s.sprint + 1, now);
  return { state: next.state, events: [...events, ...next.events] };
}

function finish(state: SpecState): SpecResult {
  const s = clone(state);
  const mood = s.moods.reduce((n, m) => n + m, 0) / Math.max(1, s.moods.length);
  const stars = specStars(mood);
  const result = stars >= 1 ? 'victory' : 'defeat';
  s.outcome = { result, stars, mood, letter: result === 'victory' ? s.client!.voice.renewed : s.client!.voice.fired, awards: awards(s) };
  s.phase = 'done';
  s.deadline = null;
  s.retro = null;
  s.version++;
  return { state: s, events: [{ type: 'spec.finished', actorUserId: null, payload: { result, stars, mood: Math.round(mood * 100), moods: s.moods.map((m) => Math.round(m * 100)) } }] };
}

/** Clearest chain, the QA hero, and the most creative interpretation. */
function awards(s: SpecState): SpecOutcome['awards'] {
  const all = s.records.flat();
  if (!all.length) return [];
  const out: SpecOutcome['awards'] = [];
  const title = (r: RevealRecord) => `${s.screens[r.screen]?.title ?? 'A screen'} (sprint ${r.sprint})`;
  const best = [...all].sort((a, b) => b.score - a.score || b.sprint - a.sprint)[0]!;
  out.push({ title: 'Clearest chain', text: `${title(best)}: ${Math.round(best.score * 100)}% of what the client asked for.`, userIds: [...new Set(best.chain)] });
  const saved = new Map<string, number>();
  for (const r of all) saved.set(r.chain[3]!, (saved.get(r.chain[3]!) ?? 0) + (r.score - r.scoreBeforeQa));
  const [hero, gain] = [...saved.entries()].sort((a, b) => b[1] - a[1])[0] ?? [null, 0];
  if (hero && gain > 0.001) out.push({ title: 'QA hero', text: `Their fixes won back ${Math.round(gain * 100)} points across the game.`, userIds: [hero] });
  const worst = [...all].sort((a, b) => a.score - b.score || a.sprint - b.sprint)[0]!;
  if (worst !== best) out.push({ title: 'Most creative interpretation', text: `${title(worst)}: ${Math.round(worst.score * 100)}%. The client is still thinking about it.`, userIds: [...new Set(worst.chain)] });
  return out;
}

/** The view-ready awards (names filled in by the caller). */
export function awardViews(s: SpecState, name: (id: string) => string): SpecAward[] {
  return (s.outcome?.awards ?? []).map((a) => ({ title: a.title, text: a.text, names: a.userIds.map(name) }));
}

// ---------------------------------------------------------------------------
// Scoring (the game alone decides)
// ---------------------------------------------------------------------------

function norm(label: string): string {
  return label.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0]!;
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cur = row[j]!;
      row[j] = Math.min(row[j]! + 1, row[j - 1]! + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
  }
  return row[b.length]!;
}

/** Labels match ignoring case, spaces and punctuation, with one typo allowed per 5 letters. */
export function labelMatches(wanted: string, got: string): boolean {
  const w = norm(wanted);
  const g = norm(got);
  if (!w || !g) return w === g;
  return distance(w, g) <= Math.floor(w.length / 5);
}

type Attr = SpecCheck['matched'][number]['attr'];

function matchOne(req: SpecRequirementShape, w: SpecWidget, index: number, count: number): { attr: Attr; ok: boolean }[] {
  const out: { attr: Attr; ok: boolean }[] = [{ attr: 'kind', ok: w.kind === req.kind }];
  if (req.color) out.push({ attr: 'color', ok: w.color === req.color });
  if (req.icon) out.push({ attr: 'icon', ok: w.icon === req.icon });
  if (req.label) out.push({ attr: 'label', ok: labelMatches(req.label, w.label) });
  if (req.where) out.push({ attr: 'where', ok: req.where === 'top' ? index === 0 : index === count - 1 });
  return out;
}

export interface ScreenScore {
  checks: Omit<SpecCheck, 'status'>[];
  points: number;
  creep: number;
  score: number;
}

/**
 * Pairs each requirement with at most one widget (the pairing with the most points; ties go to
 * the earliest found), scores the share of attributes matched, and counts unpaired widgets as
 * scope creep.
 */
export function scoreScreen(reqs: SpecRequirementShape[], build: SpecWidget[]): ScreenScore {
  const n = build.length;
  const table = reqs.map((r) => build.map((w, i) => matchOne(r, w, i, n)));
  const pts = table.map((row) => row.map((m) => m.filter((x) => x.ok).length / m.length));
  let best = -1;
  let bestPick: (number | null)[] = [];
  const pick: (number | null)[] = [];
  const used = new Set<number>();
  const search = (i: number, total: number) => {
    if (i === reqs.length) {
      if (total > best + 1e-9) {
        best = total;
        bestPick = [...pick];
      }
      return;
    }
    for (let j = 0; j < n; j++) {
      if (used.has(j) || pts[i]![j]! <= 0) continue;
      used.add(j);
      pick.push(j);
      search(i + 1, total + pts[i]![j]!);
      pick.pop();
      used.delete(j);
    }
    pick.push(null);
    search(i + 1, total);
    pick.pop();
  };
  search(0, 0);
  const checks = reqs.map((r, i) => {
    const j = bestPick[i] ?? null;
    const matched = j === null ? matchOne(r, { kind: r.kind, color: 'red', icon: null, label: '' }, 0, 0).map((m) => ({ attr: m.attr, ok: false })) : table[i]![j]!;
    return { text: describeRequirement(r), kind: r.kind, matched, widget: j, met: matched.every((m) => m.ok) };
  });
  const paired = new Set(bestPick.filter((j): j is number => j !== null));
  const creep = n - paired.size;
  const points = Math.max(0, best);
  const score = reqs.length ? points / (reqs.length + R.creepWeight * creep) : 0;
  return { checks, points, creep, score };
}

/** QA's fixes, in order. Throws on a fix that points at no widget. */
export function applyFixes(build: SpecWidget[], fixes: SpecFix[]): SpecWidget[] {
  let out = structuredClone(build);
  for (const f of fixes) {
    const w = out[f.widget];
    if (!w) throw new SpecTelephoneError('invalid_action', `There is no widget ${f.widget + 1} to fix`);
    if (f.type === 'kind') w.kind = f.value;
    else if (f.type === 'color') w.color = f.value;
    else if (f.type === 'icon') w.icon = f.value;
    else if (f.type === 'label') w.label = f.value;
    else if (f.type === 'remove') out = out.filter((_, i) => i !== f.widget);
    else {
      out = out.filter((_, i) => i !== f.widget);
      if (f.value === 'top') out.unshift(w);
      else out.push(w);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Player actions
// ---------------------------------------------------------------------------

export function applySpecAction(state: SpecState, userId: string, action: SpecAction, now: number): SpecResult {
  if (!state.players.includes(userId)) throw new SpecTelephoneError('forbidden', 'You are not on this team');
  if (state.phase === 'done') throw new SpecTelephoneError('invalid_state', 'The project is over');
  if (state.phase === 'client') throw new SpecTelephoneError('invalid_state', action.type === 'skip' ? 'Only the game’s creator can skip the wait' : 'The client has not arrived yet');
  if (action.sprint !== state.sprint) throw new SpecTelephoneError('invalid_state', 'That sprint is over');

  switch (action.type) {
    case 'ready': {
      if (state.phase !== 'kickoff') throw new SpecTelephoneError('invalid_state', 'The kickoff is over');
      if (state.ready.includes(userId)) return { state, events: [] };
      const s = clone(state);
      s.ready.push(userId);
      s.version++;
      const events: SpecEvent[] = [{ type: 'spec.ready', actorUserId: userId, payload: { sprint: s.sprint } }];
      if (s.players.every((p) => s.ready.includes(p))) {
        const r = startStep(s, 'spec', now);
        return { state: r.state, events: [...events, ...r.events] };
      }
      return { state: s, events };
    }
    case 'spec':
    case 'sketch':
    case 'build':
    case 'fix': {
      const step: SpecStep = action.type === 'spec' ? 'spec' : action.type === 'sketch' ? 'design' : action.type === 'build' ? 'build' : 'qa';
      if (state.phase !== step) throw new SpecTelephoneError('invalid_state', `This isn't the ${step === 'spec' ? 'PM' : step === 'design' ? 'design' : step === 'build' ? 'build' : 'QA'} step`);
      const w = state.work[action.screen];
      if (!w || assignee(state, action.screen, step) !== userId) throw new SpecTelephoneError('forbidden', 'That screen is not yours in this step');
      if (handedIn(w, step)) throw new SpecTelephoneError('invalid_state', 'Already handed in');
      const s = clone(state);
      const mine = s.work[action.screen]!;
      let size: Record<string, unknown>;
      if (action.type === 'spec') {
        if (action.text.length > specLimit(s)) throw new SpecTelephoneError('invalid_action', `A spec is at most ${specLimit(s)} characters`);
        mine.spec = action.text;
        size = { chars: action.text.length };
      } else if (action.type === 'sketch') {
        mine.sketch = action.strokes;
        size = { strokes: action.strokes.length };
      } else if (action.type === 'build') {
        mine.built = action.widgets;
        size = { widgets: action.widgets.length };
      } else {
        if (action.fixes.length > fixLimit(s)) throw new SpecTelephoneError('invalid_action', `QA can make at most ${fixLimit(s)} fixes`);
        applyFixes(mine.built ?? mine.before, action.fixes); // throws on a bad index
        mine.fixes = action.fixes;
        size = { fixes: action.fixes.length };
      }
      s.version++;
      const events: SpecEvent[] = [{ type: 'spec.handed.in', actorUserId: userId, payload: { sprint: s.sprint, step, screen: action.screen, ...size } }];
      if (s.work.every((x) => handedIn(x, step))) {
        const r = endStep(s, now);
        return { state: r.state, events: [...events, ...r.events] };
      }
      return { state: s, events };
    }
    case 'next': {
      if (state.phase !== 'demo') throw new SpecTelephoneError('invalid_state', 'The demo is over');
      if (action.screen !== state.demo) return { state, events: [] }; // someone already moved on
      return nextScreen(state, now, userId);
    }
    case 'vote': {
      if (state.phase !== 'retro' || !state.retro) throw new SpecTelephoneError('invalid_state', 'The retro is over');
      if (!state.retro.options.includes(action.option)) throw new SpecTelephoneError('invalid_action', 'That option is not on the board');
      const s = clone(state);
      s.retro!.votes[userId] = action.option;
      s.version++;
      const events: SpecEvent[] = [{ type: 'spec.retro.voted', actorUserId: userId, payload: { sprint: s.sprint, option: action.option } }];
      if (s.players.every((p) => s.retro!.votes[p])) {
        const r = decideRetro(s, now);
        return { state: r.state, events: [...events, ...r.events] };
      }
      return { state: s, events };
    }
    case 'skip':
      throw new SpecTelephoneError('invalid_state', 'The client is already here');
    case 'veil': {
      if (userId !== state.hostId) throw new SpecTelephoneError('forbidden', 'Only the game’s creator can veil a sketch');
      const rec = state.records[action.sprint - 1]?.[action.screen];
      if (!rec || (state.phase === 'demo' && action.screen > state.demo)) throw new SpecTelephoneError('invalid_state', 'That sketch has not been shown');
      if (rec.veiled) return { state, events: [] };
      const s = clone(state);
      s.records[action.sprint - 1]![action.screen]!.veiled = true;
      s.version++;
      return { state: s, events: [{ type: 'spec.sketch.veiled', actorUserId: userId, payload: { sprint: action.sprint, screen: action.screen } }] };
    }
  }
}

// ---------------------------------------------------------------------------
// Time
// ---------------------------------------------------------------------------

/** Moves time on when a deadline passes. Null: nothing due (the client wait is the module's). */
export function tickSpec(state: SpecState, now: number): SpecResult | null {
  if (state.deadline === null || now < state.deadline) return null;
  if (state.phase === 'kickoff') return startStep(state, 'spec', now);
  if ((SPEC_STEPS as readonly string[]).includes(state.phase)) return endStep(state, now);
  if (state.phase === 'demo') return nextScreen(state, now, null);
  if (state.phase === 'retro') return decideRetro(state, now);
  return null;
}

/** After a host restart: whatever was counting down gets at least a little time back. */
export function resumeAfterRestart(state: SpecState, now: number, graceMs = 15_000): SpecResult | null {
  if (state.phase === 'client' || state.deadline === null || state.deadline >= now + graceMs) return null;
  const s = clone(state);
  s.deadline = now + graceMs;
  s.version++;
  return { state: s, events: [{ type: 'spec.resumed', actorUserId: null, payload: { phase: s.phase, deadline: s.deadline } }] };
}

export function isTerminal(phase: SpecPhase): boolean {
  return phase === 'done';
}

/** Older saved games get fields added since. */
export function withDefaults(s: SpecState): SpecState {
  return {
    ...s,
    aiSeat: s.aiSeat ?? null,
    writer: s.writer ?? null,
    lines: s.lines ?? null,
    boost: s.boost ?? null,
    records: s.records ?? [],
    moods: s.moods ?? [],
    work: (s.work ?? []).map((w) => ({ ...w, items: w.items ?? [] })),
  };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function clone(s: SpecState): SpecState {
  return withDefaults(structuredClone(s));
}

function fill(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (m, k: string) => values[k] ?? m);
}

function pick<T>(items: readonly T[], rand: () => number): T {
  return items[Math.floor(rand() * items.length)]!;
}

function other<T>(items: readonly T[], current: T, rand: () => number): T {
  const rest = items.filter((x) => x !== current);
  return rest[Math.floor(rand() * rest.length)]!;
}

function mix(seed: number, salt: number): number {
  return (seed ^ Math.imul(salt, 0x9e3779b1)) >>> 0;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(items: readonly T[], rand: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}
