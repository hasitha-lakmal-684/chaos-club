import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { startHarness, type Harness } from './helpers.js';

/** The host serves the one-file agent bridge, so players need no copy of the repository. */

let h: Harness;
afterEach(async () => {
  await h.close();
});

describe('the bridge download', () => {
  it('serves the built bridge as a download, without signing in', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'bridge-bundle-'));
    const file = join(dir, 'chaos-bridge.mjs');
    writeFileSync(file, '#!/usr/bin/env node\nconsole.log("bridge");\n');
    h = await startHarness({ bridgeBundle: file });
    const res = await fetch(`${h.url}/bridge/chaos-bridge.mjs`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/javascript');
    expect(res.headers.get('content-disposition')).toContain('chaos-bridge.mjs');
    expect(await res.text()).toContain('console.log("bridge")');
  });

  it('says how to build it when the host has not', async () => {
    h = await startHarness({ bridgeBundle: join(tmpdir(), 'no-such-dir', 'chaos-bridge.mjs') });
    const res = await fetch(`${h.url}/bridge/chaos-bridge.mjs`);
    expect(res.status).toBe(404);
    expect(((await res.json()) as { error: { message: string } }).error.message).toMatch(/npm run build/);
  });
});
