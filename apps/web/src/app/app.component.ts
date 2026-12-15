import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Router, RouterLink, RouterOutlet } from '@angular/router';
import { SessionService } from './core/session.service';
import { SocketService } from './core/socket.service';

@Component({
  selector: 'cc-root',
  imports: [RouterOutlet, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header class="top">
      <a routerLink="/" class="brand">
        <span class="planet" aria-hidden="true"></span>
        <span>CHAOS<b>CLUB</b></span>
      </a>
      @if (session.me(); as me) {
        <div class="who">
          @if (sockets.everConnected() && !sockets.connected()) {
            <span class="chip warn" role="status">Signal lost, reconnecting…</span>
          }
          <span class="muted">Signed in as</span> <strong>{{ me.displayName }}</strong>
          <button class="ghost small" (click)="logout()">Sign out</button>
        </div>
      }
    </header>
    <main>
      <router-outlet />
    </main>
  `,
  styles: `
    .top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 1rem;
      padding: 0.9rem 1.25rem;
      border-bottom: 1px solid var(--border);
      background: rgba(7, 11, 22, 0.6);
      backdrop-filter: blur(8px);
      position: sticky;
      top: 0;
      z-index: 10;
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 0.6rem;
      text-decoration: none;
      color: var(--text);
      font-family: var(--mono);
      letter-spacing: 0.25em;
      font-size: 0.95rem;
    }
    .brand b {
      color: var(--accent);
      font-weight: 700;
    }
    .planet {
      width: 18px;
      height: 18px;
      border-radius: 50%;
      background: radial-gradient(circle at 35% 35%, #b6ffe4, #2bbf8a 60%, #0b3b2c);
      box-shadow: 0 0 14px rgba(124, 245, 196, 0.6);
    }
    .who {
      display: flex;
      align-items: center;
      gap: 0.6rem;
      flex-wrap: wrap;
      justify-content: flex-end;
    }
  `,
})
export class AppComponent {
  protected readonly session = inject(SessionService);
  protected readonly sockets = inject(SocketService);
  private readonly router = inject(Router);

  async logout(): Promise<void> {
    await this.session.logout();
    await this.router.navigate(['/login']);
  }
}
