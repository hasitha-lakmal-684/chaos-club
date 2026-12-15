import type {
  BridgeInfo,
  MyAgentStatus,
  GameAiUsage,
  PairingCodeResponse,
  PairResponse,
  PlayerTaskView,
  SharedFinding,
} from '@chaos-club/shared-contracts';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../context.js';
import { notFound } from '../errors.js';
import { GameParams } from '../lobby/routes.js';

const BridgeParams = z.object({ bridgeId: z.string().uuid() });
const TaskParams = GameParams.extend({ taskId: z.string().uuid() });

export function registerAgentRoutes(app: FastifyInstance, ctx: AppContext): void {
  // --- pairing & bridge management -------------------------------------------------

  /**
   * Your own agent's status, for the home page (outside any game), and whether it runs on the host
   * computer: the admin's agent writes the AI games only from there.
   */
  app.get('/api/bridges/status', async (req): Promise<MyAgentStatus> => {
    const user = ctx.requireUser(req);
    return { ...ctx.bridges.summary(user.id), onServerMachine: ctx.bridges.get(user.id)?.onServerMachine ?? false };
  });

  app.post('/api/bridges/pairing-codes', async (req, reply): Promise<PairingCodeResponse> => {
    const user = ctx.requireUser(req);
    reply.status(201);
    return ctx.pairing.createCode(user.id);
  });

  /** Called by the bridge CLI, not the browser. Authenticated by the pairing code itself. */
  app.post('/api/bridges/pair', async (req, reply): Promise<PairResponse> => {
    const res = ctx.pairing.pair(req.body, req.ip);
    reply.status(201);
    return res;
  });

  app.get('/api/bridges', async (req): Promise<BridgeInfo[]> => {
    const user = ctx.requireUser(req);
    return ctx.pairing.list(user.id).map((b) => {
      const live = ctx.bridges.isOnline(b.id);
      return {
        id: b.id,
        name: b.name,
        createdAt: new Date(b.createdAt).toISOString(),
        lastSeenAt: b.lastSeenAt === null ? null : new Date(b.lastSeenAt).toISOString(),
        online: live !== null,
        status: live?.status ?? null,
      };
    });
  });

  app.delete('/api/bridges/:bridgeId', async (req) => {
    const user = ctx.requireUser(req);
    const { bridgeId } = BridgeParams.parse(req.params);
    if (!ctx.pairing.revoke(user.id, bridgeId)) throw notFound('Bridge');
    ctx.bridges.disconnectBridge(bridgeId);
    return { ok: true };
  });

  // --- tasks -------------------------------------------------------------------------

  app.post('/api/games/:gameId/survey', async (req, reply) => {
    const user = ctx.requireUser(req);
    const { gameId } = GameParams.parse(req.params);
    reply.status(201);
    return ctx.tasks.dispatchSurvey(gameId, user.id);
  });

  app.get('/api/games/:gameId/tasks/mine', async (req): Promise<PlayerTaskView[]> => {
    const user = ctx.requireUser(req);
    const { gameId } = GameParams.parse(req.params);
    return ctx.tasks.listMine(gameId, user.id);
  });

  app.post('/api/games/:gameId/tasks/:taskId/manual', async (req): Promise<PlayerTaskView> => {
    const user = ctx.requireUser(req);
    const { gameId, taskId } = TaskParams.parse(req.params);
    return ctx.tasks.submitManual(gameId, taskId, user.id, req.body);
  });

  app.post('/api/games/:gameId/tasks/:taskId/share', async (req): Promise<SharedFinding> => {
    const user = ctx.requireUser(req);
    const { gameId, taskId } = TaskParams.parse(req.params);
    return ctx.tasks.share(gameId, taskId, user.id);
  });

  app.get('/api/games/:gameId/findings', async (req): Promise<SharedFinding[]> => {
    const user = ctx.requireUser(req);
    const { gameId } = GameParams.parse(req.params);
    return ctx.tasks.listShared(gameId, user.id);
  });

  /** AI usage for the whole game, the same for every member. */
  app.get('/api/games/:gameId/ai-usage', async (req): Promise<GameAiUsage> => {
    const user = ctx.requireUser(req);
    const { gameId } = GameParams.parse(req.params);
    return ctx.aiUsage.forMember(gameId, user.id);
  });
}
