import { OMEGA_ROLES, OmegaChallenge, OmegaScenario } from '@chaos-club/shared-contracts';

/**
 * The fairness contract. A scenario (from an AI or the library) is only played if it passes
 * both the strict schema and these consistency rules:
 *
 * - The core, the two decoys and the three weaknesses have unique names.
 * - Each decoy is ruled out by at least one weakness whose reveal names it, so once all three
 *   weaknesses are found the final choice is always logically solvable.
 * - Every challenge is achievable: 2–3 unique criteria, a written solution, three distinct
 *   options with at least one success and at least one non-success, and distinct intel per role.
 * - Public text never gives away the core's name before the final confrontation.
 */

export type Validation<T> = { ok: true; value: T } | { ok: false; problems: string[] };

const norm = (s: string) => s.trim().toLowerCase();
const mentions = (haystack: string, name: string) => norm(haystack).includes(norm(name));

export function parseScenario(raw: unknown): Validation<OmegaScenario> {
  const parsed = OmegaScenario.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, problems: parsed.error.issues.slice(0, 5).map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`) };
  }
  const problems = scenarioProblems(parsed.data);
  return problems.length ? { ok: false, problems } : { ok: true, value: parsed.data };
}

/** Validates a challenge proposed during play (an adapted "next challenge") against the fixed scenario. */
export function parseChallenge(raw: unknown, scenario: OmegaScenario): Validation<OmegaChallenge> {
  const parsed = OmegaChallenge.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, problems: parsed.error.issues.slice(0, 5).map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`) };
  }
  const problems = challengeProblems(parsed.data, scenario.core.name, 'challenge');
  return problems.length ? { ok: false, problems } : { ok: true, value: parsed.data };
}

export function scenarioProblems(s: OmegaScenario): string[] {
  const problems: string[] = [];

  const names = [s.core.name, ...s.decoys.map((d) => d.name), ...s.weaknesses.map((w) => w.name)];
  const seen = new Set<string>();
  for (const n of names) {
    if (seen.has(norm(n))) problems.push(`name "${n}" is used twice (core, decoys and weaknesses need unique names)`);
    seen.add(norm(n));
  }

  s.decoys.forEach((decoy, i) => {
    const eliminators = s.weaknesses.filter((w) => w.eliminates === i);
    if (eliminators.length === 0) problems.push(`decoy "${decoy.name}" is never ruled out by a weakness`);
    for (const w of eliminators) {
      if (!mentions(w.reveal, decoy.name)) problems.push(`weakness "${w.name}" rules out "${decoy.name}" but its reveal never names it`);
    }
  });

  const core = s.core.name;
  const publicText: [string, string][] = [
    ['mission.briefing', s.mission.briefing],
    ['mission.name', s.mission.name],
    ['openingMessage', s.openingMessage],
    ['finale.confrontation', s.finale.confrontation],
  ];
  for (const [where, value] of publicText) {
    if (mentions(value, core)) problems.push(`${where} gives away the core ("${core}")`);
  }

  s.challenges.forEach((list, w) =>
    list.forEach((c, i) => problems.push(...challengeProblems(c, core, `challenges.${w}.${i}`))),
  );
  return problems;
}

export function challengeProblems(c: OmegaChallenge, coreName: string, where: string): string[] {
  const problems: string[] = [];
  const tiers = c.options.map((o) => o.tier);
  if (!tiers.includes('success')) problems.push(`${where}: no option succeeds (every challenge must be achievable)`);
  if (tiers.every((t) => t === 'success')) problems.push(`${where}: every option succeeds (nothing to decide)`);
  if (new Set(c.options.map((o) => norm(o.text))).size !== c.options.length) problems.push(`${where}: options repeat`);
  if (new Set(c.criteria.map(norm)).size !== c.criteria.length) problems.push(`${where}: criteria repeat`);
  if (new Set(OMEGA_ROLES.map((r) => norm(c.intel[r]))).size !== OMEGA_ROLES.length) problems.push(`${where}: two roles get the same intel`);

  const texts: [string, string][] = [
    ['title', c.title],
    ['situation', c.situation],
    ['objective', c.objective],
    ['solution', c.solution],
    ...OMEGA_ROLES.map((r): [string, string] => [`intel.${r}`, c.intel[r]]),
    ...c.options.map((o, i): [string, string] => [`options.${i}`, o.text]),
    ...c.criteria.map((t, i): [string, string] => [`criteria.${i}`, t]),
  ];
  for (const [field, value] of texts) {
    if (mentions(value, coreName)) problems.push(`${where}.${field} gives away the core ("${coreName}")`);
  }
  return problems;
}
