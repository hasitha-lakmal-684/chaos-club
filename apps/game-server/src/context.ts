import type { AdminService } from './auth/admin.js';
import type { EngineRoomModule } from './games/engine-room/module.js';
import type { CreatureLabModule } from './games/creature-lab/module.js';
import type { LaunchNightModule } from './games/launch-night/module.js';
import type { SpecTelephoneModule } from './games/spec-telephone/module.js';
import type { IncidentModule } from './games/incident/module.js';
import type { ShipItModule } from './games/ship-it/module.js';
import type { FastifyRequest } from 'fastify';
import type { AiUsageService } from './agents/ai-usage.js';
import type { BridgeRegistry } from './agents/bridge-registry.js';
import type { PairingService } from './agents/pairing-service.js';
import type { TaskService } from './agents/task-service.js';
import type { SessionService } from './auth/sessions.js';
import type { User, UserService } from './auth/users.js';
import type { ServerConfig } from './config.js';
import type { EventService } from './events/event-service.js';
import type { GameService } from './game-engine/game-service.js';
import type { LobbyService } from './lobby/lobby-service.js';
import type { LobbyBroadcaster } from './multiplayer/broadcaster.js';
import type { PresenceTracker } from './multiplayer/presence.js';
import type { Db } from './persistence/db.js';
import type { MetricsService } from './pilot/metrics.js';

/** Services shared by route and socket handlers. */
export interface AppContext {
  config: ServerConfig;
  db: Db;
  now: () => number;
  users: UserService;
  admin: AdminService;
  sessions: SessionService;
  requireUser: (req: FastifyRequest) => User;
  lobby: LobbyService;
  presence: PresenceTracker;
  bridges: BridgeRegistry;
  pairing: PairingService;
  tasks: TaskService;
  aiUsage: AiUsageService;
  games: GameService;
  events: EventService;
  /** Engine Room Panic (tests drive its clock with `tick()`). */
  engineRoom: EngineRoomModule;
  creatureLab: CreatureLabModule;
  /** Launch Night (tests drive its clock with `tick()`). */
  launchNight: LaunchNightModule;
  /** Spec Telephone (tests drive its clock with `tick()`). */
  specTelephone: SpecTelephoneModule;
  /** 3 AM Incident (tests drive its clock with `tick()`). */
  incident: IncidentModule;
  /** Ship It (tests drive its clock with `tick()`). */
  shipIt: ShipItModule;
  broadcaster: LobbyBroadcaster;
  metrics: MetricsService;
}
