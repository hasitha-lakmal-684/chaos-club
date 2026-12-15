import type { Ack, LobbySnapshot } from '@chaos-club/shared-contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { api, connectPlay, createCrew, login, once, startHarness, waitFor, type Harness, type PlaySocket } from './helpers.js';

let h: Harness;
beforeEach(async () => {
  h = await startHarness();
});
afterEach(async () => {
  await h.close();
});

function watch(socket: PlaySocket, gameId: string): Promise<Ack<LobbySnapshot>> {
  return new Promise((resolve) => socket.emit('lobby:watch', { gameId }, resolve));
}

/** Keeps the latest snapshot each socket received. */
function track(sockets: PlaySocket[]): { latest: (i: number) => LobbySnapshot | undefined } {
  const latest: (LobbySnapshot | undefined)[] = sockets.map(() => undefined);
  sockets.forEach((s, i) => s.on('lobby:state', (snap) => (latest[i] = snap)));
  return { latest: (i) => latest[i] };
}

const onlineNames = (snap: LobbySnapshot | undefined) =>
  (snap?.players ?? []).filter((p) => p.presence === 'online').map((p) => p.displayName).sort();

describe('real-time presence', () => {
  it('four players in one lobby see each other online', async () => {
    const players = await Promise.all(['Ann', 'Ben', 'Cy', 'Dee'].map((n) => login(h, n)));
    const game = await createCrew(h, players);
    const sockets = players.map((p) => connectPlay(h, p));
    const t = track(sockets);
    for (const s of sockets) {
      const ack = await watch(s, game.id);
      expect(ack.ok).toBe(true);
    }
    for (let i = 0; i < 4; i++) {
      await waitFor(() => onlineNames(t.latest(i)).length === 4);
      expect(onlineNames(t.latest(i))).toEqual(['Ann', 'Ben', 'Cy', 'Dee']);
    }
  });

  it('marks a disconnected player offline after the grace period and back online on reconnect', async () => {
    const players = await Promise.all(['Ann', 'Ben', 'Cy', 'Dee'].map((n) => login(h, n)));
    const game = await createCrew(h, players);
    const sockets = players.map((p) => connectPlay(h, p));
    const t = track(sockets);
    for (const s of sockets) await watch(s, game.id);
    await waitFor(() => onlineNames(t.latest(0)).length === 4);

    sockets[3]!.disconnect();
    await waitFor(() => onlineNames(t.latest(0)).length === 3, 2000);
    expect(onlineNames(t.latest(0))).toEqual(['Ann', 'Ben', 'Cy']);

    // Reconnecting gets the current snapshot straight away.
    const back = connectPlay(h, players[3]!);
    const ack = await watch(back, game.id);
    expect(ack.ok && onlineNames(ack.data)).toEqual(['Ann', 'Ben', 'Cy', 'Dee']);
    await waitFor(() => onlineNames(t.latest(0)).length === 4);
  });

  it('a quick reconnect within the grace period never shows the player offline', async () => {
    const [a, b] = await Promise.all(['Ann', 'Ben'].map((n) => login(h, n)));
    const game = await createCrew(h, [a!, b!]);
    const sa = connectPlay(h, a!);
    let sb = connectPlay(h, b!);
    await watch(sa, game.id);
    await watch(sb, game.id);
    const seen: string[][] = [];
    sa.on('lobby:state', (snap) => seen.push(onlineNames(snap)));
    sb.disconnect();
    sb = connectPlay(h, b!);
    await watch(sb, game.id);
    await new Promise((r) => setTimeout(r, h.config.presenceGraceMs * 2));
    expect(seen.every((names) => names.includes('Ben'))).toBe(true);
  });

  it('broadcasts joins and leaves to watchers', async () => {
    const [a, b] = await Promise.all(['Ann', 'Ben'].map((n) => login(h, n)));
    const game = await createCrew(h, [a!]);
    const sa = connectPlay(h, a!);
    await watch(sa, game.id);
    const joined = once<LobbySnapshot>(sa, 'lobby:state');
    await api(h, b!, 'POST', `/api/games/${game.id}/join`);
    expect((await joined).players.map((p) => p.displayName)).toEqual(['Ann', 'Ben']);
    const left = once<LobbySnapshot>(sa, 'lobby:state');
    await api(h, b!, 'POST', `/api/games/${game.id}/leave`);
    expect((await left).players.map((p) => p.displayName)).toEqual(['Ann']);
  });

  it('refuses to let non-members watch a game', async () => {
    const [a, outsider] = await Promise.all(['Ann', 'Mallory'].map((n) => login(h, n)));
    const game = await createCrew(h, [a!]);
    const s = connectPlay(h, outsider!);
    const ack = await watch(s, game.id);
    expect(ack).toMatchObject({ ok: false, error: { code: 'forbidden' } });
  });

  it('rejects socket connections without a session or from a foreign origin', async () => {
    const a = await login(h, 'Ann');
    const evil = connectPlay(h, a, 'https://evil.example');
    expect((await once<Error>(evil, 'connect_error')).message).toBe('forbidden_origin');
    evil.disconnect();
    const anon = connectPlay(h, { id: 'x', name: 'x', cookie: 'cc_session=bogus' });
    expect((await once<Error>(anon, 'connect_error')).message).toBe('unauthenticated');
    anon.disconnect();
  });
});
