import type { EventSummary, EventView, GameSummary, Me } from '@chaos-club/shared-contracts';
import { afterEach, describe, expect, it } from 'vitest';
import { listEvents } from '../src/persistence/events.js';
import { api, login, ORIGIN, startHarness, type Harness, type TestPlayer } from './helpers.js';

/** The admin removes any game or event (whoever created it): off every list and page; the history stays. */

let h: Harness;
afterEach(async () => {
  await h.close();
});

async function adminLogin(): Promise<TestPlayer> {
  const res = await h.server.app.inject({ method: 'POST', url: '/api/auth/admin-login', headers: { origin: ORIGIN }, payload: { name: 'admin', password: 'chaosclub' } });
  const setCookie = res.headers['set-cookie'];
  const me = res.json() as Me;
  return { id: me.id, name: me.displayName, cookie: (Array.isArray(setCookie) ? setCookie[0]! : String(setCookie)).split(';')[0]! };
}

const ids = (list: { id: string }[]) => list.map((x) => x.id);

describe('removing games', () => {
  it('the admin sees every game, removes an ended one and an open one; they leave every list; the history stays', async () => {
    h = await startHarness();
    const [ann, ben] = await Promise.all([login(h, 'Ann'), login(h, 'Ben')]);
    const admin = await adminLogin();
    // Ann's game, ended; Ben's game, still open with Ann in it.
    const ended = (await api<GameSummary>(h, ann, 'POST', '/api/games', { name: 'Old Night', gameType: 'ship-it' })).body;
    expect((await api(h, ann, 'POST', `/api/games/${ended.id}/close`)).status).toBe(200);
    const open = (await api<GameSummary>(h, ben, 'POST', '/api/games', { name: 'Live Night', gameType: 'ship-it' })).body;
    await api(h, ann, 'POST', `/api/games/${open.id}/join`);

    // The admin sees both (Ann's ended game too, though not a member); Ben sees only his.
    expect(ids((await api<GameSummary[]>(h, admin, 'GET', '/api/games')).body)).toEqual(expect.arrayContaining([ended.id, open.id]));
    expect(ids((await api<GameSummary[]>(h, ben, 'GET', '/api/games')).body)).not.toContain(ended.id);

    // Only the admin can remove, even the creator can't.
    expect((await api(h, ann, 'DELETE', `/api/games/${ended.id}`)).status).toBe(403);
    expect((await api(h, admin, 'DELETE', `/api/games/${ended.id}`)).status).toBe(200);
    expect((await api(h, admin, 'DELETE', `/api/games/${open.id}`)).status).toBe(200);

    for (const p of [admin, ann, ben]) {
      const list = ids((await api<GameSummary[]>(h, p, 'GET', '/api/games')).body);
      expect(list).not.toContain(ended.id);
      expect(list).not.toContain(open.id);
    }
    expect((await api(h, ann, 'GET', `/api/games/${open.id}`)).status).toBe(404);
    expect((await api(h, ann, 'POST', `/api/games/${open.id}/join`)).status).toBe(404);
    expect((await api(h, admin, 'DELETE', `/api/games/${open.id}`)).status).toBe(404);

    // The open one was ended first; both keep their history.
    const types = listEvents(h.server.ctx.db, open.id).map((e) => e.type);
    expect(types).toContain('game.closed');
    expect(types.at(-1)).toBe('game.removed');
    expect(listEvents(h.server.ctx.db, ended.id).map((e) => e.type).at(-1)).toBe('game.removed');
  });
});

describe('removing events', () => {
  it('the admin removes a running event with its crews’ games; nobody sees them any more', async () => {
    h = await startHarness({ adminOnlyCreate: true });
    const admin = await adminLogin();
    const people = await Promise.all(['Ann', 'Ben', 'Cy', 'Dee'].map((n) => login(h, n)));
    const ev = (await api<EventView>(h, admin, 'POST', '/api/events', { name: 'All Hands', gameType: 'ship-it', crewSize: 4, hostPlays: false })).body;
    for (const p of people) expect((await api(h, p, 'POST', `/api/events/${ev.id}/join`)).status).toBe(200);
    await api(h, admin, 'POST', `/api/events/${ev.id}/split`);
    const started = await api<EventView>(h, admin, 'POST', `/api/events/${ev.id}/start`);
    expect(started.status).toBe(200);
    const crewGames = started.body.crews.map((c) => c.gameId!).filter(Boolean);
    expect(crewGames.length).toBe(1);

    expect((await api(h, people[0]!, 'DELETE', `/api/events/${ev.id}`)).status).toBe(403);
    expect((await api(h, admin, 'DELETE', `/api/events/${ev.id}`)).status).toBe(200);

    for (const p of [admin, ...people]) {
      expect(ids((await api<EventSummary[]>(h, p, 'GET', '/api/events')).body)).not.toContain(ev.id);
      expect(ids((await api<GameSummary[]>(h, p, 'GET', '/api/games')).body)).not.toContain(crewGames[0]);
    }
    expect((await api(h, people[0]!, 'GET', `/api/events/${ev.id}`)).status).toBe(404);
    expect((await api(h, people[0]!, 'GET', `/api/games/${crewGames[0]}`)).status).toBe(404);
    expect(listEvents(h.server.ctx.db, crewGames[0]!).map((e) => e.type)).toEqual(expect.arrayContaining(['game.closed', 'game.removed']));
  });
});
