import type { AdminStatus, AuthConfig, Me, MyAgentStatus } from '@chaos-club/shared-contracts';
import { afterEach, describe, expect, it } from 'vitest';
import type { ServerConfig } from '../src/config.js';
import { api, connectBridge, login, ORIGIN, pairBridge, startHarness, waitFor, type Harness, type TestPlayer } from './helpers.js';

/**
 * The admin: the one account with a password (default name "admin", password "chaosclub",
 * changed in the app), and with CHAOS_ADMIN_ONLY_CREATE the only one who creates games and events.
 */

let h: Harness;
afterEach(async () => {
  await h.close();
});

async function adminLogin(name: string, password: string): Promise<{ status: number; player: TestPlayer | null; body: unknown }> {
  const res = await h.server.app.inject({ method: 'POST', url: '/api/auth/admin-login', headers: { origin: ORIGIN }, payload: { name, password } });
  if (res.statusCode !== 200) return { status: res.statusCode, player: null, body: res.json() };
  const setCookie = res.headers['set-cookie'];
  const cookie = (Array.isArray(setCookie) ? setCookie[0]! : String(setCookie)).split(';')[0]!;
  const me = res.json() as Me;
  return { status: 200, player: { id: me.id, name: me.displayName, cookie }, body: me };
}

const newGame = { name: 'Friday Night', gameType: 'ship-it' };
const newEvent = { name: 'All Hands', gameType: 'ship-it', crewSize: 6, hostPlays: false };

describe('the admin', () => {
  it('signs in with the default name and password; a wrong password or a player using the name is refused', async () => {
    h = await startHarness();
    const ok = await adminLogin('admin', 'chaosclub');
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ displayName: 'admin', isAdmin: true });
    expect((await api<Me>(h, ok.player, 'GET', '/api/auth/me')).body).toMatchObject({ isAdmin: true });

    expect((await adminLogin('admin', 'nope')).status).toBe(401);
    expect((await adminLogin('someone', 'chaosclub')).status).toBe(401);

    const res = await h.server.app.inject({ method: 'POST', url: '/api/auth/dev-login', headers: { origin: ORIGIN }, payload: { displayName: 'Admin' } });
    expect(res.statusCode).toBe(403);
    const ann = await login(h, 'Ann');
    expect((await api<Me>(h, ann, 'GET', '/api/auth/me')).body).toMatchObject({ displayName: 'Ann', isAdmin: false });
  });

  it('changes the password: the current one is needed, the old one stops working, the default warning goes', async () => {
    h = await startHarness();
    const admin = (await adminLogin('admin', 'chaosclub')).player!;
    expect((await api<AdminStatus>(h, admin, 'GET', '/api/admin/status')).body).toEqual({ name: 'admin', isDefault: true });
    const ann = await login(h, 'Ann');
    expect((await api(h, ann, 'GET', '/api/admin/status')).status).toBe(403);
    expect((await api(h, ann, 'POST', '/api/admin/password', { current: 'chaosclub', next: 'longer-password' })).status).toBe(403);

    expect((await api(h, admin, 'POST', '/api/admin/password', { current: 'wrong', next: 'longer-password' })).status).toBe(403);
    expect((await api(h, admin, 'POST', '/api/admin/password', { current: 'chaosclub', next: 'short' })).status).toBe(400);
    const changed = await api<AdminStatus>(h, admin, 'POST', '/api/admin/password', { current: 'chaosclub', next: 'longer-password' });
    expect(changed.body).toEqual({ name: 'admin', isDefault: false });
    expect((await adminLogin('admin', 'chaosclub')).status).toBe(401);
    expect((await adminLogin('admin', 'longer-password')).status).toBe(200);

    // It survives a host restart.
    await h.restart();
    expect((await adminLogin('admin', 'longer-password')).status).toBe(200);
  });

  it('starts with the name and password the host chose, if any', async () => {
    h = await startHarness({ adminDefaults: { name: 'boss', password: 'first-pass' } } as Partial<ServerConfig>);
    expect((await adminLogin('boss', 'first-pass')).body).toMatchObject({ displayName: 'boss', isAdmin: true });
    expect((await adminLogin('admin', 'chaosclub')).status).toBe(401);
  });
});

describe('who creates games and events', () => {
  it('with admin-only creation, players can only join; the admin creates both', async () => {
    h = await startHarness({ adminOnlyCreate: true });
    expect((await api<AuthConfig>(h, null, 'GET', '/api/auth/config')).body).toMatchObject({ adminOnlyCreate: true });
    const ann = await login(h, 'Ann');
    const game = await api(h, ann, 'POST', '/api/games', newGame);
    expect(game.status).toBe(403);
    expect(JSON.stringify(game.body)).toMatch(/Only the admin/);
    expect((await api(h, ann, 'POST', '/api/events', newEvent)).status).toBe(403);

    const admin = (await adminLogin('admin', 'chaosclub')).player!;
    const created = await api<{ id: string }>(h, admin, 'POST', '/api/games', newGame);
    expect(created.status).toBe(201);
    expect((await api<{ id: string }>(h, admin, 'POST', '/api/events', newEvent)).status).toBe(201);
    // Players see it and join.
    expect((await api(h, ann, 'POST', `/api/games/${created.body.id}/join`)).status).toBe(200);
  });

  it('without it (the default for development and tests), anyone creates', async () => {
    h = await startHarness();
    expect((await api<AuthConfig>(h, null, 'GET', '/api/auth/config')).body).toMatchObject({ adminOnlyCreate: false });
    const ann = await login(h, 'Ann');
    expect((await api(h, ann, 'POST', '/api/games', newGame)).status).toBe(201);
  });
});

describe('your agent, outside any game', () => {
  it('has a status of its own, for the home page', async () => {
    h = await startHarness();
    const ann = await login(h, 'Ann');
    expect((await api<MyAgentStatus>(h, ann, 'GET', '/api/bridges/status')).body).toEqual({ bridgeConnected: false, providerId: null, available: false, detail: null, onServerMachine: false });
    expect((await api(h, null, 'GET', '/api/bridges/status')).status).toBe(401);
  });

  it('says whether it runs on the host computer (only there does the admin’s agent write the games)', async () => {
    const onLaptop = new Set<string>();
    h = await startHarness({}, { isServerMachine: (_address, userId) => !onLaptop.has(userId) });
    const [host, away] = await Promise.all([login(h, 'Hal'), login(h, 'Ari')]);
    onLaptop.add(away.id);
    for (const p of [host, away]) {
      const { token } = await pairBridge(h, p);
      const socket = connectBridge(h, token);
      socket.on('bridge:welcome', () => socket.emit('bridge:status', { providerId: 'claude', available: true, detail: null }));
      await waitFor(() => h.server.ctx.bridges.getReady(p.id));
    }
    expect((await api<MyAgentStatus>(h, host, 'GET', '/api/bridges/status')).body).toMatchObject({ available: true, onServerMachine: true });
    expect((await api<MyAgentStatus>(h, away, 'GET', '/api/bridges/status')).body).toMatchObject({ available: true, onServerMachine: false });
  });
});
