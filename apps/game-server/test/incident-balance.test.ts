import { randomUUID } from 'node:crypto';
import { INCIDENT_RULES as R, type IncidentAction } from '@chaos-club/shared-contracts';
import { describe, expect, it } from 'vitest';
import { applyIncidentAction, createIncidentWorld, installWeek, mulberry32, tickIncident, totalAffected, type IncidentState } from '../src/games/incident/engine.js';
import { loadIncidentLibrary } from '../src/games/incident/library.js';

/**
 * Is the week's SLA budget fair? Simulated crews play three nights through the real engine:
 * how long they take to fix each night, how many wrong fixes, whether they name the change.
 * Sharp crews should nearly always hold the SLA, ordinary ones about half the time, chaotic ones
 * never (they still win if they find the culprit; the SLA is the third star).
 */

const lib = loadIncidentLibrary();
const WEEK = lib[0]!.week;
const players = ['u1', 'u2', 'u3', 'u4'];

interface Crew {
  /** Minutes to the right fix: [min, max]. Past 10 the CTO takes over. */
  minutes: [number, number];
  /** Chance of 0, 1, 2 or 3 wrong fixes. */
  wrong: [number, number, number, number];
  rightChange: number;
}

const CREWS: Record<string, Crew> = {
  sharp: { minutes: [2.5, 4.5], wrong: [0.8, 0.2, 0, 0], rightChange: 0.85 },
  ordinary: { minutes: [4, 7], wrong: [0.5, 0.4, 0.1, 0], rightChange: 0.5 },
  chaotic: { minutes: [6.5, 11], wrong: [0, 0.4, 0.4, 0.2], rightChange: 0.2 },
};

const act = (s: IncidentState, user: string, body: Record<string, unknown>, now: number) =>
  applyIncidentAction(s, user, { actionId: randomUUID(), ...body } as IncidentAction, now).state;

function propose(s: IncidentState, now: number, system: number, action: string, change: string | null): IncidentState {
  s = act(s, 'u1', { type: 'propose', night: s.night, system, action, change }, now);
  const p = s.nights[s.night - 1]!.proposals.at(-1);
  return p ? act(s, 'u2', { type: 'agree', night: s.night, proposal: p.id }, now) : s;
}

function playWeek(crew: Crew, rand: () => number): number {
  let s = installWeek(createIncidentWorld(players, Math.floor(rand() * 1e9), 'u1').state, WEEK, 'library', 'x', 0).state;
  let now = 0;
  for (let night = 1; night <= R.nights; night++) {
    for (const p of players) s = act(s, p, { type: 'ready', night }, now);
    const start = now;
    const cause = WEEK.nights[night - 1]!.cause;
    const minutes = crew.minutes[0] + rand() * (crew.minutes[1] - crew.minutes[0]);
    const x = rand();
    const wrongs = x < crew.wrong[0] ? 0 : x < crew.wrong[0] + crew.wrong[1] ? 1 : x < crew.wrong[0] + crew.wrong[1] + crew.wrong[2] ? 2 : 3;
    for (let i = 0; i < wrongs && s.phase === 'night'; i++) s = propose(s, start + 30_000 * (i + 1), (cause.system + 1) % 6, cause.action, null);
    if (s.phase === 'night' && minutes < 10) s = propose(s, start + minutes * 60_000, cause.system, cause.action, rand() < crew.rightChange ? cause.change : null);
    // Still on after ten minutes: the CTO takes over.
    if (s.phase === 'night') s = tickIncident(s, start + R.nightMs)!.state;
    now = start + R.nightMs + 1;
    for (const p of players) if (s.phase === 'debrief') s = act(s, p, { type: 'ready', night }, now);
  }
  return totalAffected(s);
}

function holdRate(name: keyof typeof CREWS, weeks = 250): { hold: number; p50: number } {
  const rand = mulberry32(7 + name.length);
  const totals = Array.from({ length: weeks }, () => playWeek(CREWS[name]!, rand)).sort((a, b) => a - b);
  return { hold: totals.filter((t) => t <= R.slaBudget).length / weeks, p50: totals[Math.floor(weeks / 2)]! };
}

describe('the SLA budget', () => {
  it('sharp crews hold it, ordinary ones about half the time, chaotic ones never', () => {
    const sharp = holdRate('sharp');
    const ordinary = holdRate('ordinary');
    const chaotic = holdRate('chaotic');
    expect(sharp.hold).toBeGreaterThanOrEqual(0.95);
    expect(ordinary.hold).toBeGreaterThan(0.3);
    expect(ordinary.hold).toBeLessThan(0.7);
    expect(chaotic.hold).toBeLessThanOrEqual(0.05);
    expect(sharp.p50).toBeLessThan(ordinary.p50);
  }, 90_000);
});
