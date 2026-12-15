import { AdminLoginRequest, ChangeAdminPasswordRequest, DevLoginRequest, type AdminStatus, type AuthConfig, type Me } from '@chaos-club/shared-contracts';
import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../context.js';
import { AppError } from '../errors.js';
import { clearSessionCookie, setSessionCookie } from './http.js';
import { SESSION_COOKIE } from './sessions.js';

/**
 * Identity endpoints. Company SSO (OIDC Authorization Code + PKCE) will be added as another
 * login route that ends in the same `sessions.create` call; everything downstream only sees
 * the session cookie.
 */
export function registerAuthRoutes(app: FastifyInstance, ctx: AppContext): void {
  const secure = ctx.config.tls !== null;

  app.get('/api/auth/config', async (): Promise<AuthConfig> => ({ devAuthEnabled: ctx.config.devAuthEnabled, adminOnlyCreate: ctx.config.adminOnlyCreate }));
  const me = (user: { id: string; displayName: string }): Me => ({ ...user, isAdmin: ctx.admin.isAdmin(user.id) });

  app.post('/api/auth/dev-login', async (req, reply): Promise<Me> => {
    if (!ctx.config.devAuthEnabled) throw new AppError('forbidden', 'Development login is disabled');
    const { displayName } = DevLoginRequest.parse(req.body);
    if (ctx.admin.isReservedName(displayName)) throw new AppError('forbidden', 'That name is the admin’s. Pick another, or use the admin sign-in.');
    // Dev login trusts the typed name. It exists for local testing only (CHAOS_DEV_AUTH=true).
    const user = ctx.users.upsertBySubject(`dev:${displayName.toLowerCase()}`, displayName);
    ctx.sessions.destroy(req.cookies[SESSION_COOKIE]);
    const session = ctx.sessions.create(user.id);
    setSessionCookie(reply, session.id, ctx.config.sessionTtlMs, secure);
    return me(user);
  });

  /** The admin signs in with a name and password (the only account with one). */
  app.post('/api/auth/admin-login', async (req, reply): Promise<Me> => {
    const { name, password } = AdminLoginRequest.parse(req.body);
    const user = ctx.admin.verify(name, password);
    if (!user) {
      // A little friction against guessing; there is no lockout to lock the real admin out.
      await new Promise((r) => setTimeout(r, 500));
      throw new AppError('unauthenticated', 'Wrong admin name or password');
    }
    ctx.sessions.destroy(req.cookies[SESSION_COOKIE]);
    const session = ctx.sessions.create(user.id);
    setSessionCookie(reply, session.id, ctx.config.sessionTtlMs, secure);
    return me(user);
  });

  app.get('/api/admin/status', async (req): Promise<AdminStatus> => {
    const user = ctx.requireUser(req);
    if (!ctx.admin.isAdmin(user.id)) throw new AppError('forbidden', 'Only the admin can see this');
    return ctx.admin.status();
  });

  app.post('/api/admin/password', async (req): Promise<AdminStatus> => {
    const user = ctx.requireUser(req);
    if (!ctx.admin.isAdmin(user.id)) throw new AppError('forbidden', 'Only the admin can change the admin password');
    const { current, next } = ChangeAdminPasswordRequest.parse(req.body);
    if (!ctx.admin.changePassword(current, next)) throw new AppError('forbidden', 'The current password is wrong');
    return ctx.admin.status();
  });

  app.get('/api/auth/me', async (req): Promise<Me> => me(ctx.requireUser(req)));

  app.post('/api/auth/logout', async (req, reply) => {
    ctx.sessions.destroy(req.cookies[SESSION_COOKIE]);
    clearSessionCookie(reply, secure);
    return { ok: true };
  });
}
