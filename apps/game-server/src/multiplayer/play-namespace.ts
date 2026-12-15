import { WatchGameRequest, SOCKET_ERRORS, type Ack, type LobbySnapshot } from '@chaos-club/shared-contracts';
import type { FastifyInstance } from 'fastify';
import { z, ZodError } from 'zod';
import { SESSION_COOKIE } from '../auth/sessions.js';
import type { User } from '../auth/users.js';
import type { AppContext } from '../context.js';
import { AppError } from '../errors.js';
import { eventRoom, gameRoom, userRoom, type PlayNamespace } from './broadcaster.js';

const EventWatch = z.object({ eventId: z.string().uuid() });

interface PlaySocketData {
  user: User;
  watching: Set<string>;
}

/**
 * Browser connections. Authenticated by the same session cookie as HTTP, and only from
 * allowed origins (blocks cross-site WebSocket hijacking).
 */
export function setupPlayNamespace(nsp: PlayNamespace, app: FastifyInstance, ctx: AppContext): void {
  const allowedOrigins = new Set(ctx.config.allowedOrigins);

  nsp.use((socket, next) => {
    const origin = socket.handshake.headers.origin;
    if (!origin || !allowedOrigins.has(origin)) return next(new Error(SOCKET_ERRORS.forbiddenOrigin));
    const cookies = app.parseCookie(socket.handshake.headers.cookie ?? '');
    const user = ctx.sessions.resolve(cookies[SESSION_COOKIE]);
    if (!user) return next(new Error(SOCKET_ERRORS.unauthenticated));
    const data: PlaySocketData = { user, watching: new Set() };
    socket.data = data;
    next();
  });

  nsp.on('connection', (socket) => {
    const data = socket.data as PlaySocketData;
    const { user } = data;
    void socket.join(userRoom(user.id));
    ctx.metrics.connection('play', user.id, 'connect');

    socket.on('lobby:watch', (raw, ack) => {
      const reply = typeof ack === 'function' ? ack : () => undefined;
      try {
        const { gameId } = WatchGameRequest.parse(raw);
        ctx.lobby.requireMember(gameId, user.id);
        if (!data.watching.has(gameId)) {
          data.watching.add(gameId);
          void socket.join(gameRoom(gameId));
          ctx.presence.add(gameId, user.id);
        }
        const snapshot = ctx.broadcaster.snapshot(gameId, user.id);
        reply({ ok: true, data: snapshot } satisfies Ack<LobbySnapshot>);
      } catch (err) {
        reply(toAckError(err));
      }
    });

    socket.on('lobby:unwatch', (raw) => {
      const parsed = WatchGameRequest.safeParse(raw);
      if (!parsed.success || !data.watching.delete(parsed.data.gameId)) return;
      void socket.leave(gameRoom(parsed.data.gameId));
      ctx.presence.remove(parsed.data.gameId, user.id);
    });

    socket.on('event:watch', async (raw, ack) => {
      const parsed = EventWatch.safeParse(raw);
      if (parsed.success) await socket.join(eventRoom(parsed.data.eventId));
      if (typeof ack === 'function') ack({ ok: parsed.success });
    });

    socket.on('event:unwatch', (raw) => {
      const parsed = EventWatch.safeParse(raw);
      if (parsed.success) void socket.leave(eventRoom(parsed.data.eventId));
    });

    socket.on('disconnect', (reason) => {
      ctx.metrics.connection('play', user.id, 'disconnect', reason);
      for (const gameId of data.watching) ctx.presence.remove(gameId, user.id);
      data.watching.clear();
    });
  });
}

function toAckError(err: unknown): Ack<never> {
  if (err instanceof AppError) return { ok: false, error: { code: err.code, message: err.message } };
  if (err instanceof ZodError) return { ok: false, error: { code: 'bad_request', message: 'Invalid request' } };
  return { ok: false, error: { code: 'internal', message: 'Something went wrong' } };
}
