import type { GameSummary } from '@chaos-club/shared-contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { listEvents } from '../src/persistence/events.js';
import { sessions } from '../src/persistence/schema.js';
import { api, createCrew, login, ORIGIN, startHarness, type Harness } from './helpers.js';

let h: Harness;
beforeEach(async () => {
  h = await startHarness();
});
afterEach(async () => {
  await h.close();
});

describe('authentication boundary', () => {
  it('rejects unauthenticated API calls', async () => {
    const res = await api(h, null, 'GET', '/api/games');
    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({ error: { code: 'unauthenticated' } });
  });

  it('dev login sets an HttpOnly SameSite session cookie and /me resolves it', async () => {
    const res = await h.server.app.inject({
      method: 'POST',
      url: '/api/auth/dev-login',
      headers: { origin: ORIGIN },
      payload: { displayName: 'Ripley' },
    });
    expect(res.statusCode).toBe(200);
    const cookie = String(res.headers['set-cookie']);
    expect(cookie).toMatch(/cc_session=/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    const me = await h.server.app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie: cookie.split(';')[0]! } });
    expect(me.json()).toMatchObject({ displayName: 'Ripley' });
  });

  it('stores only a hash of the session id', async () => {
    const p = await login(h, 'Hicks');
    const raw = p.cookie.split('=')[1]!;
    const rows = h.server.ctx.db.select().from(sessions).all();
    expect(rows.length).toBe(1);
    expect(rows[0]!.idHash).not.toBe(raw);
  });

  it('rejects invalid display names', async () => {
    const res = await api(h, null, 'POST', '/api/auth/dev-login', { displayName: '<script>' });
    expect(res.status).toBe(400);
  });

  it('refuses dev login when disabled', async () => {
    await h.close();
    h = await startHarness({ devAuthEnabled: false });
    const res = await api(h, null, 'POST', '/api/auth/dev-login', { displayName: 'Bishop' });
    expect(res.status).toBe(403);
  });

  it('blocks cookie-authenticated writes from foreign or missing origins (CSRF)', async () => {
    const p = await login(h, 'Vasquez');
    const foreign = await h.server.app.inject({
      method: 'POST',
      url: '/api/games',
      headers: { cookie: p.cookie, origin: 'https://evil.example' },
      payload: { name: 'Nope' },
    });
    expect(foreign.statusCode).toBe(403);
    const missing = await h.server.app.inject({ method: 'POST', url: '/api/games', headers: { cookie: p.cookie }, payload: { name: 'Nope' } });
    expect(missing.statusCode).toBe(403);
  });

  it('rejects text/plain bodies (no form-style CSRF)', async () => {
    const p = await login(h, 'Gorman');
    const res = await h.server.app.inject({
      method: 'POST',
      url: '/api/games',
      headers: { cookie: p.cookie, origin: ORIGIN, 'content-type': 'text/plain' },
      payload: '{"name":"Sneaky"}',
    });
    expect(res.statusCode).toBe(415);
  });

  it('logout invalidates the session', async () => {
    const p = await login(h, 'Hudson');
    await api(h, p, 'POST', '/api/auth/logout');
    expect((await api(h, p, 'GET', '/api/auth/me')).status).toBe(401);
  });
});

describe('lobby', () => {
  it('creates a game with the creator as host and member', async () => {
    const a = await login(h, 'Ann');
    const res = await api<GameSummary>(h, a, 'POST', '/api/games', { name: 'Kepler Drop' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ name: 'Kepler Drop', status: 'lobby', hostUserId: a.id, playerCount: 1, maxPlayers: 8, isMember: true });
  });

  it('validates game creation input strictly', async () => {
    const a = await login(h, 'Ann');
    expect((await api(h, a, 'POST', '/api/games', { name: 'x' })).status).toBe(400);
    expect((await api(h, a, 'POST', '/api/games', { name: 'Fine name', maxPlayers: 12 })).status).toBe(400);
    expect((await api(h, a, 'POST', '/api/games', { name: 'Fine name', admin: true })).status).toBe(400);
  });

  it('lets four players join, and joining twice is idempotent', async () => {
    const players = await Promise.all(['Ann', 'Ben', 'Cy', 'Dee'].map((n) => login(h, n)));
    const game = await createCrew(h, players);
    const again = await api<GameSummary>(h, players[1]!, 'POST', `/api/games/${game.id}/join`);
    expect(again.body.playerCount).toBe(4);
    const list = await api<GameSummary[]>(h, players[3]!, 'GET', '/api/games');
    expect(list.body.find((g) => g.id === game.id)).toMatchObject({ playerCount: 4, isMember: true });
  });

  it('enforces the crew size limit', async () => {
    const host = await login(h, 'Host');
    const game = await api<GameSummary>(h, host, 'POST', '/api/games', { name: 'Tiny crew', maxPlayers: 4 });
    for (const n of ['B1', 'B2', 'B3']) {
      expect((await api(h, await login(h, n), 'POST', `/api/games/${game.body.id}/join`)).status).toBe(200);
    }
    const res = await api(h, await login(h, 'Late'), 'POST', `/api/games/${game.body.id}/join`);
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ error: { code: 'game_full' } });
  });

  it('only the host can start, and only with enough players', async () => {
    const players = await Promise.all(['Ann', 'Ben', 'Cy'].map((n) => login(h, n)));
    const game = await createCrew(h, players);
    expect((await api(h, players[1]!, 'POST', `/api/games/${game.id}/start`)).status).toBe(403);
    const tooFew = await api(h, players[0]!, 'POST', `/api/games/${game.id}/start`);
    expect(tooFew.status).toBe(409);
    await api(h, await login(h, 'Dee'), 'POST', `/api/games/${game.id}/join`);
    const started = await api<GameSummary>(h, players[0]!, 'POST', `/api/games/${game.id}/start`);
    expect(started.body.status).toBe('active');
    // No joining or leaving after launch.
    expect((await api(h, await login(h, 'Eve'), 'POST', `/api/games/${game.id}/join`)).status).toBe(409);
    expect((await api(h, players[1]!, 'POST', `/api/games/${game.id}/leave`)).status).toBe(409);
  });

  it('hands the host role to the next player when the host leaves, and closes empty games', async () => {
    const [a, b] = await Promise.all(['Ann', 'Ben'].map((n) => login(h, n)));
    const game = await createCrew(h, [a!, b!]);
    await api(h, a!, 'POST', `/api/games/${game.id}/leave`);
    const after = await api<GameSummary>(h, b!, 'GET', `/api/games/${game.id}`);
    expect(after.body.hostUserId).toBe(b!.id);
    await api(h, b!, 'POST', `/api/games/${game.id}/leave`);
    const closed = await api<GameSummary>(h, b!, 'GET', `/api/games/${game.id}`);
    expect(closed.body.status).toBe('closed');
  });

  it('records an ordered, gap-free event history', async () => {
    const players = await Promise.all(['Ann', 'Ben', 'Cy', 'Dee'].map((n) => login(h, n)));
    const game = await createCrew(h, players);
    await api(h, players[3]!, 'POST', `/api/games/${game.id}/leave`);
    await api(h, players[3]!, 'POST', `/api/games/${game.id}/join`);
    const events = listEvents(h.server.ctx.db, game.id);
    expect(events.map((e) => e.seq)).toEqual(events.map((_, i) => i + 1));
    expect(events.map((e) => e.type)).toEqual([
      'game.created',
      'player.joined',
      'player.joined',
      'player.joined',
      'player.joined',
      'player.left',
      'player.joined',
    ]);
  });

  it('returns 400 for malformed ids and 404 for unknown games', async () => {
    const a = await login(h, 'Ann');
    expect((await api(h, a, 'GET', '/api/games/not-a-uuid')).status).toBe(400);
    expect((await api(h, a, 'GET', '/api/games/00000000-0000-4000-8000-000000000000')).status).toBe(404);
  });
});
