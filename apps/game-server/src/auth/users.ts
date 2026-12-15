import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { Db } from '../persistence/db.js';
import { users } from '../persistence/schema.js';

export interface User {
  id: string;
  displayName: string;
}

export class UserService {
  constructor(
    private readonly db: Db,
    private readonly now: () => number,
  ) {}

  /** Finds the user for an auth-provider subject, creating it on first login. */
  upsertBySubject(subject: string, displayName: string): User {
    return this.db.transaction((tx) => {
      const existing = tx.select().from(users).where(eq(users.subject, subject)).get();
      if (existing) {
        if (existing.displayName !== displayName) {
          tx.update(users).set({ displayName }).where(eq(users.id, existing.id)).run();
        }
        return { id: existing.id, displayName };
      }
      const user = { id: randomUUID(), subject, displayName, createdAt: this.now() };
      tx.insert(users).values(user).run();
      return { id: user.id, displayName };
    });
  }

  get(id: string): User | null {
    const row = this.db.select({ id: users.id, displayName: users.displayName }).from(users).where(eq(users.id, id)).get();
    return row ?? null;
  }
}
