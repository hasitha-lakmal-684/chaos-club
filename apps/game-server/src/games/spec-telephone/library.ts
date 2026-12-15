import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { clientProblems, SpecClient, SPEC_RULES } from '@chaos-club/shared-contracts';

/**
 * Built-in clients (games/spec-telephone/clients/<id>.json): used when no AI writes one. Each
 * file passes the same schema and rules as an AI-written client, and has a screen for the
 * biggest crew; a bad file stops the host at boot.
 */

export interface LibraryClient {
  id: string;
  client: SpecClient;
}

const DEFAULT_GAMES_DIR = fileURLToPath(new URL('../../../../../games', import.meta.url));

export function loadSpecLibrary(gamesDir: string = DEFAULT_GAMES_DIR): LibraryClient[] {
  const dir = join(resolve(gamesDir, 'spec-telephone'), 'clients');
  const files = readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
  const list = files.map((file) => {
    const parsed = SpecClient.safeParse(JSON.parse(readFileSync(join(dir, file), 'utf8')));
    if (!parsed.success) {
      throw new Error(`Spec Telephone client ${file} is invalid: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
    }
    const problems = clientProblems(parsed.data);
    if (parsed.data.screens.length < SPEC_RULES.maxScreens) problems.push(`needs ${SPEC_RULES.maxScreens} screens`);
    if (problems.length) throw new Error(`Spec Telephone client ${file} breaks the rules: ${problems.join('; ')}`);
    return { id: file.replace(/\.json$/, ''), client: parsed.data };
  });
  if (list.length === 0) throw new Error(`No Spec Telephone clients in ${dir}`);
  return list;
}
