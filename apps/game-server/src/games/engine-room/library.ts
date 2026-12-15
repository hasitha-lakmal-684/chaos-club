import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EngineVoyage } from '@chaos-club/shared-contracts';
import { z } from 'zod';
import type { VoyageRef } from './engine.js';

/**
 * Built-in content (games/engine-room): the shakedown shift and the fallback voyages. Every file
 * passes the same schema as AI-written voyages; a bad file stops the host at boot.
 */

export interface EngineLibrary {
  shakedown: VoyageRef;
  voyages: VoyageRef[];
}

const DEFAULT_GAMES_DIR = fileURLToPath(new URL('../../../../../games', import.meta.url));
const VoyageFile = z.object({ id: z.string().regex(/^[a-z0-9-]+$/), voyage: z.unknown() }).strict();

function loadFile(path: string, file: string, source: VoyageRef['source']): VoyageRef {
  const raw = VoyageFile.parse(JSON.parse(readFileSync(path, 'utf8')));
  if (`${raw.id}.json` !== file) throw new Error(`Engine Room ${file}: id "${raw.id}" does not match the file name`);
  const parsed = EngineVoyage.safeParse(raw.voyage);
  if (!parsed.success) throw new Error(`Engine Room ${file} is invalid: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
  return { source, id: raw.id, voyage: parsed.data };
}

export function loadEngineLibrary(gamesDir: string = DEFAULT_GAMES_DIR): EngineLibrary {
  const root = resolve(gamesDir, 'engine-room');
  const shakedown = loadFile(join(root, 'shakedown.json'), 'shakedown.json', 'built-in');
  const dir = join(root, 'voyages');
  const files = readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
  const voyages = files.map((f) => loadFile(join(dir, f), f, 'library'));
  if (voyages.length === 0) throw new Error(`No Engine Room voyages in ${dir}`);
  for (const v of voyages) {
    if (v.voyage.shiftTitles.length < 3) throw new Error(`Engine Room voyage ${v.id} needs three shift titles (shifts 2-4)`);
  }
  return { shakedown, voyages };
}
