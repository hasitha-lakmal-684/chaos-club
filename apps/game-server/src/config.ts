import { z } from 'zod';

const boolFromEnv = z
  .enum(['true', 'false', '1', '0'])
  .optional()
  .transform((v) => v === 'true' || v === '1');

const EnvSchema = z.object({
  HOST: z.string().default('127.0.0.1'),
  PORT: z.coerce.number().int().min(0).max(65535).default(3000),
  DB_FILE: z.string().default('./data/chaos-club.db'),
  /** Comma-separated browser origins allowed for CORS, CSRF and Socket.IO. */
  ALLOWED_ORIGINS: z.string().default('http://localhost:4200,http://127.0.0.1:4200,http://localhost:3000,http://127.0.0.1:3000'),
  CHAOS_DEV_AUTH: boolFromEnv,
  /** Only the admin creates games and events (the host script turns this on). Default off. */
  CHAOS_ADMIN_ONLY_CREATE: boolFromEnv,
  /** The admin's name and password the first time the host starts (after that, change it in the app). */
  CHAOS_ADMIN_NAME: z.string().trim().min(2).max(32).optional(),
  CHAOS_ADMIN_PASSWORD: z.string().min(1).max(200).optional(),
  /** Lower the minimum crew size for local testing (never below 1). */
  CHAOS_MIN_PLAYERS: z.coerce.number().int().min(1).max(8).optional(),
  TLS_CERT_FILE: z.string().optional(),
  TLS_KEY_FILE: z.string().optional(),
  /** Directory with the built Angular app to serve; empty disables static serving. */
  WEB_DIST_DIR: z.string().optional(),
  /** The one-file agent bridge players download (default: apps/agent-bridge/dist/chaos-bridge.mjs). */
  BRIDGE_BUNDLE: z.string().optional(),
  GAMES_DIR: z.string().optional(),
  /**
   * Lets a live AI provider (the host's Claude) run OMEGA. On by default since the compliance
   * confirmation of 2026-11-15; `false` is a kill switch (simulated provider or library only).
   */
  CHAOS_OMEGA_LIVE_AI: z
    .enum(['true', 'false', '1', '0'])
    .optional()
    .transform((v) => v !== 'false' && v !== '0'),
  /**
   * Lets a live AI provider (the host's Claude) design Engine Room voyages, under the same rules
   * as OMEGA. On by default; `false` is a kill switch (simulated provider or built-in voyages).
   */
  CHAOS_ENGINE_LIVE_AI: z
    .enum(['true', 'false', '1', '0'])
    .optional()
    .transform((v) => v !== 'false' && v !== '0'),
  /**
   * Lets a live AI provider (the host's Claude) write Interrogation cases and play the suspects,
   * under the same rules as OMEGA. On by default; `false` is a kill switch (built-in cases, topics).
   */
  CHAOS_INTERROGATION_LIVE_AI: z
    .enum(['true', 'false', '1', '0'])
    .optional()
    .transform((v) => v !== 'false' && v !== '0'),
  /** Live AI (the host's Claude) may write Creature Lab commissions and flavour text. Default on; kill switch. */
  CHAOS_CREATURE_LIVE_AI: z
    .enum(['true', 'false', '1', '0'])
    .optional()
    .transform((v) => v !== 'false' && v !== '0'),
  /** Live AI (the host's Claude) may write Launch Night products and post-mortems. Default on; kill switch. */
  CHAOS_LAUNCH_LIVE_AI: z
    .enum(['true', 'false', '1', '0'])
    .optional()
    .transform((v) => v !== 'false' && v !== '0'),
  /** Live AI (the host's Claude) may write Spec Telephone clients and sprint notes. Default on; kill switch. */
  CHAOS_SPEC_LIVE_AI: z
    .enum(['true', 'false', '1', '0'])
    .optional()
    .transform((v) => v !== 'false' && v !== '0'),
  /** Live AI (the host's Claude) may write 3 AM Incident weeks and answer as the staff. Default on; kill switch. */
  CHAOS_INCIDENT_LIVE_AI: z
    .enum(['true', 'false', '1', '0'])
    .optional()
    .transform((v) => v !== 'false' && v !== '0'),
  /** Live AI (the host's Claude) may write Ship It startups and Demo Day stories. Default on; kill switch. */
  CHAOS_SHIPIT_LIVE_AI: z
    .enum(['true', 'false', '1', '0'])
    .optional()
    .transform((v) => v !== 'false' && v !== '0'),
  /** Seconds OMEGA waits for an agent to (re)connect before using its built-in fallback. */
  CHAOS_OMEGA_LINK_WAIT_SECONDS: z.coerce.number().int().min(0).max(300).default(15),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
});

export interface ServerConfig {
  host: string;
  port: number;
  dbFile: string;
  allowedOrigins: string[];
  devAuthEnabled: boolean;
  adminOnlyCreate: boolean;
  adminDefaults: { name: string; password: string } | null;
  minPlayersToStart: number;
  tls: { certFile: string; keyFile: string } | null;
  webDistDir: string | null;
  bridgeBundle: string | null;
  /** Directory with game content (defaults to the repo's games/). */
  gamesDir: string | null;
  logLevel: z.infer<typeof EnvSchema>['LOG_LEVEL'];
  /** Live AI (the host's Claude) may run OMEGA. Default on; the env var is a kill switch. */
  omegaLiveAi: boolean;
  /** How long OMEGA waits for a bridge to (re)connect before using its built-in fallback. */
  omegaLinkWaitMs: number;
  /** Live AI (the host's Claude) may design Engine Room voyages. Default on; the env var is a kill switch. */
  engineLiveAi: boolean;
  interrogationLiveAi: boolean;
  creatureLiveAi: boolean;
  launchLiveAi: boolean;
  specLiveAi: boolean;
  incidentLiveAi: boolean;
  shipItLiveAi: boolean;
  /** Milliseconds a player stays "online" after their last socket drops. */
  presenceGraceMs: number;
  sessionTtlMs: number;
  /** How often overdue agent tasks are swept. */
  taskSweepIntervalMs: number;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const e = EnvSchema.parse(env);
  if (Boolean(e.TLS_CERT_FILE) !== Boolean(e.TLS_KEY_FILE)) {
    throw new Error('Set both TLS_CERT_FILE and TLS_KEY_FILE, or neither');
  }
  return {
    host: e.HOST,
    port: e.PORT,
    dbFile: e.DB_FILE,
    allowedOrigins: e.ALLOWED_ORIGINS.split(',').map((o) => o.trim()).filter(Boolean),
    devAuthEnabled: e.CHAOS_DEV_AUTH,
    adminOnlyCreate: e.CHAOS_ADMIN_ONLY_CREATE,
    adminDefaults: e.CHAOS_ADMIN_NAME || e.CHAOS_ADMIN_PASSWORD ? { name: e.CHAOS_ADMIN_NAME ?? 'admin', password: e.CHAOS_ADMIN_PASSWORD ?? 'chaosclub' } : null,
    minPlayersToStart: e.CHAOS_MIN_PLAYERS ?? 4,
    tls: e.TLS_CERT_FILE && e.TLS_KEY_FILE ? { certFile: e.TLS_CERT_FILE, keyFile: e.TLS_KEY_FILE } : null,
    webDistDir: e.WEB_DIST_DIR || null,
    bridgeBundle: e.BRIDGE_BUNDLE || null,
    gamesDir: e.GAMES_DIR || null,
    logLevel: e.LOG_LEVEL,
    omegaLiveAi: e.CHAOS_OMEGA_LIVE_AI,
    omegaLinkWaitMs: e.CHAOS_OMEGA_LINK_WAIT_SECONDS * 1000,
    engineLiveAi: e.CHAOS_ENGINE_LIVE_AI,
    interrogationLiveAi: e.CHAOS_INTERROGATION_LIVE_AI,
    creatureLiveAi: e.CHAOS_CREATURE_LIVE_AI,
    launchLiveAi: e.CHAOS_LAUNCH_LIVE_AI,
    specLiveAi: e.CHAOS_SPEC_LIVE_AI,
    incidentLiveAi: e.CHAOS_INCIDENT_LIVE_AI,
    shipItLiveAi: e.CHAOS_SHIPIT_LIVE_AI,
    presenceGraceMs: 5_000,
    sessionTtlMs: 12 * 60 * 60 * 1000,
    taskSweepIntervalMs: 1_000,
  };
}
