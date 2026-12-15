import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { commissionProblems, CreatureCommission } from '@chaos-club/shared-contracts';

/**
 * Built-in commissions (games/creature-lab/commissions/<id>.json): used when no AI writes one.
 * Each file passes the same schema and rules as an AI-written commission; a bad file stops the
 * host at boot.
 */

export interface LibraryCommission {
  id: string;
  commission: CreatureCommission;
}

const DEFAULT_GAMES_DIR = fileURLToPath(new URL('../../../../../games', import.meta.url));

export function loadCreatureLibrary(gamesDir: string = DEFAULT_GAMES_DIR): LibraryCommission[] {
  const dir = join(resolve(gamesDir, 'creature-lab'), 'commissions');
  const files = readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
  const list = files.map((file) => {
    const parsed = CreatureCommission.safeParse(JSON.parse(readFileSync(join(dir, file), 'utf8')));
    if (!parsed.success) {
      throw new Error(`Creature Lab commission ${file} is invalid: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
    }
    const problems = commissionProblems(parsed.data);
    if (problems.length) throw new Error(`Creature Lab commission ${file} breaks the rules: ${problems.join('; ')}`);
    return { id: file.replace(/\.json$/, ''), commission: parsed.data };
  });
  if (list.length === 0) throw new Error(`No Creature Lab commissions in ${dir}`);
  return list;
}
