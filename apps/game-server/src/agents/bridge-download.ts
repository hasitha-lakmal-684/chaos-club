import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ErrorBody } from '@chaos-club/shared-contracts';
import type { FastifyInstance } from 'fastify';

/** Where `npm run build` puts the one-file bridge (apps/agent-bridge/dist/chaos-bridge.mjs). */
const DEFAULT_BUNDLE = fileURLToPath(new URL('../../../agent-bridge/dist/chaos-bridge.mjs', import.meta.url));

/**
 * Serves the one-file agent bridge, so a player can connect their own Claude Code with only
 * Node.js: no copy of the repository. It is the same code as `npm run bridge`, bundled; it holds no
 * secrets (each player pairs it with their own one-time code, and it uses their own Claude Code).
 */
export function registerBridgeDownload(app: FastifyInstance, bundlePath: string | null): void {
  const file = resolve(bundlePath ?? DEFAULT_BUNDLE);
  app.get('/bridge/chaos-bridge.mjs', async (_req, reply) => {
    if (!existsSync(file)) {
      return reply.status(404).send({ error: { code: 'not_found', message: 'The bridge is not built on this host. The host runs: npm run build' } } satisfies ErrorBody);
    }
    // Read on each request (a rebuild takes effect at once); it is about 2.5 MB.
    return reply
      .header('content-type', 'text/javascript; charset=utf-8')
      .header('content-disposition', 'attachment; filename="chaos-bridge.mjs"')
      .header('cache-control', 'no-cache')
      .send(readFileSync(file));
  });
}
