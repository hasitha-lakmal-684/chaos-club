import { ChangeDetectionStrategy, Component, inject, signal, type OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { SessionService } from '../core/session.service';

@Component({
  selector: 'cc-login',
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="hero">
      <p class="eyebrow">Emergency beacon active</p>
      <h1>Crash-landed.<br /><span>Together.</span></h1>
      <p class="muted lead">
        Your ship is in pieces on a planet nobody has mapped. Every survivor knows something the others don't. Talk, pool what you
        know, and get everyone home.
      </p>

      <div class="panel card">
        @if (devAuth() === null) {
          <p class="muted">Contacting the host…</p>
        } @else if (devAuth()) {
          <form (ngSubmit)="submit()">
            <label for="name">Your survivor name</label>
            <input id="name" name="name" [(ngModel)]="name" autocomplete="nickname" maxlength="32" required autofocus />
            @if (error()) {
              <p class="error" role="alert">{{ error() }}</p>
            }
            <button class="primary" type="submit" [disabled]="busy() || name.trim().length < 2">Wake from cryosleep</button>
          </form>
          <p class="muted small">Development sign-in: the host trusts the name you type. Company SSO replaces this later.</p>
          @if (adminOpen()) {
            <form class="admin" (ngSubmit)="adminSubmit()" data-testid="admin-login">
              <p class="eyebrow">Admin sign-in</p>
              <label for="aname">Admin name</label>
              <input id="aname" name="aname" [(ngModel)]="adminName" autocomplete="username" maxlength="32" required />
              <label for="apass">Password</label>
              <input id="apass" name="apass" type="password" [(ngModel)]="adminPassword" autocomplete="current-password" required />
              @if (adminError()) {
                <p class="error" role="alert">{{ adminError() }}</p>
              }
              <button class="primary" type="submit" [disabled]="busy() || !adminName.trim() || !adminPassword">Sign in as admin</button>
            </form>
          } @else {
            <button class="ghost small-btn" type="button" (click)="adminOpen.set(true)" data-testid="admin-open">Admin sign-in</button>
          }
        } @else {
          <p>Company sign-in isn't configured on this host yet. Ask the host to enable development sign-in.</p>
        }
      </div>
    </section>
  `,
  styles: `
    .hero {
      max-width: 560px;
      margin: 8vh auto 0;
      padding: 0 1rem;
    }
    h1 {
      font-size: clamp(2.2rem, 6vw, 3.4rem);
      letter-spacing: -0.02em;
    }
    h1 span {
      color: var(--accent);
    }
    .lead {
      font-size: 1.05rem;
      margin-bottom: 1.5rem;
    }
    .card form {
      display: grid;
      gap: 0.75rem;
    }
    .small {
      font-size: 0.8rem;
      margin: 0.9rem 0 0;
    }
    .admin {
      margin-top: 1.2rem;
      padding-top: 1rem;
      border-top: 1px solid var(--border);
    }
    .small-btn {
      margin-top: 0.9rem;
      font-size: 0.82rem;
    }
  `,
})
export class LoginComponent implements OnInit {
  private readonly session = inject(SessionService);
  private readonly router = inject(Router);
  protected name = '';
  protected readonly devAuth = signal<boolean | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly adminOpen = signal(false);
  protected readonly adminError = signal<string | null>(null);
  protected adminName = '';
  protected adminPassword = '';

  async ngOnInit(): Promise<void> {
    if (await this.session.load()) {
      await this.router.navigate(['/']);
      return;
    }
    try {
      this.devAuth.set((await this.session.authConfig()).devAuthEnabled);
    } catch {
      this.error.set('Cannot reach the game host.');
      this.devAuth.set(false);
    }
  }

  async adminSubmit(): Promise<void> {
    this.busy.set(true);
    this.adminError.set(null);
    try {
      await this.session.adminLogin(this.adminName.trim(), this.adminPassword);
      await this.router.navigate(['/']);
    } catch (err) {
      this.adminError.set((err as Error).message);
    } finally {
      this.busy.set(false);
    }
  }

  async submit(): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      await this.session.devLogin(this.name.trim());
      await this.router.navigate(['/']);
    } catch (err) {
      this.error.set((err as Error).message);
    } finally {
      this.busy.set(false);
    }
  }
}
