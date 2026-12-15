interface Entry {
  sockets: number;
  offlineTimer: NodeJS.Timeout | null;
}

/**
 * Tracks which players are watching which games, derived purely from live socket connections.
 * A player stays online for `graceMs` after their last socket closes, so a page reload or a
 * brief network blip doesn't flicker their presence for everyone else.
 */
export class PresenceTracker {
  private readonly entries = new Map<string, Entry>();

  constructor(
    private readonly graceMs: number,
    private readonly onChange: (gameId: string) => void,
  ) {}

  add(gameId: string, userId: string): void {
    const key = keyOf(gameId, userId);
    const entry = this.entries.get(key);
    if (!entry) {
      this.entries.set(key, { sockets: 1, offlineTimer: null });
      this.onChange(gameId);
      return;
    }
    entry.sockets++;
    if (entry.offlineTimer) {
      clearTimeout(entry.offlineTimer);
      entry.offlineTimer = null;
    }
  }

  remove(gameId: string, userId: string): void {
    const key = keyOf(gameId, userId);
    const entry = this.entries.get(key);
    if (!entry || entry.sockets === 0) return;
    entry.sockets--;
    if (entry.sockets > 0) return;
    entry.offlineTimer = setTimeout(() => {
      const current = this.entries.get(key);
      if (current && current.sockets === 0) {
        this.entries.delete(key);
        this.onChange(gameId);
      }
    }, this.graceMs);
  }

  /** Immediately drops a player (e.g. they left the game). */
  forget(gameId: string, userId: string): void {
    const key = keyOf(gameId, userId);
    const entry = this.entries.get(key);
    if (!entry) return;
    if (entry.offlineTimer) clearTimeout(entry.offlineTimer);
    this.entries.delete(key);
    this.onChange(gameId);
  }

  isOnline(gameId: string, userId: string): boolean {
    return this.entries.has(keyOf(gameId, userId));
  }

  dispose(): void {
    for (const entry of this.entries.values()) if (entry.offlineTimer) clearTimeout(entry.offlineTimer);
    this.entries.clear();
  }
}

function keyOf(gameId: string, userId: string): string {
  return `${gameId}|${userId}`;
}
