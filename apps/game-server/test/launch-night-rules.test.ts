import { randomUUID } from 'node:crypto';
import {
  ENGINE_CONTROL_MAX,
  LAUNCH_ROLES,
  LAUNCH_RULES as R,
  LaunchAiProduct,
  LaunchCodeFreeze,
  launchUptimeMax,
  launchUptimeShare,
  type LaunchAction,
} from '@chaos-club/shared-contracts';
import { describe, expect, it } from 'vitest';
import {
  applyLaunchAction,
  createLaunchWorld,
  findControl,
  installProduct,
  LaunchNightError,
  orderText,
  orderTextFor,
  standupOpen,
  tickLaunch,
  useFallbackProduct,
  type LaunchState,
  type Order,
} from '../src/games/launch-night/engine.js';
import { loadLaunchLibrary } from '../src/games/launch-night/library.js';
import { launchPrivateView, launchView } from '../src/games/launch-night/views.js';

/** Launch Night rules, without a server. */

const lib = loadLaunchLibrary();
const CREW = ['ann', 'ben', 'cy', 'dee'];
const ALL = new Set(CREW);
const T0 = 1_000_000;
const product = lib.products[0]!;

function world(crew = CREW, seed = 42, withProduct = true): LaunchState {
  return createLaunchWorld(crew, seed, lib.codeFreeze, withProduct ? product : null, product).state;
}
const act = (s: LaunchState, user: string, body: Record<string, unknown>, now = T0, online: ReadonlySet<string> = ALL) =>
  applyLaunchAction(s, user, { actionId: randomUUID(), ...body } as LaunchAction, now, online).state;
const tick = (s: LaunchState, now: number, online: ReadonlySet<string> = ALL) => tickLaunch(s, now, online)?.state ?? s;

/** Everyone ready (voting when the stand-up is open), countdown over: act running at `now`. */
function running(s: LaunchState, now = T0, option = 'hotfix', online: ReadonlySet<string> = ALL): LaunchState {
  for (const p of s.players.filter((x) => online.has(x))) {
    s = standupOpen(s) ? act(s, p, { type: 'vote', option }, now, online) : act(s, p, { type: 'ready' }, now, online);
  }
  expect(s.phase).toBe('countdown');
  return tick(s, now + R.countdownMs, online);
}

/** The owners set every control an order names (both halves of a merge conflict). */
function solveOrder(s: LaunchState, o: Order, now: number): LaunchState {
  if (s.phase !== 'running' || !s.orders.some((x) => x.id === o.id)) return s;
  s = act(s, o.owner, { type: 'set', controlId: o.controlId, value: o.target }, now);
  if (o.second && s.phase === 'running') s = act(s, o.second.owner, { type: 'set', controlId: o.second.controlId, value: o.second.target }, now);
  return s;
}

/** Everyone fixes their own panel for the pager storm. */
function fixStorm(s: LaunchState, now: number): LaunchState {
  for (const f of s.storm?.fixes ?? []) {
    if (s.phase === 'running' && s.storm && findControl(s, f.controlId)!.value !== f.target) {
      s = act(s, f.owner, { type: 'set', controlId: f.controlId, value: f.target }, now);
    }
  }
  return s;
}

/** The flag's owner flips the planted flag back. */
const fixIncident = (s: LaunchState, now: number) => act(s, s.plant.owner!, { type: 'set', controlId: s.plant.controlId!, value: 0 }, now);

/** A sharp team: every order solved a second after it appears, the storm fixed at once, the incident's cause found in 5 s. */
function playAct(s: LaunchState, start: number, findCause = true): { s: LaunchState; now: number } {
  let now = start;
  const act0 = s.act;
  for (let i = 0; i < 400 && s.phase === 'running' && s.act === act0; i++) {
    now += 1000;
    s = tick(s, now);
    s = fixStorm(s, now);
    if (findCause && s.phase === 'running' && s.incident.status === 'active' && now - s.incident.startedAt! >= 5000) s = fixIncident(s, now);
    for (const o of [...s.orders]) s = solveOrder(s, o, now);
  }
  return { s, now };
}

/** Plays acts until the given act is running (each act played by the sharp team). */
function upTo(target: number, s = world()): { s: LaunchState; now: number } {
  let now = T0;
  while (s.act < target) {
    s = running(s, now);
    ({ s, now } = playAct(s, now + R.countdownMs));
    now += 10_000;
  }
  s = running(s, now);
  return { s, now: now + R.countdownMs };
}

describe('Launch Night: content', () => {
  it('loads the code freeze and the built-in products', () => {
    expect(LaunchCodeFreeze.safeParse(lib.codeFreeze.pack).success).toBe(true);
    expect(lib.products.length).toBeGreaterThanOrEqual(2);
    expect(lib.codeFreeze.pack.plantable.length).toBeGreaterThanOrEqual(4);
  });

  it('refuses a plantable flag that is not a switch, and AI products without an incident', () => {
    const pack = structuredClone(lib.codeFreeze.pack);
    pack.plantable[0]!.flag = 'Deploy Button';
    expect(LaunchCodeFreeze.safeParse(pack).success).toBe(false);
    expect(LaunchAiProduct.safeParse(product.product).success).toBe(false);
    expect(LaunchAiProduct.safeParse({ ...product.product, incident: { title: 'Cold soup', symptom: 'Every fridge is now a soup kitchen.' } }).success).toBe(true);
  });

  it('refuses duplicate control names and markup', () => {
    const dup = structuredClone(product.product);
    dup.controls.dial[0]!.name = dup.controls.button[0]!.name;
    expect(LaunchAiProduct.safeParse({ ...dup, incident: { title: 'x x x', symptom: 'something broke badly' } }).success).toBe(false);
    const html = structuredClone(product.product);
    html.cto.name = '<b>Boss</b>';
    expect(LaunchAiProduct.safeParse({ ...html, incident: { title: 'x x x', symptom: 'something broke badly' } }).success).toBe(false);
  });
});

describe('Launch Night: setup', () => {
  it('gives each player a role and a varied panel from the code freeze', () => {
    const s = world();
    expect(s.phase).toBe('between');
    expect(CREW.map((p) => s.roles[p])).toEqual(LAUNCH_ROLES.slice(0, 4));
    const freezeNames = new Set(Object.values(lib.codeFreeze.pack.controls).flat().map((c) => c.name));
    const names = CREW.flatMap((p) => s.panels[p]!.map((c) => c.name));
    expect(new Set(names).size).toBe(names.length);
    for (const n of names) expect(freezeNames.has(n)).toBe(true);
    for (const p of CREW) {
      expect(s.panels[p]).toHaveLength(R.controlsPerAct[0]);
      expect(new Set(s.panels[p]!.map((c) => c.kind)).size).toBe(5);
      for (const c of s.panels[p]!) expect(c.value).toBeLessThanOrEqual(ENGINE_CONTROL_MAX[c.kind]);
    }
    expect(s.uptime).toBe(launchUptimeMax(4));
  });

  it('is deterministic per seed and differs across seeds', () => {
    expect(world(CREW, 7).panels).toEqual(world(CREW, 7).panels);
    expect(world(CREW, 7).panels).not.toEqual(world(CREW, 8).panels);
  });

  it('keeps the product hidden during the code freeze and lets the lead talk', () => {
    const s = world();
    const view = launchView('g', s, new Map(), ALL, T0);
    expect(view.product).toBeNull();
    expect(view.speaker.name).toBe(lib.codeFreeze.pack.lead.name);
    expect(view.actTitle).toBe(lib.codeFreeze.pack.title);
  });
});

describe('Launch Night: orders', () => {
  it('reads like office work', () => {
    expect(orderText({ name: 'Dark Mode', kind: 'switch' }, 1)).toBe('Switch the Dark Mode ON');
    expect(orderText({ name: 'Fan Speed', kind: 'lever' }, 2)).toBe('Slide the Fan Speed to HIGH');
    expect(orderText({ name: 'Web Servers', kind: 'dial' }, 3)).toBe('Scale the Web Servers to 3');
    expect(orderText({ name: 'Log Level', kind: 'selector', stops: ['DEBUG', 'INFO', 'PANIC'] }, 2)).toBe('Set the Log Level to PANIC');
    expect(orderText({ name: 'Rubber Duck', kind: 'button' }, 1)).toBe('Press the Rubber Duck');
  });

  it('gives everyone an order, mostly for someone else, and a done order moves the act on', () => {
    let s = running(world());
    s = tick(s, T0 + R.countdownMs + 2000);
    expect(s.orders).toHaveLength(4);
    for (const o of s.orders) {
      expect(orderTextFor(s, o)).toBeTruthy();
      expect(findControl(s, o.controlId)!.value === o.target && findControl(s, o.controlId)!.kind !== 'button').toBe(false);
    }
    const o = s.orders[0]!;
    s = act(s, o.owner, { type: 'set', controlId: o.controlId, value: o.target }, T0 + R.countdownMs + 2500);
    expect(s.progress).toBe(o.second ? 2 : 1);
    expect(s.stats[o.owner]!.done).toBeGreaterThan(0);
  });

  it('a timed-out order costs uptime; a stray click costs a little', () => {
    let s = running(world());
    const start = T0 + R.countdownMs;
    s = tick(s, start + 2000);
    const before = s.uptime;
    s = tick(s, start + 2000 + R.orderMsPerAct[0] + 100);
    expect(s.uptime).toBeLessThanOrEqual(before - R.missPenalty);
    // A control no order wants.
    s = tick(s, start + 40_000);
    const wanted = new Set(s.orders.flatMap((o) => [o.controlId, o.second?.controlId]));
    const idle = s.panels.ann!.find((c) => c.kind !== 'button' && !wanted.has(c.id))!;
    const u = s.uptime;
    s = act(s, 'ann', { type: 'set', controlId: idle.id, value: (idle.value + 1) % (ENGINE_CONTROL_MAX[idle.kind] + 1) }, start + 40_100);
    expect(s.uptime).toBe(u - R.strayPenalty);
    expect(s.stats.ann!.strays).toBe(1);
  });

  it('a merge conflict needs both controls right at once, and half of it is no mistake', () => {
    let s = world();
    for (let a = 0; a < 3; a++) {
      const r = playAct(running(s, T0 + a * 1e6), T0 + a * 1e6 + R.countdownMs);
      s = r.s;
    }
    expect(s.act).toBe(4);
    s = running(s, T0 + 9e6);
    let now = T0 + 9e6 + R.countdownMs;
    let merge: Order | undefined;
    for (let i = 0; i < 200 && !merge; i++) {
      now += 1000;
      s = tick(s, now);
      s = fixStorm(s, now);
      merge = s.orders.find((o) => o.second);
      if (!merge) for (const o of [...s.orders]) s = solveOrder(s, o, now);
    }
    expect(merge).toBeDefined();
    const before = { progress: s.progress, uptime: s.uptime };
    s = act(s, merge!.owner, { type: 'set', controlId: merge!.controlId, value: merge!.target }, now);
    expect(s.orders.some((o) => o.id === merge!.id)).toBe(true);
    expect(s.uptime).toBe(before.uptime);
    s = act(s, merge!.second!.owner, { type: 'set', controlId: merge!.second!.controlId, value: merge!.second!.target }, now);
    expect(s.orders.some((o) => o.id === merge!.id)).toBe(false);
    expect(s.progress).toBeGreaterThanOrEqual(before.progress + R.mergeProgress);
  });
});

describe('Launch Night: stand-ups and the connected story', () => {
  it('reveals the product at the first stand-up and asks for a vote before ready', () => {
    let s = playAct(running(world()), T0 + R.countdownMs).s;
    expect(s.act).toBe(2);
    expect(standupOpen(s)).toBe(true);
    const names = new Set(Object.values(product.product.controls).flat().map((c) => c.name));
    // Everything is the product's, except the planted flag that stays on its owner's panel.
    for (const p of CREW) for (const c of s.panels[p]!) if (c.id !== s.plant.controlId) expect(names.has(c.name)).toBe(true);
    const view = launchView('g', s, new Map(), ALL, T0);
    expect(view.product?.name).toBe(product.product.product.name);
    expect(view.standup?.situation).toBe(product.product.standups[0]!.situation);
    expect(view.standup?.options.map((o) => o.title)).toEqual([
      product.product.standups[0]!.options.hotfix.title,
      product.product.standups[0]!.options.pushback.title,
      product.product.standups[0]!.options.intern.title,
    ]);
    expect(() => applyLaunchAction(s, 'ann', { actionId: randomUUID(), type: 'ready' }, T0, ALL)).toThrow(LaunchNightError);
  });

  it('the most votes win; the CTO opens the next act with what came of it', () => {
    let s = playAct(running(world()), T0 + R.countdownMs).s;
    const now = T0 + 5e6;
    s = act(s, 'ann', { type: 'vote', option: 'pushback' }, now);
    s = act(s, 'ben', { type: 'vote', option: 'pushback' }, now);
    s = act(s, 'cy', { type: 'vote', option: 'intern' }, now);
    s = act(s, 'dee', { type: 'vote', option: 'hotfix' }, now);
    expect(s.phase).toBe('countdown');
    expect(s.pushbackMs).toBe(R.pushbackMs);
    expect(s.decisions).toEqual([{ beforeAct: 2, option: 'pushback', title: product.product.standups[0]!.options.pushback.title }]);
    s = tick(s, now + R.countdownMs);
    expect(s.speaker.line).toBe(product.product.standups[0]!.options.pushback.after);
    s = tick(s, now + R.countdownMs + 2000);
    expect(s.orders[0]!.totalMs).toBe(R.orderMsPerAct[1] + R.pushbackMs);
  });

  it('hotfix restores uptime; the intern catches one timed-out order', () => {
    let s = world();
    s = { ...s, uptime: 40 };
    s = playAct(running(s), T0 + R.countdownMs).s;
    const before = s.uptime;
    s = running(s, T0 + 5e6, 'hotfix');
    expect(s.uptime).toBe(Math.min(s.uptimeMax, before + launchUptimeShare(s.uptimeMax, R.hotfixUptime)));

    s = playAct(s, T0 + 5e6 + R.countdownMs).s;
    s = running(s, T0 + 9e6, 'intern');
    expect(s.intern).toBe(true);
    const start = T0 + 9e6 + R.countdownMs;
    s = tick(s, start + 2000);
    const u = s.uptime;
    const at = start + 2000 + R.orderMsPerAct[2] + 100;
    // Merge conflicts get more time, so count the orders that really run out.
    const expiring = s.orders.filter((o) => o.deadline <= at).length;
    expect(expiring).toBeGreaterThanOrEqual(1);
    s = tick(s, at);
    expect(s.intern).toBe(false);
    // The intern caught one; the rest cost uptime.
    expect(s.uptime).toBe(u - (expiring - 1) * R.missPenalty);
  });

  it('a product installed during Act 1 replaces the stand-in; too late after it', () => {
    let s = world(CREW, 42, false);
    expect(s.design.status).toBe('waiting');
    const ai = { ...product, source: 'ai' as const, id: 'task-1' };
    s = installProduct(s, ai).state;
    expect(s.design.status).toBe('ai');
    expect(() => installProduct(playAct(running(s), T0 + R.countdownMs).s, ai)).toThrow(LaunchNightError);
  });

  it('without a product by the end of Act 1, the built-in one launches', () => {
    let s = world(CREW, 42, false);
    s = playAct(running(s), T0 + R.countdownMs).s;
    expect(s.act).toBe(2);
    expect(s.product?.id).toBe(product.id);
    expect(s.design.status).toBe('library');
    expect(useFallbackProduct(s, 'late')).toBeNull();
  });
});

describe('Launch Night: the pager storm and the ending', () => {
  it('a sharp team handles the storm and launches; the outcome uses the product lines', () => {
    let s = world();
    let now = T0;
    for (let a = 1; a <= 4; a++) {
      s = running(s, now);
      ({ s, now } = playAct(s, now + R.countdownMs));
      now += 10_000;
    }
    expect(s.phase).toBe('victory');
    expect(s.stormFired).toBe(true);
    expect(s.outcome?.reason).toBe(product.product.lines.won);
    expect(s.decisions.map((d) => d.beforeAct)).toEqual([2, 3, 4]);
  });

  it('an unhandled storm costs uptime', () => {
    let s = world();
    let now = T0;
    for (let a = 1; a <= 3; a++) {
      s = running(s, now);
      ({ s, now } = playAct(s, now + R.countdownMs));
    }
    s = running(s, now);
    now += R.countdownMs;
    for (let i = 0; i < 200 && !s.storm; i++) {
      now += 1000;
      s = tick(s, now);
      for (const o of [...s.orders]) s = solveOrder(s, o, now);
    }
    expect(s.storm).not.toBeNull();
    const u = s.uptime;
    s = tick(s, now + R.stormMs + 10);
    expect(s.storm).toBeNull();
    expect(s.uptime).toBeLessThanOrEqual(u - launchUptimeShare(s.uptimeMax, R.stormPenalty));
  });

  it('a team that never talks has an outage', () => {
    let s = running(world());
    let now = T0 + R.countdownMs;
    for (let i = 0; i < 400 && s.phase === 'running'; i++) s = tick(s, (now += 1000));
    expect(s.phase).toBe('defeat');
    expect(s.outcome?.reason).toContain(lib.codeFreeze.pack.lines.lost);
  });
});

describe('Launch Night: the plant and the incident', () => {
  it('puts the planted flag on someone’s panel, switched OFF, at the start', () => {
    for (const seed of [1, 2, 3, 42, 99]) {
      const s = world(CREW, seed);
      expect(lib.codeFreeze.pack.plantable.map((x) => x.flag)).toContain(s.plant.flag);
      const flag = s.panels[s.plant.owner!]!.find((c) => c.id === s.plant.controlId)!;
      expect(flag).toMatchObject({ name: s.plant.flag, kind: 'switch', value: 0 });
      const names = CREW.flatMap((p) => s.panels[p]!.map((c) => c.name));
      expect(new Set(names).size).toBe(names.length);
    }
  });

  it('one code-freeze order flips it; ordinary orders never touch it; the change log has it', () => {
    let s = running(world());
    let now = T0 + R.countdownMs;
    const seen: Order[] = [];
    for (let i = 0; i < 400 && s.act === 1 && s.phase === 'running'; i++) {
      now += 1000;
      s = tick(s, now);
      seen.push(...s.orders.filter((o) => !seen.some((x) => x.id === o.id)));
      for (const o of [...s.orders]) s = solveOrder(s, o, now);
    }
    const plants = seen.filter((o) => o.plant);
    expect(plants).toHaveLength(1);
    expect(plants[0]).toMatchObject({ controlId: s.plant.controlId, target: 1 });
    expect(seen.filter((o) => !o.plant && (o.controlId === s.plant.controlId || o.second?.controlId === s.plant.controlId))).toHaveLength(0);
    expect(s.plant).toMatchObject({ planted: true, by: plants[0]!.owner });
    expect(s.changeLog).toContainEqual({ by: plants[0]!.owner, name: s.plant.flag, on: true });
    expect(s.changeLog.length).toBeGreaterThan(1); // other flags flipped too: the red herrings
  });

  it('if nobody flips it during the code freeze, it flips anyway and nobody remembers who', () => {
    let s = running(world());
    // Solve everything except the plant order.
    let now = T0 + R.countdownMs;
    for (let i = 0; i < 600 && s.act === 1 && s.phase === 'running'; i++) {
      now += 1000;
      s = tick(s, now);
      for (const o of [...s.orders].filter((x) => !x.plant)) s = solveOrder(s, o, now);
    }
    expect(s.act).toBe(2);
    expect(s.plant).toMatchObject({ planted: true, by: null });
    expect(s.changeLog.at(-1)).toEqual({ by: null, name: s.plant.flag, on: true });
  });

  it('the planted flag stays on its owner’s panel through acts 2 and 3, and is gone in act 4', () => {
    let s = world();
    const { flag, owner } = { flag: s.plant.flag, owner: s.plant.owner };
    let now = T0;
    for (let a = 1; a <= 3; a++) {
      s = running(s, now);
      ({ s, now } = playAct(s, now + R.countdownMs));
      now += 10_000;
      if (a < 3) {
        expect(s.panels[owner!]!.find((c) => c.name === flag)).toMatchObject({ value: 1 });
        expect(s.panels[owner!]).toHaveLength(R.controlsPerAct[a]!);
      }
    }
    expect(s.act).toBe(4);
    expect(CREW.flatMap((p) => s.panels[p]!.map((c) => c.name))).not.toContain(flag);
    expect(s.plant.controlId).toBeNull();
  });

  it('the incident starts in act 3, drains uptime, blocks the act, gives hints, and the right flip fixes it', () => {
    let { s, now } = upTo(3);
    let started = false;
    for (let i = 0; i < 200 && !started; i++) {
      now += 1000;
      s = tick(s, now);
      for (const o of [...s.orders]) s = solveOrder(s, o, now);
      started = s.incident.status === 'active';
    }
    expect(started).toBe(true);
    expect(s.speaker.mood).toBe('panic');
    const title = lib.codeFreeze.pack.plantable.find((x) => x.flag === s.plant.flag)!.title;
    expect(s.speaker.line).toContain(title);
    const names = new Map(CREW.map((p) => [p, p.toUpperCase()]));
    const view = launchView('g', s, names, ALL, now).incident!;
    expect(view).toMatchObject({ status: 'active', title, hint: null, cause: null });
    expect(view.changeLog).toContainEqual({ who: s.plant.by ? s.plant.by.toUpperCase() : 'Nobody remembers', flag: s.plant.flag, value: 'ON' });

    // Keep solving orders well past the target: the act stays open while the incident is.
    const u0 = s.uptime;
    for (let i = 0; i < 70; i++) {
      now += 1000;
      s = tick(s, now);
      for (const o of [...s.orders]) s = solveOrder(s, o, now);
    }
    expect(s.act).toBe(3);
    expect(s.progress).toBeGreaterThanOrEqual(s.target);
    expect(s.uptime).toBeLessThan(u0 - 15); // about 1 per 3 s
    expect(s.incident.hints).toBe(2);
    expect(launchView('g', s, names, ALL, now).incident!.hint).toContain(s.plant.flag);

    // A wrong flag is a stray; the right one fixes it and finishes the act.
    const wrong = CREW.flatMap((p) => s.panels[p]!.map((c) => ({ p, c }))).find(
      ({ c }) => c.kind === 'switch' && c.id !== s.plant.controlId && !s.orders.some((o) => o.controlId === c.id || o.second?.controlId === c.id),
    );
    if (wrong) {
      const strays = s.stats[wrong.p]!.strays;
      s = act(s, wrong.p, { type: 'set', controlId: wrong.c.id, value: 1 - wrong.c.value }, now);
      expect(s.stats[wrong.p]!.strays).toBe(strays + 1);
      expect(s.incident.status).toBe('active');
    }
    const fixer = s.plant.owner!;
    s = fixIncident(s, now);
    expect(s.incident).toMatchObject({ status: 'resolved', resolvedBy: fixer });
    expect(s.act).toBe(4);
    expect(s.phase).toBe('between');
  });

  it('the first hint names whose panel it is on', () => {
    let { s, now } = upTo(3);
    for (let i = 0; i < 200 && s.incident.status !== 'active'; i++) {
      now += 1000;
      s = tick(s, now);
      for (const o of [...s.orders]) s = solveOrder(s, o, now);
    }
    now += R.incidentHintMs[0] + 10;
    s = tick(s, now);
    expect(s.incident.hints).toBe(1);
    const view = launchView('g', s, new Map(CREW.map((p) => [p, p.toUpperCase()])), ALL, now);
    expect(view.incident!.hint).toContain(`${s.plant.owner!.toUpperCase()}'s panel`);
    expect(view.speaker.line).toContain(s.plant.owner!.toUpperCase());
  });

  it('flipped back early by accident: the incident never happens', () => {
    let s = world();
    let now = T0;
    s = running(s, now);
    ({ s, now } = playAct(s, now + R.countdownMs));
    s = running(s, (now += 10_000));
    now += R.countdownMs + 1000;
    s = tick(s, now);
    s = act(s, s.plant.owner!, { type: 'set', controlId: s.plant.controlId!, value: 0 }, now);
    ({ s, now } = playAct(s, now, false));
    ({ s, now } = playAct(running(s, (now += 10_000)), now + R.countdownMs, false));
    expect(s.incident.status).toBe('prevented');
    expect(s.act).toBe(4);
  });

  it('the flag moves to someone online if its owner drops off during the incident', () => {
    let { s, now } = upTo(3);
    for (let i = 0; i < 200 && s.incident.status !== 'active'; i++) {
      now += 1000;
      s = tick(s, now);
      for (const o of [...s.orders]) s = solveOrder(s, o, now);
    }
    const owner = s.plant.owner!;
    const rest = new Set(CREW.filter((p) => p !== owner));
    s = tick(s, now + 100, rest);
    expect(s.plant.owner).not.toBe(owner);
    expect(rest.has(s.plant.owner!)).toBe(true);
    expect(s.panels[s.plant.owner!]!.some((c) => c.id === s.plant.controlId)).toBe(true);
    expect(s.panels[owner]!.some((c) => c.id === s.plant.controlId)).toBe(false);
  });

  it('a pause stops the drain and the hint clock', () => {
    let { s, now } = upTo(3);
    for (let i = 0; i < 200 && s.incident.status !== 'active'; i++) {
      now += 1000;
      s = tick(s, now);
      for (const o of [...s.orders]) s = solveOrder(s, o, now);
    }
    s = act(s, 'ann', { type: 'pause' }, now);
    const u = s.uptime;
    s = act(s, 'ben', { type: 'resume' }, now + 120_000);
    s = tick(s, now + 120_100);
    expect(s.uptime).toBe(u);
    expect(s.incident.hints).toBe(0);
  });

  it('games saved before the incident existed load without one', () => {
    const old = world() as Partial<LaunchState>;
    delete old.plant;
    delete old.changeLog;
    delete old.incident;
    const s = running(old as LaunchState);
    expect(s.incident.status).toBe('prevented');
  });
});

describe('Launch Night: CEO speak', () => {
  it('from act 3 some orders name the control in jargon, never by name', () => {
    let { s, now } = upTo(3);
    const ceo: { o: Order; text: string; name: string; buzz: string; kind: string | undefined }[] = [];
    for (let i = 0; i < 300 && s.act === 3 && ceo.length < 3; i++) {
      now += 1000;
      s = tick(s, now);
      for (const o of s.orders.filter((x) => x.ceo && !ceo.some((c) => c.o.id === x.id))) {
        const c = findControl(s, o.controlId)!;
        ceo.push({ o, text: orderTextFor(s, o)!, name: c.name, buzz: c.buzz, kind: launchPrivateView(s, o.holder, now).order?.kind });
      }
      if (s.incident.status === 'active') s = fixIncident(s, now);
      for (const o of [...s.orders]) s = solveOrder(s, o, now);
    }
    expect(ceo.length).toBeGreaterThan(0);
    for (const c of ceo) {
      expect(c.text).not.toContain(c.name);
      expect(c.text).toContain(c.buzz.replace(/^the /, ''));
      expect(c.text).not.toMatch(/the the /i);
      expect(c.kind).toBe('ceo');
    }
  });

  it('never appears in the first two acts', () => {
    let s = world();
    let now = T0;
    for (let a = 1; a <= 2; a++) {
      s = running(s, now);
      const startNow = now + R.countdownMs;
      let t = startNow;
      for (let i = 0; i < 400 && s.act === a && s.phase === 'running'; i++) {
        t += 1000;
        s = tick(s, t);
        expect(s.orders.some((o) => o.ceo)).toBe(false);
        for (const o of [...s.orders]) s = solveOrder(s, o, t);
      }
      now = t + 10_000;
    }
  });
});

describe('Launch Night: views, privacy and presence', () => {
  it('the shared view never carries control names; the private view holds your role and panel', () => {
    let s = running(world());
    s = tick(s, T0 + R.countdownMs + 2000);
    const view = JSON.stringify(launchView('g', s, new Map(CREW.map((p) => [p, p.toUpperCase()])), ALL, T0));
    for (const p of CREW) for (const c of s.panels[p]!) expect(view).not.toContain(c.name);
    const me = launchPrivateView(s, 'ben', T0 + R.countdownMs + 2000);
    expect(me.role).toBe('Frontend');
    expect(me.panel.map((c) => c.id)).toEqual(s.panels.ben!.map((c) => c.id));
    expect(me.order?.text).toBeTruthy();
    const slider = me.panel.find((c) => c.kind === 'lever');
    if (slider) expect(slider.labels).toEqual(['LOW', 'MID', 'HIGH']);
  });

  it('withdraws orders an offline player holds or owns, and pauses below two online', () => {
    let s = running(world());
    s = tick(s, T0 + R.countdownMs + 2000);
    const three = new Set(['ann', 'ben', 'cy']);
    s = tick(s, T0 + R.countdownMs + 2500, three);
    for (const o of s.orders) {
      expect(o.holder).not.toBe('dee');
      expect(o.owner).not.toBe('dee');
    }
    s = tick(s, T0 + R.countdownMs + 3000, new Set(['ann']));
    expect(s.paused?.reason).toBe('crew');
    expect(() => applyLaunchAction(s, 'ann', { actionId: randomUUID(), type: 'resume' }, T0, new Set(['ann']))).toThrow(LaunchNightError);
  });

  it('refuses players who joined late and controls that are not yours', () => {
    let s = running(world());
    expect(() => applyLaunchAction(s, 'zed', { actionId: randomUUID(), type: 'ready' }, T0, ALL)).toThrow(LaunchNightError);
    const bens = s.panels.ben![0]!;
    expect(() => applyLaunchAction(s, 'ann', { actionId: randomUUID(), type: 'set', controlId: bens.id, value: 1 }, T0 + 4000, ALL)).toThrow(
      LaunchNightError,
    );
  });
});
