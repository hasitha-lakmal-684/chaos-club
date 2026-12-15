import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { IncidentWeek, weekProblems } from '@chaos-club/shared-contracts';

/**
 * Built-in weeks (games/incident/weeks/<id>.json): used when no AI writes one. Each file passes
 * the same schema and rules as an AI-written week; a bad file stops the host at boot.
 */

export interface LibraryWeek {
  id: string;
  week: IncidentWeek;
}

const DEFAULT_GAMES_DIR = fileURLToPath(new URL('../../../../../games', import.meta.url));

export function loadIncidentLibrary(gamesDir: string = DEFAULT_GAMES_DIR): LibraryWeek[] {
  const dir = join(resolve(gamesDir, 'incident'), 'weeks');
  const files = readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
  const list = files.map((file) => {
    const parsed = IncidentWeek.safeParse(JSON.parse(readFileSync(join(dir, file), 'utf8')));
    if (!parsed.success) {
      throw new Error(`3 AM Incident week ${file} is invalid: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
    }
    const problems = weekProblems(parsed.data);
    if (problems.length) throw new Error(`3 AM Incident week ${file} breaks the rules: ${problems.join('; ')}`);
    return { id: file.replace(/\.json$/, ''), week: parsed.data };
  });
  if (list.length === 0) throw new Error(`No 3 AM Incident weeks in ${dir}`);
  return list;
}
