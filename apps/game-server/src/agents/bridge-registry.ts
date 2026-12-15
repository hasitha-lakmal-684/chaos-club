import type {
  AgentStatus,
  AgentStatusSummary,
  BridgeClientToServer,
  BridgeServerToClient,
} from '@chaos-club/shared-contracts';
import { SOCKET_ERRORS } from '@chaos-club/shared-contracts';
import type { Socket } from 'socket.io';

export type BridgeSocketLike = Socket<BridgeClientToServer, BridgeServerToClient>;

export interface ConnectedBridge {
  bridgeId: string;
  socket: BridgeSocketLike;
  status: AgentStatus | null;
  /** Connected from the machine the game server runs on (decided from the peer address). */
  onServerMachine: boolean;
}

/** Decides from a bridge connection's peer address whether it runs on the server's machine. */
export type ServerMachineCheck = (address: string | undefined, userId: string) => boolean;

/**
 * Live bridge connections, at most one per player. A newer connection supersedes an older one
 * (e.g. the player paired a second laptop), so task delivery is never ambiguous.
 */
export class BridgeRegistry {
  private readonly byUser = new Map<string, ConnectedBridge>();

  constructor(
    private readonly onChange: (userId: string) => void,
    private readonly isServerMachine: ServerMachineCheck,
  ) {}

  register(userId: string, bridgeId: string, socket: BridgeSocketLike): void {
    const previous = this.byUser.get(userId);
    const onServerMachine = this.isServerMachine(socket.handshake?.address, userId);
    this.byUser.set(userId, { bridgeId, socket, status: null, onServerMachine });
    if (previous && previous.socket.id !== socket.id) {
      previous.socket.emit('bridge:closing', { reason: SOCKET_ERRORS.superseded });
      previous.socket.disconnect(true);
    }
    this.onChange(userId);
  }

  unregister(userId: string, socketId: string): void {
    const current = this.byUser.get(userId);
    if (current?.socket.id !== socketId) return;
    this.byUser.delete(userId);
    this.onChange(userId);
  }

  setStatus(userId: string, socketId: string, status: AgentStatus): void {
    const current = this.byUser.get(userId);
    if (current?.socket.id !== socketId) return;
    current.status = status;
    this.onChange(userId);
  }

  get(userId: string): ConnectedBridge | null {
    return this.byUser.get(userId) ?? null;
  }

  /** A bridge that is connected and reports its provider as available. */
  getReady(userId: string): ConnectedBridge | null {
    const bridge = this.byUser.get(userId);
    return bridge?.status?.available ? bridge : null;
  }

  isOnline(bridgeId: string): ConnectedBridge | null {
    for (const b of this.byUser.values()) if (b.bridgeId === bridgeId) return b;
    return null;
  }

  disconnectBridge(bridgeId: string): void {
    for (const [userId, b] of this.byUser) {
      if (b.bridgeId === bridgeId) {
        this.byUser.delete(userId);
        b.socket.emit('bridge:closing', { reason: SOCKET_ERRORS.revoked });
        b.socket.disconnect(true);
        this.onChange(userId);
      }
    }
  }

  summary(userId: string): AgentStatusSummary {
    const b = this.byUser.get(userId);
    if (!b) return { bridgeConnected: false, providerId: null, available: false, detail: null };
    return {
      bridgeConnected: true,
      providerId: b.status?.providerId ?? null,
      available: b.status?.available ?? false,
      detail: b.status?.detail ?? null,
    };
  }

  disconnectAll(): void {
    for (const b of this.byUser.values()) b.socket.disconnect(true);
    this.byUser.clear();
  }
}
