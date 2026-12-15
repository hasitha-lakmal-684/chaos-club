import { and, eq, gt, lt } from 'drizzle-orm';
import type { Db } from '../persistence/db.js';
import { sessions, users } from '../persistence/schema.js';
import { randomToken, sha256 } from './crypto.js';
import type { User } from './users.js';

export const SESSION_COOKIE = 'cc_session';

/** Browser sessions. Only a hash of the session id is stored. */
export class SessionService {
  constructor(
    private readonly db: Db,
    private readonly ttlMs: number,
    private readonly now: () => number,
  ) {}

  create(userId: string): { id: string; expiresAt: number } {
    const id = randomToken();
    const now = this.now();
    const expiresAt = now + this.ttlMs;
    this.db.insert(sessions).values({ idHash: sha256(id), userId, createdAt: now, expiresAt }).run();
    return { id, expiresAt };
  }

  /** Returns the session's user, extending the session (sliding expiry). */
  resolve(sessionId: string | undefined): User | null {
    if (!sessionId || sessionId.length > 100) return null;
    const now = this.now();
    const idHash = sha256(sessionId);
    const row = this.db
      .select({ id: users.id, displayName: users.displayName, expiresAt: sessions.expiresAt })
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .where(and(eq(sessions.idHash, idHash), gt(sessions.expiresAt, now)))
      .get();
    if (!row) return null;
    // Only write when at least a minute has passed, to avoid a write per request.
    if (row.expiresAt - now < this.ttlMs - 60_000) {
      this.db.update(sessions).set({ expiresAt: now + this.ttlMs }).where(eq(sessions.idHash, idHash)).run();
    }
    return { id: row.id, displayName: row.displayName };
  }

  destroy(sessionId: string | undefined): void {
    if (!sessionId) return;
    this.db.delete(sessions).where(eq(sessions.idHash, sha256(sessionId))).run();
  }

  purgeExpired(): void {
    this.db.delete(sessions).where(lt(sessions.expiresAt, this.now())).run();
  }
}
