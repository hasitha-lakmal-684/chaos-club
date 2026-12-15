import { randomUUID } from 'node:crypto';
import { ENGINE_CONTROL_MAX, ENGINE_RULES as R, type EngineAction } from '@chaos-club/shared-contracts';
import { describe, expect, it } from 'vitest';
import {
  applyEngineAction,
  controlsPerPanel,
  createEngineWorld,
  EngineRoomError,
  findControl,
  garble,
  installVoyage,
  orderText,
  orderTextFor,
  tickEngine,
  withDefaults,
  workshopOpen,
  type EngineState,
  type Order,
} from '../src/games/engine-room/engine.js';
import { loadEngineLibrary } from '../src/games/engine-room/library.js';
import { enginePrivateView, engineView } from '../src/games/engine-room/views.js';

/** Engine Room Panic rules, without a server. */

const lib = loadEngineLibrary();
const CREW = ['ann', 'ben', 'cy', 'dee'];
const ALL = new Set(CREW);
const T0 = 1_000_000;

function world(crew = CREW, seed = 42): EngineState {
  return createEngineWorld(crew, seed, lib.shakedown, lib.voyages[0]!, T0).state;
}
const act = (s: EngineState, user: string, body: Record<string, unknown>, now = T0, online: ReadonlySet<string> = ALL) =>
  applyEngineAction(s, user, { actionId: randomUUID(), ...body } as EngineAction, now, online).state;
const tick = (s: EngineState, now: number, online: ReadonlySet<string> = ALL) => tickEngine(s, now, online)?.state ?? s;

/** Everyone ready, countdown over: shift running at `now`. */
function running(s: EngineState, now = T0, online: ReadonlySet<string> = ALL): EngineState {
  for (const p of s.players.filter((x) => online.has(x))) s = act(s, p, { type: 'ready' }, now, online);
  expect(s.phase).toBe('countdown');
  return tick(s, now + R.countdownMs, online);
}

/** Between shifts: everyone ready (voting for a repair when the workshop is open). */
function readyAll(s: EngineState, now: number, repair = 'patch'): EngineState {
  for (const p of s.players) {
    if (s.phase !== 'between' || s.ready.includes(p)) continue;
    s = workshopOpen(s) ? act(s, p, { type: 'vote', repair }, now) : act(s, p, { type: 'ready' }, now);
  }
  return s;
}

/** The owners set every control an order names (both halves of a two-hander). */
function solveOrder(s: EngineState, o: Order, now: number): EngineState {
  if (s.phase !== 'running' || !s.orders.some((x) => x.id === o.id)) return s;
  s = act(s, o.owner, { type: 'set', controlId: o.controlId, value: o.target }, now);
  if (o.second && s.phase === 'running') s = act(s, o.second.owner, { type: 'set', controlId: o.second.controlId, value: o.second.target }, now);
  return s;
}

/** Everyone fixes their own panel for the emergency. */
function fixEmergency(s: EngineState, now: number): EngineState {
  for (const f of s.emergency?.fixes ?? []) {
    if (s.phase === 'running' && s.emergency && findControl(s, f.controlId)!.value !== f.target) {
      s = act(s, f.owner, { type: 'set', controlId: f.controlId, value: f.target }, now);
    }
  }
  return s;
}

/** The control an order names, and its owner. */
function solve(s: EngineState, holder: string): { owner: string; controlId: string; value: number } {
  const o = s.orders.find((x) => x.holder === holder)!;
  return { owner: o.owner, controlId: o.controlId, value: o.target };
}

describe('Engine Room Panic: setup', () => {
  it('deals every player a panel of varied, uniquely named controls', () => {
    const s = world();
    expect(s.phase).toBe('between');
    const names = CREW.flatMap((p) => s.panels[p]!.map((c) => c.name.toLowerCase()));
    expect(new Set(names).size).toBe(names.length);
    for (const p of CREW) {
      expect(s.panels[p]).toHaveLength(5);
      expect(new Set(s.panels[p]!.map((c) => c.kind)).size).toBe(5);
      for (const c of s.panels[p]!) expect(c.value).toBeLessThanOrEqual(ENGINE_CONTROL_MAX[c.kind]);
    }
  });

  it('is deterministic per seed and differs across seeds', () => {
    expect(world(CREW, 7).panels).toEqual(world(CREW, 7).panels);
    expect(world(CREW, 7).panels).not.toEqual(world(CREW, 8).panels);
  });

  it('caps panel size for big crews so the names go round', () => {
    expect(controlsPerPanel(4, 4)).toBe(7);
    expect(controlsPerPanel(4, 8)).toBe(6);
    const big = world(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']);
    expect(Object.values(big.panels).every((p) => p.length === 5)).toBe(true);
  });

  it('words orders for every kind of control', () => {
    expect(orderText({ name: 'Steam Whistle', kind: 'button' }, 1)).toBe('Press the Steam Whistle');
    expect(orderText({ name: 'Oil Pump', kind: 'switch' }, 0)).toBe('Switch the Oil Pump OFF');
    expect(orderText({ name: 'Prop Pitch', kind: 'dial' }, 3)).toBe('Set the Prop Pitch to 3');
    expect(orderText({ name: 'Main Throttle', kind: 'lever' }, 2)).toBe('Pull the Main Throttle DOWN');
    expect(orderText({ name: 'Fuel Type', kind: 'selector', stops: ['COAL', 'OIL', 'BISCUITS'] }, 2)).toBe('Turn the Fuel Type to BISCUITS');
  });
});

describe('Engine Room Panic: a shift', () => {
  it('starts after everyone online is ready and a countdown', () => {
    let s = world();
    for (const p of CREW.slice(0, 3)) s = act(s, p, { type: 'ready' });
    expect(s.phase).toBe('between');
    s = act(s, 'dee', { type: 'ready' });
    expect(s.phase).toBe('countdown');
    expect(tickEngine(s, T0 + R.countdownMs - 1, ALL)).toBeNull();
    s = tick(s, T0 + R.countdownMs);
    expect(s).toMatchObject({ phase: 'running', progress: 0, target: R.ordersPerPlayer[0] * 4 });
  });

  it('gives each player one order, never two on the same control, never for the value it already has', () => {
    let s = running(world());
    s = tick(s, T0 + R.countdownMs + 3000);
    expect(s.orders).toHaveLength(4);
    expect(new Set(s.orders.map((o) => o.holder)).size).toBe(4);
    expect(new Set(s.orders.map((o) => o.controlId)).size).toBe(4);
    for (const o of s.orders) {
      const c = findControl(s, o.controlId)!;
      if (c.kind !== 'button') expect(o.target).not.toBe(c.value);
      expect(s.panels[o.owner]!.some((x) => x.id === o.controlId)).toBe(true);
    }
  });

  it('mostly sends orders for someone else’s panel', () => {
    let s = running(world(CREW, 3));
    let now = T0 + R.countdownMs;
    let other = 0;
    let total = 0;
    for (let i = 0; i < 400 && s.phase !== 'victory'; i++) {
      now += 1000;
      if (s.phase === 'between') {
        s = readyAll(s, now);
        continue;
      }
      s = tick(s, now);
      s = fixEmergency(s, now);
      for (const o of [...s.orders]) {
        if (s.phase !== 'running') break;
        total++;
        if (o.owner !== o.holder) other++;
        s = solveOrder(s, o, now);
      }
    }
    expect(total).toBeGreaterThan(50);
    expect(other / total).toBeGreaterThan(0.65);
  });

  it('completes an order when the owner sets the control, and the holder waits a moment for the next', () => {
    let s = tick(running(world()), T0 + 6000);
    const { owner, controlId, value } = solve(s, 'ann');
    s = act(s, owner, { type: 'set', controlId, value }, T0 + 6100);
    expect(s.progress).toBe(1);
    expect(s.orders.some((o) => o.holder === 'ann')).toBe(false);
    expect(s.stats[owner]!.done).toBe(1);
    expect(s.stats['ann']!.relayed).toBe(1);
    expect(s.hull).toBe(R.hullMax);
    s = tick(s, T0 + 6100 + R.nextOrderGapMs - 1);
    expect(s.orders.some((o) => o.holder === 'ann')).toBe(false);
    s = tick(s, T0 + 6100 + R.nextOrderGapMs);
    expect(s.orders.some((o) => o.holder === 'ann')).toBe(true);
  });

  it('costs a hull point for touching a control nobody asked for; the same value again costs nothing', () => {
    let s = tick(running(world()), T0 + 6000);
    const targeted = new Set(s.orders.map((o) => o.controlId));
    const c = s.panels['ben']!.find((x) => !targeted.has(x.id) && x.kind !== 'button')!;
    const before = c.value;
    s = act(s, 'ben', { type: 'set', controlId: c.id, value: (before + 1) % (ENGINE_CONTROL_MAX[c.kind] + 1) }, T0 + 6100);
    expect(s.hull).toBe(R.hullMax - R.strayPenalty);
    expect(s.stats['ben']!.strays).toBe(1);
    const same = act(s, 'ben', { type: 'set', controlId: c.id, value: findControl(s, c.id)!.value }, T0 + 6200);
    expect(same.hull).toBe(s.hull);
  });

  it('cracks the hull when an order runs out', () => {
    let s = tick(running(world()), T0 + 6000);
    const o = s.orders.find((x) => x.holder === 'cy')!;
    s = tick(s, o.deadline);
    expect(s.stats['cy']!.missed).toBe(1);
    expect(s.hull).toBeLessThanOrEqual(R.hullMax - R.missPenalty);
  });

  it('refuses controls on other panels, wrong values, and moves outside a running shift', () => {
    const between = world();
    const mine = between.panels['ann']![0]!;
    expect(() => act(between, 'ann', { type: 'set', controlId: mine.id, value: 0 })).toThrow(EngineRoomError);
    const s = tick(running(world()), T0 + 6000);
    const theirs = s.panels['ben']![0]!;
    expect(() => act(s, 'ann', { type: 'set', controlId: theirs.id, value: 0 }, T0 + 6100)).toThrow(/not on your panel/);
    const button = s.panels['ann']!.find((c) => c.kind === 'button')!;
    expect(() => act(s, 'ann', { type: 'set', controlId: button.id, value: 0 }, T0 + 6100)).toThrow(/does not go there/);
    expect(() => act(s, 'zed', { type: 'ready' })).toThrow(/joined after/);
  });
});

describe('Engine Room Panic: people coming and going', () => {
  it('never gives orders to, or about, an offline player; open ones are withdrawn without penalty', () => {
    const three = new Set(['ann', 'ben', 'cy']);
    let s = tick(running(world()), T0 + 6000);
    expect(s.orders.some((o) => o.holder === 'dee' || o.owner === 'dee')).toBe(true);
    s = tick(s, T0 + 6100, three);
    expect(s.orders.some((o) => o.holder === 'dee' || o.owner === 'dee')).toBe(false);
    expect(s.hull).toBe(R.hullMax);
    let now = T0 + 6100;
    for (let i = 0; i < 30; i++) {
      now += 700;
      s = tick(s, now, three);
      expect(s.orders.some((o) => o.holder === 'dee' || o.owner === 'dee')).toBe(false);
      for (const o of [...s.orders]) s = act(s, o.owner, { type: 'set', controlId: o.controlId, value: o.target }, now, three);
    }
  });

  it('pauses when fewer than two are online and resumes with timers intact', () => {
    let s = tick(running(world()), T0 + 6000);
    const before = s.orders.map((o) => o.deadline - (T0 + 6100));
    s = tick(s, T0 + 6100, new Set(['ann']));
    expect(s.paused).toMatchObject({ reason: 'crew' });
    expect(tickEngine(s, T0 + 60_000, new Set(['ann']))).toBeNull();
    expect(() => act(s, 'ann', { type: 'resume' }, T0 + 60_000, new Set(['ann']))).toThrow(/at least 2/);
    s = act(s, 'ann', { type: 'resume' }, T0 + 60_000);
    expect(s.paused).toBeNull();
    expect(s.orders.map((o) => o.deadline - T0 - 60_000)).toEqual(before);
    const view = engineView('g', s, new Map(), ALL, T0 + 60_000);
    expect(view.crew.find((c) => c.userId === 'ann')!.order!.remainingMs).toBe(before[s.orders.findIndex((o) => o.holder === 'ann')]);
  });

  it('starts the countdown when the last holdout drops off and everyone left is ready', () => {
    let s = world();
    for (const p of ['ann', 'ben', 'cy']) s = act(s, p, { type: 'ready' });
    expect(s.phase).toBe('between');
    expect(tickEngine(s, T0 + 500, ALL)).toBeNull(); // dee is here and not ready: wait
    s = tick(s, T0 + 1000, new Set(['ann', 'ben', 'cy']));
    expect(s.phase).toBe('countdown');
    expect(tickEngine(world(), T0 + 500, new Set(['ann', 'ben']))).toBeNull(); // nobody ready: nothing to do
  });

  it('a player can pause and anyone can resume', () => {
    let s = tick(running(world()), T0 + 6000);
    s = act(s, 'ben', { type: 'pause' }, T0 + 6500);
    expect(s.paused).toMatchObject({ reason: 'player', by: 'ben' });
    expect(() => act(s, 'cy', { type: 'set', controlId: s.panels['cy']![0]!.id, value: 1 }, T0 + 6600)).toThrow(/paused/);
    s = act(s, 'cy', { type: 'resume' }, T0 + 9000);
    expect(s.paused).toBeNull();
  });
});

describe('Engine Room Panic: a whole voyage', () => {
  /** A perfect crew: every order is done half a second after it appears. */
  function play(s: EngineState, solveOrders: boolean): EngineState {
    let now = T0;
    for (let i = 0; i < 5000 && s.phase !== 'victory' && s.phase !== 'defeat'; i++) {
      now += 500;
      if (s.phase === 'between') {
        s = readyAll(s, now);
        continue;
      }
      s = tick(s, now);
      if (solveOrders) {
        s = fixEmergency(s, now);
        for (const o of [...s.orders]) s = solveOrder(s, o, now);
      }
    }
    return s;
  }

  it('a crew that talks clears all four shifts, twists and all, and reaches port', () => {
    const seen: number[] = [];
    const twists = { twoHander: 0, static: 0, emergency: 0 };
    let s = world();
    let shift = 0;
    let now = T0;
    for (let i = 0; i < 5000 && s.phase !== 'victory'; i++) {
      now += 500;
      if (s.shift !== shift) {
        shift = s.shift;
        seen.push(s.panels['ann']!.length);
      }
      if (s.phase === 'between') {
        s = readyAll(s, now);
        continue;
      }
      s = tick(s, now);
      if (s.emergency) twists.emergency++;
      s = fixEmergency(s, now);
      for (const o of [...s.orders]) {
        if (o.second) twists.twoHander++;
        if (o.garbled) twists.static++;
        s = solveOrder(s, o, now);
      }
    }
    expect(s.phase).toBe('victory');
    expect(s.hull).toBe(R.hullMax);
    expect(seen).toEqual([...R.controlsPerShift]);
    expect(s.outcome).toMatchObject({ result: 'victory', reason: lib.voyages[0]!.voyage.lines.won });
    expect(twists.twoHander).toBeGreaterThan(0);
    expect(twists.static).toBeGreaterThan(0);
    expect(twists.emergency).toBeGreaterThan(0);
  });

  it('a crew that never talks sinks', () => {
    const s = play(world(), false);
    expect(s.phase).toBe('defeat');
    expect(s.hull).toBe(0);
    expect(s.outcome!.result).toBe('defeat');
  });

  it('shift 2 onwards uses the voyage’s names and titles', () => {
    let s = world();
    s = play({ ...s }, true);
    expect(s.phase).toBe('victory');
    const voyageNames = new Set(Object.values(lib.voyages[0]!.voyage.controls).flat().map((x) => (typeof x === 'string' ? x : x.name)));
    expect(Object.values(s.panels).flat().every((c) => voyageNames.has(c.name))).toBe(true);
    expect(engineView('g', s, new Map(), ALL, T0).shiftTitle).toBe(lib.voyages[0]!.voyage.shiftTitles[2]);
  });

  it('a voyage installed between shifts re-deals the stand-in panels', () => {
    let s = createEngineWorld(CREW, 5, lib.shakedown, null, T0).state;
    s = { ...s, shift: 2 };
    const replaced = installVoyage(s, lib.voyages[0]!).state;
    const voyageNames = new Set(lib.voyages[0]!.voyage.controls.dial);
    expect(Object.values(replaced.panels).flat().some((c) => voyageNames.has(c.name))).toBe(true);
  });
});

describe('Engine Room Panic: twists', () => {
  /** A running shift with Ann's order turned into a two-hander on Ben's and Cy's panels. */
  function twoHander() {
    let s = tick(running(world()), T0 + 6000);
    const order = s.orders.find((o) => o.holder === 'ann')!;
    const taken = new Set(s.orders.map((o) => o.controlId));
    const a = s.panels['ben']!.find((c) => c.kind !== 'button' && !taken.has(c.id))!;
    const b = s.panels['cy']!.find((c) => c.kind !== 'button' && !taken.has(c.id))!;
    const max = (k: string) => (k === 'switch' ? 1 : k === 'dial' ? 4 : 2);
    Object.assign(order, {
      owner: 'ben',
      controlId: a.id,
      target: (a.value + 1) % (max(a.kind) + 1),
      second: { owner: 'cy', controlId: b.id, target: (b.value + 1) % (max(b.kind) + 1) },
    });
    return { s, order };
  }

  it('a two-hander completes only when both controls are right at once, and counts double', () => {
    let { s, order } = twoHander();
    expect(orderTextFor(s, order)).toContain(' AND ');
    s = act(s, 'ben', { type: 'set', controlId: order.controlId, value: order.target }, T0 + 6100);
    expect(s.hull).toBe(R.hullMax); // half of it is no stray
    expect(s.progress).toBe(0);
    expect(s.orders.some((o) => o.id === order.id)).toBe(true);
    s = act(s, 'cy', { type: 'set', controlId: order.second!.controlId, value: order.second!.target }, T0 + 6200);
    expect(s.progress).toBe(R.twoHanderProgress);
    expect(s.orders.some((o) => o.id === order.id)).toBe(false);
    expect(s.stats['ben']!.done).toBe(1);
    expect(s.stats['cy']!.done).toBe(1);
    expect(s.stats['ann']!.relayed).toBe(1);
  });

  it('a two-hander is withdrawn when either owner goes offline', () => {
    const { s, order } = twoHander();
    const after = tick(s, T0 + 6100, new Set(['ann', 'ben', 'dee']));
    expect(after.orders.some((o) => o.id === order.id)).toBe(false);
    expect(after.hull).toBe(R.hullMax);
  });

  it('static hides the vowels inside words, but not the first letters', () => {
    expect(garble('Gravy Valve')).toBe('Gr_vy V_lv_');
    expect(garble('Oil Drip Rate')).toBe('O_l Dr_p R_t_');
    const s = tick(running(world()), T0 + 6000);
    const order = { ...s.orders[0]!, garbled: true };
    const c = findControl(s, order.controlId)!;
    expect(orderTextFor(s, order)).toBe(orderText({ ...c, name: garble(c.name) }, order.target));
  });

  /** Shift 4 running, the crew 40% of the way through: the emergency is due. */
  function lastShift(): EngineState {
    let s = running(world());
    s = { ...s, shift: R.emergencyShift, target: R.ordersPerPlayer[R.emergencyShift - 1]! * 4 };
    s = tick(s, T0 + R.countdownMs + 3000);
    return { ...s, progress: Math.ceil(s.target * R.emergencyAtShare) };
  }

  it('the emergency freezes orders; fixing every panel in time adds progress and gives the time back', () => {
    let s = lastShift();
    const before = s.orders.map((o) => o.deadline);
    s = tick(s, T0 + 7000);
    expect(s.emergency).not.toBeNull();
    expect(s.chief.mood).toBe('panic');
    expect(s.orders.map((o) => o.deadline)).toEqual(before.map((d) => d + R.emergencyMs));
    expect(tick(s, T0 + 7100).orders.length).toBe(s.orders.length); // no new orders meanwhile
    const view = engineView('g', s, new Map(), ALL, T0 + 7000);
    expect(view.emergency).toMatchObject({ totalMs: R.emergencyMs, total: s.emergency!.fixes.length });
    const progress = s.progress;
    s = fixEmergency(s, T0 + 9000);
    expect(s.emergency).toBeNull();
    expect(s.progress).toBe(progress + R.emergencyBonus);
    expect(s.orders.map((o) => o.deadline)).toEqual(before.map((d) => d + 2000)); // the alarm took 2 s
    expect(s.emergencyFired).toBe(true);
    expect(tick(s, T0 + 9500).emergency ?? null).toBeNull(); // once per voyage
  });

  it('an emergency nobody fixes costs hull', () => {
    let s = tick(lastShift(), T0 + 7000);
    const hull = s.hull;
    s = tick(s, T0 + 7000 + R.emergencyMs);
    expect(s.emergency).toBeNull();
    expect(s.hull).toBe(hull - (R.emergencyPenalty * s.hullMax) / 100);
  });

  it('touching an emergency control the wrong way is a stray; the right way is not', () => {
    let s = tick(lastShift(), T0 + 7000);
    const fix = s.emergency!.fixes.find((f) => findControl(s, f.controlId)!.value !== f.target)!;
    s = act(s, fix.owner, { type: 'set', controlId: fix.controlId, value: fix.target }, T0 + 7100);
    expect(s.hull).toBe(R.hullMax);
    const wrong = findControl(s, fix.controlId)!.kind === 'switch' ? 1 - fix.target : fix.target === 0 ? 1 : 0;
    s = act(s, fix.owner, { type: 'set', controlId: fix.controlId, value: wrong }, T0 + 7200);
    expect(s.hull).toBe(R.hullMax - R.strayPenalty);
  });

  /** Shift 1 cleared: between shifts, workshop open. */
  function workshop(): EngineState {
    let s = running(world());
    let now = T0 + R.countdownMs;
    while (s.phase === 'running') {
      now += 500;
      s = tick(s, now);
      for (const o of [...s.orders]) s = solveOrder(s, o, now);
    }
    expect(s).toMatchObject({ phase: 'between', shift: 2 });
    return s;
  }

  it('between shifts the crew votes on a repair; the most votes win', () => {
    let s = { ...workshop(), hull: 50 };
    expect(workshopOpen(s)).toBe(true);
    expect(() => act(s, 'ann', { type: 'ready' })).toThrow(/Pick a repair/);
    s = act(s, 'ann', { type: 'vote', repair: 'patch' });
    s = act(s, 'ann', { type: 'vote', repair: 'spare' }); // changed their mind
    s = act(s, 'ben', { type: 'vote', repair: 'patch' });
    s = act(s, 'cy', { type: 'vote', repair: 'patch' });
    expect(engineView('g', s, new Map(), ALL, T0).workshop!.options.find((o) => o.id === 'patch')!.votes).toEqual(['ben', 'cy']);
    expect(s.phase).toBe('between');
    s = act(s, 'dee', { type: 'vote', repair: 'clocks' });
    expect(s.phase).toBe('countdown');
    expect(s.hull).toBe(50 + (R.repairPatchHull * s.hullMax) / 100);
    expect(s.votes).toEqual({});
    expect(() => act(s, 'ann', { type: 'vote', repair: 'patch' })).toThrow(/nothing to vote/);
  });

  it('slower clocks add time to every order next shift, and only next shift', () => {
    let s = workshop();
    s = readyAll(s, T0, 'clocks');
    s = tick(s, T0 + R.countdownMs);
    s = tick(s, T0 + R.countdownMs + 3000);
    const single = s.orders.find((o) => !o.second)!;
    expect(single.totalMs).toBe(R.orderMsPerShift[1] + R.repairSlowerClocksMs);
    expect(engineView('g', s, new Map(), ALL, T0).boosts.slowerClocksMs).toBe(R.repairSlowerClocksMs);
  });

  it('the spare hand catches one order that runs out', () => {
    let s = workshop();
    s = readyAll(s, T0, 'spare');
    expect(s.spareHand).toBe(true);
    s = tick(s, T0 + R.countdownMs);
    s = tick(s, T0 + R.countdownMs + 3000);
    s = tick(s, T0 + 60_000); // every order runs out
    expect(s.spareHand).toBe(false);
    const missed = Object.values(s.stats).reduce((n, x) => n + x.missed, 0);
    expect(s.hull).toBe(R.hullMax - missed * R.missPenalty);
    expect(missed).toBe(s.players.length - 1);
  });

  it('loads a game saved before the twists existed', () => {
    const old = tick(running(world()), T0 + 6000) as Partial<EngineState>;
    delete old.emergency;
    delete old.votes;
    delete old.spareHand;
    delete old.slowerClocksMs;
    delete old.emergencyFired;
    const s = withDefaults(old as EngineState);
    expect(s).toMatchObject({ emergency: null, votes: {}, spareHand: false, slowerClocksMs: 0, emergencyFired: false });
    expect(() => tick(old as EngineState, T0 + 7000)).not.toThrow();
  });
});

describe('Engine Room Panic: privacy', () => {
  it('the shared view has no panels or order texts; the private view has only your own', () => {
    const s = tick(running(world()), T0 + 6000);
    const shared = JSON.stringify(engineView('g', s, new Map(CREW.map((p) => [p, p.toUpperCase()])), ALL, T0 + 6000));
    for (const p of CREW) for (const c of s.panels[p]!) expect(shared).not.toContain(c.name);
    const me = enginePrivateView(s, 'ann', T0 + 6000);
    expect(me.panel.map((c) => c.id)).toEqual(s.panels['ann']!.map((c) => c.id));
    const order = s.orders.find((o) => o.holder === 'ann')!;
    expect(me.order!.text).toBe(orderText(findControl(s, order.controlId)!, order.target));
    expect(JSON.stringify(me)).not.toContain(s.panels['ben']![0]!.name);
  });
});
