import type { EventSummary, EventView } from '@chaos-club/shared-contracts';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../context.js';
import { AppError } from '../errors.js';

const EventParams = z.object({ eventId: z.string().uuid() });

/** Events (docs/events-plan.md). Every change is pushed to the event's watchers as `event:changed`. */
export function registerEventRoutes(app: FastifyInstance, ctx: AppContext): void {
  const changed = (eventId: string) => {
    ctx.broadcaster.eventChanged(eventId);
    ctx.broadcaster.gamesChanged();
  };

  app.get('/api/events', async (req): Promise<EventSummary[]> => {
    const user = ctx.requireUser(req);
    return ctx.events.list(user.id, ctx.admin.isAdmin(user.id));
  });

  /** The admin removes any event with its crews' games (ended first if still going). */
  app.delete('/api/events/:eventId', async (req) => {
    const user = ctx.requireUser(req);
    if (!ctx.admin.isAdmin(user.id)) throw new AppError('forbidden', 'Only the admin can remove events');
    const { eventId } = EventParams.parse(req.params);
    for (const gameId of ctx.events.gameIdsOf(eventId)) {
      if (ctx.lobby.closeAsSystem(gameId, user.id, 'removed-by-admin')) {
        ctx.tasks.cancelOpenForGame(gameId, 'the admin removed the event');
        ctx.broadcaster.broadcast(gameId);
      }
    }
    ctx.events.remove(eventId, user.id);
    changed(eventId);
    ctx.broadcaster.gamesChanged();
    return { ok: true };
  });

  app.post('/api/events', async (req, reply): Promise<EventView> => {
    const user = ctx.requireUser(req);
    if (ctx.config.adminOnlyCreate && !ctx.admin.isAdmin(user.id)) throw new AppError('forbidden', 'Only the admin can create events. Join one when it opens.');
    const view = ctx.events.create(user.id, req.body);
    ctx.broadcaster.gamesChanged();
    reply.status(201);
    return view;
  });

  app.get('/api/events/:eventId', async (req): Promise<EventView> => {
    const user = ctx.requireUser(req);
    const { eventId } = EventParams.parse(req.params);
    return ctx.events.view(eventId, user.id);
  });

  const action = (path: string, run: (eventId: string, userId: string, body: unknown) => void) =>
    app.post(`/api/events/:eventId/${path}`, async (req): Promise<EventView> => {
      const user = ctx.requireUser(req);
      const { eventId } = EventParams.parse(req.params);
      run(eventId, user.id, req.body);
      changed(eventId);
      return ctx.events.view(eventId, user.id);
    });

  action('join', (id, u) => ctx.events.join(id, u));
  action('leave', (id, u) => ctx.events.leave(id, u));
  action('split', (id, u) => ctx.events.split(id, u));
  action('move', (id, u, body) => ctx.events.move(id, u, body));
  action('start', (id, u) => {
    for (const gameId of ctx.events.start(id, u)) ctx.broadcaster.broadcast(gameId);
  });
  action('end', (id, u) => {
    for (const gameId of ctx.events.end(id, u)) {
      ctx.tasks.cancelOpenForGame(gameId, 'the host ended the event');
      ctx.broadcaster.broadcast(gameId);
    }
  });
}
