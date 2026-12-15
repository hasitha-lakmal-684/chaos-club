import { randomUUID } from 'node:crypto';
import { SPEC_COLORS, SPEC_ICONS, SPEC_KINDS, SPEC_RULES as R, SPEC_STEPS, type SpecAction, type SpecFix, type SpecWidget } from '@chaos-club/shared-contracts';
import { describe, expect, it } from 'vitest';
import { applyFixes, applySpecAction, assignee, createSpecWorld, installClient, mulberry32, scoreScreen, tickSpec, type SpecReq, type SpecState } from '../src/games/spec-telephone/engine.js';
import { loadSpecLibrary } from '../src/games/spec-telephone/library.js';

/**
 * Balance: simulated teams play whole projects. A team is how well a detail (a kind, a colour,
 * an icon, a label, a position) survives the chain from the client's request to the build, how
 * often a widget gets lost or one nobody asked for appears, and how good QA is at spotting the
 * worst mistakes. Sharp teams should usually get two or three stars, ordinary teams one or two,
 * and chaotic teams should usually be fired.
 */

interface Team {
  name: string;
  /** Chance a detail survives PM, Designer and Developer. */
  detail: number;
  /** Chance a requirement gets a widget at all. */
  widget: number;
  /** Chance of an extra widget nobody asked for. */
  creep: number;
  /** Chance each of QA's fixes is the right one (else it is wasted). */
  qa: number;
}

const TEAMS: Team[] = [
  { name: 'sharp', detail: 0.88, widget: 0.97, creep: 0.1, qa: 0.85 },
  { name: 'ordinary', detail: 0.72, widget: 0.9, creep: 0.25, qa: 0.6 },
  { name: 'chaotic', detail: 0.45, widget: 0.7, creep: 0.45, qa: 0.3 },
];

const lib = loadSpecLibrary();
const T0 = 1_000_000;

const pickOther = <T>(items: readonly T[], not: T | undefined, r: () => number): T => {
  const rest = items.filter((x) => x !== not);
  return rest[Math.floor(r() * rest.length)]!;
};

/** What the Developer builds from the sketch: each detail survives the chain or turns into something else. */
function noisyBuild(reqs: SpecReq[], met: Set<number>, team: Team, r: () => number): SpecWidget[] {
  const top: SpecWidget[] = [];
  const middle: SpecWidget[] = [];
  const bottom: SpecWidget[] = [];
  for (const q of reqs) {
    // What was right last sprint is on the screen already: it nearly always stays right.
    const keep = met.has(q.id) ? 0.98 : team.detail;
    if (!met.has(q.id) && r() > team.widget) continue;
    const ok = () => r() < keep;
    const w: SpecWidget = {
      kind: ok() ? q.kind : pickOther(SPEC_KINDS, q.kind, r),
      color: q.color && ok() ? q.color : pickOther(SPEC_COLORS, q.color, r),
      icon: q.icon ? (ok() ? q.icon : pickOther(SPEC_ICONS, q.icon, r)) : r() < 0.3 ? SPEC_ICONS[Math.floor(r() * 16)]! : null,
      label: q.label ? (ok() ? q.label : 'Something else') : '',
    };
    if (q.where && ok()) (q.where === 'top' ? top : bottom).push(w);
    else middle.splice(Math.floor(r() * (middle.length + 1)), 0, w);
  }
  const out = [...top, ...middle, ...bottom];
  if (r() < team.creep && out.length < R.maxWidgets) out.splice(Math.floor(r() * (out.length + 1)), 0, { kind: 'slider', color: 'red', icon: 'pizza', label: 'Bonus' });
  return out.slice(0, R.maxWidgets);
}

/** QA: the fixes that help most, one at a time; each one is right with the team's QA skill. */
function qaFixes(reqs: SpecReq[], built: SpecWidget[], limit: number, team: Team, r: () => number): SpecFix[] {
  const fixes: SpecFix[] = [];
  let current = built;
  for (let n = 0; n < limit; n++) {
    const candidates: SpecFix[] = [];
    current.forEach((w, i) => {
      candidates.push({ type: 'remove', widget: i }, { type: 'move', widget: i, value: 'top' }, { type: 'move', widget: i, value: 'bottom' });
      for (const q of reqs) {
        if (q.kind !== w.kind) candidates.push({ type: 'kind', widget: i, value: q.kind });
        if (q.color && q.color !== w.color) candidates.push({ type: 'color', widget: i, value: q.color });
        if (q.icon && q.icon !== w.icon) candidates.push({ type: 'icon', widget: i, value: q.icon });
        if (q.label && q.label !== w.label) candidates.push({ type: 'label', widget: i, value: q.label });
      }
    });
    const base = scoreScreen(reqs, current).score;
    let best: { fix: SpecFix; score: number } | null = null;
    for (const f of candidates) {
      const sc = scoreScreen(reqs, applyFixes(current, [f])).score;
      if (sc > (best?.score ?? base) + 1e-9) best = { fix: f, score: sc };
    }
    if (!best || r() > team.qa) break;
    fixes.push(best.fix);
    current = applyFixes(current, [best.fix]);
  }
  return fixes;
}

export function simulate(team: Team, seed: number, size = 4): { stars: number; mood: number; moods: number[] } {
  const players = ['ann', 'ben', 'cy', 'dee', 'eve', 'fay', 'gus', 'hal'].slice(0, size);
  const r = mulberry32(seed * 7919 + 13);
  let s: SpecState = installClient(createSpecWorld(players, seed, players[0]!).state, lib[seed % lib.length]!.client, 'library', null, T0).state;
  const act = (user: string, body: Record<string, unknown>) => {
    s = applySpecAction(s, user, { actionId: randomUUID(), sprint: s.sprint, ...body } as SpecAction, T0).state;
  };
  while (s.phase !== 'done') {
    if (s.phase === 'kickoff') for (const p of players) if (s.phase === 'kickoff') act(p, { type: 'ready' });
    for (const step of SPEC_STEPS) {
      const met = s.records[s.sprint - 2] ?? [];
      for (let i = 0; i < s.screens.length && s.phase === step; i++) {
        const user = assignee(s, i, step);
        const reqs = s.screens[i]!.reqs;
        if (step === 'spec') act(user, { type: 'spec', screen: i, text: 'spec' });
        else if (step === 'design') act(user, { type: 'sketch', screen: i, strokes: [] });
        else if (step === 'build') {
          const ok = new Set(met[i]?.checks.flatMap((c, k) => (c.met ? [reqs[k]!.id] : [])) ?? []);
          act(user, { type: 'build', screen: i, widgets: noisyBuild(reqs, ok, team, r) });
        } else {
          const limit = s.boost === 'qa' ? R.qaBoostFixes : R.qaFixes;
          act(user, { type: 'fix', screen: i, fixes: qaFixes(reqs, s.work[i]!.built!, limit, team, r) });
        }
      }
    }
    while (s.phase === 'demo') s = tickSpec(s, s.deadline! + 1)!.state;
    if (s.phase === 'retro') for (const p of players) if (s.phase === 'retro') act(p, { type: 'vote', option: s.retro!.options.includes('qa') ? 'qa' : s.retro!.options[0]! });
  }
  return { stars: s.outcome!.stars, mood: s.outcome!.mood, moods: s.moods };
}

describe('Spec Telephone: balance', () => {
  const GAMES = 30;
  const results = Object.fromEntries(TEAMS.map((t) => [t.name, Array.from({ length: GAMES }, (_, i) => simulate(t, i + 1))]));
  const share = (team: string, f: (x: { stars: number }) => boolean) => results[team]!.filter(f).length / GAMES;
  const mean = (team: string) => results[team]!.reduce((n, x) => n + x.mood, 0) / GAMES;

  it('a sharp team usually gets two or three stars', () => {
    console.log(
      'Spec Telephone (4 players): mean mood and stars',
      Object.fromEntries(TEAMS.map((t) => [t.name, { mood: Math.round(mean(t.name) * 100), stars: [0, 1, 2, 3].map((k) => share(t.name, (x) => x.stars === k)) }])),
    );
    expect(share('sharp', (x) => x.stars >= 2)).toBeGreaterThanOrEqual(0.8);
  });

  it('an ordinary team usually keeps the client, but three stars are rare', () => {
    expect(share('ordinary', (x) => x.stars >= 1)).toBeGreaterThanOrEqual(0.7);
    expect(share('ordinary', (x) => x.stars === 3)).toBeLessThanOrEqual(0.4);
  });

  it('a chaotic team usually gets fired', () => {
    expect(share('chaotic', (x) => x.stars >= 1)).toBeLessThanOrEqual(0.3);
  });

  it('an ordinary team has a fair chance at every crew size', () => {
    const ordinary = TEAMS.find((t) => t.name === 'ordinary')!;
    for (const size of [3, 6, 8]) {
      const runs = Array.from({ length: 12 }, (_, i) => simulate(ordinary, i + 1, size));
      const kept = runs.filter((x) => x.stars >= 1).length / runs.length;
      expect(kept, `crew of ${size}`).toBeGreaterThanOrEqual(0.6);
      expect(runs.filter((x) => x.stars === 3).length / runs.length, `crew of ${size}`).toBeLessThanOrEqual(0.5);
    }
  }, 120_000);

  it('the client warms up when a team keeps what it got right', () => {
    const ordinary = results['ordinary']!;
    const first = ordinary.reduce((n, x) => n + x.moods[0]!, 0) / GAMES;
    const last = ordinary.reduce((n, x) => n + x.moods[2]!, 0) / GAMES;
    console.log('Ordinary team, mood by sprint:', [0, 1, 2].map((k) => Math.round((ordinary.reduce((n, x) => n + x.moods[k]!, 0) / GAMES) * 100)));
    expect(last).toBeGreaterThan(first - 0.1);
  });
});
