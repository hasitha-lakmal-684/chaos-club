import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, type OnDestroy } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import type { EventCrewView, EventView, GameType } from '@chaos-club/shared-contracts';
import { ApiService } from '../core/api.service';
import { SessionService } from '../core/session.service';
import { SocketService } from '../core/socket.service';

const GAME_NAMES: Record<GameType, string> = {
  omega: 'OMEGA: The Last Protocol',
  'engine-room': 'Engine Room Panic',
  'alien-survival': 'Alien Survival',
  interrogation: 'The Interrogation',
  'creature-lab': 'Creature Lab',
  'launch-night': 'Launch Night',
  'spec-telephone': 'Spec Telephone',
  incident: '3 AM Incident',
  'ship-it': 'Ship It',
};

/**
 * An event: 20–30 people split into crews that all play the same game (docs/events-plan.md).
 * Before the start: who's here, the crews (the host splits and moves people). After: every
 * crew's game, and a button to your own.
 */
@Component({
  selector: 'cc-event',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page" [class.big]="big()">
      <a routerLink="/" class="back muted">← All games</a>
      @if (event(); as e) {
        <header class="title">
          <div>
            <p class="eyebrow">Event · {{ gameName(e.gameType) }}</p>
            <h1>{{ e.name }}</h1>
            <p class="muted">Hosted by {{ e.hostName }} · {{ e.members.length }}/{{ e.maxMembers }} people · crews of about {{ e.crewSize }}</p>
          </div>
          <div class="actions">
            <span class="chip" [class.ok]="e.status === 'running'">{{ statusLabel(e) }}</span>
            @if (e.status !== 'lobby') {
              <button class="ghost" [attr.aria-pressed]="big()" (click)="big.set(!big())" title="Bigger board, for sharing on the main call">
                {{ big() ? 'Normal view' : 'Big screen' }}
              </button>
            }
            @if (e.me.isHost && (e.status === 'lobby' || e.status === 'running')) {
              <button class="ghost danger-btn" (click)="end()" [disabled]="busy()" data-testid="event-end">End event</button>
            }
          </div>
        </header>

        @if (error()) {
          <p class="error" role="alert">{{ error() }}</p>
        }

        @if (e.status === 'lobby') {
          @if (!e.me.isMember) {
            <section class="panel join">
              <p>Join the event; the host will split everyone into crews.</p>
              <button class="primary" (click)="post('join')" [disabled]="busy()" data-testid="event-join">Join event</button>
            </section>
          }
          <section class="panel">
            <div class="row">
              <h2>Who's here</h2>
              @if (e.me.isMember && !e.me.isHost) {
                <button class="ghost small" (click)="post('leave')" [disabled]="busy()">Leave</button>
              }
            </div>
            <ul class="people" data-testid="event-members">
              @for (m of e.members; track m.userId) {
                <li class="person" [class.me]="m.userId === me()" [class.loose]="crewsSplit() && m.crew === null && (e.hostPlays || m.userId !== e.hostUserId)">
                  {{ m.displayName }}{{ m.userId === e.hostUserId ? ' (host)' : '' }}
                </li>
              }
            </ul>
            @if (e.me.isHost) {
              <div class="host-row">
                <button class="primary" (click)="post('split')" [disabled]="busy() || players() < e.minCrew" data-testid="event-split">
                  {{ crewsSplit() ? 'Split again' : 'Split into crews' }}
                </button>
                @if (crewsSplit()) {
                  <button class="primary" (click)="start()" [disabled]="busy() || loose() > 0" data-testid="event-start">Start the event</button>
                }
                <span class="muted small">
                  @if (players() < e.minCrew) {
                    Need at least {{ e.minCrew }} players.
                  } @else if (loose() > 0) {
                    {{ loose() }} without a crew: split again or move them.
                  } @else if (crewsSplit()) {
                    Set up a breakout room per crew, then start.
                  } @else {
                    {{ players() }} players{{ e.hostPlays ? '' : ' (you are running the event, not playing)' }}.
                  }
                </span>
              </div>
            } @else if (!crewsSplit()) {
              <p class="muted small">Waiting for {{ e.hostName }} to split everyone into crews.</p>
            }
          </section>
        }

        @if (e.status === 'finished' && podium().length > 0) {
          <section class="panel podium" data-testid="event-podium">
            <p class="eyebrow">Final ranking</p>
            <ol>
              @for (c of podium(); track c.index) {
                <li [attr.data-rank]="c.rank">
                  <span class="medal">{{ c.rank }}</span>
                  <strong>{{ c.name }}</strong>
                  <span class="muted">{{ c.standing?.label }}</span>
                </li>
              }
            </ol>
          </section>
        }

        @if (e.crews.length > 0) {
          @if (myCrew(); as c) {
            <section class="panel mine" data-testid="event-my-crew">
              <p class="eyebrow">Your crew</p>
              <h2>{{ c.name }}</h2>
              @if (e.status === 'lobby') {
                <p>Join your crew's breakout room: {{ names(c) }}.</p>
              } @else if (c.gameId) {
                <a class="button primary" [routerLink]="['/games', c.gameId]" data-testid="event-go">Go to your crew's game</a>
              }
            </section>
          }
          <section class="crews" data-testid="event-crews">
            @for (c of board(); track c.index) {
              <article class="panel crew" [class.mine]="c.index === e.me.crew" [attr.data-rank]="c.rank" data-testid="event-crew">
                <div class="row">
                  <h3>
                    @if (c.rank && e.status !== 'lobby') {
                      <span class="medal" data-testid="event-rank">{{ c.rank }}</span>
                    }
                    {{ c.name }}
                  </h3>
                  @if (c.gameStatus) {
                    <span class="chip" [class.ok]="c.gameStatus === 'active'">{{ gameStatusLabel(c) }}</span>
                  } @else {
                    <span class="muted small">{{ c.members.length }} people</span>
                  }
                </div>
                @if (c.standing; as s) {
                  <p class="standing" [class.won]="s.won === true" [class.lost]="s.won === false">{{ s.label }}</p>
                  <div class="bar"><div class="fill" [class.won]="s.won === true" [class.lost]="s.won === false" [style.width.%]="s.progress * 100"></div></div>
                }
                <ul class="people">
                  @for (m of c.members; track m.userId) {
                    <li class="person" [class.me]="m.userId === me()">
                      {{ m.displayName }}
                      @if (e.me.isHost && e.status === 'lobby') {
                        <select [attr.aria-label]="'Move ' + m.displayName" (change)="move(m.userId, $event)" [disabled]="busy()">
                          @for (o of e.crews; track o.index) {
                            <option [value]="o.index" [selected]="o.index === c.index">{{ o.name }}</option>
                          }
                        </select>
                      }
                    </li>
                  }
                </ul>
              </article>
            }
          </section>
        }
      } @else if (error()) {
        <p class="error" role="alert">{{ error() }}</p>
      } @else {
        <p class="muted">Gathering the crews…</p>
      }
    </div>
  `,
  styles: `
    .page {
      display: grid;
      gap: 1rem;
    }
    .back {
      text-decoration: none;
      font-size: 0.9rem;
    }
    .title {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 1rem;
      flex-wrap: wrap;
    }
    h1 {
      margin: 0.2rem 0;
    }
    h2,
    h3 {
      margin: 0;
    }
    .actions,
    .row,
    .host-row {
      display: flex;
      align-items: center;
      gap: 0.6rem;
      flex-wrap: wrap;
    }
    .row {
      justify-content: space-between;
    }
    .host-row {
      margin-top: 1rem;
    }
    .people {
      list-style: none;
      padding: 0;
      margin: 0.7rem 0 0;
      display: flex;
      flex-wrap: wrap;
      gap: 0.4rem;
    }
    .person {
      display: inline-flex;
      align-items: center;
      gap: 0.35rem;
      padding: 0.3rem 0.65rem;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.06);
      border: 1px solid var(--border);
      font-size: 0.88rem;
    }
    .person.me {
      border-color: var(--accent);
      color: var(--accent);
    }
    .person.loose {
      border-color: var(--accent-2);
    }
    .person select {
      font-size: 0.75rem;
      padding: 0.1rem 0.2rem;
      background: transparent;
      color: var(--muted);
      border: none;
    }
    .crews {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
      gap: 0.8rem;
    }
    .crew.mine,
    .panel.mine {
      border-color: var(--accent);
    }
    .standing {
      margin: 0.4rem 0 0.4rem;
      font-weight: 700;
    }
    .standing.won {
      color: var(--accent);
    }
    .standing.lost {
      color: var(--danger);
    }
    .bar {
      height: 8px;
      border-radius: 4px;
      background: rgba(255, 255, 255, 0.08);
      overflow: hidden;
    }
    .fill {
      height: 100%;
      background: var(--accent-2);
      transition: width 0.8s ease;
    }
    .fill.won {
      background: var(--accent);
    }
    .fill.lost {
      background: var(--danger);
    }
    .medal {
      display: inline-grid;
      place-items: center;
      width: 1.7rem;
      height: 1.7rem;
      margin-right: 0.3rem;
      border-radius: 50%;
      font-size: 0.85rem;
      font-weight: 800;
      background: #3a4152;
      color: #fff;
    }
    [data-rank='1'] .medal {
      background: linear-gradient(135deg, #ffe08a, #d4a11e);
      color: #3a2700;
    }
    [data-rank='2'] .medal {
      background: linear-gradient(135deg, #f1f4f8, #a3adbc);
      color: #1d2430;
    }
    [data-rank='3'] .medal {
      background: linear-gradient(135deg, #f0b98a, #a8662f);
      color: #2c1500;
    }
    .podium ol {
      list-style: none;
      padding: 0;
      margin: 0.5rem 0 0;
      display: grid;
      gap: 0.5rem;
    }
    .podium li {
      display: flex;
      align-items: center;
      gap: 0.6rem;
      font-size: 1.15rem;
      animation: rise 0.5s ease-out both;
    }
    .podium li[data-rank='1'] {
      font-size: 1.5rem;
    }
    .podium li:nth-child(2) {
      animation-delay: 0.15s;
    }
    .podium li:nth-child(3) {
      animation-delay: 0.3s;
    }
    @keyframes rise {
      from {
        opacity: 0;
        transform: translateY(10px);
      }
    }
    .big .crews {
      grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
    }
    .big .crew h3 {
      font-size: 1.6rem;
    }
    .big .standing {
      font-size: 1.25rem;
    }
    .big .bar {
      height: 14px;
    }
    .big .panel.mine:not(.crew),
    .big .back {
      display: none;
    }
    @media (prefers-reduced-motion: reduce) {
      .podium li,
      .fill {
        animation: none;
        transition: none;
      }
    }
    .button {
      display: inline-block;
      margin-top: 0.6rem;
      text-decoration: none;
      padding: 0.65rem 1.2rem;
      border-radius: 10px;
      font-weight: 700;
    }
    .button.primary {
      background: var(--accent);
      color: #04110b;
    }
    .crew .people {
      flex-direction: column;
      align-items: stretch;
    }
    .crew .person {
      justify-content: space-between;
      white-space: nowrap;
    }
    .small {
      font-size: 0.85rem;
    }
  `,
})
export class EventComponent implements OnDestroy {
  private readonly api = inject(ApiService);
  private readonly sockets = inject(SocketService);
  private readonly router = inject(Router);
  readonly eventId = input.required<string>();

  protected readonly event = signal<EventView | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  private readonly session = inject(SessionService);
  protected readonly me = computed(() => this.session.me()?.id ?? null);
  private wasRunning: boolean | null = null;
  private readonly off: () => void;
  private readonly poll = setInterval(() => {
    if (this.event()?.status === 'running') void this.load();
  }, 5000);

  /** The big-screen board, for sharing on the main call. */
  protected readonly big = signal(false);
  protected readonly crewsSplit = computed(() => (this.event()?.crews.length ?? 0) > 0);
  /** Crews by rank once the event runs; in crew order before. */
  protected readonly board = computed(() => {
    const e = this.event();
    if (!e) return [];
    if (e.status === 'lobby') return e.crews;
    return [...e.crews].sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99) || a.index - b.index);
  });
  protected readonly podium = computed(() => this.board().filter((c) => c.rank !== null && c.rank <= 3));
  protected readonly players = computed(() => {
    const e = this.event();
    return e ? e.members.filter((m) => e.hostPlays || m.userId !== e.hostUserId).length : 0;
  });
  protected readonly loose = computed(() => {
    const e = this.event();
    return e ? e.members.filter((m) => m.crew === null && (e.hostPlays || m.userId !== e.hostUserId)).length : 0;
  });
  protected readonly myCrew = computed<EventCrewView | null>(() => {
    const e = this.event();
    return e && e.me.crew !== null ? (e.crews[e.me.crew] ?? null) : null;
  });

  constructor() {
    this.off = this.sockets.on('event:changed', (msg) => {
      if (msg.eventId === this.eventId()) void this.load();
    });
    effect(() => {
      const id = this.eventId();
      this.sockets.watchEvent(id);
      void this.load();
    });
  }

  ngOnDestroy(): void {
    clearInterval(this.poll);
    this.off();
    this.sockets.unwatchEvent();
  }

  protected gameName(t: GameType): string {
    return GAME_NAMES[t] ?? t;
  }

  protected statusLabel(e: EventView): string {
    return { lobby: 'Gathering', running: 'Crews playing', finished: 'All crews finished', closed: 'Ended' }[e.status];
  }

  protected gameStatusLabel(c: EventCrewView): string {
    return { lobby: 'Starting', active: 'Playing', finished: 'Finished', closed: 'Ended' }[c.gameStatus!];
  }

  protected names(c: EventCrewView): string {
    return c.members.map((m) => m.displayName).join(', ');
  }

  protected async post(path: string, body: unknown = {}): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      this.apply(await this.api.post<EventView>(`/api/events/${this.eventId()}/${path}`, body));
    } catch (err) {
      this.error.set((err as Error).message);
    } finally {
      this.busy.set(false);
    }
  }

  protected start(): Promise<void> {
    return this.post('start');
  }

  protected end(): void {
    if (confirm('End the event for everyone? Every crew game still running stops.')) void this.post('end');
  }

  protected move(userId: string, event: Event): void {
    void this.post('move', { userId, crew: Number((event.target as HTMLSelectElement).value) });
  }

  private async load(): Promise<void> {
    try {
      this.apply(await this.api.get<EventView>(`/api/events/${this.eventId()}`));
    } catch (err) {
      this.error.set((err as Error).message);
    }
  }

  /** Shows the event; when it starts, takes each player to their own crew's game. */
  private apply(e: EventView): void {
    this.event.set(e);
    const running = e.status === 'running';
    if (this.wasRunning === false && running && e.me.gameId) void this.router.navigate(['/games', e.me.gameId]);
    this.wasRunning = running;
  }
}
