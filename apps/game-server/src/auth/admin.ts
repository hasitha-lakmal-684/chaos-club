import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { Db } from '../persistence/db.js';
import { adminAccount, users } from '../persistence/schema.js';
import type { User } from './users.js';
import type { UserService } from './users.js';

/** The admin's user row is found by this auth subject (players' are `dev:<name>`). */
export const ADMIN_SUBJECT = 'admin';

export interface AdminDefaults {
  name: string;
  password: string;
}

/** The out-of-the-box admin login. Shown in SETUP.md; the host's console warns until it is changed. */
export const DEFAULT_ADMIN: AdminDefaults = { name: 'admin', password: 'chaosclub' };

/** Minimum length of a new admin password. */
export const MIN_ADMIN_PASSWORD = 8;

function hash(password: string, salt: string): string {
  return scryptSync(password, salt, 64).toString('hex');
}

/**
 * The one admin account. Players sign in with a name and no password; the admin signs in with a
 * name and a password (scrypt-hashed in the game database) and is the only one who can create
 * games and events when the host turns that on (`CHAOS_ADMIN_ONLY_CREATE`).
 */
export class AdminService {
  constructor(
    private readonly db: Db,
    private readonly users: UserService,
    private readonly now: () => number,
  ) {}

  /** Creates the account with the default name and password the first time the host starts. */
  ensure(defaults: AdminDefaults = DEFAULT_ADMIN): void {
    if (this.row()) return;
    const salt = randomBytes(16).toString('hex');
    this.db.insert(adminAccount).values({ id: 1, name: defaults.name, passwordHash: hash(defaults.password, salt), salt, isDefault: true, updatedAt: this.now() }).run();
  }

  /** The admin's name, and whether the default password is still in use. */
  status(): { name: string; isDefault: boolean } {
    const r = this.row()!;
    return { name: r.name, isDefault: r.isDefault };
  }

  /** Is this name the admin's (or "admin")? Players can't sign in under it. */
  isReservedName(name: string): boolean {
    const n = name.trim().toLowerCase();
    return n === 'admin' || n === (this.row()?.name ?? DEFAULT_ADMIN.name).toLowerCase();
  }

  /** Checks a name and password; the admin's user on success, null otherwise. */
  verify(name: string, password: string): User | null {
    const r = this.row();
    if (!r) return null;
    const expected = Buffer.from(r.passwordHash, 'hex');
    const actual = Buffer.from(hash(password, r.salt), 'hex');
    const ok = timingSafeEqual(expected, actual) && name.trim().toLowerCase() === r.name.toLowerCase();
    return ok ? this.users.upsertBySubject(ADMIN_SUBJECT, r.name) : null;
  }

  /** Changes the password (the current one must be right). False: the current password is wrong. */
  changePassword(current: string, next: string): boolean {
    const r = this.row()!;
    if (!timingSafeEqual(Buffer.from(r.passwordHash, 'hex'), Buffer.from(hash(current, r.salt), 'hex'))) return false;
    const salt = randomBytes(16).toString('hex');
    this.db.update(adminAccount).set({ passwordHash: hash(next, salt), salt, isDefault: false, updatedAt: this.now() }).where(eq(adminAccount.id, 1)).run();
    return true;
  }

  isAdmin(userId: string): boolean {
    const row = this.db.select({ subject: users.subject }).from(users).where(eq(users.id, userId)).get();
    return row?.subject === ADMIN_SUBJECT;
  }

  private row() {
    return this.db.select().from(adminAccount).where(eq(adminAccount.id, 1)).get() ?? null;
  }
}
