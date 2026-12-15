import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import fastifyCookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import { BRIDGE_NAMESPACE, PLAY_NAMESPACE, type ErrorBody } from '@chaos-club/shared-contracts';
import Fastify, { type FastifyInstance } from 'fastify';
import { Server as SocketServer } from 'socket.io';
import { ZodError } from 'zod';
import { AiUsageService } from './agents/ai-usage.js';
import { setupBridgeNamespace, type BridgeNamespace } from './agents/bridge-namespace.js';
import { BridgeRegistry, type ServerMachineCheck } from './agents/bridge-registry.js';
import { isServerMachineAddress } from './agents/server-machine.js';
import { PairingService } from './agents/pairing-service.js';
import { registerAgentRoutes } from './agents/routes.js';
import { registerBridgeDownload } from './agents/bridge-download.js';
import { AdminService } from './auth/admin.js';
import { TaskService } from './agents/task-service.js';
import { makeRequireUser, registerCsrfGuard } from './auth/http.js';
import { registerAuthRoutes } from './auth/routes.js';
import { SessionService } from './auth/sessions.js';
import { UserService } from './auth/users.js';
import type { ServerConfig } from './config.js';
import type { AppContext } from './context.js';
import { AppError } from './errors.js';
import { GameService } from './game-engine/game-service.js';
import { loadGameContent } from './games/alien-survival/content.js';
import { AlienSurvivalModule } from './games/alien-survival/module.js';
import { loadOmegaLibrary } from './games/omega/library.js';
import { OmegaModule } from './games/omega/module.js';
import { loadEngineLibrary } from './games/engine-room/library.js';
import { EngineRoomModule } from './games/engine-room/module.js';
import { loadLaunchLibrary } from './games/launch-night/library.js';
import { LaunchNightModule } from './games/launch-night/module.js';
import { loadSpecLibrary } from './games/spec-telephone/library.js';
import { IncidentModule } from './games/incident/module.js';
import { loadIncidentLibrary } from './games/incident/library.js';
import { ShipItModule } from './games/ship-it/module.js';
import { loadShipItLibrary } from './games/ship-it/library.js';
import { SpecTelephoneModule } from './games/spec-telephone/module.js';
import { registerGameRoutes } from './game-engine/routes.js';
import { LobbyService } from './lobby/lobby-service.js';
import { registerLobbyRoutes } from './lobby/routes.js';
import { EventService } from './events/event-service.js';
import { loadInterrogationLibrary } from './games/interrogation/library.js';
import { InterrogationModule } from './games/interrogation/module.js';
import { loadCreatureLibrary } from './games/creature-lab/library.js';
import { CreatureLabModule } from './games/creature-lab/module.js';
import { registerCreatureRoutes } from './games/creature-lab/routes.js';
import { registerEventRoutes } from './events/routes.js';
import { LobbyBroadcaster, type PlayNamespace } from './multiplayer/broadcaster.js';
import { setupPlayNamespace } from './multiplayer/play-namespace.js';
import { PresenceTracker } from './multiplayer/presence.js';
import { openDatabase } from './persistence/db.js';
import { MetricsService } from './pilot/metrics.js';

export interface GameServer {
  app: FastifyInstance;
  io: SocketServer;
  ctx: AppContext;
  /** Starts listening; returns the bound base URL. */
  listen(): Promise<string>;
  close(): Promise<void>;
}

export interface BuildOptions {
  now?: () => number;
  /** Disable the background task sweeper (tests drive `ctx.tasks.sweep()` directly). */
  disableSweeper?: boolean;
  /** Seed source for new worlds (tests pin it for deterministic roles). */
  seed?: () => number;
  /** Which bridge connections count as "on the server's machine" (tests run everything on one machine). */
  isServerMachine?: ServerMachineCheck;
  /** Engine Room Panic: tests call `ctx.engineRoom.tick()` themselves instead of a running clock. */
  manualEngineClock?: boolean;
  /** Launch Night: tests call `ctx.launchNight.tick()` themselves instead of a running clock. */
  manualLaunchClock?: boolean;
  /** Spec Telephone: tests call `ctx.specTelephone.tick()` themselves instead of a running clock. */
  manualSpecClock?: boolean;
  /** 3 AM Incident: tests call `ctx.incident.tick()` themselves instead of a running clock. */
  manualIncidentClock?: boolean;
  /** Ship It: tests call `ctx.shipIt.tick()` themselves instead of a running clock. */
  manualShipItClock?: boolean;
  /** Creature Lab: tests call `ctx.creatureLab.tick()` themselves instead of a running clock. */
  manualCreatureClock?: boolean;
}

export async function buildServer(config: ServerConfig, opts: BuildOptions = {}): Promise<GameServer> {
  const now = opts.now ?? Date.now;
  const https = config.tls
    ? { cert: readFileSync(config.tls.certFile), key: readFileSync(config.tls.keyFile) }
    : null;

  const app = Fastify({
    logger: {
      level: config.logLevel,
      // Never log cookies or bearer tokens.
      redact: ['req.headers.cookie', 'req.headers.authorization', 'res.headers["set-cookie"]'],
    },
    ...(https ? { https } : {}),
    trustProxy: false,
    bodyLimit: 64 * 1024,
  });

  // JSON bodies only: a cross-site <form> can't send application/json without a CORS preflight.
  app.removeContentTypeParser('text/plain');
  await app.register(fastifyCookie);
  registerCsrfGuard(app, config.allowedOrigins);

  app.setErrorHandler((err, req, reply) => {
    let status = 500;
    let body: ErrorBody = { error: { code: 'internal', message: 'Something went wrong' } };
    if (err instanceof AppError) {
      status = err.statusCode;
      body = { error: { code: err.code, message: err.message } };
    } else if (err instanceof ZodError) {
      status = 400;
      const issue = err.issues[0];
      body = { error: { code: 'bad_request', message: issue ? `${issue.path.join('.') || 'body'}: ${issue.message}` : 'Invalid request' } };
    } else if (typeof (err as { statusCode?: unknown }).statusCode === 'number' && (err as { statusCode: number }).statusCode < 500) {
      status = (err as { statusCode: number }).statusCode;
      body = { error: { code: 'bad_request', message: (err as Error).message } };
    } else {
      req.log.error({ err }, 'unhandled error');
    }
    void reply.status(status).send(body);
  });

  const { db, close: closeDb } = openDatabase(config.dbFile);
  const users = new UserService(db, now);
  const admin = new AdminService(db, users, now);
  admin.ensure(config.adminDefaults ?? undefined);
  if (admin.status().isDefault && config.adminOnlyCreate) {
    console.warn(`\n  ! The admin login is still the default (name "${admin.status().name}"). Sign in as the admin and change the password.\n`);
  }
  const sessions = new SessionService(db, config.sessionTtlMs, now);
  const lobby = new LobbyService(db, config.minPlayersToStart, now);

  // Broadcaster, presence and bridge registry reference each other through callbacks.
  let broadcaster!: LobbyBroadcaster;
  const bridges = new BridgeRegistry(
    (userId) => broadcaster.broadcastForUser(userId),
    opts.isServerMachine ?? ((address) => isServerMachineAddress(address)),
  );
  broadcaster = new LobbyBroadcaster(lobby, bridges);
  const presence = new PresenceTracker(config.presenceGraceMs, (gameId) => broadcaster.broadcast(gameId));
  const pairing = new PairingService(db, now);
  const aiUsage = new AiUsageService(db, lobby);

  const tasks = new TaskService(
    db,
    lobby,
    {
      sendToBridge: (userId, task) => {
        const bridge = bridges.getReady(userId);
        if (!bridge) return false;
        bridge.socket.emit('task:assign', task);
        return true;
      },
      cancelOnBridge: (userId, taskId, reason) => {
        bridges.get(userId)?.socket.emit('task:cancel', { taskId, reason });
      },
      taskChanged: (userId, view) => broadcaster.taskChanged(userId, view),
      findingShared: (finding) => broadcaster.findingShared(finding),
      usageChanged: (gameId) => broadcaster.aiUsage(aiUsage.forGame(gameId)),
    },
    now,
  );

  const metrics = new MetricsService(db, now);
  const alienSurvival = new AlienSurvivalModule(
    db,
    lobby,
    new Map([['alien-survival', loadGameContent('alien-survival', config.gamesDir ?? undefined)]]),
    {
      stateChanged: (crew) => broadcaster.gameState(crew),
      statusChanged: (gameId) => {
        broadcaster.broadcast(gameId);
        broadcaster.gamesChanged();
      },
    },
    now,
    tasks,
    (userId) => bridges.getReady(userId) !== null,
    opts.seed,
  );
  const omega = new OmegaModule(
    db,
    lobby,
    loadOmegaLibrary(config.gamesDir ?? undefined),
    {
      stateChanged: (view) => broadcaster.omegaState(view),
      statusChanged: (gameId) => {
        broadcaster.broadcast(gameId);
        broadcaster.gamesChanged();
      },
    },
    now,
    tasks,
    {
      providerStatus: (userId) => bridges.getReady(userId)?.status ?? null,
      onServerMachine: (userId) => bridges.getReady(userId)?.onServerMachine ?? false,
      liveAi: config.omegaLiveAi,
      waitMs: config.omegaLinkWaitMs,
    },
    opts.seed,
  );
  broadcaster.setOmegaProvider((gameId) => omega.omegaProvider(gameId));
  const engineRoom = new EngineRoomModule(
    db,
    lobby,
    loadEngineLibrary(config.gamesDir ?? undefined),
    {
      stateChanged: (view) => broadcaster.engineState(view),
      meChanged: (userId, update) => broadcaster.engineMe(userId, update),
      statusChanged: (gameId) => {
        broadcaster.broadcast(gameId);
        broadcaster.gamesChanged();
      },
    },
    now,
    (gameId, userId) => presence.isOnline(gameId, userId),
    { tickMs: 250, manual: opts.manualEngineClock ?? false },
    tasks,
    {
      providerStatus: (userId) => bridges.getReady(userId)?.status ?? null,
      onServerMachine: (userId) => bridges.getReady(userId)?.onServerMachine ?? false,
      liveAi: config.engineLiveAi,
    },
    opts.seed,
  );
  const interrogation = new InterrogationModule(
    db,
    lobby,
    loadInterrogationLibrary(config.gamesDir ?? undefined),
    {
      stateChanged: (view) => broadcaster.interrogationState(view),
      meChanged: (userId, update) => broadcaster.interrogationMe(userId, update),
      statusChanged: (gameId) => {
        broadcaster.broadcast(gameId);
        broadcaster.gamesChanged();
      },
    },
    now,
    tasks,
    {
      providerStatus: (userId) => bridges.getReady(userId)?.status ?? null,
      onServerMachine: (userId) => bridges.getReady(userId)?.onServerMachine ?? false,
      liveAi: config.interrogationLiveAi,
      waitMs: config.omegaLinkWaitMs,
    },
    opts.seed,
  );
  const creatureLab = new CreatureLabModule(
    db,
    lobby,
    loadCreatureLibrary(config.gamesDir ?? undefined),
    {
      stateChanged: (view) => broadcaster.creatureState(view),
      meChanged: (userId, update) => broadcaster.creatureMe(userId, update),
      statusChanged: (gameId) => {
        broadcaster.broadcast(gameId);
        broadcaster.gamesChanged();
      },
    },
    now,
    { tickMs: 500, manual: opts.manualCreatureClock ?? false },
    tasks,
    {
      providerStatus: (userId) => bridges.getReady(userId)?.status ?? null,
      onServerMachine: (userId) => bridges.getReady(userId)?.onServerMachine ?? false,
      liveAi: config.creatureLiveAi,
    },
    opts.seed,
  );
  const launchNight = new LaunchNightModule(
    db,
    lobby,
    loadLaunchLibrary(config.gamesDir ?? undefined),
    {
      stateChanged: (view) => broadcaster.launchState(view),
      meChanged: (userId, update) => broadcaster.launchMe(userId, update),
      statusChanged: (gameId) => {
        broadcaster.broadcast(gameId);
        broadcaster.gamesChanged();
      },
    },
    now,
    (gameId, userId) => presence.isOnline(gameId, userId),
    { tickMs: 250, manual: opts.manualLaunchClock ?? false },
    tasks,
    {
      providerStatus: (userId) => bridges.getReady(userId)?.status ?? null,
      onServerMachine: (userId) => bridges.getReady(userId)?.onServerMachine ?? false,
      liveAi: config.launchLiveAi,
    },
    opts.seed,
  );
  const specTelephone = new SpecTelephoneModule(
    db,
    lobby,
    loadSpecLibrary(config.gamesDir ?? undefined),
    {
      stateChanged: (view) => broadcaster.specState(view),
      meChanged: (userId, update) => broadcaster.specMe(userId, update),
      statusChanged: (gameId) => {
        broadcaster.broadcast(gameId);
        broadcaster.gamesChanged();
      },
    },
    now,
    { tickMs: 250, manual: opts.manualSpecClock ?? false },
    tasks,
    {
      providerStatus: (userId) => bridges.getReady(userId)?.status ?? null,
      onServerMachine: (userId) => bridges.getReady(userId)?.onServerMachine ?? false,
      liveAi: config.specLiveAi,
    },
    opts.seed,
  );
  const incident = new IncidentModule(
    db,
    lobby,
    loadIncidentLibrary(config.gamesDir ?? undefined),
    {
      stateChanged: (view) => broadcaster.incidentState(view),
      meChanged: (userId, update) => broadcaster.incidentMe(userId, update),
      statusChanged: (gameId) => {
        broadcaster.broadcast(gameId);
        broadcaster.gamesChanged();
      },
    },
    now,
    { tickMs: 250, manual: opts.manualIncidentClock ?? false },
    tasks,
    {
      providerStatus: (userId) => bridges.getReady(userId)?.status ?? null,
      onServerMachine: (userId) => bridges.getReady(userId)?.onServerMachine ?? false,
      liveAi: config.incidentLiveAi,
    },
    opts.seed,
  );
  const shipIt = new ShipItModule(
    db,
    lobby,
    loadShipItLibrary(config.gamesDir ?? undefined),
    {
      stateChanged: (view) => broadcaster.shipItState(view),
      meChanged: (userId, update) => broadcaster.shipItMe(userId, update),
      statusChanged: (gameId) => {
        broadcaster.broadcast(gameId);
        broadcaster.gamesChanged();
      },
    },
    now,
    { tickMs: 250, manual: opts.manualShipItClock ?? false },
    tasks,
    {
      providerStatus: (userId) => bridges.getReady(userId)?.status ?? null,
      onServerMachine: (userId) => bridges.getReady(userId)?.onServerMachine ?? false,
      liveAi: config.shipItLiveAi,
    },
    opts.seed,
  );
  const games = new GameService(db, lobby, [alienSurvival, omega, engineRoom, interrogation, creatureLab, launchNight, specTelephone, incident, shipIt], now);
  games.recover();
  const events = new EventService(db, lobby, games, config.minPlayersToStart, now, (gameId) => games.standing(gameId));

  const ctx: AppContext = {
    config,
    db,
    now,
    users,
    admin,
    sessions,
    requireUser: makeRequireUser(sessions),
    lobby,
    presence,
    bridges,
    pairing,
    tasks,
    aiUsage,
    games,
    events,
    engineRoom,
    creatureLab,
    launchNight,
    specTelephone,
    incident,
    shipIt,
    broadcaster,
    metrics,
  };

  app.get('/api/health', async () => ({ ok: true }));
  registerAuthRoutes(app, ctx);
  registerLobbyRoutes(app, ctx);
  registerEventRoutes(app, ctx);
  registerAgentRoutes(app, ctx);
  registerBridgeDownload(app, config.bridgeBundle);
  registerGameRoutes(app, ctx);
  registerCreatureRoutes(app, ctx);
  await registerWebApp(app, config);

  const io = new SocketServer(app.server, {
    cors: { origin: config.allowedOrigins, credentials: true },
    maxHttpBufferSize: 64 * 1024,
    serveClient: false,
  });
  const playNsp = io.of(PLAY_NAMESPACE) as unknown as PlayNamespace;
  broadcaster.attach(playNsp, presence);
  setupPlayNamespace(playNsp, app, ctx);
  setupBridgeNamespace(io.of(BRIDGE_NAMESPACE) as unknown as BridgeNamespace, ctx, (m) => app.log.warn(m));

  const sweeper = opts.disableSweeper ? null : setInterval(() => {
    try {
      tasks.sweep();
    } catch (err) {
      app.log.error({ err }, 'task sweep failed');
    }
  }, config.taskSweepIntervalMs);
  sweeper?.unref();
  const sessionPurge = setInterval(() => sessions.purgeExpired(), 60 * 60 * 1000);
  sessionPurge.unref();
  if (!opts.disableSweeper) metrics.startSampling(60_000, () => io.engine.clientsCount);

  let closed = false;
  return {
    app,
    io,
    ctx,
    async listen() {
      await app.listen({ host: config.host, port: config.port });
      const addr = app.server.address();
      const port = typeof addr === 'object' && addr ? addr.port : config.port;
      return `${config.tls ? 'https' : 'http'}://${config.host}:${port}`;
    },
    async close() {
      if (closed) return;
      closed = true;
      if (sweeper) clearInterval(sweeper);
      clearInterval(sessionPurge);
      metrics.stop();
      games.dispose();
      presence.dispose();
      bridges.disconnectAll();
      await new Promise<void>((res) => io.close(() => res()));
      await app.close();
      closeDb();
    },
  };
}

/** In production the host also serves the built Angular app (single port for players). */
async function registerWebApp(app: FastifyInstance, config: ServerConfig): Promise<void> {
  if (!config.webDistDir) return;
  const root = resolve(config.webDistDir);
  if (!existsSync(resolve(root, 'index.html'))) {
    app.log.warn(`WEB_DIST_DIR ${root} has no index.html; not serving the web app`);
    return;
  }
  // wildcard: files are looked up on disk per request, so a rebuild while the host runs is served
  // at once (with `wildcard: false` the file list is fixed at start-up, and a rebuild left the
  // page asking for scripts the host no longer knew: a blank screen).
  await app.register(fastifyStatic, { root, wildcard: true });
  // Client-side routes fall back to index.html; unknown API routes stay 404 JSON.
  app.setNotFoundHandler((req, reply) => {
    if (req.method === 'GET' && !req.url.startsWith('/api/') && !req.url.startsWith('/socket.io/')) {
      return reply.sendFile('index.html');
    }
    return reply.status(404).send({ error: { code: 'not_found', message: 'Not found' } } satisfies ErrorBody);
  });
}
