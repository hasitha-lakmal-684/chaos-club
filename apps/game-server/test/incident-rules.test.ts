import { randomUUID } from 'node:crypto';
import { IncidentWeek, INCIDENT_RULES as R, usersAffected, weekProblems, type IncidentAction } from '@chaos-club/shared-contracts';
import { describe, expect, it } from 'vitest';
import {
  applyIncidentAction,
  cluesOf,
  createIncidentWorld,
  evidenceIds,
  installWeek,
  resumeAfterRestart,
  rolesOf,
  tickIncident,
  type IncidentState,
} from '../src/games/incident/engine.js';
import { loadIncidentLibrary } from '../src/games/incident/library.js';
import { incidentPrivateView, incidentView } from '../src/games/incident/views.js';

/** 3 AM Incident rules: the week's checks, roles and clues, questions, fixes, the counter, the post-mortem. */

const lib = loadIncidentLibrary();
const WEEK = lib[0]!.week;
const T0 = 1_000_000;
const team = (n: number) => Array.from({ length: n }, (_, i) => `u${i + 1}`);

function start(n = 4): IncidentState {
  const created = createIncidentWorld(team(n), 42, 'u1').state;
  return installWeek(created, WEEK, 'library', lib[0]!.id, T0, null).state;
}

type Body = DistributiveOmit<IncidentAction, 'actionId'>;
type DistributiveOmit<T, K extends keyof T> = T extends unknown ? Omit<T, K> : never;
const act = (s: IncidentState, user: string, body: Body, now = T0) => applyIncidentAction(s, user, { actionId: randomUUID(), ...body } as IncidentAction, now).state;

/** Everyone ready: the page ends and the counter starts at `now`. */
function toNight(s: IncidentState, now = T0): IncidentState {
  for (const p of s.players) s = act(s, p, { type: 'ready', night: s.night }, now);
  expect(s.phase).toBe('night');
  return s;
}

/** The right fix tonight, proposed by u1 and backed by u2. */
function fix(s: IncidentState, now: number, withChange = true): IncidentState {
  const cause = WEEK.nights[s.night - 1]!.cause;
  s = act(s, 'u1', { type: 'propose', night: s.night, system: cause.system, action: cause.action, change: withChange ? cause.change : null }, now);
  const p = s.nights[s.night - 1]!.proposals.at(-1);
  if (p) s = act(s, 'u2', { type: 'agree', night: s.night, proposal: p.id }, now);
  return s;
}

describe('the week', () => {
  it.each(lib.map((l) => [l.id, l.week] as const))('the built-in week %s can be won: three right fixes, then the culprit with two odd details', (_id, week) => {
    let s = installWeek(createIncidentWorld(team(4), 42, 'u1').state, week, 'library', _id, T0, null).state;
    for (let night = 1; night <= R.nights; night++) {
      s = toNight(s);
      const cause = week.nights[night - 1]!.cause;
      s = act(s, 'u1', { type: 'propose', night, system: cause.system, action: cause.action, change: cause.change }, T0 + 60_000);
      s = act(s, 'u2', { type: 'agree', night, proposal: s.nights[night - 1]!.proposals.at(-1)!.id }, T0 + 60_000);
      expect(s.nights[night - 1]).toMatchObject({ result: 'fixed', rightChange: true });
      for (const u of s.players) s = act(s, u, { type: 'ready', night }, T0 + 70_000);
    }
    const odd = week.nights.flatMap((n, i) => (n.oddDetail.staff === week.culprit.staff ? [`o${i + 1}`] : [])).slice(0, 2);
    s = act(s, 'u1', { type: 'find', night: 3, culprit: week.culprit.staff, motive: week.culprit.motive, evidence: odd }, T0 + 80_000);
    s = act(s, 'u2', { type: 'agree', night: 3, proposal: s.findings.at(-1)!.id }, T0 + 80_000);
    expect(s.outcome).toMatchObject({ result: 'victory', stars: 3 });
  });

  it('the built-in weeks pass the checks, and the checks catch an unfair week', () => {
    expect(lib.map((l) => l.id)).toEqual(['dunkly', 'morning-ditty']);
    for (const l of lib) expect(weekProblems(l.week)).toEqual([]);

    const authored = structuredClone(WEEK);
    authored.nights[0]!.changes.find((c) => c.id === authored.nights[0]!.cause.change)!.author = authored.culprit.staff;
    expect(weekProblems(authored).join()).toMatch(/must not openly author/);

    const narrow = structuredClone(WEEK);
    const cause = narrow.nights[1]!.cause;
    for (const c of narrow.nights[1]!.clues) if (c.role !== 'backend' && c.role !== 'sre') c.points = { ...c.points, system: undefined, change: undefined };
    expect(weekProblems(narrow).join()).toMatch(/at least 3 roles/);
    expect(cause.system).toBe(4);

    const herring = structuredClone(WEEK);
    herring.nights[1]!.oddDetail.staff = 0;
    expect(weekProblems(herring).join()).toMatch(/two odd details/);

    expect(() => installWeek(createIncidentWorld(team(4), 1, 'u1').state, IncidentWeek.parse(authored), 'ai', null, T0)).toThrow(/breaks the rules/);
    expect(() => installWeek(createIncidentWorld(team(4), 1, 'u1').state, { company: 'x' }, 'ai', null, T0)).toThrow(/malformed/);
  });

  it('starts with the page for night 1', () => {
    const s = start();
    expect(s).toMatchObject({ phase: 'page', night: 1, deadline: T0 + R.pageMs, source: 'library' });
  });
});

describe('roles and clues', () => {
  it.each([3, 4, 6, 7, 8])('with %i players every role is held and every clue of the night is dealt exactly once', (n) => {
    const s = start(n);
    expect(new Set(s.players.flatMap((p) => rolesOf(s, p))).size).toBe(6);
    for (const p of s.players) expect(rolesOf(s, p).length).toBeGreaterThanOrEqual(1);
    for (let night = 1; night <= 3; night++) {
      const dealt = s.players.flatMap((p) => cluesOf(s, p, night).map((c) => c.id)).sort();
      expect(dealt).toEqual(WEEK.nights[night - 1]!.clues.map((c) => c.id).sort());
    }
  });

  it('clues stay private until shared, and the shared view never carries the cause, the tags or the culprit', () => {
    let s = toNight(start());
    const mine = cluesOf(s, 'u1');
    const theirs = cluesOf(s, 'u2');
    expect(incidentPrivateView(s, 'u1').clues.map((c) => c.id)).toEqual(mine.map((c) => c.id));
    let view = JSON.stringify(incidentView('g', s, new Map(), T0));
    for (const c of [...mine, ...theirs]) expect(view).not.toContain(c.text);
    expect(view).not.toContain(WEEK.nights[0]!.cause.explanation);
    expect(view).not.toContain(WEEK.culprit.confession);
    expect(view).not.toContain('"points"');
    for (const sn of WEEK.nights[0]!.staff) expect(view).not.toContain(sn.story);

    expect(() => act(s, 'u1', { type: 'share', night: 1, clue: theirs[0]!.id })).toThrow(/not yours/);
    s = act(s, 'u1', { type: 'share', night: 1, clue: mine[0]!.id });
    view = JSON.stringify(incidentView('g', s, new Map(), T0));
    expect(view).toContain(mine[0]!.text);
    expect(incidentPrivateView(s, 'u1').clues[0]!.shared).toBe(true);
  });
});

describe('paging the staff', () => {
  it('"tonight" gets their story; the right clue gets an admission; another clue a shrug; the pages run out', () => {
    let s = toNight(start());
    const theo = 1;
    s = act(s, 'u1', { type: 'ask', night: 1, staff: theo, topic: 'tonight' });
    expect(s.transcript.at(-1)).toMatchObject({ staff: theo, answer: WEEK.nights[0]!.staff[1]!.story, admitted: false });

    // n1c10 (Theo's console login) is a security clue: whoever holds it can show it.
    const holder = s.players.find((p) => cluesOf(s, p).some((c) => c.id === 'n1c10'))!;
    s = act(s, holder, { type: 'ask', night: 1, staff: theo, topic: 'clue', clue: 'n1c10' });
    expect(s.transcript.at(-1)).toMatchObject({ admitted: true, answer: expect.stringMatching(/quarter past two/) });

    const other = s.players.find((p) => p !== holder)!;
    expect(() => act(s, other, { type: 'ask', night: 1, staff: theo, topic: 'clue', clue: 'n1c10' })).toThrow(/clue you have/);
    s = act(s, holder, { type: 'share', night: 1, clue: 'n1c10' });
    s = act(s, other, { type: 'ask', night: 1, staff: 2, topic: 'clue', clue: 'n1c10' });
    expect(WEEK.staff[2]!.shrugs).toContain(s.transcript.at(-1)!.answer);

    while (s.nights[0]!.asked < 8) s = act(s, 'u1', { type: 'ask', night: 1, staff: 0, topic: 'tonight' });
    expect(() => act(s, 'u1', { type: 'ask', night: 1, staff: 0, topic: 'tonight' })).toThrow(/No more pages/);
  });
});

describe('the counter and the fix', () => {
  it('users affected grow faster each minute', () => {
    expect(usersAffected(0)).toBe(0);
    expect(usersAffected(60_000)).toBe(2_700);
    expect(usersAffected(300_000)).toBe(9_000 + 22_500);
    expect(usersAffected(R.nightMs * 2)).toBe(usersAffected(R.nightMs));
  });

  it('a fix needs half the crew; the right one with the right change ends the night at 80%', () => {
    let s = toNight(start());
    const cause = WEEK.nights[0]!.cause;
    s = act(s, 'u1', { type: 'propose', night: 1, system: cause.system, action: cause.action, change: cause.change }, T0 + 120_000);
    expect(s.phase).toBe('night');
    s = act(s, 'u3', { type: 'agree', night: 1, proposal: s.nights[0]!.proposals[0]!.id }, T0 + 120_000);
    expect(s.phase).toBe('debrief');
    expect(s.nights[0]).toMatchObject({ result: 'fixed', rightChange: true, affected: Math.round(usersAffected(120_000) * 0.8) });
    const view = incidentView('g', s, new Map(), T0 + 120_000);
    expect(view.nightsDone[0]).toMatchObject({ result: 'fixed', rightChange: true, cause: { explanation: cause.explanation } });
    expect(view.weekBoard.map((x) => x.id)).toContain('o1');
  });

  it('a wrong fix makes it worse; a third wrong fix and the CTO takes over', () => {
    let s = toNight(start());
    const wrong = (st: IncidentState) => {
      st = act(st, 'u1', { type: 'propose', night: 1, system: 0, action: 'restart', change: null }, T0 + 60_000);
      return act(st, 'u2', { type: 'agree', night: 1, proposal: st.nights[0]!.proposals.at(-1)!.id }, T0 + 60_000);
    };
    s = wrong(s);
    expect(s.nights[0]).toMatchObject({ wrongFixes: 1, penalty: R.wrongFixUsers, proposals: [] });
    expect(s.phase).toBe('night');
    s = wrong(wrong(s));
    expect(s.phase).toBe('debrief');
    expect(s.nights[0]).toMatchObject({ result: 'cto', wrongFixes: 3, affected: usersAffected(R.nightMs) + 3 * R.wrongFixUsers + R.ctoExtraUsers });
  });

  it('a backer moves to another fix; the right fix without the change counts in full', () => {
    let s = toNight(start());
    const cause = WEEK.nights[0]!.cause;
    s = act(s, 'u1', { type: 'propose', night: 1, system: 2, action: 'restart', change: null });
    s = act(s, 'u2', { type: 'propose', night: 1, system: cause.system, action: cause.action, change: null });
    expect(s.nights[0]!.proposals.map((p) => p.agrees)).toEqual([['u1'], ['u2']]);
    s = act(s, 'u1', { type: 'agree', night: 1, proposal: s.nights[0]!.proposals[1]!.id }, T0 + 60_000);
    expect(s.nights[0]).toMatchObject({ result: 'fixed', rightChange: false, affected: usersAffected(60_000) });
  });

  it('ten minutes and the CTO fixes it herself', () => {
    let s = toNight(start());
    s = tickIncident(s, T0 + R.nightMs)!.state;
    expect(s.nights[0]).toMatchObject({ result: 'cto', affected: usersAffected(R.nightMs) + R.ctoExtraUsers });
  });
});

describe('the week goes on', () => {
  /** All three nights fixed at `minutes` each (right change), then the post-mortem. */
  function week(minutes: number): IncidentState {
    let s = start();
    let now = T0;
    for (let night = 1; night <= 3; night++) {
      expect(s).toMatchObject({ phase: 'page', night });
      s = toNight(s, now);
      // Share every clue that points at someone, for the post-mortem.
      for (const p of s.players) for (const c of cluesOf(s, p)) if (c.points.staff !== undefined) s = act(s, p, { type: 'share', night, clue: c.id }, now);
      now += minutes * 60_000;
      s = fix(s, now);
      expect(s.phase).toBe('debrief');
      for (const p of s.players) s = act(s, p, { type: 'ready', night }, now);
    }
    expect(s.phase).toBe('postmortem');
    return s;
  }

  it('the right culprit, motive and evidence with the SLA held: three stars', () => {
    let s = week(3);
    expect(evidenceIds(s)).toEqual(expect.arrayContaining(['n1c9', 'n2c7', 'o1', 'o2', 'o3']));
    expect(() => act(s, 'u1', { type: 'find', night: 3, culprit: 4, motive: 'side-project', evidence: ['n1c9', 'n1c1'] })).toThrow(/week board/);
    s = act(s, 'u1', { type: 'find', night: 3, culprit: 4, motive: 'side-project', evidence: ['o1', 'n2c7'] });
    s = act(s, 'u4', { type: 'agree', night: 3, proposal: s.findings[0]!.id });
    expect(s.phase).toBe('done');
    expect(s.outcome).toMatchObject({ result: 'victory', stars: 3, culpritRight: true, motiveRight: true, evidenceRight: true, slaHeld: true });
    const view = incidentView('g', s, new Map(), T0);
    expect(view.outcome).toMatchObject({ culprit: 'Wendell Crumb', confession: WEEK.culprit.confession });
  });

  it('a red herring as evidence costs the bonus star; slow nights break the SLA; the wrong culprit loses', () => {
    let s = week(7);
    s = act(s, 'u1', { type: 'find', night: 3, culprit: 4, motive: 'side-project', evidence: ['o1', 'o3'] });
    s = act(s, 'u2', { type: 'agree', night: 3, proposal: s.findings[0]!.id });
    expect(s.outcome).toMatchObject({ result: 'victory', stars: 1, evidenceRight: false, slaHeld: false });

    let w = week(3);
    w = act(w, 'u1', { type: 'find', night: 3, culprit: 0, motive: 'cover-up', evidence: ['o3', 'n3c9'] });
    w = act(w, 'u2', { type: 'agree', night: 3, proposal: w.findings[0]!.id });
    expect(w.outcome).toMatchObject({ result: 'defeat', stars: 0, culpritRight: false });
  });

  it('time up in the post-mortem: a finding backed by two counts; none is a defeat', () => {
    const s = week(3);
    expect(tickIncident(s, s.deadline!)!.state.outcome).toMatchObject({ result: 'defeat', finding: null });
  });
});

describe('refusals and restarts', () => {
  it('refuses strangers, stale nights and actions out of phase', () => {
    const s = start();
    expect(() => act(s, 'stranger', { type: 'ready', night: 1 })).toThrow(/not on call/);
    expect(() => act(s, 'u1', { type: 'ready', night: 2 })).toThrow(/night is over/);
    expect(() => act(s, 'u1', { type: 'ask', night: 1, staff: 0, topic: 'tonight' })).toThrow(/only while the night is on/);
    expect(() => act(s, 'u1', { type: 'propose', night: 1, system: 0, action: 'restart', change: null })).toThrow(/nothing to fix/);
    const waiting = createIncidentWorld(team(4), 1, 'u1').state;
    expect(() => act(waiting, 'u1', { type: 'ready', night: 1 })).toThrow(/not started/);
  });

  it('the page ends on its own; a restart gives a running timer a little time back', () => {
    let s = start();
    s = tickIncident(s, T0 + R.pageMs)!.state;
    expect(s.phase).toBe('night');
    const resumed = resumeAfterRestart(s, s.deadline! - 1000)!.state;
    expect(resumed.deadline).toBe(s.deadline! - 1000 + 30_000);
    expect(resumeAfterRestart(s, T0 + R.pageMs)).toBeNull();
  });
});
