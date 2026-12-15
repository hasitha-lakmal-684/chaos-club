import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig } from '@playwright/test';

const PORT = 3100;
const BASE = `http://127.0.0.1:${PORT}`;
/** A second host with admin-only creation on, for admin.spec.ts. */
const ADMIN_PORT = 3101;
const ADMIN_BASE = `http://127.0.0.1:${ADMIN_PORT}`;

/**
 * Browser E2E against the real host serving the built web app.
 * Run `npm run build` first (the host serves apps/web/dist/web/browser).
 */
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  fullyParallel: false,
  // Each spec drives four browsers against one shared server; running specs side by side makes them flaky.
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: BASE,
    // Uses the locally installed Microsoft Edge; set PW_CHANNEL=chromium after `npx playwright install chromium`.
    channel: process.env['PW_CHANNEL'] ?? 'msedge',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'games', testIgnore: /admin\.spec\.ts/ },
    { name: 'admin', testMatch: /admin\.spec\.ts/, use: { baseURL: ADMIN_BASE } },
  ],
  webServer: [
  {
    command: 'node apps/game-server/dist/main.js',
    url: `${BASE}/api/health`,
    reuseExistingServer: false,
    timeout: 30_000,
    env: {
      HOST: '127.0.0.1',
      PORT: String(PORT),
      CHAOS_DEV_AUTH: 'true',
      DB_FILE: join(tmpdir(), `chaos-club-e2e-${Date.now()}.db`),
      ALLOWED_ORIGINS: BASE,
      WEB_DIST_DIR: 'apps/web/dist/web/browser',
      LOG_LEVEL: 'warn',
      // No agents in browser tests: don't wait for one before using the built-in OMEGA.
      CHAOS_OMEGA_LINK_WAIT_SECONDS: '1',
    },
  },
  {
    command: 'node apps/game-server/dist/main.js',
    url: `${ADMIN_BASE}/api/health`,
    reuseExistingServer: false,
    timeout: 30_000,
    env: {
      HOST: '127.0.0.1',
      PORT: String(ADMIN_PORT),
      CHAOS_DEV_AUTH: 'true',
      CHAOS_ADMIN_ONLY_CREATE: 'true',
      DB_FILE: join(tmpdir(), `chaos-club-e2e-admin-${Date.now()}.db`),
      ALLOWED_ORIGINS: ADMIN_BASE,
      WEB_DIST_DIR: 'apps/web/dist/web/browser',
      LOG_LEVEL: 'warn',
    },
  },
  ],
});
