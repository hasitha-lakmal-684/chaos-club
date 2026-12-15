import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LaunchCodeFreeze, LaunchProduct } from '@chaos-club/shared-contracts';
import { z } from 'zod';
import type { CodeFreezeRef, ProductRef } from './engine.js';

/**
 * Built-in content (games/launch-night): the Act 1 code freeze and the products for acts 2-4.
 * Every file passes the same schema as AI-written content; a bad file stops the host at boot.
 */

export interface LaunchLibrary {
  codeFreeze: CodeFreezeRef;
  products: ProductRef[];
}

const DEFAULT_GAMES_DIR = fileURLToPath(new URL('../../../../../games', import.meta.url));
const FreezeFile = z.object({ id: z.string().regex(/^[a-z0-9-]+$/), pack: z.unknown() }).strict();
const ProductFile = z.object({ id: z.string().regex(/^[a-z0-9-]+$/), product: z.unknown() }).strict();

function issues(error: z.ZodError): string {
  return error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
}

export function loadLaunchLibrary(gamesDir: string = DEFAULT_GAMES_DIR): LaunchLibrary {
  const root = resolve(gamesDir, 'launch-night');
  const freezeRaw = FreezeFile.parse(JSON.parse(readFileSync(join(root, 'code-freeze.json'), 'utf8')));
  const freeze = LaunchCodeFreeze.safeParse(freezeRaw.pack);
  if (!freeze.success) throw new Error(`Launch Night code-freeze.json is invalid: ${issues(freeze.error)}`);

  const dir = join(root, 'products');
  const products = readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((file): ProductRef => {
      const raw = ProductFile.parse(JSON.parse(readFileSync(join(dir, file), 'utf8')));
      if (`${raw.id}.json` !== file) throw new Error(`Launch Night ${file}: id "${raw.id}" does not match the file name`);
      const parsed = LaunchProduct.safeParse(raw.product);
      if (!parsed.success) throw new Error(`Launch Night ${file} is invalid: ${issues(parsed.error)}`);
      const clash = Object.values(parsed.data.controls)
        .flat()
        .find((c) => Object.values(freeze.data.controls).flat().some((f) => f.name.toLowerCase() === c.name.toLowerCase()));
      if (clash) throw new Error(`Launch Night ${file}: "${clash.name}" is also a code-freeze control`);
      return { source: 'library', id: raw.id, product: parsed.data };
    });
  if (products.length === 0) throw new Error(`No Launch Night products in ${dir}`);
  return { codeFreeze: { id: freezeRaw.id, pack: freeze.data }, products };
}
