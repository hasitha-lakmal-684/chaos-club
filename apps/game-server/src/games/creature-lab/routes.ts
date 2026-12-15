import type { CreatureGalleryItem } from '@chaos-club/shared-contracts';
import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../../context.js';

/** Creature Lab's own routes (the game itself uses the shared /api/games/:id/* routes). */
export function registerCreatureRoutes(app: FastifyInstance, ctx: AppContext): void {
  /** Creatures from the Creature Lab games you played in, newest first. */
  app.get('/api/creature-lab/gallery', async (req): Promise<CreatureGalleryItem[]> => {
    const user = ctx.requireUser(req);
    return ctx.creatureLab.gallery(user.id);
  });
}
