import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  BRIDGE_NAMESPACE,
  PLAY_NAMESPACE,
  type BridgeClientToServer,
  type BridgeServerToClient,
  type GameSummary,
  type PlayClientToServer,
  type PlayServerToClient,
} from '@chaos-club/shared-contracts';
import { io as connect, type Socket } from 'socket.io-client';
import { buildServer, type BuildOptions, type GameServer } from '../src/app.js';
import { loadConfig, type ServerConfig } from '../src/config.js';

export const ORIGIN = 'http://localhost:4200';

export interface Harness {
  server: GameServer;
  url: string;
  dbFile: string;
  config: ServerConfig;
  clock: { now: number };
  close(): Promise<void>;
  /** Close and rebuild the server on the same database file (host restart). */
  restart(): Promise<void>;
}

export async function startHarness(overrides: Partial<ServerConfig> = {}, opts: BuildOptions = {}): Promise<Harness> {
  const dir = mkdtempSync(join(tmpdir(), 'chaos-club-test-'));
  const dbFile = join(dir, 'test.db');
  const config: ServerConfig = {
    ...loadConfig({ CHAOS_DEV_AUTH: 'true', LOG_LEVEL: 'silent' }),
    port: 0,
    dbFile,
    presenceGraceMs: 150,
    ...overrides,
  };
  const clock = { now: Date.now() };
  const build = async () => {
    const s = await buildServer(config, { disableSweeper: true, now: () => clock.now, ...opts });
    const url = await s.listen();
    return { s, url };
  };
  let { s, url } = await build();
  const sockets: Socket[] = [];
  const h: Harness = {
    get server() {
      return s;
    },
    get url() {
      return url;
    },
    dbFile,
    config,
    clock,
    async close() {
      for (const sock of sockets) sock.disconnect();
      await s.close();
      rmSync(dir, { recursive: true, force: true });
    },
    async restart() {
      await s.close();
      // Restart on the same port so reconnecting clients find the host again.
      const port = new URL(url).port;
      const rebuilt = await buildServer({ ...config, port: Number(port) }, { disableSweeper: true, now: () => clock.now, ...opts });
      url = await rebuilt.listen();
      s = rebuilt;
    },
  };
  trackSockets = sockets;
  return h;
}

let trackSockets: Socket[] = [];

export interface TestPlayer {
  id: string;
  name: string;
  cookie: string;
}

export async function login(h: Harness, name: string): Promise<TestPlayer> {
  const res = await h.server.app.inject({
    method: 'POST',
    url: '/api/auth/dev-login',
    headers: { origin: ORIGIN },
    payload: { displayName: name },
  });
  if (res.statusCode !== 200) throw new Error(`login failed: ${res.statusCode} ${res.body}`);
  const setCookie = res.headers['set-cookie'];
  const raw = Array.isArray(setCookie) ? setCookie[0]! : String(setCookie);
  const cookie = raw.split(';')[0]!;
  const body = res.json() as { id: string; displayName: string };
  return { id: body.id, name: body.displayName, cookie };
}

export async function api<T = unknown>(
  h: Harness,
  player: TestPlayer | null,
  method: 'GET' | 'POST' | 'DELETE',
  url: string,
  payload?: unknown,
): Promise<{ status: number; body: T }> {
  const headers: Record<string, string> = { origin: ORIGIN };
  if (player) headers['cookie'] = player.cookie;
  const res = await h.server.app.inject({ method, url, headers, ...(payload === undefined ? {} : { payload: payload as object }) });
  return { status: res.statusCode, body: (res.body ? res.json() : undefined) as T };
}

/** Creates a game hosted by players[0] and joins everyone else. */
export async function createCrew(h: Harness, players: TestPlayer[], name = 'Test Expedition'): Promise<GameSummary> {
  const created = await api<GameSummary>(h, players[0]!, 'POST', '/api/games', { name });
  if (created.status !== 201) throw new Error(`create failed: ${JSON.stringify(created.body)}`);
  for (const p of players.slice(1)) {
    const joined = await api(h, p, 'POST', `/api/games/${created.body.id}/join`);
    if (joined.status !== 200) throw new Error(`join failed: ${JSON.stringify(joined.body)}`);
  }
  return created.body;
}

export type PlaySocket = Socket<PlayServerToClient, PlayClientToServer>;
export type BridgeSocket = Socket<BridgeServerToClient, BridgeClientToServer>;

export function connectPlay(h: Harness, player: TestPlayer, origin = ORIGIN): PlaySocket {
  const s: PlaySocket = connect(`${h.url}${PLAY_NAMESPACE}`, {
    transports: ['websocket'],
    extraHeaders: { cookie: player.cookie, origin },
    reconnectionDelay: 50,
    reconnectionDelayMax: 100,
    forceNew: true,
  });
  trackSockets.push(s as unknown as Socket);
  return s;
}

export function connectBridge(h: Harness, token: string): BridgeSocket {
  const s: BridgeSocket = connect(`${h.url}${BRIDGE_NAMESPACE}`, {
    transports: ['websocket'],
    auth: { token },
    reconnectionDelay: 50,
    reconnectionDelayMax: 100,
    forceNew: true,
  });
  trackSockets.push(s as unknown as Socket);
  return s;
}

export function once<T>(socket: { once(ev: string, cb: (arg: T) => void): unknown }, event: string, timeoutMs = 3000): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timed out waiting for ${event}`)), timeoutMs);
    socket.once(event, (arg: T) => {
      clearTimeout(timer);
      resolve(arg);
    });
  });
}

/** Polls `check` (sync or async) until it returns a truthy value. */
export async function waitFor<T>(
  check: () => T | undefined | null | false | Promise<T | undefined | null | false>,
  timeoutMs = 3000,
): Promise<T> {
  const start = Date.now();
  for (;;) {
    const v = await check();
    if (v) return v;
    if (Date.now() - start > timeoutMs) throw new Error('waitFor timed out');
    await new Promise((r) => setTimeout(r, 15));
  }
}

export async function pairBridge(h: Harness, player: TestPlayer, name = 'laptop'): Promise<{ bridgeId: string; token: string }> {
  const code = await api<{ code: string }>(h, player, 'POST', '/api/bridges/pairing-codes');
  const paired = await h.server.app.inject({
    method: 'POST',
    url: '/api/bridges/pair',
    payload: { code: code.body.code, bridgeName: name },
  });
  if (paired.statusCode !== 201) throw new Error(`pair failed: ${paired.body}`);
  return paired.json() as { bridgeId: string; token: string };
}
