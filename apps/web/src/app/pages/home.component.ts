import { ChangeDetectionStrategy, Component, computed, inject, signal, type OnDestroy, type OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import type { AdminStatus, EventSummary, EventView, GameSummary, GameType, MyAgentStatus } from '@chaos-club/shared-contracts';
import { ApiService } from '../core/api.service';
import { SessionService } from '../core/session.service';
import { SocketService } from '../core/socket.service';
import { AgentPanelComponent } from '../game/agent-panel.component';

const STATUS_LABEL: Record<GameSummary['status'], string> = {
  lobby: 'Open',
  active: 'In play',
  finished: 'Over',
  closed: 'Ended',
};

/** The games on offer, OMEGA first (the default). */
const GAMES: { type: GameType; name: string; pitch: string }[] = [
  {
    type: 'omega',
    name: 'OMEGA: The Last Protocol',
    pitch: 'Your team against a rogue AI. Find its three weaknesses and shut it down before the protocol hits 10. Best played on a call.',
  },
  {
    type: 'interrogation',
    name: 'The Interrogation',
    pitch: 'Something absurd has happened and four suspects are lying. Each of you holds different evidence. Question them, share what you know, and accuse the right one. 25–40 minutes.',
  },
  {
    type: 'creature-lab',
    name: 'Creature Lab',
    pitch: 'Everyone secretly draws one body part of a secret word. The parts become one creature, and the team decodes it while each artist squirms in silence. 20–30 minutes.',
  },
  {
    type: 'engine-room',
    name: 'Engine Room Panic',
    pitch: 'Your ship is falling apart. Everyone has a panel of silly controls, and your orders are for someone else’s. Shout! Fast, loud, 10–15 minutes.',
  },
  {
    type: 'launch-night',
    name: 'Launch Night',
    pitch: 'A ridiculous product goes live tonight and you’re on call. Shout orders across the call, vote at stand-ups, and keep it up until morning. 12–18 minutes.',
  },
  {
    type: 'spec-telephone',
    name: 'Spec Telephone',
    pitch: 'A client wants an app. Every screen goes PM → Designer → Developer → QA, each seeing only the step before. Then the demo. Three sprints, 25–30 minutes.',
  },
  {
    type: 'incident',
    name: '3 AM Incident',
    pitch: 'You’re on call for a week and the pager goes off at 3 AM. Pool your dashboards, page the sleepy staff, fix it before the users pile up, and find who is behind it all. 35–45 minutes.',
  },
  {
    type: 'ship-it',
    name: 'Ship It',
    pitch: 'You’re the founders of a tiny startup with ten sprints until Demo Day. Plan the board, take shortcuts at your peril, and share what only you can see. 35–45 minutes.',
  },
  {
    type: 'alien-survival',
    name: 'Alien Survival',
    pitch: 'Stranded on an alien planet for seven days. Pool your clues, vote on plans, and keep the crew alive.',
  },
];

@Component({
  selector: 'cc-home',
  imports: [FormsModule, AgentPanelComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page grid">
      <section>
        <p class="eyebrow">Chaos Club</p>
        <h1>Games</h1>
        <p class="muted">Join a game that's open, or go back to one you're already in.</p>

        @if (error()) {
          <p class="error" role="alert">{{ error() }}</p>
        }
        @if (liveEvents().length > 0) {
          <p class="sub">Events</p>
          <ul class="list" aria-label="Events" data-testid="events">
            @for (e of liveEvents(); track e.id) {
              <li class="panel game event">
                <div>
                  <h3>{{ e.name }}</h3>
                  <p class="muted meta">Event · {{ gameName(e.gameType) }} · Host {{ e.hostName }} · {{ e.memberCount }} people</p>
                </div>
                <div class="actions">
                  <span class="chip" [class.ok]="e.status === 'running'">{{ e.status === 'lobby' ? 'Gathering' : 'Crews playing' }}</span>
                  <button class="small" [class.primary]="!e.isMember && e.status === 'lobby'" (click)="openEvent(e)">
                    {{ !e.isMember && e.status === 'lobby' ? 'Join' : 'Open' }}
                  </button>
                  @if (isAdmin()) {
                    <button class="ghost small danger" (click)="removeEvent(e)" [disabled]="busy()" [attr.data-testid]="'remove-event-' + e.id">Remove</button>
                  }
                </div>
              </li>
            }
          </ul>
          <p class="sub">Games</p>
        }
        @if (games() === null) {
          <p class="muted">Scanning for distress beacons…</p>
        } @else {
          @if (current().length === 0) {
            <div class="panel empty">
              <p>
                {{ canCreate() ? 'No open games right now. Start one and get three or more colleagues to join.' : 'No open games right now. The admin opens them; they show up here to join.' }}
              </p>
            </div>
          } @else {
          <ul class="list" aria-label="Open games" data-testid="open-games">
            @for (g of current(); track g.id) {
              <li class="panel game">
                <div>
                  <h3>{{ g.name }}</h3>
                  <p class="muted meta">
                    {{ gameName(g.gameType) }} · Host {{ g.hostName }} · {{ g.playerCount }}/{{ g.maxPlayers }} players
                  </p>
                </div>
                <div class="actions">
                  <span class="chip" [class.ok]="g.status === 'lobby'" [class.warn]="g.status === 'active'">{{ label(g.status) }}</span>
                  @if (g.isMember) {
                    <button class="primary" (click)="open(g)">Open</button>
                  } @else {
                    <button (click)="join(g)" [disabled]="busy() || g.playerCount >= g.maxPlayers">
                      {{ g.playerCount >= g.maxPlayers ? 'Full' : 'Join' }}
                    </button>
                  }
                  @if (isAdmin()) {
                    <button class="ghost small danger" (click)="removeGame(g)" [disabled]="busy()" [attr.data-testid]="'remove-game-' + g.id">Remove</button>
                  }
                </div>
              </li>
            }
          </ul>
          }
          @if (past().length > 0) {
            <details class="past" data-testid="past-games">
              <summary>Past games <span class="muted">({{ past().length }})</span></summary>
              <ul class="list" aria-label="Past games">
                @for (g of past(); track g.id) {
                  <li class="panel game old">
                    <div>
                      <h3>{{ g.name }}</h3>
                      <p class="muted meta">{{ gameName(g.gameType) }} · Host {{ g.hostName }} · {{ when(g.createdAt) }}</p>
                    </div>
                    <div class="actions">
                      <span class="chip">{{ label(g.status) }}</span>
                      <button class="small" (click)="open(g)">View</button>
                      @if (isAdmin()) {
                        <button class="ghost small danger" (click)="removeGame(g)" [disabled]="busy()" [attr.data-testid]="'remove-game-' + g.id">Remove</button>
                      }
                    </div>
                  </li>
                }
              </ul>
            </details>
          }
          @if (isAdmin() && pastEvents().length > 0) {
            <details class="past" data-testid="past-events">
              <summary>Past events <span class="muted">({{ pastEvents().length }})</span></summary>
              <ul class="list" aria-label="Past events">
                @for (e of pastEvents(); track e.id) {
                  <li class="panel game old">
                    <div>
                      <h3>{{ e.name }}</h3>
                      <p class="muted meta">Event · {{ gameName(e.gameType) }} · {{ e.memberCount }} people · {{ when(e.createdAt) }}</p>
                    </div>
                    <div class="actions">
                      <span class="chip">{{ e.status === 'finished' ? 'Over' : 'Ended' }}</span>
                      <button class="small" (click)="openEvent(e)">View</button>
                      <button class="ghost small danger" (click)="removeEvent(e)" [disabled]="busy()" [attr.data-testid]="'remove-event-' + e.id">Remove</button>
                    </div>
                  </li>
                }
              </ul>
            </details>
          }
        }
      </section>

      <aside class="side">
      @if (isAdmin()) {
        <section class="panel admin" data-testid="admin-panel">
          <p class="eyebrow">Admin</p>
          @if (adminStatus()?.isDefault) {
            <p class="warn-box" role="alert" data-testid="admin-default-warning">
              You're using the default admin password. Anyone who has read the setup guide knows it: change it now.
            </p>
          }
          @if (changing()) {
            <form (ngSubmit)="changePassword()" data-testid="admin-password-form">
              <label for="cur">Current password</label>
              <input id="cur" name="cur" type="password" [(ngModel)]="pwCurrent" autocomplete="current-password" required />
              <label for="nxt">New password (8 characters or more)</label>
              <input id="nxt" name="nxt" type="password" [(ngModel)]="pwNext" autocomplete="new-password" minlength="8" required />
              <label for="rep">New password again</label>
              <input id="rep" name="rep" type="password" [(ngModel)]="pwRepeat" autocomplete="new-password" required />
              @if (pwError()) {
                <p class="error" role="alert">{{ pwError() }}</p>
              }
              <div class="row-btns">
                <button class="primary" type="submit" [disabled]="busy() || pwNext.length < 8 || pwNext !== pwRepeat || !pwCurrent">Change password</button>
                <button class="ghost" type="button" (click)="changing.set(false)">Cancel</button>
              </div>
            </form>
          } @else {
            @if (pwDone()) {
              <p class="ok-text small">Password changed.</p>
            }
            <button class="small" (click)="changing.set(true)" data-testid="admin-change-password">Change the admin password</button>
          }
        </section>
      }
      <cc-agent-panel [agent]="agent()" [role]="isAdmin() ? 'host' : 'player'" [onServerMachine]="agent().onServerMachine" />
      @if (!canCreate()) {
        <section class="panel" data-testid="admin-only-note">
          <h2>Set up by the admin</h2>
          <p class="muted">The admin sets up games and events. When one opens, it appears on the left: join it there.</p>
        </section>
      } @else {
      <aside class="panel create">
        <h2>New game</h2>
        <form (ngSubmit)="create()">
          <fieldset>
            <legend>Game</legend>
            @for (g of gameTypes; track g.type) {
              <label class="pick" [class.selected]="gameType === g.type">
                <input type="radio" name="gtype" [value]="g.type" [(ngModel)]="gameType" />
                <span>
                  <strong>{{ g.name }}</strong>
                  <span class="muted pitch">{{ g.pitch }}</span>
                </span>
              </label>
            }
          </fieldset>
          <fieldset>
            <legend>How many people?</legend>
            <label class="pick" [class.selected]="!asEvent">
              <input type="radio" name="size" [value]="false" [(ngModel)]="asEvent" />
              <span><strong>One crew</strong> <span class="muted pitch">4–8 people, one game.</span></span>
            </label>
            <label class="pick" [class.selected]="asEvent">
              <input type="radio" name="size" [value]="true" [(ngModel)]="asEvent" data-testid="as-event" />
              <span>
                <strong>An event</strong>
                <span class="muted pitch">20–30 people (up to 40), split into crews that all play this game at once. A live board ranks the crews.</span>
              </span>
            </label>
          </fieldset>
          <label for="gname">{{ asEvent ? 'Event name' : 'Game name' }}</label>
          <input id="gname" name="gname" [(ngModel)]="name" maxlength="48" placeholder="e.g. Friday Night Showdown" required />
          @if (asEvent) {
            <label for="crew">Crew size</label>
            <select id="crew" name="crew" [(ngModel)]="crewSize">
              @for (n of crewSizes; track n) {
                <option [ngValue]="n">About {{ n }} per crew</option>
              }
            </select>
            <label class="check">
              <input type="checkbox" name="hostPlays" [(ngModel)]="hostPlays" />
              I'll play in a crew too
            </label>
          } @else {
            <label for="crew">Team size</label>
            <select id="crew" name="crew" [(ngModel)]="maxPlayers">
              @for (n of crewSizes; track n) {
                <option [ngValue]="n">Up to {{ n }} players</option>
              }
            </select>
          }
          <button class="primary" type="submit" [disabled]="busy() || name.trim().length < 3">{{ asEvent ? 'Create event' : 'Create game' }}</button>
          @if (!asEvent) {
            <p class="muted small">You play in a one-crew game. To run one without playing, choose <strong>An event</strong> and untick "I'll play": 4–8 people make one crew.</p>
          }
        </form>
      </aside>
      }
      </aside>
    </div>
  `,
  styles: `
    .grid {
      display: grid;
      grid-template-columns: 1fr 320px;
      gap: 1.5rem;
      align-items: start;
    }
    @media (max-width: 820px) {
      .grid {
        grid-template-columns: 1fr;
      }
    }
    .list {
      list-style: none;
      padding: 0;
      display: grid;
      gap: 0.75rem;
    }
    .game {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 1rem;
      flex-wrap: wrap;
    }
    .game h3 {
      margin: 0;
    }
    .meta {
      margin: 0.2rem 0 0;
      font-size: 0.9rem;
    }
    .actions {
      display: flex;
      align-items: center;
      gap: 0.75rem;
    }
    .side {
      display: grid;
      gap: 1rem;
    }
    .admin form {
      display: grid;
      gap: 0.5rem;
    }
    .warn-box {
      background: rgba(255, 180, 84, 0.12);
      border: 1px solid var(--accent-2);
      border-radius: 8px;
      padding: 0.5rem 0.7rem;
      font-size: 0.88rem;
    }
    .row-btns {
      display: flex;
      gap: 0.5rem;
    }
    .ok-text {
      color: var(--accent);
    }
    .small {
      font-size: 0.82rem;
    }
    .danger {
      color: var(--danger);
      border-color: rgba(255, 107, 122, 0.4);
    }
    .create form {
      display: grid;
      gap: 0.6rem;
    }
    .create button {
      margin-top: 0.4rem;
    }
    fieldset {
      border: 0;
      padding: 0;
      margin: 0 0 0.4rem;
      display: grid;
      gap: 0.5rem;
    }
    legend {
      font-size: 0.85rem;
      color: var(--muted);
      margin-bottom: 0.3rem;
    }
    .pick {
      display: flex;
      gap: 0.6rem;
      align-items: flex-start;
      padding: 0.6rem 0.75rem;
      border: 1px solid var(--border);
      border-radius: 10px;
      cursor: pointer;
      color: var(--text);
      margin: 0;
    }
    .pick.selected {
      border-color: var(--accent);
      background: rgba(124, 245, 196, 0.06);
    }
    .pick input {
      width: auto;
      margin-top: 0.25rem;
    }
    .pitch {
      display: block;
      font-size: 0.8rem;
      margin-top: 0.15rem;
    }
    .empty {
      margin-top: 1rem;
    }
    .past {
      margin-top: 1.5rem;
    }
    .sub {
      margin: 1rem 0 0.4rem;
      font-size: 0.95rem;
      color: var(--muted);
    }
    .game.event {
      border-color: rgba(255, 180, 84, 0.45);
    }
    .check {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      margin: 0.6rem 0;
      font-size: 0.9rem;
    }
    .past summary {
      cursor: pointer;
      font-weight: 600;
      padding: 0.4rem 0;
    }
    .past .list {
      margin-top: 0.6rem;
    }
    .game.old {
      opacity: 0.75;
      padding-top: 0.7rem;
      padding-bottom: 0.7rem;
    }
    .game.old h3 {
      font-size: 1rem;
    }
  `,
})
export class HomeComponent implements OnInit, OnDestroy {
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);
  private readonly sockets = inject(SocketService);
  protected readonly games = signal<GameSummary[] | null>(null);
  protected readonly events = signal<EventSummary[]>([]);
  /** Events gathering or playing (finished ones live on their own pages). */
  protected readonly liveEvents = computed(() => this.events().filter((e) => e.status === 'lobby' || e.status === 'running'));
  /** Finished and ended events: the admin's list, to clear them out. */
  protected readonly pastEvents = computed(() => this.events().filter((e) => e.status === 'finished' || e.status === 'closed'));
  /** Games still open or in play, and games that are over (finished or ended). */
  protected readonly current = computed(() => (this.games() ?? []).filter((g) => g.status === 'lobby' || g.status === 'active'));
  protected readonly past = computed(() => (this.games() ?? []).filter((g) => g.status === 'finished' || g.status === 'closed'));
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly crewSizes = [4, 5, 6, 7, 8];
  protected readonly gameTypes = GAMES;
  protected gameType: GameType = 'omega';
  protected name = '';
  protected maxPlayers = 8;
  protected asEvent = false;
  protected crewSize = 6;
  protected hostPlays = true;
  private off: (() => void) | null = null;
  private readonly session = inject(SessionService);
  protected readonly isAdmin = computed(() => this.session.me()?.isAdmin ?? false);
  private readonly adminOnlyCreate = signal(false);
  /** Players can create games unless the host made that the admin's job. */
  protected readonly canCreate = computed(() => !this.adminOnlyCreate() || this.isAdmin());
  protected readonly adminStatus = signal<AdminStatus | null>(null);
  protected readonly changing = signal(false);
  protected readonly pwError = signal<string | null>(null);
  protected readonly pwDone = signal(false);
  protected pwCurrent = '';
  protected pwNext = '';
  protected pwRepeat = '';
  /** Your own agent, outside any game: connect it as soon as you sign in. */
  protected readonly agent = signal<MyAgentStatus>({ bridgeConnected: false, providerId: null, available: false, detail: null, onServerMachine: false });
  private agentTimer: ReturnType<typeof setInterval> | null = null;

  ngOnInit(): void {
    void this.refresh();
    this.off = this.sockets.on('games:changed', () => void this.refresh());
    void this.session.authConfig().then(
      (c) => this.adminOnlyCreate.set(c.adminOnlyCreate),
      () => undefined,
    );
    if (this.isAdmin()) void this.loadAdmin();
    void this.loadAgent();
    // The agent connects from a terminal, so check now and then (cheap: one small request).
    this.agentTimer = setInterval(() => void this.loadAgent(), 4000);
  }

  ngOnDestroy(): void {
    this.off?.();
    if (this.agentTimer) clearInterval(this.agentTimer);
  }

  private async loadAgent(): Promise<void> {
    try {
      const next = await this.api.get<MyAgentStatus>('/api/bridges/status');
      const cur = this.agent();
      if (
        cur.bridgeConnected !== next.bridgeConnected ||
        cur.available !== next.available ||
        cur.providerId !== next.providerId ||
        cur.detail !== next.detail ||
        cur.onServerMachine !== next.onServerMachine
      ) {
        this.agent.set(next);
      }
    } catch {
      /* non-critical */
    }
  }

  private async loadAdmin(): Promise<void> {
    try {
      this.adminStatus.set(await this.api.get<AdminStatus>('/api/admin/status'));
    } catch {
      /* non-critical */
    }
  }

  protected async changePassword(): Promise<void> {
    this.pwError.set(null);
    if (this.pwNext !== this.pwRepeat) {
      this.pwError.set('The two new passwords are different.');
      return;
    }
    this.busy.set(true);
    try {
      this.adminStatus.set(await this.api.post<AdminStatus>('/api/admin/password', { current: this.pwCurrent, next: this.pwNext }));
      this.pwCurrent = this.pwNext = this.pwRepeat = '';
      this.changing.set(false);
      this.pwDone.set(true);
    } catch (err) {
      this.pwError.set((err as Error).message);
    } finally {
      this.busy.set(false);
    }
  }

  protected label(status: GameSummary['status']): string {
    return STATUS_LABEL[status];
  }

  protected when(iso: string): string {
    return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  }

  protected gameName(type: GameType): string {
    return GAMES.find((g) => g.type === type)?.name ?? type;
  }

  async refresh(): Promise<void> {
    try {
      const [games, events] = await Promise.all([this.api.get<GameSummary[]>('/api/games'), this.api.get<EventSummary[]>('/api/events')]);
      this.games.set(games);
      this.events.set(events);
    } catch (err) {
      this.error.set((err as Error).message);
    }
  }

  async create(): Promise<void> {
    if (this.asEvent) {
      await this.act(async () => {
        const e = await this.api.post<EventView>('/api/events', { name: this.name.trim(), gameType: this.gameType, crewSize: this.crewSize, hostPlays: this.hostPlays });
        await this.router.navigate(['/events', e.id]);
      });
      return;
    }
    await this.act(async () => {
      const game = await this.api.post<GameSummary>('/api/games', { name: this.name.trim(), gameType: this.gameType, maxPlayers: this.maxPlayers });
      await this.router.navigate(['/games', game.id]);
    });
  }

  async join(game: GameSummary): Promise<void> {
    await this.act(async () => {
      await this.api.post(`/api/games/${game.id}/join`);
      await this.router.navigate(['/games', game.id]);
    });
  }

  async openEvent(e: EventSummary): Promise<void> {
    await this.act(async () => {
      if (!e.isMember && e.status === 'lobby') await this.api.post(`/api/events/${e.id}/join`);
      await this.router.navigate(['/events', e.id]);
    });
  }

  /** The admin removes a game, whoever created it: ended if still going, then off every list. */
  async removeGame(g: GameSummary): Promise<void> {
    const live = g.status === 'lobby' || g.status === 'active';
    if (!confirm(`Remove "${g.name}"?${live ? ' It is still going: it ends for everyone in it.' : ''} It disappears from everyone's lists.`)) return;
    await this.act(async () => {
      await this.api.delete(`/api/games/${g.id}`);
      await this.refresh();
    });
  }

  /** The admin removes an event with all its crews' games. */
  async removeEvent(e: EventSummary): Promise<void> {
    const live = e.status === 'lobby' || e.status === 'running';
    if (!confirm(`Remove the event "${e.name}" and its crews' games?${live ? ' It is still going: it ends for everyone in it.' : ''} It disappears from everyone's lists.`)) return;
    await this.act(async () => {
      await this.api.delete(`/api/events/${e.id}`);
      await this.refresh();
    });
  }

  async open(game: GameSummary): Promise<void> {
    await this.router.navigate(['/games', game.id]);
  }

  private async act(fn: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      await fn();
    } catch (err) {
      this.error.set((err as Error).message);
      await this.refresh();
    } finally {
      this.busy.set(false);
    }
  }
}
