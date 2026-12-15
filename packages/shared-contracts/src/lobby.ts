import { z } from 'zod';
import { GAME_LIMITS } from './limits.js';

export const GameType = z.enum(['alien-survival', 'omega', 'engine-room', 'interrogation', 'creature-lab', 'launch-night', 'spec-telephone', 'incident', 'ship-it']);
export type GameType = z.infer<typeof GameType>;

export const GameStatus = z.enum(['lobby', 'active', 'finished', 'closed']);
export type GameStatus = z.infer<typeof GameStatus>;

export const GameId = z.string().uuid();

export const CreateGameRequest = z
  .object({
    name: z.string().trim().min(3).max(48),
    gameType: GameType.default('alien-survival'),
    maxPlayers: z.number().int().min(GAME_LIMITS.minPlayers).max(GAME_LIMITS.maxPlayers).default(GAME_LIMITS.maxPlayers),
  })
  .strict();
export type CreateGameRequest = z.input<typeof CreateGameRequest>;

export interface GameSummary {
  id: string;
  name: string;
  gameType: GameType;
  status: GameStatus;
  hostUserId: string;
  hostName: string;
  playerCount: number;
  maxPlayers: number;
  minPlayersToStart: number;
  createdAt: string;
  isMember: boolean;
  /** Set when this game is one crew's game in an event (docs/events-plan.md). */
  eventId: string | null;
}

export type PresenceStatus = 'online' | 'offline';

/** What the lobby shows about a player's local agent bridge. Never contains credentials. */
export interface AgentStatusSummary {
  bridgeConnected: boolean;
  providerId: string | null;
  available: boolean;
  detail: string | null;
}

/** Your own agent's status outside a game, and whether it runs on the host computer (the only place the AI-written games use it). */
export interface MyAgentStatus extends AgentStatusSummary {
  onServerMachine: boolean;
}

export interface LobbyPlayer {
  userId: string;
  displayName: string;
  isHost: boolean;
  presence: PresenceStatus;
  agent: AgentStatusSummary;
  joinedAt: string;
}

export interface LobbySnapshot {
  game: GameSummary;
  players: LobbyPlayer[];
  /** Sequence number of the latest game event reflected in this snapshot. */
  seq: number;
  /**
   * OMEGA games only: whose agent would play OMEGA right now, or null when no agent can and
   * OMEGA would use a built-in scenario with fixed options.
   */
  /** `simulated`: the agent runs the test provider (no AI), so OMEGA is the fixed test villain. */
  omegaLink?: { userId: string; displayName: string; simulated: boolean } | null;
}

export const WatchGameRequest = z.object({ gameId: GameId }).strict();
export type WatchGameRequest = z.infer<typeof WatchGameRequest>;
