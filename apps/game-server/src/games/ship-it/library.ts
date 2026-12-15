import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ShipItStartup, startupProblems } from '@chaos-club/shared-contracts';

/**
 * Built-in startups (games/ship-it/startups/<id>.json): used when no AI writes one. Each file passes
 * the same schema and rules as an AI-written startup; a bad file stops the host at boot.
 */

export interface LibraryStartup {
  id: string;
  startup: ShipItStartup;
}

const DEFAULT_GAMES_DIR = fileURLToPath(new URL('../../../../../games', import.meta.url));

export function loadShipItLibrary(gamesDir: string = DEFAULT_GAMES_DIR): LibraryStartup[] {
  const dir = join(resolve(gamesDir, 'ship-it'), 'startups');
  const files = readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
  const list = files.map((file) => {
    const parsed = ShipItStartup.safeParse(JSON.parse(readFileSync(join(dir, file), 'utf8')));
    if (!parsed.success) {
      throw new Error(`Ship It startup ${file} is invalid: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
    }
    const problems = startupProblems(parsed.data);
    if (problems.length) throw new Error(`Ship It startup ${file} breaks the rules: ${problems.join('; ')}`);
    return { id: file.replace(/\.json$/, ''), startup: parsed.data };
  });
  if (list.length === 0) throw new Error(`No Ship It startups in ${dir}`);
  return list;
}
