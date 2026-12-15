import type {
  EventStanding,
  ActionResponse,
  EngineActionResponse,
  EngineStateResponse,
  EngineView,
  InterrogationActionResponse,
  InterrogationStateResponse,
  InterrogationView,
  CreatureActionResponse,
  CreatureStateResponse,
  CreatureView,
  GameStateResponse,
  GameSummaryView,
  GameType,
  LaunchActionResponse,
  LaunchStateResponse,
  LaunchView,
  OmegaActionResponse,
  OmegaStateResponse,
  OmegaView,
  PlayerTaskView,
  SpecActionResponse,
  SpecStateResponse,
  SpecView,
  IncidentActionResponse,
  IncidentStateResponse,
  IncidentView,
  ShipItActionResponse,
  ShipItStateResponse,
  ShipItView,
} from '@chaos-club/shared-contracts';
import type { Member } from '../lobby/lobby-service.js';
import type { Tx } from '../persistence/db.js';

export type AnyGameStateResponse =
  | GameStateResponse
  | OmegaStateResponse
  | EngineStateResponse
  | InterrogationStateResponse
  | CreatureStateResponse
  | LaunchStateResponse
  | SpecStateResponse
  | IncidentStateResponse
  | ShipItStateResponse;
export type AnyActionResponse =
  | ActionResponse
  | OmegaActionResponse
  | EngineActionResponse
  | InterrogationActionResponse
  | CreatureActionResponse
  | LaunchActionResponse
  | SpecActionResponse
  | IncidentActionResponse
  | ShipItActionResponse;
export type AnySummaryView = GameSummaryView | OmegaView | EngineView | InterrogationView | CreatureView | LaunchView | SpecView | IncidentView | ShipItView;

/**
 * One playable game. The platform (lobby, presence, bridges, tasks, persistence) is shared;
 * a module owns its world state, rules and views. `GameService` routes by `games.game_type`.
 */
export interface GameModule {
  readonly type: GameType;
  /** Creates the world inside the lobby's start transaction: a failure keeps the game in the lobby. */
  /** `seed`: given for event games (every crew the same); otherwise the module picks one. */
  initWorld(tx: Tx, game: { id: string; gameType: string }, crew: Member[], now: number, seed?: number): void;
  /** How the game is going, for an event's board and ranking (docs/events-plan.md#ranking). */
  standing?(gameId: string): EventStanding | null;
  /** Side effects once the start transaction has committed (broadcasts, AI requests). */
  afterStart(gameId: string): void;
  /** Shared state plus the caller's private view. */
  getState(gameId: string, userId: string): AnyGameStateResponse;
  /** Validates and applies one player action. Idempotent per actionId. */
  act(gameId: string, userId: string, raw: unknown): AnyActionResponse;
  /** "Ask my agent" about your own private information. */
  requestBriefing(gameId: string, userId: string, raw: unknown): PlayerTaskView;
  /** End-of-game summary. */
  summary(gameId: string, userId: string): AnySummaryView;
  /** Resumes work a host restart interrupted (e.g. a pending AI request). */
  recover?(): void;
  /** A player's bridge just became available. */
  providerReady?(userId: string): void;
  /** Stops timers when the host shuts down. */
  dispose?(): void;
}
