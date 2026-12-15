import { randomUUID } from 'node:crypto';
import { capacityFor, SHIPIT_ROLES, SHIPIT_RULES as R, ShipItStartup, startupProblems, type ShipItAction } from '@chaos-club/shared-contracts';
import { describe, expect, it } from 'vitest';
import {
  applyShipItAction,
  card,
  createShipItWorld,
  eventOf,
  GAIN,
  HURT,
  holders,
  installStartup,
  resumeAfterRestart,
  rolesOf,
  tickShipIt,
  type ShipItState,
} from '../src/games/ship-it/engine.js';
import { loadShipItLibrary } from '../src/games/ship-it/library.js';
import { shipItPrivateView, shipItView } from '../src/games/ship-it/views.js';

/** Ship It rules: the startup's checks, roles, the news, planning, shipping, sticky notes, check-ins, the end. */

const lib = loadShipItLibrary();
/** The Walkies startup (the tests name its investors and their asks). */
const WALKIES = lib.find((l) => l.id === 'walkies')!;
const STARTUP = WALKIES.startup;
const T0 = 1_000_000;
const team = (n: number) => Array.from({ length: n }, (_, i) => `u${i + 1}`);

function start(n = 4, seed = 42): ShipItState {
  return installStartup(createShipItWorld(team(n), seed, 'u1').state, STARTUP, 'library', WALKIES.id, T0, null).state;
}

type Body = DistributiveOmit<ShipItAction, 'actionId'>;
type DistributiveOmit<T, K extends keyof T> = T extends unknown ? Omit<T, K> : never;
const act = (s: ShipItState, user: string, body: Body, now = T0) => applyShipItAction(s, user, { actionId: randomUUID(), ...body } as ShipItAction, now).state;
const tryAct = (s: ShipItState, user: string, body: Body, now = T0) => () => applyShipItAction(s, user, { actionId: randomUUID(), ...body } as ShipItAction, now);

/** Everyone reads the news: planning starts. */
function toPlan(s: ShipItState, now = T0): ShipItState {
  for (const p of s.players) s = act(s, p, { type: 'ready', sprint: s.sprint }, now);
  expect(s.phase).toBe('plan');
  return s;
}

/** Half the crew presses Ship it. */
function ship(s: ShipItState, now = T0): ShipItState {
  for (const p of s.players.slice(0, Math.ceil(s.players.length / 2))) s = act(s, p, { type: 'ship', sprint: s.sprint, on: true }, now);
  return s;
}

/** Through the result to the next sprint's news. */
function next(s: ShipItState, now = T0): ShipItState {
  for (const p of s.players) s = act(s, p, { type: 'ready', sprint: s.sprint }, now);
  expect(s.phase).toBe('news');
  return s;
}

const boardCard = (s: ShipItState, kind: string) => s.board.map((id) => card(s, id)).find((c) => c.kind === kind);

/** A copy of the state with a chosen board (for tests that need a particular card). */
function withBoard(s: ShipItState, ids: string[]): ShipItState {
  const c = structuredClone(s);
  c.queue = [...c.board, ...c.queue].filter((id) => !ids.includes(id));
  c.board = ids;
  return c;
}

describe('the startup', () => {
  it('the built-in startups pass the checks, and the checks catch a broken one', () => {
    expect(lib.map((l) => l.id)).toEqual(['moniker-paws', 'walkies']);
    for (const l of lib) expect(startupProblems(l.startup)).toEqual([]);
    const broken = structuredClone(STARTUP);
    delete broken.cards.find((c) => c.kind === 'feature')!.shortcut;
    broken.cards.find((c) => c.kind === 'refactor')!.shortcut = { skip: 'Skip it all', bite: 'Everything broke at once.' };
    const dilemma = broken.events.find((e) => e.kind === 'dilemma')!;
    dilemma.cost = dilemma.meter;
    broken.investors[1]!.ask = broken.investors[0]!.ask;
    const problems = startupProblems(broken).join(' | ');
    expect(problems).toMatch(/needs a shortcut/);
    expect(problems).toMatch(/can't be shortcut/);
    expect(problems).toMatch(/must cost a different meter/);
    expect(problems).toMatch(/different things/);
    const few = { ...structuredClone(STARTUP), cards: STARTUP.cards.filter((c) => c.kind !== 'team' || c.id === 'c19') };
    expect(startupProblems(ShipItStartup.parse(few)).join()).toMatch(/at least 3 team cards/);
    expect(() => installStartup(createShipItWorld(team(4), 1, 'u1').state, broken, 'ai', null, T0)).toThrow(/breaks the rules/);
    expect(() => installStartup(createShipItWorld(team(4), 1, 'u1').state, { company: 'Half' }, 'ai', null, T0)).toThrow(/malformed/);
  });

  it('sprint 1 starts with the news, never a setback or a dilemma; the meters start where the rules say', () => {
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const s = start(4, seed);
      expect(s).toMatchObject({ phase: 'news', sprint: 1, meters: R.start, deadline: T0 + R.newsMs });
      expect(['windfall', 'opportunity']).toContain(eventOf(s)!.kind);
      expect(new Set(s.eventOrder).size).toBe(R.sprints);
    }
  });

  it('every role is held: one each up to six founders, shared above', () => {
    for (const n of [3, 4, 6, 7, 8]) {
      const s = start(n);
      const held = s.players.flatMap((p) => rolesOf(s, p));
      expect(new Set(held).size).toBe(SHIPIT_ROLES.length);
      if (n > 6) expect(SHIPIT_ROLES.map((_, i) => holders(s, i).length).filter((x) => x === 2)).toHaveLength(n - 6);
      for (const p of s.players) expect(rolesOf(s, p).length).toBeGreaterThan(0);
    }
  });
});

describe('the news', () => {
  it('a windfall or setback happens when everyone has read it; a dilemma goes the way most vote (a tie is a no)', () => {
    let s = start(4, 3);
    const e = eventOf(s)!;
    const before = { ...s.meters };
    s = toPlan(s);
    if (e.kind === 'windfall') expect(s.meters[e.meter] - before[e.meter]).toBe(e.meter === 'morale' || e.meter === 'debt' ? Math.max(-before[e.meter], Math.min(R.meterMax - before[e.meter], GAIN[e.meter])) : GAIN[e.meter]);

    // A dilemma: put one in this sprint.
    const dilemma = STARTUP.events.find((x) => x.kind === 'dilemma')!;
    const mk = () => {
      const d = structuredClone(start(4, 3));
      d.eventOrder[0] = dilemma.id;
      return d;
    };
    expect(tryAct(start(4, 3), 'u1', { type: 'vote', sprint: 1, choice: 'yes' })).toThrow(/nothing to vote on/);
    let tie = mk();
    tie = act(tie, 'u1', { type: 'vote', sprint: 1, choice: 'yes' });
    tie = act(tie, 'u2', { type: 'vote', sprint: 1, choice: 'no' });
    tie = toPlan(tie);
    expect(tie.decided).toBe('no');
    expect(tie.meters).toEqual(R.start);
    let yes = mk();
    for (const u of ['u1', 'u2', 'u3']) yes = act(yes, u, { type: 'vote', sprint: 1, choice: 'yes' });
    yes = toPlan(yes);
    expect(yes.decided).toBe('yes');
    expect(yes.meters[dilemma.meter]).not.toBe(R.start[dilemma.meter]);
    expect(yes.meters[dilemma.cost!]).toBe(Math.max(0, R.start[dilemma.cost!] + HURT[dilemma.cost!]));
  });

  it('an opportunity puts its own card on the board for that sprint only', () => {
    const opp = STARTUP.events.findIndex((e) => e.kind === 'opportunity');
    const s0 = structuredClone(start());
    s0.eventOrder[0] = STARTUP.events[opp]!.id;
    const s = toPlan(s0);
    expect(s.board).toHaveLength(R.boardSize + 1);
    expect(s.board.at(-1)).toBe(`x${opp + 1}`);
    expect(shipItView('g', s, new Map(), T0).board.at(-1)).toMatchObject({ extra: true, title: STARTUP.events[opp]!.card!.title });
  });
});

describe('planning and shipping', () => {
  it('the plan stays within capacity; only some cards can be shortcut; any change releases Ship it', () => {
    let s = toPlan(start());
    expect(s.board).toHaveLength(R.boardSize + (eventOf(s)!.kind === 'opportunity' ? 1 : 0));
    const cap = capacityFor(s.meters.morale);
    // Fill past capacity: refused.
    let used = 0;
    let refused = false;
    for (const id of s.board) {
      const c = card(s, id);
      if (used + c.cost > cap) {
        expect(tryAct(s, 'u2', { type: 'plan', sprint: 1, card: id, mode: 'proper' })).toThrow(/more than the team can do/);
        refused = true;
        break;
      }
      s = act(s, 'u2', { type: 'plan', sprint: 1, card: id, mode: 'proper' });
      used += c.cost;
    }
    expect(refused).toBe(true);
    const refactor = s.board.map((id) => card(s, id)).find((c) => !c.shortcut);
    if (refactor) expect(tryAct(s, 'u1', { type: 'plan', sprint: 1, card: refactor.id, mode: 'shortcut' })).toThrow(/can’t be shortcut/);
    expect(tryAct(s, 'u1', { type: 'plan', sprint: 1, card: 'c99', mode: 'proper' })).toThrow(/not on the board/);
    expect(tryAct(s, 'u1', { type: 'plan', sprint: 2, card: s.board[0]!, mode: null })).toThrow(/sprint is over/);
    expect(tryAct(s, 'stranger', { type: 'ship', sprint: 1, on: true })).toThrow(/not one of the founders/);

    s = act(s, 'u1', { type: 'ship', sprint: 1, on: true });
    expect(s.ship).toEqual(['u1']);
    s = act(s, 'u3', { type: 'plan', sprint: 1, card: s.plan[0]!.card, mode: null });
    expect(s.ship).toEqual([]);
    expect(s.phase).toBe('plan');
  });

  it('shipping applies the cards’ true numbers, then debt, word of mouth, churn and the burn; every change has a reason', () => {
    let s = toPlan(start());
    const feature = boardCard(s, 'feature') ?? card(s, s.board[0]!);
    s = act(s, 'u1', { type: 'plan', sprint: 1, card: feature.id, mode: 'proper' });
    const before = { ...s.meters };
    const unchosen = s.board.filter((id) => id !== feature.id && id.startsWith('c'));
    s = ship(s);
    expect(s.phase).toBe('result');
    expect(s.last).toMatchObject({ sprint: 1, shippedBy: 'team', shipped: [{ title: feature.title, mode: 'proper' }] });
    const reasons = s.last!.changes.map((c) => c.reason);
    expect(reasons).toContain(feature.title);
    expect(reasons).toContain('Salaries and servers');
    expect(reasons).toContain('Word of mouth');
    expect(s.meters.runway).toBe(before.runway - R.burn + (feature.truth.find((e) => e.meter === 'runway')?.amount ?? 0));
    const sum = (m: string) => s.last!.changes.filter((c) => c.meter === m).reduce((n, c) => n + c.delta, 0);
    expect(s.meters.users).toBe(before.users + sum('users'));
    expect(s.history.at(-1)).toEqual({ sprint: 1, meters: s.meters });
    // Unchosen cards go back to the end of the backlog; the shipped one is gone.
    expect(s.queue.slice(-unchosen.length)).toEqual(unchosen);
    expect(s.queue).not.toContain(feature.id);
  });

  it('a shortcut costs half, plants a sticky note that goes off 1–4 sprints later; a refactor done properly takes one down', () => {
    let s = toPlan(start());
    const f = s.board.map((id) => card(s, id)).find((c) => c.shortcut)!;
    s = act(s, 'u1', { type: 'plan', sprint: 1, card: f.id, mode: 'shortcut' });
    expect(shipItView('g', s, new Map(), T0).used).toBe(Math.ceil(f.cost / 2));
    s = ship(s);
    expect(s.notes).toEqual([expect.objectContaining({ card: f.id, planted: 1, status: 'waiting' })]);
    const note = s.notes[0]!;
    expect(note.goesOff).toBeGreaterThanOrEqual(2);
    expect(note.goesOff).toBeLessThanOrEqual(5);
    expect(s.meters.debt).toBeGreaterThan(R.start.debt);
    expect(shipItView('g', s, new Map(), T0).wall).toEqual([{ title: f.title, planted: 1 }]);

    // Run on until it goes off.
    while (s.phase !== 'done' && s.notes[0]!.status === 'waiting') s = ship(toPlan(next(s)));
    expect(s.notes[0]!.status).toBe('off');
    expect(s.last!.notesOff).toEqual([{ title: f.title, bite: f.shortcut!.bite }]);
    expect(s.last!.changes.some((c) => c.reason === `Sticky note: ${f.title}` && c.meter === 'morale' && c.delta === -1)).toBe(true);

    // A refactor done properly defuses the note that would go off soonest.
    let r = toPlan(start());
    const f2 = r.board.map((id) => card(r, id)).find((c) => c.shortcut)!;
    r = act(r, 'u1', { type: 'plan', sprint: 1, card: f2.id, mode: 'shortcut' });
    r = toPlan(next(ship(r)));
    const refactor = r.cards.find((c) => c.kind === 'refactor')!;
    r = withBoard(r, [refactor.id]);
    r = ship(act(r, 'u1', { type: 'plan', sprint: 2, card: refactor.id, mode: 'proper' }));
    expect(r.notes[0]!.status).toBe('defused');
    expect(r.last!.defused).toEqual([{ title: f2.title }]);
  });

  it('the planning timer ships the board as it stands; the news and result timers move on', () => {
    let s = start();
    s = tickShipIt(s, T0 + R.newsMs)!.state;
    expect(s.phase).toBe('plan');
    s = act(s, 'u2', { type: 'plan', sprint: 1, card: s.board[0]!, mode: 'proper' }, T0 + R.newsMs);
    expect(tickShipIt(s, T0 + R.newsMs + 1)).toBeNull();
    s = tickShipIt(s, T0 + R.newsMs + R.planMs)!.state;
    expect(s.last).toMatchObject({ shippedBy: 'timer', shipped: [expect.any(Object)] });
    s = tickShipIt(s, s.deadline!)!.state;
    expect(s).toMatchObject({ phase: 'news', sprint: 2 });
  });
});

describe('check-ins and the end', () => {
  /** Plays to the end shipping whatever `pick` chooses each sprint. */
  function play(s: ShipItState, pick: (s: ShipItState) => string[] = () => []): ShipItState {
    while (s.phase !== 'done') {
      if (s.phase === 'news') s = toPlan(s);
      else if (s.phase === 'plan') {
        for (const id of pick(s)) {
          try {
            s = act(s, 'u1', { type: 'plan', sprint: s.sprint, card: id, mode: 'proper' });
          } catch {
            /* over capacity: skip it */
          }
        }
        s = ship(s);
      } else s = next(s);
    }
    return s;
  }

  it('an investor whose ask is met invests; one whose ask is missed does not', () => {
    // Rhona asks for two features by sprint 3.
    const met = play(start(), (s) => s.board.filter((id) => card(s, id).kind === 'feature'));
    expect(met.checkins[0]).toMatchObject({ sprint: 3, ask: 'features', threshold: 2, met: true, reward: 6 });
    const missed = play(start(), () => []);
    expect(missed.checkins[0] ?? null).toMatchObject({ sprint: 3, met: false, reward: 0 });
  });

  it('doing nothing runs out of money; a burnt-out team walks out; reaching the target on Demo Day wins', () => {
    const broke = play(start(), () => []);
    expect(broke.outcome).toMatchObject({ result: 'defeat', reason: 'out-of-money', stars: 0 });
    expect(broke.sprint).toBeLessThan(R.sprints);

    const zero = structuredClone(toPlan(start()));
    zero.meters.morale = 0;
    expect(ship(zero).outcome).toMatchObject({ result: 'defeat', reason: 'walked-out' });

    const rich = structuredClone(start());
    rich.meters = { runway: 40, users: 50_000, morale: 9, debt: 0, bugs: 0 };
    const won = play(rich, () => []);
    expect(won.outcome).toMatchObject({ result: 'victory', reason: 'demo-day' });
    const o = won.outcome!;
    expect(o.healthyTeam).toBe(won.meters.morale >= R.starMorale);
    expect(o.cleanCode).toBe(won.meters.debt <= R.starDebt);
    expect(o.stars).toBe(1 + Number(o.healthyTeam) + Number(o.cleanCode));
    expect(shipItView('g', won, new Map(), T0).outcome).toMatchObject({ result: 'victory', stars: o.stars, notesLeft: [] });
  });
});

describe('private information', () => {
  it('each role sees only its own slice; the shared view never holds true numbers or note timings', () => {
    let s = toPlan(start(6, 11));
    const owner = (role: string) => s.players.find((p) => rolesOf(s, p).includes(role as never))!;
    const designer = shipItPrivateView(s, owner('designer'));
    const features = s.board.filter((id) => card(s, id).kind === 'feature');
    expect(designer.cards.filter((c) => c.role === 'designer').map((c) => c.card).sort()).toEqual([...features].sort());
    expect(designer.cards.every((c) => c.role === 'designer' || rolesOf(s, owner('designer')).includes(c.role))).toBe(true);
    expect(designer.nextCheckin).toBeNull();
    const ceo = shipItPrivateView(s, owner('ceo'));
    expect(ceo.nextCheckin).toMatchObject({ sprint: 3, investor: STARTUP.investors[0]!.name, ask: 'features', threshold: 2 });
    expect(ceo.forecast).toEqual([R.start.runway - 2, R.start.runway - 4, R.start.runway - 6, R.start.runway - 8]);
    expect(shipItPrivateView(s, owner('growth')).nextEvent).toMatchObject({ title: eventOf(s, 2)!.title });

    // A shortcut: the CTO knows when its note goes off, nobody else does.
    const f = s.board.map((id) => card(s, id)).find((c) => c.shortcut)!;
    s = ship(act(s, 'u1', { type: 'plan', sprint: 1, card: f.id, mode: 'shortcut' }));
    const cto = shipItPrivateView(s, owner('cto'));
    expect(cto.notes).toEqual([{ title: f.title, inSprints: s.notes[0]!.goesOff - 1 }]);
    expect(shipItPrivateView(s, owner('designer')).notes).toBeNull();
    const shared = JSON.stringify(shipItView('g', s, new Map(), T0));
    expect(shared).not.toContain('goesOff');
    expect(shared).not.toContain('truth');
    expect(shared).not.toContain(STARTUP.investors[0]!.visit);
  });

  it('a restart gives a running timer a little time back', () => {
    const s = start();
    expect(resumeAfterRestart(s, T0)).toBeNull();
    const late = resumeAfterRestart(s, T0 + R.newsMs * 3)!;
    expect(late.state.deadline).toBe(T0 + R.newsMs * 3 + 30_000);
  });
});
