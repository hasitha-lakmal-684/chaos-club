import { asc, eq, sql } from 'drizzle-orm';
import type { EngineEventType } from '../games/alien-survival/engine.js';
import type { OmegaEventType } from '../games/omega/engine.js';
import type { EngineEventType as EngineRoomEventType } from '../games/engine-room/engine.js';
import type { InterrogationEventType } from '../games/interrogation/engine.js';
import type { CreatureEventType } from '../games/creature-lab/engine.js';
import type { LaunchEventType } from '../games/launch-night/engine.js';
import type { SpecEventType } from '../games/spec-telephone/engine.js';
import type { IncidentEventType } from '../games/incident/engine.js';
import type { ShipItEventType } from '../games/ship-it/engine.js';
import type { DbOrTx } from './db.js';
import { gameEvents, games } from './schema.js';

export type GameEventType =
  | 'game.created'
  | 'player.joined'
  | 'player.left'
  | 'host.changed'
  | 'game.started'
  | 'game.closed'
  | 'game.removed'
  | 'survey.dispatched'
  | 'task.completed'
  | 'task.failed'
  | 'finding.shared'
  | 'game.finished'
  | 'briefing.requested'
  | 'narration.requested'
  | 'feedback.given'
  | 'omega.requested'
  | EngineEventType
  | OmegaEventType
  | EngineRoomEventType
  | InterrogationEventType
  | CreatureEventType
  | LaunchEventType
  | SpecEventType
  | IncidentEventType
  | ShipItEventType;

/**
 * Appends an event with the game's next sequence number. Must be called inside the same
 * transaction as the state change it describes, so state and history never diverge.
 */
export function appendEvent(
  tx: DbOrTx,
  gameId: string,
  type: GameEventType,
  actorUserId: string | null,
  payload: Record<string, unknown>,
  now: number,
): number {
  const row = tx
    .update(games)
    .set({ lastSeq: sql`${games.lastSeq} + 1`, updatedAt: now })
    .where(eq(games.id, gameId))
    .returning({ seq: games.lastSeq })
    .get();
  if (!row) throw new Error(`appendEvent: game ${gameId} not found`);
  tx.insert(gameEvents).values({ gameId, seq: row.seq, type, actorUserId, payload, createdAt: now }).run();
  return row.seq;
}

export function listEvents(db: DbOrTx, gameId: string) {
  return db.select().from(gameEvents).where(eq(gameEvents.gameId, gameId)).orderBy(asc(gameEvents.seq)).all();
}
