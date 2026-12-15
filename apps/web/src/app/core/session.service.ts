import { Injectable, inject, signal } from '@angular/core';
import type { AuthConfig, Me } from '@chaos-club/shared-contracts';
import { ApiService } from './api.service';
import { SocketService } from './socket.service';

@Injectable({ providedIn: 'root' })
export class SessionService {
  private readonly api = inject(ApiService);
  private readonly sockets = inject(SocketService);
  readonly me = signal<Me | null>(null);
  private loaded = false;

  /** Resolves the current user (once per page load). */
  async load(): Promise<Me | null> {
    if (this.loaded) return this.me();
    try {
      this.me.set(await this.api.get<Me>('/api/auth/me'));
      this.sockets.connect();
    } catch {
      this.me.set(null);
    }
    this.loaded = true;
    return this.me();
  }

  authConfig(): Promise<AuthConfig> {
    return this.api.get<AuthConfig>('/api/auth/config');
  }

  async devLogin(displayName: string): Promise<void> {
    this.me.set(await this.api.post<Me>('/api/auth/dev-login', { displayName }));
    this.loaded = true;
    this.sockets.reconnect();
  }

  /** The admin's sign-in: a name and a password. */
  async adminLogin(name: string, password: string): Promise<void> {
    this.me.set(await this.api.post<Me>('/api/auth/admin-login', { name, password }));
    this.loaded = true;
    this.sockets.reconnect();
  }

  async logout(): Promise<void> {
    await this.api.post('/api/auth/logout');
    this.sockets.disconnect();
    this.me.set(null);
  }
}
