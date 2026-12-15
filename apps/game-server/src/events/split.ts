/**
 * Splitting an event into crews. Pure: no I/O, randomness passed in.
 *
 * The number of crews is the one closest to `people / crewSize` that keeps every crew between the
 * game's minimum and maximum. People are shuffled and dealt round-robin, so crew sizes differ by
 * at most one.
 */

/** How many crews, or null if there are too few people for even one crew. */
export function crewCount(people: number, crewSize: number, min: number, max: number): number | null {
  if (people < min) return null;
  const fewest = Math.ceil(people / max);
  const most = Math.floor(people / min);
  if (fewest > most) return null;
  const ideal = people / Math.max(1, crewSize);
  let best = fewest;
  for (let k = fewest; k <= most; k++) if (Math.abs(k - ideal) < Math.abs(best - ideal)) best = k;
  return best;
}

/** Deals people into `crews` crews after a shuffle. */
export function splitIntoCrews<T>(people: readonly T[], crews: number, rand: () => number): T[][] {
  const order = [...people];
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  const out: T[][] = Array.from({ length: crews }, () => []);
  order.forEach((p, i) => out[i % crews]!.push(p));
  return out;
}
