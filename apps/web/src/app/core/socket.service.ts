import { Injectable, signal } from '@angular/core';
import type { Ack, LobbySnapshot, PlayClientToServer, PlayServerToClient } from '@chaos-club/shared-contracts';
import { io, type Socket } from 'socket.io-client';

type PlaySocket = Socket<PlayServerToClient, PlayClientToServer>;
type Listener<E extends keyof PlayServerToClient> = PlayServerToClient[E];

/**
 * The single realtime connection to the host. Re-watches the current game after every
 * reconnect so the server re-adds us to the room and sends a fresh snapshot.
 */
@Injectable({ providedIn: 'root' })
export class SocketService {
  private socket: PlaySocket | null = null;
  private watching: string | null = null;
  private watchingEvent: string | null = null;
  readonly connected = signal(false);
  /** True once we've connected at least once (to tell "connecting" from "lost"). */
  readonly everConnected = signal(false);
  readonly snapshot = signal<LobbySnapshot | null>(null);
  readonly watchError = signal<string | null>(null);

  connect(): void {
    if (this.socket) return;
    const socket: PlaySocket = io('/play', { withCredentials: true, transports: ['websocket', 'polling'] });
    this.socket = socket;
    socket.on('connect', () => {
      this.connected.set(true);
      this.everConnected.set(true);
      if (this.watching) this.emitWatch(this.watching);
      if (this.watchingEvent) socket.emit('event:watch', { eventId: this.watchingEvent });
    });
    socket.on('disconnect', () => this.connected.set(false));
    socket.on('lobby:state', (snap) => {
      if (snap.game.id === this.watching) this.snapshot.set(snap);
    });
  }

  reconnect(): void {
    this.disconnect();
    this.connect();
  }

  disconnect(): void {
    this.socket?.disconnect();
    this.socket = null;
    this.connected.set(false);
  }

  watch(gameId: string): void {
    if (this.watching && this.watching !== gameId) this.unwatch();
    this.watching = gameId;
    this.snapshot.set(null);
    this.watchError.set(null);
    if (this.socket?.connected) this.emitWatch(gameId);
  }

  unwatch(): void {
    if (this.watching) this.socket?.emit('lobby:unwatch', { gameId: this.watching });
    this.watching = null;
    this.snapshot.set(null);
  }

  /** Follows an event's changes (`event:changed`), again after every reconnect. */
  watchEvent(eventId: string): void {
    this.connect();
    if (this.watchingEvent && this.watchingEvent !== eventId) this.unwatchEvent();
    this.watchingEvent = eventId;
    if (this.socket?.connected) this.socket.emit('event:watch', { eventId });
  }

  unwatchEvent(): void {
    if (this.watchingEvent) this.socket?.emit('event:unwatch', { eventId: this.watchingEvent });
    this.watchingEvent = null;
  }

  /** Subscribes to a server event; returns an unsubscribe function. */
  on<E extends keyof PlayServerToClient>(event: E, listener: Listener<E>): () => void {
    this.connect();
    const socket = this.socket!;
    // Socket.IO's typed overloads don't line up with a generic key here.
    (socket.on as (e: string, l: unknown) => void)(event, listener);
    return () => (socket.off as (e: string, l: unknown) => void)(event, listener);
  }

  private emitWatch(gameId: string): void {
    this.socket?.emit('lobby:watch', { gameId }, (res: Ack<LobbySnapshot>) => {
      if (gameId !== this.watching) return;
      if (res.ok) this.snapshot.set(res.data);
      else this.watchError.set(res.error.message);
    });
  }
}
