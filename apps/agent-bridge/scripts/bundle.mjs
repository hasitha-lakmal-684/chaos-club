#!/usr/bin/env node
// Bundles the agent bridge into one file, dist/chaos-bridge.mjs, that a player can run with only
// Node.js and their own Claude Code: no copy of this repository, no npm install. The game host
// serves it at /bridge/chaos-bridge.mjs, and "Connect your agent" shows the one line to fetch and
// run it.
//
// esbuild is already installed with the web app's Angular build tools (hoisted to node_modules).
import { build } from 'esbuild';
import { statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const outfile = join(here, '..', 'dist', 'chaos-bridge.mjs');

await build({
  entryPoints: [join(here, '..', 'src', 'cli.ts')],
  outfile,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  // The workspace packages resolve to their TypeScript sources, like the dev CLI does.
  conditions: ['source'],
  // Some dependencies are CommonJS and call require(); give the ES module bundle one.
  banner: {
    js: [
      '// Chaos Club agent bridge (one-file build). Run: node chaos-bridge.mjs help',
      "import { createRequire as __ccCreateRequire } from 'node:module';",
      'const require = __ccCreateRequire(import.meta.url);',
    ].join('\n'),
  },
  legalComments: 'none',
  logLevel: 'warning',
});

console.log(`Bundled the agent bridge: ${outfile} (${Math.round(statSync(outfile).size / 1024)} KB)`);
