import { randomUUID } from 'node:crypto';
import { capacityFor, SHIPIT_RULES as R, type ShipItAction, type ShipItEffect } from '@chaos-club/shared-contracts';
import { describe, expect, it } from 'vitest';
import { applyShipItAction, card, checkinBar, costOf, createShipItWorld, eventOf, GAIN, installStartup, mulberry32, tickShipIt, type ShipItState } from '../src/games/ship-it/engine.js';
import { loadShipItLibrary } from '../src/games/ship-it/library.js';

/**
 * Balance: simulated crews play whole games through the real engine.
 *  - sharp: plans with what every role privately knows (true values, investor asks, the notes);
 *  - blind: the same careful priorities, but only what the cards say;
 *  - naive: chases users with what the cards say and takes every shortcut that helps.
 * Private information should clearly pay, and carelessness should mostly lose.
 */

const lib = loadShipItLibrary();
const players = ['u1', 'u2', 'u3', 'u4'];

type Style = 'sharp' | 'blind' | 'naive';
type Body = DistributiveOmit<ShipItAction, 'actionId'>;
type DistributiveOmit<T, K extends keyof T> = T extends unknown ? Omit<T, K> : never;
const act = (s: ShipItState, user: string, body: Body, now: number) => applyShipItAction(s, user, { actionId: randomUUID(), ...body } as ShipItAction, now).state;

/** How much a set of effects is worth to this crew right now. */
function worth(s: ShipItState, effects: ShipItEffect[], style: Style): number {
  const left = R.sprints - s.sprint + 1;
  let v = 0;
  for (const e of effects) {
    if (e.meter === 'users') v += (e.amount / 1000) * Math.pow(1 + R.growth, left - 1);
    if (style === 'naive') continue;
    if (e.meter === 'bugs') v += (-e.amount * R.churnPerBug * left) / 1000;
    if (e.meter === 'debt') v += (-e.amount * 0.04 * left * left) / R.debtPerBug;
    if (e.meter === 'morale') v += e.amount * (s.meters.morale <= 4 ? 0.6 : 0.15);
    if (e.meter === 'runway') v += e.amount * (s.meters.runway <= R.burn * left + 2 ? 0.6 : 0.05);
  }
  return v;
}

function plan(s: ShipItState, style: Style): { card: string; mode: 'proper' | 'shortcut' }[] {
  const cap = capacityFor(s.meters.morale);
  const known = (id: string) => (style === 'sharp' ? card(s, id).truth : card(s, id).shown);
  const scored = s.board.map((id) => {
    const c = card(s, id);
    let v = worth(s, known(id), style);
    if (style !== 'naive' && c.kind === 'refactor' && s.notes.some((n) => n.status === 'waiting')) v += style === 'sharp' && s.notes.some((n) => n.status === 'waiting' && n.goesOff <= s.sprint + 1) ? 1.5 : 0.6;
    // The CEO knows the investor's ask.
    if (style === 'sharp') {
      const ci = R.checkins.findIndex((x) => x.after >= s.sprint);
      const inv = ci !== -1 ? s.startup!.investors[ci]! : null;
      if (inv?.ask === 'features' && c.kind === 'feature' && s.featuresShipped < checkinBar('features', ci)) v += 1.5;
      if (inv?.ask === 'bugs' && c.kind === 'fix' && s.meters.bugs > checkinBar('bugs', ci) - 1) v += 1.5;
      if (inv?.ask === 'debt' && c.kind === 'refactor' && s.meters.debt > checkinBar('debt', ci) - 1) v += 1.5;
    }
    return { id, v, c };
  });
  scored.sort((a, b) => b.v / b.c.cost - a.v / a.c.cost);
  const out: { card: string; mode: 'proper' | 'shortcut' }[] = [];
  let used = 0;
  for (const x of scored) {
    if (x.v <= 0) continue;
    const proper = costOf(x.c, 'proper');
    const quick = x.c.shortcut ? costOf(x.c, 'shortcut') : Infinity;
    const shortcutOk = style === 'naive' || (style === 'sharp' ? s.sprint >= R.sprints - 1 && s.meters.debt <= 3 : s.sprint >= R.sprints);
    if (used + proper <= cap) {
      out.push({ card: x.id, mode: 'proper' });
      used += proper;
    } else if (shortcutOk && used + quick <= cap) {
      out.push({ card: x.id, mode: 'shortcut' });
      used += quick;
    }
  }
  // The naive crew shortcuts everything it can to fit more in.
  if (style === 'naive') {
    for (const p of out) if (card(s, p.card).shortcut) p.mode = 'shortcut';
    used = out.reduce((n, p) => n + costOf(card(s, p.card), p.mode), 0);
    for (const x of scored) {
      if (out.some((p) => p.card === x.id) || x.v <= 0) continue;
      const mode = x.c.shortcut ? 'shortcut' : 'proper';
      if (used + costOf(x.c, mode) <= cap) {
        out.push({ card: x.id, mode });
        used += costOf(x.c, mode);
      }
    }
  }
  return out;
}

function vote(s: ShipItState, style: Style): 'yes' | 'no' {
  if (style === 'naive') return 'yes';
  const e = eventOf(s)!;
  const gain = worth(s, [{ meter: e.meter, amount: GAIN[e.meter] }], style);
  const cost = worth(s, [{ meter: e.cost!, amount: -GAIN[e.cost!] * (e.cost === 'users' ? 0.66 : 1) }], style);
  return gain + cost > 0 ? 'yes' : 'no';
}

export function playGame(seed: number, style: Style, startup = lib[0]!.startup) {
  let s = installStartup(createShipItWorld(players, seed, 'u1').state, startup, 'library', 'x', 0).state;
  let now = 0;
  while (s.phase !== 'done') {
    if (s.phase === 'news') {
      if (eventOf(s)?.kind === 'dilemma') for (const p of players) s = act(s, p, { type: 'vote', sprint: s.sprint, choice: vote(s, style) }, now);
      for (const p of players) s = act(s, p, { type: 'ready', sprint: s.sprint }, now);
    } else if (s.phase === 'plan') {
      for (const p of plan(s, style)) s = act(s, 'u1', { type: 'plan', sprint: s.sprint, card: p.card, mode: p.mode }, now);
      now += 60_000;
      for (const p of players.slice(0, 2)) s = act(s, p, { type: 'ship', sprint: s.sprint, on: true }, now);
    } else if (s.phase === 'result') {
      for (const p of players) s = act(s, p, { type: 'ready', sprint: s.sprint }, now);
    } else {
      now += 600_000;
      s = tickShipIt(s, now)?.state ?? s;
    }
  }
  return s;
}

function rates(style: Style, startup = lib[0]!.startup, games = 150) {
  const rand = mulberry32(99 + style.length);
  const out = { won: 0, stars: 0, broke: 0, walked: 0, missed: 0, users: [] as number[], notesOff: 0, shortcuts: 0 };
  for (let g = 0; g < games; g++) {
    const s = playGame(Math.floor(rand() * 1e9), style, startup);
    if (s.outcome!.result === 'victory') out.won++;
    out.stars += s.outcome!.stars;
    if (s.outcome!.reason === 'out-of-money') out.broke++;
    else if (s.outcome!.reason === 'walked-out') out.walked++;
    else if (s.outcome!.result === 'defeat') out.missed++;
    out.users.push(s.meters.users);
    out.notesOff += s.notes.filter((n) => n.status === 'off').length;
    out.shortcuts += s.notes.length;
  }
  const sorted = [...out.users].sort((a, b) => a - b);
  const at = (t: number) => Math.round((out.users.filter((u) => u >= t).length / games) * 100);
  return { ...out, targets: [8000, 9000, 10000, 11000, 12000].map((t) => `${t / 1000}k:${at(t)}%`).join(' '), win: out.won / games, avgStars: out.stars / games, median: sorted[Math.floor(games / 2)]!, notesOffPerGame: out.notesOff / games, shortcutsPerGame: out.shortcuts / games };
}

describe('Ship It balance', () => {
  it.each(lib.map((l) => [l.id, l.startup] as const))('private information pays (%s): sharp crews usually win, blind ones less often, careless ones mostly lose', { timeout: 120_000 }, (_id, startup) => {
    const sharp = rates('sharp', startup);
    const blind = rates('blind', startup);
    const naive = rates('naive', startup);
    const show = (r: ReturnType<typeof rates>) =>
      `win ${Math.round(r.win * 100)}% stars ${r.avgStars.toFixed(2)} median users ${r.median} broke ${r.broke} walked ${r.walked} missed ${r.missed} shortcuts ${r.shortcutsPerGame.toFixed(1)} notes off ${r.notesOffPerGame.toFixed(1)} | reach ${r.targets}`;
    console.log(`${_id}
sharp: ${show(sharp)}\nblind: ${show(blind)}\nnaive: ${show(naive)}`);
    expect(sharp.win).toBeGreaterThanOrEqual(0.7);
    expect(blind.win).toBeGreaterThanOrEqual(0.3);
    expect(blind.win).toBeLessThanOrEqual(sharp.win - 0.15);
    expect(naive.win).toBeLessThanOrEqual(0.25);
  });
});
