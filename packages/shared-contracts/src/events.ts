import { z } from 'zod';
import { GameType } from './lobby.js';
import { GAME_LIMITS } from './limits.js';

/**
 * Events: a bigger group (20–30 people) split into crews. Every crew plays the same game at the
 * same time; a shared board ranks them. See docs/events-plan.md.
 */

export const EVENT_LIMITS = {
  /** Most people in one event. */
  maxMembers: 40,
  /** Crew size the host aims for (the split keeps every crew within the game's limits). */
  defaultCrewSize: 6,
  maxCrewSize: GAME_LIMITS.maxPlayers,
} as const;

/** Crew names, for the board and the breakout rooms. */
export const CREW_NAMES = [
  'Otter',
  'Comet',
  'Kraken',
  'Pickle',
  'Rocket',
  'Walrus',
  'Meteor',
  'Biscuit',
  'Narwhal',
  'Teapot',
  'Badger',
  'Nebula',
] as const;

export const crewName = (index: number): string => `Crew ${CREW_NAMES[index % CREW_NAMES.length]}${index >= CREW_NAMES.length ? ` ${Math.floor(index / CREW_NAMES.length) + 1}` : ''}`;

export const CreateEventRequest = z
  .object({
    name: z.string().trim().min(1).max(60),
    gameType: GameType,
    crewSize: z.number().int().min(2).max(EVENT_LIMITS.maxCrewSize).default(EVENT_LIMITS.defaultCrewSize),
    /** False: the host runs the event without playing in a crew. */
    hostPlays: z.boolean().default(true),
  })
  .strict();
export type CreateEventRequest = z.infer<typeof CreateEventRequest>;

/** Host, before the start: put one person in another crew. */
export const MoveMemberRequest = z
  .object({
    userId: z.string().min(1).max(64),
    crew: z.number().int().min(0).max(39),
  })
  .strict();
export type MoveMemberRequest = z.infer<typeof MoveMemberRequest>;

export const EventStatus = z.enum(['lobby', 'running', 'finished', 'closed']);
export type EventStatus = z.infer<typeof EventStatus>;

/** How one crew's game is going, as its game module sees it (see docs/events-plan.md#ranking). */
export interface EventStanding {
  finished: boolean;
  /** Null while playing. */
  won: boolean | null;
  /** Higher is better among crews with the same result. */
  score: number;
  /** One line for the board, e.g. "Shift 3 · hull 64%". */
  label: string;
  /** How far through the game, 0–1 (for the board's progress bar). */
  progress: number;
  /** When the game ended (ISO), for "faster" tie-breaks. */
  finishedAt: string | null;
}

export interface EventMemberView {
  userId: string;
  displayName: string;
  /** Null: not in a crew (yet). */
  crew: number | null;
}

export interface EventCrewView {
  index: number;
  name: string;
  members: EventMemberView[];
  /** The crew's game, once the event has started. */
  gameId: string | null;
  gameStatus: 'lobby' | 'active' | 'finished' | 'closed' | null;
  standing: EventStanding | null;
  /** 1 = best, once ranked (V2). */
  rank: number | null;
}

export interface EventView {
  id: string;
  name: string;
  gameType: GameType;
  status: EventStatus;
  hostUserId: string;
  hostName: string;
  hostPlays: boolean;
  crewSize: number;
  /** Crew size limits for this game on this server. */
  minCrew: number;
  maxCrew: number;
  maxMembers: number;
  members: EventMemberView[];
  crews: EventCrewView[];
  me: { isMember: boolean; isHost: boolean; crew: number | null; gameId: string | null };
  createdAt: string;
}

export interface EventSummary {
  id: string;
  name: string;
  gameType: GameType;
  status: EventStatus;
  hostName: string;
  memberCount: number;
  isMember: boolean;
  createdAt: string;
}
