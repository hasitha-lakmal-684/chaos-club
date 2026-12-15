import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { AppError } from '../errors.js';
import { SESSION_COOKIE, type SessionService } from './sessions.js';
import type { User } from './users.js';

const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * CSRF defence for cookie-authenticated requests: any state-changing request that carries a
 * session cookie must come from an allowed Origin. Requests without the cookie (e.g. the agent
 * bridge using a bearer token) carry no ambient credentials and are not subject to CSRF.
 * Combined with SameSite=Lax cookies and JSON-only bodies this blocks cross-site form posts.
 */
export function registerCsrfGuard(app: FastifyInstance, allowedOrigins: string[]): void {
  const allowed = new Set(allowedOrigins);
  app.addHook('onRequest', async (req) => {
    if (!UNSAFE_METHODS.has(req.method)) return;
    if (!req.cookies[SESSION_COOKIE]) return;
    const origin = req.headers.origin;
    if (!origin || !allowed.has(origin)) {
      throw new AppError('forbidden', 'Request origin not allowed');
    }
  });
}

export function makeRequireUser(sessions: SessionService) {
  return function requireUser(req: FastifyRequest): User {
    const user = sessions.resolve(req.cookies[SESSION_COOKIE]);
    if (!user) throw new AppError('unauthenticated', 'Please sign in');
    return user;
  };
}

export function setSessionCookie(reply: FastifyReply, id: string, ttlMs: number, secure: boolean): void {
  reply.setCookie(SESSION_COOKIE, id, {
    httpOnly: true,
    sameSite: 'lax',
    secure,
    path: '/',
    maxAge: Math.floor(ttlMs / 1000),
  });
}

export function clearSessionCookie(reply: FastifyReply, secure: boolean): void {
  reply.clearCookie(SESSION_COOKIE, { httpOnly: true, sameSite: 'lax', secure, path: '/' });
}
