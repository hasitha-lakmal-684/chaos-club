import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';

/**
 * Local bridge credentials. This is the bridge's own token for the game host — never any AI
 * provider credential. Stored in the user's home directory with owner-only permissions.
 */
export const BridgeCredentials = z.object({
  host: z.string().url(),
  bridgeId: z.string().uuid(),
  token: z.string().min(20),
  displayName: z.string(),
  bridgeName: z.string(),
  pairedAt: z.string(),
});
export type BridgeCredentials = z.infer<typeof BridgeCredentials>;

export class TokenStore {
  readonly file: string;

  constructor(readonly dir: string = process.env['CHAOS_BRIDGE_HOME'] ?? join(homedir(), '.chaos-club')) {
    this.file = join(dir, 'bridge.json');
  }

  load(): BridgeCredentials | null {
    if (!existsSync(this.file)) return null;
    const parsed = BridgeCredentials.safeParse(JSON.parse(readFileSync(this.file, 'utf8')));
    return parsed.success ? parsed.data : null;
  }

  save(creds: BridgeCredentials): void {
    mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    writeFileSync(this.file, JSON.stringify(creds, null, 2), { encoding: 'utf8', mode: 0o600 });
    // mode is ignored when the file already exists; enforce it (no-op on Windows, where the
    // user profile directory is already private to the user).
    try {
      chmodSync(this.file, 0o600);
    } catch {
      /* best effort */
    }
  }

  clear(): void {
    rmSync(this.file, { force: true });
  }
}
