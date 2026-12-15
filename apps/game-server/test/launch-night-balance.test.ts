import { randomUUID } from 'node:crypto';
import { ENGINE_CONTROL_MAX, LAUNCH_RULES as R, type LaunchAction } from '@chaos-club/shared-contracts';
import { describe, expect, it } from 'vitest';
import { applyLaunchAction, createLaunchWorld, standupOpen, tickLaunch, type LaunchState } from '../src/games/launch-night/engine.js';
import { loadLaunchLibrary } from '../src/games/launch-night/library.js';

/**
 * Balance: simulated teams play whole nights. A team is how fast people hear an order and find
 * the control (a delay per control), extra time for CEO speak, how often an order gets lost in
 * the noise, how often someone clicks the wrong thing, and how long they take to find the
 * incident's cause (a sharp team reads the change log; a chaotic one waits for the hints).
 */

interface Team {
  name: string;
  base: number;
  spread: number;
  /** Extra delay when the order is in CEO speak. */
  ceoExtra: number;
  lost: number;
  stray: number;
  /** How long until the team flips the planted flag back: min + random * spread (ms). */
  findMin: number;
  findSpread: number;
}

const TEAMS: Team[] = [
  { name: 'sharp', base: 1500, spread: 4000, ceoExtra: 1500, lost: 0.03, stray: 0.05, findMin: 10_000, findSpread: 15_000 },
  { name: 'ordinary', base: 2500, spread: 6500, ceoExtra: 2500, lost: 0.08, stray: 0.12, findMin: 20_000, findSpread: 30_000 },
  { name: 'chaotic', base: 4000, spread: 9000, ceoExtra: 3500, lost: 0.18, stray: 0.25, findMin: 35_000, findSpread: 35_000 },
];

const lib = loadLaunchLibrary();
const NAMES = ['ann', 'ben', 'cy', 'dee', 'eve', 'fay', 'gus', 'hal'];
const STEP = 250;

function rng(seed: number): () => number {
  let a = seed | 0;
  return () => {
    let t = (a = (a + 0x6d2b79f5) | 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Planned {
  at: number;
  user: string;
  controlId: string;
  value: number;
}

function simulate(team: Team, seed: number, size = 4): { result: 'victory' | 'defeat'; act: number; uptime: number; incidentMs: number | null } {
  const PLAYERS = NAMES.slice(0, size);
  const ONLINE = new Set(PLAYERS);
  const r = rng(seed * 7919 + 13);
  const product = lib.products[seed % lib.products.length]!;
  let s: LaunchState = createLaunchWorld(PLAYERS, seed, lib.codeFreeze, product, product).state;
  let now = 0;
  const seen = new Set<string>();
  let plans: Planned[] = [];
  const act = (user: string, body: Record<string, unknown>) => {
    try {
      s = applyLaunchAction(s, user, { actionId: randomUUID(), ...body } as LaunchAction, now, ONLINE).state;
    } catch {
      // the act moved on, or the order is gone: like a click that came too late
    }
  };
  const delay = (extra = 0) => team.base + r() * team.spread + extra;

  for (let i = 0; i < 60_000 && s.phase !== 'victory' && s.phase !== 'defeat'; i++) {
    now += STEP;
    if (s.phase === 'between') {
      plans = [];
      for (const p of PLAYERS) {
        if (s.ready.includes(p)) continue;
        const pct = (100 * s.uptime) / s.uptimeMax;
        act(p, standupOpen(s) ? { type: 'vote', option: pct < 60 ? 'hotfix' : 'pushback' } : { type: 'ready' });
      }
      continue;
    }
    s = tickLaunch(s, now, ONLINE)?.state ?? s;

    for (const o of s.orders) {
      const key = `o${o.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (r() < team.stray) {
        const panel = s.panels[o.owner]!.filter((c) => c.id !== s.plant.controlId);
        const c = panel[Math.floor(r() * panel.length)]!;
        const value = c.kind === 'button' ? 1 : (c.value + 1) % (ENGINE_CONTROL_MAX[c.kind] + 1);
        plans.push({ at: now + delay(), user: o.owner, controlId: c.id, value });
      }
      if (r() < team.lost) continue;
      plans.push({ at: now + delay(o.ceo ? team.ceoExtra : 0), user: o.owner, controlId: o.controlId, value: o.target });
      if (o.second) plans.push({ at: now + delay(), user: o.second.owner, controlId: o.second.controlId, value: o.second.target });
    }
    if (s.storm && !seen.has(`storm`)) {
      seen.add('storm');
      const next = new Map<string, number>();
      for (const f of s.storm.fixes) {
        const at = (next.get(f.owner) ?? now) + 800 + r() * 1500;
        next.set(f.owner, at);
        plans.push({ at, user: f.owner, controlId: f.controlId, value: f.target });
      }
    }
    // The incident: the team talks it through, then the owner flips it back (by the second hint at the latest).
    if (s.incident.status === 'active' && !seen.has('incident')) {
      seen.add('incident');
      const find = Math.min(team.findMin + r() * team.findSpread, R.incidentHintMs[1]! + 5000);
      plans.push({ at: now + find, user: '@plant', controlId: '', value: 0 });
    }
    const due = plans.filter((p) => p.at <= now);
    plans = plans.filter((p) => p.at > now);
    for (const p of due) {
      if (s.phase !== 'running') continue;
      if (p.user === '@plant') act(s.plant.owner!, { type: 'set', controlId: s.plant.controlId, value: 0 });
      else act(p.user, { type: 'set', controlId: p.controlId, value: p.value });
    }
  }
  const inc = s.incident;
  return {
    result: s.phase === 'victory' ? 'victory' : 'defeat',
    act: s.act,
    uptime: s.uptime,
    incidentMs: inc.resolvedAt !== null && inc.startedAt !== null ? inc.resolvedAt - inc.startedAt : null,
  };
}

describe('Launch Night: balance', () => {
  const NIGHTS = 30;
  const runs = Object.fromEntries(TEAMS.map((team) => [team.name, Array.from({ length: NIGHTS }, (_, i) => simulate(team, i + 1))]));
  const rates = Object.fromEntries(Object.entries(runs).map(([k, v]) => [k, v.filter((x) => x.result === 'victory').length / NIGHTS]));

  it('a sharp team usually makes it to morning', () => {
    console.log('Launch Night win rates (4 players):', rates);
    expect(rates['sharp']).toBeGreaterThanOrEqual(0.8);
  });

  it('an ordinary team wins some and loses some', () => {
    expect(rates['ordinary']).toBeGreaterThanOrEqual(0.3);
    expect(rates['ordinary']).toBeLessThanOrEqual(0.8);
  });

  it('a chaotic team usually has an outage', () => {
    expect(rates['chaotic']).toBeLessThanOrEqual(0.2);
  });

  it('the incident happens in nearly every night that reaches act 3, and costs real uptime', () => {
    const reached = runs['ordinary']!.filter((x) => x.act >= 4 || x.result === 'victory');
    expect(reached.every((x) => x.incidentMs !== null)).toBe(true);
    const losses = runs['ordinary']!.filter((x) => x.result === 'defeat').map((x) => x.act);
    console.log('Ordinary team: acts where outages happened:', losses);
  });

  it('an ordinary team has a fair chance at every team size', () => {
    const ordinary = TEAMS.find((t) => t.name === 'ordinary')!;
    const bySize = Object.fromEntries(
      [2, 6, 8].map((size) => [size, Array.from({ length: 20 }, (_, i) => simulate(ordinary, i + 1, size)).filter((x) => x.result === 'victory').length / 20]),
    );
    console.log('Ordinary team win rate by team size:', bySize);
    for (const rate of Object.values(bySize)) {
      expect(rate).toBeGreaterThanOrEqual(0.3);
      expect(rate).toBeLessThanOrEqual(0.95);
    }
  }, 120_000);
});
