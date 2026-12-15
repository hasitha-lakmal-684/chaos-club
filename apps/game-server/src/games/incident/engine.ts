import {
  incidentStars,
  IncidentStaffAnswer,
  IncidentWeek,
  INCIDENT_ROLES,
  INCIDENT_RULES as R,
  usersAffected,
  weekProblems,
  type IncidentAction,
  type IncidentClue,
  type IncidentFixAction,
  type IncidentMotive,
  type IncidentPhase,
  type IncidentRole,
} from '@chaos-club/shared-contracts';

/**
 * 3 AM Incident rules. Pure: (state, input, now) -> { state, events }, seeded, no I/O. The week is
 * content; whether a fix is right, how many users were affected and whether the post-mortem names
 * the culprit are decided here alone. Every function clones the state first.
 */

export type IncidentEventType =
  | 'incident.world.created'
  | 'incident.week.requested'
  | 'incident.week.installed'
  | 'incident.week.rejected'
  | 'incident.week.skipped'
  | 'incident.paged'
  | 'incident.ready'
  | 'incident.night.started'
  | 'incident.clue.shared'
  | 'incident.asked'
  | 'incident.page.typed'
  | 'incident.answer.requested'
  | 'incident.ai.dropped'
  | 'incident.fix.proposed'
  | 'incident.agreed'
  | 'incident.fix.wrong'
  | 'incident.night.fixed'
  | 'incident.night.lost'
  | 'incident.postmortem.started'
  | 'incident.finding.proposed'
  | 'incident.finished'
  | 'incident.resumed';

export interface IncidentEvent {
  type: IncidentEventType;
  actorUserId: string | null;
  payload: Record<string, unknown>;
}

export interface IncidentResult {
  state: IncidentState;
  events: IncidentEvent[];
}

export class IncidentError extends Error {
  constructor(
    readonly code: 'invalid_action' | 'invalid_state' | 'forbidden',
    message: string,
  ) {
    super(message);
  }
}

export interface FixProposal {
  id: string;
  by: string;
  system: number;
  action: IncidentFixAction;
  change: string | null;
  agrees: string[];
}

export interface Finding {
  id: string;
  by: string;
  culprit: number;
  motive: IncidentMotive;
  evidence: string[];
  agrees: string[];
}

export interface NightState {
  /** When the counter started (null before the night phase). */
  startedAt: number | null;
  penalty: number;
  wrongFixes: number;
  result: 'fixed' | 'cto' | null;
  endedAt: number | null;
  rightChange: boolean;
  /** Final users affected. */
  affected: number | null;
  /** Shared clue ids, in order, with who shared them. */
  shared: { clue: string; by: string }[];
  asked: number;
  proposals: FixProposal[];
}

export interface Exchange {
  night: number;
  staff: number;
  by: string;
  topic: 'tonight' | 'clue';
  /** Typed by the player (with the host's AI). */
  question: string | null;
  clue: string | null;
  answer: string;
  admitted: boolean;
}

/** A typed page waiting for the host's AI to answer as the member of staff. */
export interface PendingPage {
  /** "q12": tells this page from a later one. */
  id: string;
  night: number;
  staff: number;
  by: string;
  question: string;
  clue: string | null;
  /** The answer task (null until it is created). */
  taskId: string | null;
  attempt: number;
}

export interface IncidentOutcome {
  result: 'victory' | 'defeat';
  stars: number;
  affected: number;
  slaHeld: boolean;
  culpritRight: boolean;
  motiveRight: boolean;
  evidenceRight: boolean;
  /** The finding that was judged (null: none agreed in time). */
  finding: Finding | null;
}

export interface IncidentState {
  kind: 'incident';
  version: number;
  seed: number;
  /** In join order. */
  players: string[];
  hostId: string | null;
  phase: IncidentPhase;
  /** 1-based. */
  night: number;
  week: IncidentWeek | null;
  source: 'ai' | 'library' | null;
  libraryId: string | null;
  /** Whose seat's AI writes for this game, and the task writing the week (N4). */
  aiSeat: string | null;
  writer: { taskId: string; attempt: number } | null;
  /** The host's AI answers typed pages; false: topics only (no AI, or it dropped out). */
  aiMode: boolean;
  /** One typed page at a time per crew. */
  pending: PendingPage | null;
  /** The six roles in a seeded order: role i is held as `holders(state, i)` says. */
  roleOrder: IncidentRole[];
  nights: NightState[];
  deadline: number | null;
  ready: string[];
  transcript: Exchange[];
  findings: Finding[];
  nextId: number;
  outcome: IncidentOutcome | null;
}

// ---------------------------------------------------------------------------
// Creation and the week
// ---------------------------------------------------------------------------

function emptyNight(): NightState {
  return { startedAt: null, penalty: 0, wrongFixes: 0, result: null, endedAt: null, rightChange: false, affected: null, shared: [], asked: 0, proposals: [] };
}

export function createIncidentWorld(players: string[], seed: number, hostId: string | null): IncidentResult {
  if (players.length === 0) throw new IncidentError('invalid_state', 'Nobody on call');
  const state: IncidentState = {
    kind: 'incident',
    version: 1,
    seed,
    players: [...players],
    hostId,
    phase: 'week',
    night: 1,
    week: null,
    source: null,
    libraryId: null,
    aiSeat: null,
    writer: null,
    aiMode: false,
    pending: null,
    roleOrder: shuffle(INCIDENT_ROLES, mulberry32(mix(seed, 1))),
    nights: Array.from({ length: R.nights }, emptyNight),
    deadline: null,
    ready: [],
    transcript: [],
    findings: [],
    nextId: 1,
    outcome: null,
  };
  return { state, events: [{ type: 'incident.world.created', actorUserId: null, payload: { players: players.length, seed } }] };
}

/**
 * Validates a week (schema and rules) and pages the crew for night 1. Throws on a bad one. With a
 * seat, the host's AI answers typed pages (whoever wrote the week).
 */
export function installWeek(state: IncidentState, raw: unknown, source: 'ai' | 'library', libraryId: string | null, now: number, seat: string | null = state.aiSeat): IncidentResult {
  if (state.phase !== 'week') throw new IncidentError('invalid_state', 'The week is already planned');
  const parsed = IncidentWeek.safeParse(raw);
  if (!parsed.success) {
    throw new IncidentError('invalid_action', `The week is malformed: ${parsed.error.issues.slice(0, 3).map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
  }
  const problems = weekProblems(parsed.data);
  if (problems.length) throw new IncidentError('invalid_action', `The week breaks the rules: ${problems.slice(0, 3).join('; ')}`);
  const s = clone(state);
  s.week = parsed.data;
  s.source = source;
  s.libraryId = libraryId;
  s.aiSeat = seat;
  s.aiMode = seat !== null;
  s.writer = null;
  const paged = page(s, 1, now);
  return {
    state: { ...paged.state, version: state.version + 1 },
    events: [{ type: 'incident.week.installed', actorUserId: null, payload: { source, libraryId, company: parsed.data.company } }, ...paged.events],
  };
}

/** The host's AI is writing the week: the crew waits (at most `weekWaitMs` in all). */
export function startWriting(state: IncidentState, taskId: string, seat: string, attempt: number, now: number): IncidentResult {
  const s = clone(state);
  s.writer = { taskId, attempt };
  s.aiSeat = seat;
  s.deadline = s.deadline ?? now + R.weekWaitMs;
  s.version++;
  return { state: s, events: [] }; // the task's creation logs 'incident.week.requested'
}

/**
 * In an event, a crew other than the lead waits for the lead crew's week. Its own deadline is a
 * little later than the lead's, so it only runs out if the lead crew never gets a week.
 */
export function waitForLead(state: IncidentState, now: number): IncidentResult {
  const s = clone(state);
  s.deadline = now + R.weekWaitMs + 30_000;
  s.version++;
  return { state: s, events: [] };
}

/** The AI's week failed its checks: forget the task (the module retries or uses a built-in week). */
export function rejectWeek(state: IncidentState, reason: string): IncidentResult {
  const s = clone(state);
  s.writer = null;
  s.version++;
  return { state: s, events: [{ type: 'incident.week.rejected', actorUserId: null, payload: { reason: reason.slice(0, 300) } }] };
}

/** No AI week (none on the host, too slow, skipped, or rejected twice): a built-in one comes in. */
export function useLibraryWeek(state: IncidentState, raw: unknown, libraryId: string, reason: string, now: number, seat: string | null, actor: string | null = null): IncidentResult {
  const installed = installWeek(state, raw, 'library', libraryId, now, seat);
  return { state: installed.state, events: [{ type: 'incident.week.skipped', actorUserId: actor, payload: { reason: reason.slice(0, 300), libraryId } }, ...installed.events] };
}

// ---------------------------------------------------------------------------
// Roles and clues
// ---------------------------------------------------------------------------

/** Who holds role i: one player per role, or two when there are more than six players. */
export function holders(state: IncidentState, i: number): string[] {
  const n = state.players.length;
  if (n <= INCIDENT_ROLES.length) return [state.players[i % n]!];
  return i + INCIDENT_ROLES.length < n ? [state.players[i]!, state.players[i + INCIDENT_ROLES.length]!] : [state.players[i]!];
}

export function rolesOf(state: IncidentState, userId: string): IncidentRole[] {
  return state.roleOrder.filter((_, i) => holders(state, i).includes(userId));
}

/** A player's clues for a night: their roles' clues (a shared role's clues are dealt alternately). */
export function cluesOf(state: IncidentState, userId: string, night = state.night): IncidentClue[] {
  const n = state.week?.nights[night - 1];
  if (!n) return [];
  const out: IncidentClue[] = [];
  state.roleOrder.forEach((role, i) => {
    const hs = holders(state, i);
    const k = hs.indexOf(userId);
    if (k === -1) return;
    n.clues.filter((c) => c.role === role).forEach((c, j) => j % hs.length === k && out.push(c));
  });
  return out;
}

/** Clue ids anyone can show tonight: on the board, plus your own. */
function canShow(state: IncidentState, userId: string, clue: string): boolean {
  const night = state.nights[state.night - 1]!;
  return night.shared.some((x) => x.clue === clue) || cluesOf(state, userId).some((c) => c.id === clue);
}

export function questionBudget(state: IncidentState): number {
  return R.questionsPerPlayer * state.players.length;
}

/** How many must back a fix or a finding. */
export function needed(state: IncidentState): number {
  return Math.max(1, Math.ceil(state.players.length * R.agreeShare));
}

// ---------------------------------------------------------------------------
// The nights
// ---------------------------------------------------------------------------

function page(state: IncidentState, night: number, now: number): IncidentResult {
  const s = clone(state);
  s.night = night;
  s.phase = 'page';
  s.ready = [];
  s.deadline = now + R.pageMs;
  s.version++;
  return { state: s, events: [{ type: 'incident.paged', actorUserId: null, payload: { night } }] };
}

function startNight(state: IncidentState, now: number): IncidentResult {
  const s = clone(state);
  s.phase = 'night';
  s.ready = [];
  s.nights[s.night - 1]!.startedAt = now;
  s.deadline = now + R.nightMs;
  s.version++;
  return { state: s, events: [{ type: 'incident.night.started', actorUserId: null, payload: { night: s.night } }] };
}

/** Users affected so far tonight (final once the night is over). */
export function affectedNow(n: NightState, now: number): number {
  if (n.affected !== null) return n.affected;
  if (n.startedAt === null) return 0;
  return usersAffected(now - n.startedAt) + n.penalty;
}

function endNight(state: IncidentState, now: number, result: 'fixed' | 'cto', rightChange: boolean, actor: string | null): IncidentResult {
  const s = clone(state);
  const n = s.nights[s.night - 1]!;
  const raw = result === 'fixed' ? affectedNow(n, now) : usersAffected(R.nightMs) + n.penalty + R.ctoExtraUsers;
  n.affected = Math.round(result === 'fixed' && rightChange ? raw * R.rightChangeShare : raw);
  n.result = result;
  n.rightChange = result === 'fixed' && rightChange;
  n.endedAt = now;
  n.proposals = [];
  s.pending = null; // a page still waiting for its answer is too late now
  s.phase = 'debrief';
  s.ready = [];
  s.deadline = now + R.debriefMs;
  s.version++;
  const minutes = Math.round(((now - (n.startedAt ?? now)) / 60000) * 10) / 10;
  return {
    state: s,
    events: [
      {
        type: result === 'fixed' ? 'incident.night.fixed' : 'incident.night.lost',
        actorUserId: actor,
        payload: { night: s.night, affected: n.affected, minutes, wrongFixes: n.wrongFixes, rightChange: n.rightChange },
      },
    ],
  };
}

/** After the debrief: the next night, or the post-mortem after the last. */
function afterDebrief(state: IncidentState, now: number): IncidentResult {
  if (state.night < R.nights) return page(state, state.night + 1, now);
  const s = clone(state);
  s.phase = 'postmortem';
  s.ready = [];
  s.deadline = now + R.postmortemMs;
  s.version++;
  return { state: s, events: [{ type: 'incident.postmortem.started', actorUserId: null, payload: { affected: totalAffected(s) } }] };
}

export function totalAffected(s: IncidentState): number {
  return s.nights.reduce((n, x) => n + (x.affected ?? 0), 0);
}

/** What the post-mortem can cite: every shared clue of the week and the odd details so far. */
export function evidenceIds(s: IncidentState): string[] {
  const done = s.nights.filter((n) => n.result !== null).length;
  return [...s.nights.flatMap((n) => n.shared.map((x) => x.clue)), ...Array.from({ length: done }, (_, i) => `o${i + 1}`)];
}

/** Whether a piece of evidence points at someone (clues by their hidden tag, odd details by theirs). */
function pointsAt(week: IncidentWeek, id: string, staff: number): boolean {
  if (/^o[1-3]$/.test(id)) return week.nights[Number(id.slice(1)) - 1]?.oddDetail.staff === staff;
  return week.nights.some((n) => n.clues.some((c) => c.id === id && c.points.staff === staff));
}

function judge(state: IncidentState, finding: Finding | null): IncidentResult {
  const s = clone(state);
  const week = s.week!;
  const culpritRight = !!finding && finding.culprit === week.culprit.staff;
  const motiveRight = !!finding && finding.motive === week.culprit.motive;
  const evidenceRight = !!finding && finding.evidence.every((id) => pointsAt(week, id, week.culprit.staff));
  const affected = totalAffected(s);
  const slaHeld = affected <= R.slaBudget;
  const stars = incidentStars(culpritRight, motiveRight && evidenceRight, slaHeld);
  s.outcome = { result: culpritRight ? 'victory' : 'defeat', stars, affected, slaHeld, culpritRight, motiveRight, evidenceRight, finding };
  s.phase = 'done';
  s.deadline = null;
  s.findings = [];
  s.version++;
  return {
    state: s,
    events: [{ type: 'incident.finished', actorUserId: null, payload: { result: s.outcome.result, stars, affected, slaHeld, culpritRight, motiveRight, evidenceRight } }],
  };
}

// ---------------------------------------------------------------------------
// Player actions
// ---------------------------------------------------------------------------

export function applyIncidentAction(state: IncidentState, userId: string, action: IncidentAction, now: number): IncidentResult {
  if (!state.players.includes(userId)) throw new IncidentError('forbidden', 'You are not on call this week');
  if (state.phase === 'done') throw new IncidentError('invalid_state', 'The week is over');
  if (state.phase === 'week' || !state.week) throw new IncidentError('invalid_state', 'The week has not started yet');
  if (action.night !== state.night) throw new IncidentError('invalid_state', 'That night is over');
  const week = state.week;
  const tonight = week.nights[state.night - 1]!;

  switch (action.type) {
    case 'ready': {
      if (state.phase !== 'page' && state.phase !== 'debrief') throw new IncidentError('invalid_state', 'Nothing to be ready for');
      if (state.ready.includes(userId)) return { state, events: [] };
      const s = clone(state);
      s.ready.push(userId);
      s.version++;
      const events: IncidentEvent[] = [{ type: 'incident.ready', actorUserId: userId, payload: { night: s.night, phase: s.phase } }];
      if (!s.players.every((p) => s.ready.includes(p))) return { state: s, events };
      const next = s.phase === 'page' ? startNight(s, now) : afterDebrief(s, now);
      return { state: next.state, events: [...events, ...next.events] };
    }
    case 'share': {
      if (state.phase !== 'page' && state.phase !== 'night') throw new IncidentError('invalid_state', 'Tonight is over');
      if (!cluesOf(state, userId).some((c) => c.id === action.clue)) throw new IncidentError('forbidden', 'That clue is not yours');
      const n = state.nights[state.night - 1]!;
      if (n.shared.some((x) => x.clue === action.clue)) return { state, events: [] };
      const s = clone(state);
      s.nights[s.night - 1]!.shared.push({ clue: action.clue, by: userId });
      s.version++;
      return { state: s, events: [{ type: 'incident.clue.shared', actorUserId: userId, payload: { night: s.night, clue: action.clue } }] };
    }
    case 'ask': {
      if (state.phase !== 'night') throw new IncidentError('invalid_state', 'You can page the staff only while the night is on');
      const n = state.nights[state.night - 1]!;
      if (n.asked >= questionBudget(state)) throw new IncidentError('invalid_state', 'No more pages tonight: the staff have switched their phones off');
      const clue = action.topic === 'clue' ? (action.clue ?? null) : null;
      if (action.topic === 'clue' && (!clue || !canShow(state, userId, clue))) throw new IncidentError('forbidden', 'Show a clue you have or one on the board');
      if (action.question !== undefined) {
        // A typed page: the host's AI answers it as the member of staff (the module asks).
        if (!state.aiMode) throw new IncidentError('invalid_state', 'The staff can only be paged by topic tonight');
        if (state.pending) throw new IncidentError('invalid_state', 'Someone is already waiting for an answer: give them a moment');
        const s = clone(state);
        s.nights[s.night - 1]!.asked++;
        s.pending = { id: `q${s.nextId++}`, night: s.night, staff: action.staff, by: userId, question: action.question, clue, taskId: null, attempt: 1 };
        s.version++;
        return { state: s, events: [{ type: 'incident.page.typed', actorUserId: userId, payload: { night: s.night, staff: action.staff, clue, length: action.question.length } }] };
      }
      const built = builtInAnswer(state, action.staff, clue, n.asked);
      return answerQuestion(state, userId, { night: state.night, staff: action.staff, by: userId, topic: action.topic, question: null, clue, ...built });
    }
    case 'skip':
      throw new IncidentError('invalid_state', 'The week has already started');
    case 'propose': {
      if (state.phase !== 'night') throw new IncidentError('invalid_state', 'There is nothing to fix right now');
      if (action.change !== null && !tonight.changes.some((c) => c.id === action.change)) throw new IncidentError('invalid_action', 'That change is not in tonight’s log');
      const s = clone(state);
      const n = s.nights[s.night - 1]!;
      const id = `p${s.nextId++}`;
      n.proposals = n.proposals.map((p) => ({ ...p, agrees: p.agrees.filter((u) => u !== userId) }));
      n.proposals.push({ id, by: userId, system: action.system, action: action.action, change: action.change, agrees: [userId] });
      s.version++;
      const events: IncidentEvent[] = [{ type: 'incident.fix.proposed', actorUserId: userId, payload: { night: s.night, id, system: action.system, action: action.action, change: action.change } }];
      return settleFix(s, id, now, events);
    }
    case 'find': {
      if (state.phase !== 'postmortem') throw new IncidentError('invalid_state', 'The post-mortem has not started');
      const allowed = evidenceIds(state);
      if (new Set(action.evidence).size !== 2 || !action.evidence.every((e) => allowed.includes(e))) {
        throw new IncidentError('invalid_action', 'Pick two different pieces of evidence from the week board');
      }
      const s = clone(state);
      const id = `f${s.nextId++}`;
      s.findings = s.findings.map((f) => ({ ...f, agrees: f.agrees.filter((u) => u !== userId) }));
      s.findings.push({ id, by: userId, culprit: action.culprit, motive: action.motive, evidence: [...action.evidence], agrees: [userId] });
      s.version++;
      const events: IncidentEvent[] = [{ type: 'incident.finding.proposed', actorUserId: userId, payload: { id, culprit: action.culprit, motive: action.motive } }];
      return settleFinding(s, id, events);
    }
    case 'agree': {
      if (state.phase === 'night') {
        const n = state.nights[state.night - 1]!;
        if (!n.proposals.some((p) => p.id === action.proposal)) throw new IncidentError('invalid_state', 'That fix is no longer on the table');
        if (n.proposals.find((p) => p.id === action.proposal)!.agrees.includes(userId)) return { state, events: [] };
        const s = clone(state);
        const sn = s.nights[s.night - 1]!;
        sn.proposals = sn.proposals.map((p) => ({ ...p, agrees: p.id === action.proposal ? [...p.agrees, userId] : p.agrees.filter((u) => u !== userId) }));
        s.version++;
        return settleFix(s, action.proposal, now, [{ type: 'incident.agreed', actorUserId: userId, payload: { night: s.night, id: action.proposal } }]);
      }
      if (state.phase === 'postmortem') {
        const f = state.findings.find((x) => x.id === action.proposal);
        if (!f) throw new IncidentError('invalid_state', 'That finding is no longer on the table');
        if (f.agrees.includes(userId)) return { state, events: [] };
        const s = clone(state);
        s.findings = s.findings.map((x) => ({ ...x, agrees: x.id === action.proposal ? [...x.agrees, userId] : x.agrees.filter((u) => u !== userId) }));
        s.version++;
        return settleFinding(s, action.proposal, [{ type: 'incident.agreed', actorUserId: userId, payload: { id: action.proposal } }]);
      }
      throw new IncidentError('invalid_state', 'There is nothing to agree on right now');
    }
  }
}

/** Records a topic's answer and spends a page. */
export function answerQuestion(state: IncidentState, userId: string, ex: Exchange): IncidentResult {
  const s = clone(state);
  s.nights[s.night - 1]!.asked++;
  s.transcript.push(ex);
  s.version++;
  return { state: s, events: [{ type: 'incident.asked', actorUserId: userId, payload: { night: ex.night, staff: ex.staff, topic: ex.topic, clue: ex.clue, admitted: ex.admitted, typed: false } }] };
}

/**
 * The pre-written answer: their story about tonight; shown a clue that catches them out, their
 * admission; any other clue, a shrug. Also the server's rule for typed pages: an admission counts
 * only when the clue shown is one of theirs tonight.
 */
function builtInAnswer(state: IncidentState, staff: number, clue: string | null, asked: number): { answer: string; admitted: boolean } {
  const week = state.week!;
  const staffNight = week.nights[state.night - 1]!.staff.find((x) => x.staff === staff)!;
  if (clue === null) return { answer: staffNight.story, admitted: false };
  const admission = staffNight.admissions.find((a) => a.clue === clue);
  if (admission) return { answer: admission.text, admitted: true };
  const shrugs = week.staff[staff]!.shrugs;
  return { answer: shrugs[Math.floor(mulberry32(mix(state.seed, 9000 + 100 * state.night + asked))() * shrugs.length)]!, admitted: false };
}

/** What the staff member admits if the clue shown catches them out tonight (else null). */
export function admissionFor(state: IncidentState, staff: number, clue: string | null): string | null {
  if (!clue || !state.week) return null;
  return state.week.nights[state.night - 1]!.staff.find((x) => x.staff === staff)?.admissions.find((a) => a.clue === clue)?.text ?? null;
}

/** The answer task for the pending page exists now. */
export function startAnswering(state: IncidentState, taskId: string, attempt: number): IncidentResult {
  if (!state.pending) throw new IncidentError('invalid_state', 'Nothing to answer');
  const s = clone(state);
  s.pending = { ...s.pending!, taskId, attempt };
  s.version++;
  return { state: s, events: [] }; // the task's creation logs 'incident.answer.requested'
}

/** The host's AI answered the pending page. The words are its; whether it is an admission is ours. */
export function resolveTypedAnswer(state: IncidentState, taskId: string, raw: unknown): IncidentResult {
  const p = state.pending;
  if (!p || p.taskId !== taskId) throw new IncidentError('invalid_state', 'That page is no longer waiting');
  const parsed = IncidentStaffAnswer.safeParse(raw);
  if (!parsed.success) throw new IncidentError('invalid_action', `The answer is malformed: ${parsed.error.issues.slice(0, 2).map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
  const s = clone(state);
  const admitted = admissionFor(s, p.staff, p.clue) !== null;
  s.transcript.push({ night: p.night, staff: p.staff, by: p.by, topic: p.clue ? 'clue' : 'tonight', question: p.question, clue: p.clue, answer: parsed.data.answer, admitted });
  s.pending = null;
  s.version++;
  return { state: s, events: [{ type: 'incident.asked', actorUserId: p.by, payload: { night: p.night, staff: p.staff, topic: p.clue ? 'clue' : 'tonight', clue: p.clue, admitted, typed: true } }] };
}

/**
 * The host's AI can't answer the pending page (gone, failing, or the host restarted): the staff
 * member gives their pre-written answer instead. `dropAi`: typed pages stop for the rest of the week.
 */
export function answerBuiltIn(state: IncidentState, reason: string, dropAi: boolean): IncidentResult | null {
  const p = state.pending;
  if (!p && (!dropAi || !state.aiMode)) return null;
  const s = clone(state);
  const events: IncidentEvent[] = [];
  if (p) {
    const built = builtInAnswer(s, p.staff, p.clue, s.nights[s.night - 1]!.asked);
    s.transcript.push({ night: p.night, staff: p.staff, by: p.by, topic: p.clue ? 'clue' : 'tonight', question: p.question, clue: p.clue, ...built });
    s.pending = null;
    events.push({ type: 'incident.asked', actorUserId: p.by, payload: { night: p.night, staff: p.staff, topic: p.clue ? 'clue' : 'tonight', clue: p.clue, admitted: built.admitted, typed: true, builtIn: true } });
  }
  if (dropAi && s.aiMode) {
    s.aiMode = false;
    events.push({ type: 'incident.ai.dropped', actorUserId: null, payload: { reason: reason.slice(0, 300) } });
  }
  s.version++;
  return { state: s, events };
}

/** Enough backing: apply the fix. Right system and action fix it; anything else makes it worse. */
function settleFix(s: IncidentState, id: string, now: number, events: IncidentEvent[]): IncidentResult {
  const n = s.nights[s.night - 1]!;
  const p = n.proposals.find((x) => x.id === id)!;
  if (p.agrees.length < needed(s)) return { state: s, events };
  const cause = s.week!.nights[s.night - 1]!.cause;
  if (p.system === cause.system && p.action === cause.action) {
    const r = endNight(s, now, 'fixed', p.change === cause.change, p.by);
    return { state: r.state, events: [...events, ...r.events] };
  }
  const w = clone(s);
  const wn = w.nights[w.night - 1]!;
  wn.wrongFixes++;
  wn.penalty += R.wrongFixUsers;
  wn.proposals = [];
  w.version++;
  const wrong: IncidentEvent = { type: 'incident.fix.wrong', actorUserId: p.by, payload: { night: w.night, system: p.system, action: p.action, wrongFixes: wn.wrongFixes } };
  if (wn.wrongFixes > R.maxWrongFixes) {
    const r = endNight(w, now, 'cto', false, null);
    return { state: r.state, events: [...events, wrong, ...r.events] };
  }
  return { state: w, events: [...events, wrong] };
}

function settleFinding(s: IncidentState, id: string, events: IncidentEvent[]): IncidentResult {
  const f = s.findings.find((x) => x.id === id)!;
  if (f.agrees.length < needed(s)) return { state: s, events };
  const r = judge(s, f);
  return { state: r.state, events: [...events, ...r.events] };
}

// ---------------------------------------------------------------------------
// Time
// ---------------------------------------------------------------------------

/** Moves time on when a deadline passes. Null: nothing due (the week wait is the module's). */
export function tickIncident(state: IncidentState, now: number): IncidentResult | null {
  if (state.deadline === null || now < state.deadline) return null;
  if (state.phase === 'page') return startNight(state, now);
  if (state.phase === 'night') return endNight(state, now, 'cto', false, null);
  if (state.phase === 'debrief') return afterDebrief(state, now);
  if (state.phase === 'postmortem') {
    // The best-backed finding counts if nobody could agree; none at all is a defeat.
    const best = [...state.findings].sort((a, b) => b.agrees.length - a.agrees.length)[0] ?? null;
    return judge(state, best && best.agrees.length >= 2 ? best : null);
  }
  return null;
}

/** After a host restart: whatever was counting down gets at least a little time back. */
export function resumeAfterRestart(state: IncidentState, now: number, graceMs = 30_000): IncidentResult | null {
  if (state.phase === 'week' || state.deadline === null || state.deadline >= now + graceMs) return null;
  const s = clone(state);
  s.deadline = now + graceMs;
  s.version++;
  return { state: s, events: [{ type: 'incident.resumed', actorUserId: null, payload: { phase: s.phase, deadline: s.deadline } }] };
}

export function isTerminal(phase: IncidentPhase): boolean {
  return phase === 'done';
}

/** Older saved games get fields added since. */
export function withDefaults(s: IncidentState): IncidentState {
  return {
    ...s,
    aiSeat: s.aiSeat ?? null,
    writer: s.writer ?? null,
    aiMode: s.aiMode ?? false,
    pending: s.pending ?? null,
    transcript: (s.transcript ?? []).map((x) => ({ ...x, question: x.question ?? null })),
    findings: s.findings ?? [],
  };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function clone(s: IncidentState): IncidentState {
  return structuredClone(s);
}

function mix(seed: number, salt: number): number {
  return (Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) + Math.imul(salt, 0xc2b2ae35)) >>> 0;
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
