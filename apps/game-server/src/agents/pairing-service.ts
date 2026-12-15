import { randomUUID } from 'node:crypto';
import { and, desc, eq, gt, isNull } from 'drizzle-orm';
import { PAIRING, PairRequest, type PairingCodeResponse, type PairResponse } from '@chaos-club/shared-contracts';
import { AppError } from '../errors.js';
import { randomPairingCode, randomToken, sha256 } from '../auth/crypto.js';
import type { Db } from '../persistence/db.js';
import { bridges, pairingCodes, users } from '../persistence/schema.js';

export interface BridgeIdentity {
  bridgeId: string;
  userId: string;
  displayName: string;
}

const PAIR_ATTEMPTS_PER_MINUTE = 10;

/**
 * Pairs a local agent bridge with a signed-in player:
 * browser asks for a short-lived single-use code, the player types it into the bridge, and the
 * bridge exchanges it for its own revocable bearer token. Codes and tokens are stored hashed.
 */
export class PairingService {
  private readonly attempts = new Map<string, number[]>();

  constructor(
    private readonly db: Db,
    private readonly now: () => number,
  ) {}

  createCode(userId: string): PairingCodeResponse {
    const now = this.now();
    const code = randomPairingCode();
    const expiresAt = now + PAIRING.codeTtlMs;
    this.db.transaction((tx) => {
      // One live code per player: issuing a new one invalidates the previous.
      tx.delete(pairingCodes).where(and(eq(pairingCodes.userId, userId), isNull(pairingCodes.usedAt))).run();
      tx.insert(pairingCodes).values({ codeHash: sha256(code), userId, createdAt: now, expiresAt }).run();
    });
    return { code: `${code.slice(0, 4)}-${code.slice(4)}`, expiresAt: new Date(expiresAt).toISOString() };
  }

  pair(input: unknown, clientKey: string): PairResponse {
    this.rateLimit(clientKey);
    const req = PairRequest.parse(input);
    const now = this.now();
    return this.db.transaction((tx) => {
      const codeHash = sha256(req.code);
      const claimed = tx
        .update(pairingCodes)
        .set({ usedAt: now })
        .where(and(eq(pairingCodes.codeHash, codeHash), isNull(pairingCodes.usedAt), gt(pairingCodes.expiresAt, now)))
        .returning({ userId: pairingCodes.userId })
        .get();
      if (!claimed) throw new AppError('unauthenticated', 'Invalid or expired pairing code');
      const user = tx.select({ displayName: users.displayName }).from(users).where(eq(users.id, claimed.userId)).get();
      if (!user) throw new AppError('unauthenticated', 'Invalid or expired pairing code');
      const token = randomToken();
      const bridgeId = randomUUID();
      tx.insert(bridges)
        .values({ id: bridgeId, userId: claimed.userId, name: req.bridgeName, tokenHash: sha256(token), createdAt: now })
        .run();
      return { bridgeId, token, displayName: user.displayName };
    });
  }

  authenticate(token: unknown): BridgeIdentity | null {
    if (typeof token !== 'string' || token.length < 20 || token.length > 100) return null;
    const row = this.db
      .select({ bridgeId: bridges.id, userId: bridges.userId, displayName: users.displayName })
      .from(bridges)
      .innerJoin(users, eq(users.id, bridges.userId))
      .where(and(eq(bridges.tokenHash, sha256(token)), isNull(bridges.revokedAt)))
      .get();
    return row ?? null;
  }

  touch(bridgeId: string): void {
    this.db.update(bridges).set({ lastSeenAt: this.now() }).where(eq(bridges.id, bridgeId)).run();
  }

  list(userId: string) {
    return this.db
      .select({ id: bridges.id, name: bridges.name, createdAt: bridges.createdAt, lastSeenAt: bridges.lastSeenAt })
      .from(bridges)
      .where(and(eq(bridges.userId, userId), isNull(bridges.revokedAt)))
      .orderBy(desc(bridges.createdAt))
      .all();
  }

  /** Returns false if the bridge doesn't exist, isn't the user's, or is already revoked. */
  revoke(userId: string, bridgeId: string): boolean {
    const res = this.db
      .update(bridges)
      .set({ revokedAt: this.now() })
      .where(and(eq(bridges.id, bridgeId), eq(bridges.userId, userId), isNull(bridges.revokedAt)))
      .run();
    return res.changes > 0;
  }

  private rateLimit(clientKey: string): void {
    const now = this.now();
    const recent = (this.attempts.get(clientKey) ?? []).filter((t) => now - t < 60_000);
    if (recent.length >= PAIR_ATTEMPTS_PER_MINUTE) {
      throw new AppError('rate_limited', 'Too many pairing attempts; wait a minute');
    }
    recent.push(now);
    this.attempts.set(clientKey, recent);
  }
}
