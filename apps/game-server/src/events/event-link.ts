import { and, asc, eq, ne } from 'drizzle-orm';
import type { DbOrTx } from '../persistence/db.js';
import { events, games } from '../persistence/schema.js';

/**
 * Where a crew game sits in its event, for sharing the host's AI work across crews
 * (docs/events-plan.md#fairness-every-crew-plays-the-same-thing). The lead crew (crew 0) makes
 * the one design request; the other crews take whatever the lead ends up with.
 */
export interface EventLink {
  eventId: string;
  /** The event host: their bridge on the server machine does the AI work for every crew. */
  hostUserId: string;
  isLead: boolean;
  leadGameId: string | null;
  /** The other crews' games. */
  siblingIds: string[];
}

export function eventLinkOf(db: DbOrTx, gameId: string): EventLink | null {
  const game = db.select({ eventId: games.eventId, crew: games.crew }).from(games).where(eq(games.id, gameId)).get();
  if (!game?.eventId) return null;
  const event = db.select({ hostUserId: events.hostUserId }).from(events).where(eq(events.id, game.eventId)).get();
  if (!event) return null;
  const others = db
    .select({ id: games.id, crew: games.crew })
    .from(games)
    .where(and(eq(games.eventId, game.eventId), ne(games.id, gameId)))
    .orderBy(asc(games.crew))
    .all();
  const lead = game.crew === 0 ? gameId : (others.find((g) => g.crew === 0)?.id ?? null);
  return { eventId: game.eventId, hostUserId: event.hostUserId, isLead: lead === gameId, leadGameId: lead, siblingIds: others.map((g) => g.id) };
}
