import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { caseProblems, InterrogationCase } from '@chaos-club/shared-contracts';

/**
 * Built-in cases (games/interrogation/cases/<id>.json): used when no AI writes one, and for the
 * no-AI topic mode (they carry every suspect's pre-written answers). Each file passes the same
 * schema and rules as an AI-written case; a bad file stops the host at boot.
 */

export interface LibraryCase {
  id: string;
  case: InterrogationCase;
}

const DEFAULT_GAMES_DIR = fileURLToPath(new URL('../../../../../games', import.meta.url));

export function loadInterrogationLibrary(gamesDir: string = DEFAULT_GAMES_DIR): LibraryCase[] {
  const dir = join(resolve(gamesDir, 'interrogation'), 'cases');
  const files = readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
  const cases = files.map((file) => {
    const parsed = InterrogationCase.safeParse(JSON.parse(readFileSync(join(dir, file), 'utf8')));
    if (!parsed.success) {
      throw new Error(`Interrogation case ${file} is invalid: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
    }
    const problems = caseProblems(parsed.data);
    if (problems.length) throw new Error(`Interrogation case ${file} breaks the rules: ${problems.join('; ')}`);
    return { id: file.replace(/\.json$/, ''), case: parsed.data };
  });
  if (cases.length === 0) throw new Error(`No Interrogation cases in ${dir}`);
  return cases;
}
