import { randomUUID } from 'node:crypto';
import { ENGINE_CONTROL_MAX, type EngineAction } from '@chaos-club/shared-contracts';
import { describe, expect, it } from 'vitest';
import { applyEngineAction, createEngineWorld, tickEngine, workshopOpen, type EngineState } from '../src/games/engine-room/engine.js';
import { loadEngineLibrary } from '../src/games/engine-room/library.js';

/**
 * Balance: simulated crews play whole voyages. A crew is how fast people hear an order and find
 * the control (a delay per control), how often an order gets lost in the noise, and how often
 * someone clicks the wrong thing. A sharp crew should usually reach port, a chaotic one should
 * usually sink, and an ordinary crew should be a coin toss that talking better would win.
 */

interface Crew {
  name: string;
  /** Delay before a control an order names gets set: base + random * spread (ms). */
  base: number;
  spread: number;
  /** Extra delay when the order has static. */
  staticExtra: number;
  /** Chance an order is never done (lost in the noise). */
  lost: number;
  /** Chance an order also causes a wrong click somewhere. */
  stray: number;
}

export const CREWS: Crew[] = [
  { name: 'sharp', base: 1500, spread: 4000, staticExtra: 1500, lost: 0.03, stray: 0.05 },
  { name: 'ordinary', base: 2500, spread: 6500, staticExtra: 2500, lost: 0.08, stray: 0.12 },
  { name: 'chaotic', base: 4000, spread: 9000, staticExtra: 3500, lost: 0.18, stray: 0.25 },
];

const lib = loadEngineLibrary();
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

export function simulate(crew: Crew, seed: number, size = 4): { result: 'victory' | 'defeat'; shift: number; hull: number } {
  const PLAYERS = NAMES.slice(0, size);
  const ONLINE = new Set(PLAYERS);
  const r = rng(seed * 7919 + 13);
  let s: EngineState = createEngineWorld(PLAYERS, seed, lib.shakedown, lib.voyages[seed % lib.voyages.length]!, 0).state;
  let now = 0;
  const seen = new Set<string>();
  let plans: Planned[] = [];
  const act = (user: string, body: Record<string, unknown>) => {
    try {
      s = applyEngineAction(s, user, { actionId: randomUUID(), ...body } as EngineAction, now, ONLINE).state;
    } catch {
      // the shift moved on, or the order is gone: like a click that came too late
    }
  };
  const delay = (extra = 0) => crew.base + r() * crew.spread + extra;

  for (let i = 0; i < 40_000 && s.phase !== 'victory' && s.phase !== 'defeat'; i++) {
    now += STEP;
    if (s.phase === 'between') {
      plans = [];
      for (const p of PLAYERS) {
        if (s.ready.includes(p)) continue;
        act(p, workshopOpen(s) ? { type: 'vote', repair: s.hull < 60 ? 'patch' : 'clocks' } : { type: 'ready' });
      }
      continue;
    }
    s = tickEngine(s, now, ONLINE)?.state ?? s;

    // New orders: plan who sets what, and when (or never, if it gets lost).
    for (const o of s.orders) {
      const key = `o${o.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (r() < crew.stray) {
        const panel = s.panels[o.owner]!;
        const c = panel[Math.floor(r() * panel.length)]!;
        const value = c.kind === 'button' ? 1 : (c.value + 1) % (ENGINE_CONTROL_MAX[c.kind] + 1);
        plans.push({ at: now + delay(), user: o.owner, controlId: c.id, value });
      }
      if (r() < crew.lost) continue;
      plans.push({ at: now + delay(o.garbled ? crew.staticExtra : 0), user: o.owner, controlId: o.controlId, value: o.target });
      if (o.second) plans.push({ at: now + delay(), user: o.second.owner, controlId: o.second.controlId, value: o.second.target });
    }
    // The emergency: everyone fixes their own panel, one control at a time.
    if (s.emergency && !seen.has(`e${s.shift}`)) {
      seen.add(`e${s.shift}`);
      const next = new Map<string, number>();
      for (const f of s.emergency.fixes) {
        const at = (next.get(f.owner) ?? now) + 800 + r() * 1500;
        next.set(f.owner, at);
        plans.push({ at, user: f.owner, controlId: f.controlId, value: f.target });
      }
    }
    const due = plans.filter((p) => p.at <= now);
    plans = plans.filter((p) => p.at > now);
    for (const p of due) if (s.phase === 'running') act(p.user, { type: 'set', controlId: p.controlId, value: p.value });
  }
  return { result: s.phase === 'victory' ? 'victory' : 'defeat', shift: s.shift, hull: s.hull };
}

describe('Engine Room Panic: balance', () => {
  const VOYAGES = 30;
  const rates = Object.fromEntries(
    CREWS.map((crew) => {
      const runs = Array.from({ length: VOYAGES }, (_, i) => simulate(crew, i + 1));
      return [crew.name, runs.filter((x) => x.result === 'victory').length / VOYAGES];
    }),
  );

  it('a sharp crew usually reaches port', () => {
    console.log('Engine Room win rates (4 players):', rates);
    expect(rates['sharp']).toBeGreaterThanOrEqual(0.8);
  });

  it('an ordinary crew wins some and loses some', () => {
    expect(rates['ordinary']).toBeGreaterThanOrEqual(0.3);
    expect(rates['ordinary']).toBeLessThanOrEqual(0.8);
  });

  it('a chaotic crew usually sinks', () => {
    expect(rates['chaotic']).toBeLessThanOrEqual(0.2);
  });

  it('an ordinary crew has a fair chance at every crew size (the hull grows with the crew)', () => {
    const ordinary = CREWS.find((c) => c.name === 'ordinary')!;
    const bySize = Object.fromEntries(
      [2, 6, 8].map((size) => [size, Array.from({ length: 20 }, (_, i) => simulate(ordinary, i + 1, size)).filter((x) => x.result === 'victory').length / 20]),
    );
    console.log('Ordinary crew win rate by crew size:', bySize);
    for (const rate of Object.values(bySize)) {
      expect(rate).toBeGreaterThanOrEqual(0.3);
      expect(rate).toBeLessThanOrEqual(0.95);
    }
    // 60 simulated voyages: allow for a busy machine (other balance simulations run alongside).
  }, 120_000);
});
