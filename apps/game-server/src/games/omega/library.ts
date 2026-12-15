import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { OmegaScenario } from '@chaos-club/shared-contracts';
import { z } from 'zod';
import { parseScenario } from './validation.js';

/**
 * Built-in scenarios (games/omega/scenarios/*.json), used when no bridge can run OMEGA.
 * Every file must pass the same fairness contract as AI-written scenarios, and include canned
 * reactions; a bad file stops the host at boot, never a game in progress.
 */

export interface LibraryScenario {
  id: string;
  scenario: OmegaScenario;
}

const DEFAULT_GAMES_DIR = fileURLToPath(new URL('../../../../../games', import.meta.url));
const ScenarioFile = z.object({ id: z.string().regex(/^[a-z0-9-]+$/), scenario: z.unknown() }).strict();

export function loadOmegaLibrary(gamesDir: string = DEFAULT_GAMES_DIR): LibraryScenario[] {
  const dir = resolve(gamesDir, 'omega', 'scenarios');
  const files = readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
  const library = files.map((file) => {
    const raw = ScenarioFile.parse(JSON.parse(readFileSync(join(dir, file), 'utf8')));
    if (`${raw.id}.json` !== file) throw new Error(`OMEGA scenario ${file}: id "${raw.id}" does not match the file name`);
    const parsed = parseScenario(raw.scenario);
    if (!parsed.ok) throw new Error(`OMEGA scenario ${file} breaks the fairness contract: ${parsed.problems.join('; ')}`);
    if (!parsed.value.reactions) throw new Error(`OMEGA scenario ${file} needs canned reactions`);
    return { id: raw.id, scenario: parsed.value };
  });
  if (library.length === 0) throw new Error(`No OMEGA scenarios in ${dir}`);
  return library;
}
