import { lt } from 'drizzle-orm';
import type { Db } from '../persistence/db.js';
import { connectionEvents, hostSamples } from '../persistence/schema.js';

const RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Lightweight pilot metrics: connection churn and host resource samples. Contains no
 * credentials or content, only user ids, timestamps and numbers. Kept for 30 days.
 */
export class MetricsService {
  private timer: NodeJS.Timeout | null = null;
  private lastCpu = process.cpuUsage();
  private lastAt = Date.now();

  constructor(
    private readonly db: Db,
    private readonly now: () => number,
  ) {}

  connection(kind: 'play' | 'bridge', userId: string, event: 'connect' | 'disconnect', reason: string | null = null): void {
    try {
      this.db.insert(connectionEvents).values({ kind, userId, event, reason, at: this.now() }).run();
    } catch {
      /* metrics must never break gameplay */
    }
  }

  /** Samples memory/CPU every `intervalMs`. `sockets` reports the current connection count. */
  startSampling(intervalMs: number, sockets: () => number): void {
    this.timer = setInterval(() => this.sample(sockets()), intervalMs);
    this.timer.unref();
  }

  sample(sockets: number): void {
    try {
      const at = this.now();
      const cpu = process.cpuUsage(this.lastCpu);
      const elapsedMs = Math.max(1, Date.now() - this.lastAt);
      this.lastCpu = process.cpuUsage();
      this.lastAt = Date.now();
      const mem = process.memoryUsage();
      this.db
        .insert(hostSamples)
        .values({
          at,
          rssMb: Math.round(mem.rss / 1048576),
          heapMb: Math.round(mem.heapUsed / 1048576),
          cpuPct: Math.round(((cpu.user + cpu.system) / 1000 / elapsedMs) * 100),
          sockets,
        })
        .onConflictDoNothing()
        .run();
      this.db.delete(connectionEvents).where(lt(connectionEvents.at, at - RETENTION_MS)).run();
      this.db.delete(hostSamples).where(lt(hostSamples.at, at - RETENTION_MS)).run();
    } catch {
      /* metrics must never break gameplay */
    }
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}
