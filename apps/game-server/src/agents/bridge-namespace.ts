import {
  AgentStatus,
  SOCKET_ERRORS,
  type BridgeClientToServer,
  type BridgeServerToClient,
  type ResultAck,
} from '@chaos-club/shared-contracts';
import type { Namespace } from 'socket.io';
import type { AppContext } from '../context.js';
import type { BridgeIdentity } from './pairing-service.js';

export type BridgeNamespace = Namespace<BridgeClientToServer, BridgeServerToClient>;

/**
 * Agent bridge connections, authenticated by the bearer token from pairing. A bridge can only
 * report its own status and submit results for tasks assigned to its own player.
 */
export function setupBridgeNamespace(nsp: BridgeNamespace, ctx: AppContext, log: (msg: string) => void): void {
  nsp.use((socket, next) => {
    const identity = ctx.pairing.authenticate((socket.handshake.auth as { token?: unknown } | undefined)?.token);
    if (!identity) return next(new Error(SOCKET_ERRORS.unauthenticated));
    socket.data = identity;
    next();
  });

  nsp.on('connection', (socket) => {
    const identity = socket.data as BridgeIdentity;
    ctx.pairing.touch(identity.bridgeId);
    ctx.metrics.connection('bridge', identity.userId, 'connect');
    ctx.bridges.register(identity.userId, identity.bridgeId, socket);
    socket.emit('bridge:welcome', { bridgeId: identity.bridgeId, displayName: identity.displayName });

    socket.on('bridge:status', (raw) => {
      const parsed = AgentStatus.safeParse(raw);
      if (!parsed.success) return;
      ctx.bridges.setStatus(identity.userId, socket.id, parsed.data);
      if (parsed.data.available) {
        ctx.tasks.deliverPending(identity.userId);
        ctx.games.providerReady(identity.userId);
      }
    });

    socket.on('task:result', (raw, ack) => {
      const reply = typeof ack === 'function' ? ack : () => undefined;
      let res: ResultAck;
      try {
        res = ctx.tasks.acceptResult(identity.userId, raw);
      } catch (err) {
        log(`task:result failed: ${(err as Error).message}`);
        res = { outcome: 'rejected', reason: 'server error' };
      }
      reply(res);
    });

    socket.on('disconnect', (reason) => {
      ctx.metrics.connection('bridge', identity.userId, 'disconnect', reason);
      ctx.pairing.touch(identity.bridgeId);
      ctx.bridges.unregister(identity.userId, socket.id);
    });
  });
}
