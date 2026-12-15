import {
  BRIDGE_NAMESPACE,
  SOCKET_ERRORS,
  TaskCancel,
  type AgentResult,
  type AgentStatus,
  type BridgeClientToServer,
  type BridgeServerToClient,
} from '@chaos-club/shared-contracts';
import { io, type Socket } from 'socket.io-client';
import type { AgentProvider } from '../providers/types.js';
import { TaskExecutor, type ExecutorOptions } from '../task-executor/executor.js';

export interface BridgeClientOptions {
  host: string;
  token: string;
  provider: AgentProvider;
  executor?: ExecutorOptions;
  log?: (msg: string) => void;
  /** How often to re-check provider availability while connected. */
  statusIntervalMs?: number;
  reconnectionDelayMs?: number;
}

export type StopReason = 'stopped' | 'unauthenticated' | 'revoked' | 'superseded';

/**
 * Keeps an outbound connection to the game host, reports provider availability, and feeds
 * assigned tasks to the executor. The host never connects to the laptop.
 */
export class BridgeClient {
  private socket: Socket<BridgeServerToClient, BridgeClientToServer> | null = null;
  private readonly executor: TaskExecutor;
  private readonly log: (msg: string) => void;
  private statusTimer: NodeJS.Timeout | null = null;
  private lastStatus: string | null = null;
  private resolveStopped: ((reason: StopReason) => void) | null = null;
  private stopping = false;
  readonly stopped: Promise<StopReason>;

  constructor(private readonly opts: BridgeClientOptions) {
    this.log = opts.log ?? (() => undefined);
    this.executor = new TaskExecutor(opts.provider, (r) => this.sendResult(r), { log: this.log, ...opts.executor });
    this.stopped = new Promise((resolve) => (this.resolveStopped = resolve));
  }

  start(): void {
    const socket: Socket<BridgeServerToClient, BridgeClientToServer> = io(`${this.opts.host}${BRIDGE_NAMESPACE}`, {
      auth: { token: this.opts.token },
      transports: ['websocket'],
      reconnectionDelay: this.opts.reconnectionDelayMs ?? 1000,
      reconnectionDelayMax: 10_000,
    });
    this.socket = socket;

    socket.on('connect', () => {
      this.log('Connected to game host');
      this.lastStatus = null;
      void this.reportStatus();
    });
    socket.on('bridge:welcome', (info) => this.log(`Paired as ${info.displayName}. Waiting for tasks...`));
    socket.on('task:assign', (task) => this.executor.submit(task));
    socket.on('task:cancel', (raw) => {
      const parsed = TaskCancel.safeParse(raw);
      if (parsed.success) this.executor.cancel(parsed.data.taskId, parsed.data.reason);
    });
    socket.on('bridge:closing', ({ reason }) => {
      if (reason === SOCKET_ERRORS.revoked) {
        this.log('This bridge was disconnected from the game (revoked in the browser). Pair again to reconnect.');
        void this.stop('revoked');
      } else if (reason === SOCKET_ERRORS.superseded) {
        this.log('Another bridge for your player connected; this one is stepping aside.');
        void this.stop('superseded');
      }
    });
    socket.on('disconnect', (reason) => {
      if (reason === 'io client disconnect' || this.stopping) return;
      this.log(`Disconnected (${reason}); reconnecting...`);
      // Socket.IO retries dropped connections by itself, but not one the host closed on purpose
      // (e.g. a clean host restart). Revocation and supersession stop the bridge before this.
      if (reason === 'io server disconnect') {
        setTimeout(() => {
          if (!this.stopping) socket.connect();
        }, this.opts.reconnectionDelayMs ?? 1000).unref();
      }
    });
    socket.on('connect_error', (err) => {
      if (err.message === SOCKET_ERRORS.unauthenticated) {
        this.log('The game host rejected this bridge token. Run "pair" again with a new code.');
        void this.stop('unauthenticated');
      } else {
        this.log(`Cannot reach game host (${err.message}); retrying...`);
      }
    });

    this.statusTimer = setInterval(() => void this.reportStatus(), this.opts.statusIntervalMs ?? 60_000);
    this.statusTimer.unref();
  }

  async stop(reason: StopReason = 'stopped'): Promise<void> {
    this.stopping = true;
    if (this.statusTimer) clearInterval(this.statusTimer);
    this.statusTimer = null;
    await this.executor.dispose();
    this.socket?.disconnect();
    this.socket = null;
    await this.opts.provider.dispose();
    this.resolveStopped?.(reason);
    this.resolveStopped = null;
  }

  /** For tests: resolves when all running tasks and result sends are done. */
  idle(): Promise<void> {
    return this.executor.idle();
  }

  private async reportStatus(): Promise<void> {
    let status: AgentStatus;
    try {
      status = await this.opts.provider.checkAvailability();
    } catch (err) {
      status = { providerId: this.opts.provider.id, available: false, detail: `Check failed: ${(err as Error).message}`.slice(0, 200) };
    }
    const key = JSON.stringify(status);
    if (key === this.lastStatus || !this.socket?.connected) return;
    this.lastStatus = key;
    this.socket.emit('bridge:status', status);
    this.log(status.available ? `Agent ready (${status.providerId})` : `Agent unavailable: ${status.detail ?? 'unknown'}`);
  }

  private async sendResult(result: AgentResult): Promise<void> {
    const socket = this.socket;
    if (!socket) return;
    try {
      // Socket.IO buffers while disconnected; if the ack never comes, the host re-delivers the
      // task on reconnect and the executor re-sends this cached result.
      const ack = await socket.timeout(10_000).emitWithAck('task:result', result);
      if (ack.outcome === 'rejected') this.log(`Host rejected result for ${result.taskId.slice(0, 8)}: ${ack.reason ?? ''}`);
    } catch {
      this.log(`No acknowledgement for ${result.taskId.slice(0, 8)}; will re-send if the host asks again`);
    }
  }
}
