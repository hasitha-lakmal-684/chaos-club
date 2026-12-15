import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, type OnDestroy } from '@angular/core';
import type {
  EngineActionResponse,
  EngineControlView,
  EnginePrivateView,
  EngineRepair,
  EngineStateResponse,
  EngineView,
} from '@chaos-club/shared-contracts';
import { ApiService } from '../core/api.service';
import { SocketService } from '../core/socket.service';
import { uuid } from '../core/uuid';
import { EngineControlComponent } from './engine-control.component';
import { EngineSceneComponent } from './engine-scene.component';

/** A duration from the server plus the local moment it arrived: counts down on this laptop's clock. */
interface Timed {
  remainingMs: number;
  at: number;
}

/** Engine Room Panic: your order, your panel, the crew and the ship. */
@Component({
  selector: 'cc-engine-room',
  imports: [EngineControlComponent, EngineSceneComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.shift-on]': "view()?.phase === 'running' && !view()?.paused" },
  template: `
    @if (view(); as v) {
      <section class="panel status" data-testid="engine-status">
        <div class="row">
          <div>
            <p class="eyebrow">Shift {{ v.shift }} of {{ v.shiftsTotal }} · {{ v.ship.name }}</p>
            <h2>{{ v.shiftTitle }}</h2>
          </div>
          @if (v.phase === 'running' || v.phase === 'countdown') {
            @if (v.paused) {
              <button class="primary" (click)="send({ type: 'resume' })" [disabled]="busy()">Resume</button>
            } @else {
              <button class="ghost" (click)="send({ type: 'pause' })" [disabled]="busy()">Pause</button>
            }
          }
        </div>
        @if (v.shift === 1 && !v.outcome) {
          <p class="design" [attr.data-status]="v.design.status" data-testid="engine-design">
            @switch (v.design.status) {
              @case ('designing') {
                <span class="spinner" aria-hidden="true"></span> {{ v.design.byName }}'s agent is designing your voyage while you shake down.
              }
              @case ('ai') {
                Your voyage is ready ({{ v.design.byName }}'s agent drew it up). It's revealed after this shift.
              }
              @case ('library') {
                Your voyage comes from the ship's library.
              }
              @default {
                No agent on the host's computer to design a voyage yet; the ship's library has one ready.
              }
            }
          </p>
        }
        <cc-engine-scene [view]="v" [meId]="meId()" [timers]="timers()" />
        @if (v.boosts.spareHand || v.boosts.slowerClocksMs > 0) {
          <div class="boosts" data-testid="engine-boosts">
            @if (v.boosts.spareHand) {
              <span class="chip ok">Spare hand standing by</span>
            }
            @if (v.boosts.slowerClocksMs > 0) {
              <span class="chip ok">Slower clocks: +{{ v.boosts.slowerClocksMs / 1000 }} s per order</span>
            }
          </div>
        }
        <div class="gauges">
          <div class="gauge" [class.danger]="v.hull <= v.hullMax * 0.35" data-testid="engine-hull">
            <span class="label">Hull</span>
            <div class="bar"><div class="fill hull" [style.width.%]="(v.hull / v.hullMax) * 100"></div></div>
            <span class="num mono">{{ v.hull }}</span>
          </div>
          <div class="gauge" data-testid="engine-progress">
            <span class="label">Shift</span>
            <div class="bar"><div class="fill go" [style.width.%]="v.target ? (v.progress / v.target) * 100 : 0"></div></div>
            <span class="num mono">{{ v.progress }}/{{ v.target || '?' }}</span>
          </div>
        </div>
      </section>

      @if (v.paused) {
        <section class="panel notice" data-testid="engine-paused">
          <h3>Paused</h3>
          <p class="muted">{{ pausedText(v) }}</p>
        </section>
      }

      @if (v.outcome; as o) {
        <section class="panel outcome" [attr.data-result]="o.result" data-testid="engine-outcome">
          <p class="eyebrow">{{ o.result === 'victory' ? 'Made it to port' : 'Lost at sea' }}</p>
          <h2>{{ o.result === 'victory' ? 'Victory!' : 'The ship went down' }}</h2>
          <p>{{ o.reason }}</p>
          @if (awards().length > 0) {
            <ul class="awards" data-testid="engine-awards">
              @for (a of awards(); track a.title) {
                <li><span class="award">{{ a.title }}</span> {{ a.who }} <span class="muted">({{ a.why }})</span></li>
              }
            </ul>
          }
          <table class="stats">
            <thead>
              <tr><th>Crew</th><th>Done on their panel</th><th>Their orders done</th><th>Missed</th><th>Stray clicks</th></tr>
            </thead>
            <tbody>
              @for (c of v.crew; track c.userId) {
                <tr>
                  <td>{{ c.displayName }}</td>
                  <td class="mono">{{ c.stats.done }}</td>
                  <td class="mono">{{ c.stats.relayed }}</td>
                  <td class="mono">{{ c.stats.missed }}</td>
                  <td class="mono">{{ c.stats.strays }}</td>
                </tr>
              }
            </tbody>
          </table>
        </section>
      } @else if (v.phase === 'between') {
        <section class="panel between" data-testid="engine-between">
          <h3>{{ v.shift === 1 ? 'Before we cast off' : 'Workshop: catch your breath' }}</h3>
          @if (v.shift === 2) {
            <div class="reveal" data-testid="engine-reveal">
              <p class="eyebrow">Your voyage</p>
              <h3>{{ v.ship.name }}</h3>
              <p><strong>{{ v.ship.captain }}</strong> takes the helm. {{ v.ship.setting }}</p>
              <span class="chip" [class.ok]="v.ship.source === 'ai'">
                {{ v.ship.source === 'ai' ? 'Designed by ' + (v.design.byName ?? 'the host') + "'s agent" : "From the ship's library" }}
              </span>
            </div>
          }
          @if (v.workshop; as w) {
            <p>Shift {{ v.shift - 1 }} cleared. Talk it over and vote for <strong>one</strong> repair; the most votes win.</p>
            <div class="repairs" data-testid="engine-workshop">
              @for (r of w.options; track r.id) {
                <button
                  type="button"
                  class="repair"
                  [class.mine]="myVote() === r.id"
                  [attr.aria-pressed]="myVote() === r.id"
                  (click)="vote(r.id)"
                  [disabled]="busy()"
                  data-testid="engine-repair"
                >
                  <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
                    @switch (r.id) {
                      @case ('patch') {
                        <path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3.5 17.5l3 3 5.8-5.8a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4z" />
                      }
                      @case ('clocks') {
                        <circle cx="12" cy="13.5" r="7.5" />
                        <path d="M12 13.5V9.5M10 2.5h4M12 2.5v3.5M18.5 6.5l1.5-1.5" />
                      }
                      @default {
                        <circle cx="9" cy="7.5" r="3.5" />
                        <path d="M2.5 20.5c0-3.6 2.9-6.5 6.5-6.5s6.5 2.9 6.5 6.5M18.5 8v6M15.5 11h6" />
                      }
                    }
                  </svg>
                  <strong>{{ r.title }}</strong>
                  <span class="muted small">{{ r.detail }}</span>
                  <span class="voters">
                    @for (id of r.votes; track id) {
                      <span class="chip">{{ nameOf(id) }}</span>
                    }
                  </span>
                </button>
              }
            </div>
            <p class="muted small">Your new panel is below. Voting means you're ready; the shift starts when everyone has voted.</p>
          } @else {
            <p>{{ v.ship.setting }}</p>
            <p class="muted">
              Look over your panel below. When the shift starts, orders appear at the top. Most of them are for a control on
              <strong>someone else's</strong> panel: read yours out loud, and listen for your control names.
            </p>
          }
          <div class="ready-row">
            @if (meReady()) {
              <span class="chip ok">You're ready</span>
            } @else if (!v.workshop) {
              <button class="primary" (click)="send({ type: 'ready' })" [disabled]="busy()">Ready</button>
            }
            <span class="muted" data-testid="engine-ready">{{ v.ready.length }}/{{ onlineCount() }} ready</span>
          </div>
        </section>
      } @else if (v.phase === 'countdown') {
        <section class="panel countdown" data-testid="engine-countdown">
          <span class="big mono">{{ countdown() }}</span>
          <span class="muted">Get ready to shout</span>
        </section>
      }

      @if (v.emergency; as e) {
        <section class="panel emergency" role="alert" data-testid="engine-emergency">
          <p class="eyebrow">Emergency · everyone, your own panel!</p>
          <p class="alarm-text">{{ e.text }}</p>
          <div class="bar"><div class="fill alarm-fill" [style.width.%]="emergencyFraction() * 100"></div></div>
          <p class="small">
            {{ e.fixed }}/{{ e.total }} fixed ·
            @if (me()?.emergencyLeft; as left) {
              <strong>you have {{ left }} to fix</strong>
            } @else {
              <strong>your panel is done</strong>
            }
          </p>
        </section>
      }

      @if (v.phase === 'running' && !v.paused) {
        <section class="panel order" [class.none]="!me()?.order" [class.hurry]="orderFraction() < 0.3" data-testid="engine-order">
          @for (o of myOrder(); track o.id) {
            <div class="slip" [attr.data-kind]="o.kind">
              <p class="eyebrow">{{ orderLabel[o.kind] }}</p>
              <p class="order-text">{{ o.text }}</p>
              <div class="bar"><div class="fill order-fill" [style.width.%]="orderFraction() * 100"></div></div>
            </div>
          } @empty {
            <p class="muted">Next order incoming…</p>
          }
        </section>
      }

      @if (me(); as m) {
        <section class="panel mine" data-testid="engine-panel">
          <p class="eyebrow">Your panel</p>
          <div class="grid">
            @for (c of m.panel; track c.id) {
              <cc-engine-control [control]="c" [disabled]="!canTouch()" (set)="setControl(c, $event)" />
            }
          </div>
        </section>
      }

      @if (v.log.length > 0) {
        <section class="panel">
          <p class="eyebrow">Ship's log</p>
          <ol class="log" aria-live="polite">
            @for (e of recentLog(); track e.id) {
              <li [attr.data-kind]="e.kind">{{ e.text }}</li>
            }
          </ol>
        </section>
      }

      @if (error()) {
        <p class="error" role="alert">{{ error() }}</p>
      }
    } @else if (error()) {
      <p class="error" role="alert">{{ error() }}</p>
    } @else {
      <p class="muted">Firing up the boilers…</p>
    }
  `,
  styles: `
    :host {
      display: grid;
      gap: 1rem;
    }
    h2 {
      margin: 0.2rem 0 0;
    }
    .row {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 1rem;
    }
    .gauges {
      display: grid;
      gap: 0.4rem;
      margin-top: 0.8rem;
    }
    .gauge {
      display: grid;
      grid-template-columns: 3.5rem 1fr 3.5rem;
      align-items: center;
      gap: 0.6rem;
      font-size: 0.85rem;
    }
    .label {
      color: var(--muted);
    }
    .num {
      text-align: right;
    }
    .bar {
      height: 10px;
      border-radius: 5px;
      background: rgba(255, 255, 255, 0.08);
      overflow: hidden;
    }
    .bar.small {
      height: 6px;
    }
    .fill {
      height: 100%;
      transition: width 0.3s ease;
    }
    .hull {
      background: linear-gradient(90deg, #ff6b7a, #ffb454 40%, #7cf5c4);
      background-size: 300% 100%;
      background-position: right;
    }
    .danger .hull {
      background: var(--danger);
    }
    .danger .num {
      color: var(--danger);
    }
    .go {
      background: var(--accent);
    }
    cc-engine-scene {
      display: block;
      margin-top: 0.8rem;
    }
    .order {
      text-align: center;
      background: #fff3d6;
      color: #2a1c08;
      border: 2px dashed #c9962f;
      overflow: hidden;
    }
    .order .eyebrow {
      color: #9a5a17;
    }
    .slip {
      animation: stamp 0.35s cubic-bezier(0.3, 1.5, 0.5, 1);
    }
    .order-text {
      font-size: clamp(1.4rem, 3.8vw, 2.2rem);
      font-weight: 900;
      margin: 0.3rem 0 0.8rem;
      line-height: 1.15;
      font-family: var(--mono), monospace;
      text-transform: uppercase;
    }
    .order .bar {
      background: rgba(42, 28, 8, 0.15);
    }
    .order-fill {
      background: #e0861f;
      transition: width 0.1s linear;
    }
    .hurry {
      border-color: var(--danger);
      background: #ffe1e1;
    }
    .hurry .slip {
      animation: jitter 0.2s linear infinite;
    }
    .hurry .order-fill {
      background: var(--danger);
    }
    .order.none {
      background: rgba(255, 243, 214, 0.08);
      color: inherit;
      border-color: rgba(201, 150, 47, 0.4);
    }
    @keyframes stamp {
      from {
        transform: scale(1.25) rotate(-3deg);
        opacity: 0;
      }
    }
    @keyframes jitter {
      0%,
      100% {
        transform: translateX(0);
      }
      25% {
        transform: translateX(-2px);
      }
      75% {
        transform: translateX(2px);
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .slip,
      .hurry .slip {
        animation: none;
      }
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
      gap: 0.75rem;
    }
    @media (max-width: 520px) {
      .grid {
        grid-template-columns: 1fr 1fr;
      }
    }
    .design {
      margin: 0.5rem 0 0;
      font-size: 0.85rem;
      color: var(--muted);
      display: flex;
      align-items: center;
      gap: 0.45rem;
    }
    .design[data-status='ai'] {
      color: var(--accent);
    }
    .spinner {
      width: 0.8rem;
      height: 0.8rem;
      border-radius: 50%;
      border: 2px solid rgba(124, 245, 196, 0.25);
      border-top-color: var(--accent);
      animation: spin 0.9s linear infinite;
      flex: none;
    }
    @keyframes spin {
      to {
        transform: rotate(360deg);
      }
    }
    .reveal {
      margin: 0.3rem 0 0.9rem;
      padding: 0.8rem 1rem;
      border-radius: 12px;
      background: linear-gradient(135deg, rgba(255, 180, 84, 0.14), rgba(124, 184, 255, 0.08));
      border: 1px solid rgba(255, 180, 84, 0.35);
      animation: stamp 0.4s ease-out;
    }
    .reveal h3 {
      margin: 0.1rem 0 0.3rem;
      font-size: 1.4rem;
    }
    .boosts {
      display: flex;
      flex-wrap: wrap;
      gap: 0.4rem;
      margin-top: 0.6rem;
    }
    .emergency {
      text-align: center;
      background: #3a0d14;
      border: 2px solid var(--danger);
      animation: siren 0.8s ease-in-out infinite alternate;
    }
    .emergency .eyebrow {
      color: #ffb3bc;
    }
    .alarm-text {
      font: 900 clamp(1.5rem, 4.5vw, 2.4rem) var(--mono), monospace;
      margin: 0.2rem 0 0.7rem;
      color: #fff;
      text-transform: uppercase;
    }
    .alarm-fill {
      background: var(--danger);
      transition: width 0.1s linear;
    }
    @keyframes siren {
      from {
        box-shadow: 0 0 0 rgba(255, 107, 122, 0);
      }
      to {
        box-shadow: 0 0 28px rgba(255, 107, 122, 0.7);
      }
    }
    .slip[data-kind='two-hander'] .order-text {
      font-size: clamp(1.1rem, 2.8vw, 1.6rem);
    }
    .slip[data-kind='static'] .order-text {
      letter-spacing: 0.08em;
      text-shadow: 1px 0 rgba(224, 134, 31, 0.6), -1px 0 rgba(124, 184, 255, 0.6);
    }
    .repairs {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
      gap: 0.6rem;
      margin: 0.6rem 0;
    }
    .repair {
      display: grid;
      gap: 0.25rem;
      justify-items: center;
      text-align: center;
      padding: 0.8rem 0.6rem;
      border-radius: 12px;
      background: linear-gradient(160deg, #2b3242, #1b2130);
      border: 2px solid rgba(255, 255, 255, 0.08);
      transition:
        transform 0.1s ease,
        border-color 0.15s ease;
    }
    .repair:hover:not(:disabled) {
      transform: translateY(-2px);
    }
    .repair.mine {
      border-color: var(--accent);
      box-shadow: 0 0 14px rgba(124, 245, 196, 0.35);
    }
    .repair .icon {
      width: 30px;
      height: 30px;
      fill: none;
      stroke: var(--accent-2);
      stroke-width: 1.8;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    .repair.mine .icon {
      stroke: var(--accent);
    }
    /* On a phone, during a shift, what you act on comes first: the alarm, your order, your panel. */
    @media (max-width: 640px) {
      :host(.shift-on) .emergency {
        order: -3;
      }
      :host(.shift-on) .order {
        order: -2;
      }
      :host(.shift-on) .mine {
        order: -1;
      }
    }
    .voters {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: 0.25rem;
      min-height: 1.4rem;
    }
    .small {
      font-size: 0.82rem;
    }
    .awards {
      list-style: none;
      padding: 0;
      margin: 0.6rem 0;
      display: grid;
      gap: 0.3rem;
    }
    .award {
      display: inline-block;
      font-weight: 800;
      color: var(--accent-2);
      margin-right: 0.3rem;
    }
    @media (prefers-reduced-motion: reduce) {
      .emergency {
        animation: none;
      }
    }
    .log {
      list-style: none;
      padding: 0;
      margin: 0.4rem 0 0;
      font-size: 0.85rem;
      display: grid;
      gap: 0.2rem;
    }
    .log [data-kind='done'] {
      color: var(--accent);
    }
    .log [data-kind='missed'] {
      color: var(--danger);
    }
    .log [data-kind='info'] {
      color: var(--muted);
    }
    .countdown {
      display: grid;
      justify-items: center;
      gap: 0.3rem;
    }
    .big {
      font-size: 4rem;
      font-weight: 800;
      line-height: 1;
    }
    .ready-row {
      display: flex;
      gap: 0.8rem;
      align-items: center;
    }
    .notice {
      border-color: rgba(255, 180, 84, 0.5);
    }
    .outcome[data-result='victory'] {
      border-color: rgba(124, 245, 196, 0.6);
    }
    .outcome[data-result='defeat'] {
      border-color: rgba(255, 107, 122, 0.6);
    }
    .stats {
      width: 100%;
      border-collapse: collapse;
      font-size: 0.85rem;
      margin-top: 0.6rem;
    }
    .stats th,
    .stats td {
      text-align: left;
      padding: 0.3rem 0.4rem;
      border-bottom: 1px solid var(--border);
    }
  `,
})
export class EngineRoomComponent implements OnDestroy {
  private readonly api = inject(ApiService);
  private readonly sockets = inject(SocketService);
  readonly gameId = input.required<string>();
  readonly meId = input<string | null>(null);

  protected readonly view = signal<EngineView | null>(null);
  protected readonly me = signal<EnginePrivateView | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  /** Local clock, ticking while timers run. */
  protected readonly clock = signal(Date.now());
  private meVersion = 0;
  /** The game `meVersion` belongs to. */
  private meGame = '';
  private viewAt = Date.now();
  private meAt = Date.now();
  private readonly offs: (() => void)[] = [];
  private readonly ticker = setInterval(() => this.clock.set(Date.now()), 100);

  protected readonly onlineCount = computed(() => this.view()?.crew.filter((c) => c.online).length ?? 0);
  protected readonly meReady = computed(() => !!this.meId() && (this.view()?.ready.includes(this.meId()!) ?? false));
  protected readonly canTouch = computed(() => this.view()?.phase === 'running' && !this.view()?.paused);
  protected readonly recentLog = computed(() => [...(this.view()?.log ?? [])].reverse().slice(0, 5));

  protected readonly orderLabel = {
    normal: 'Your order · read it out!',
    'two-hander': 'Two-hander · both at once!',
    static: 'Static on the line · work it out!',
  } as const;

  protected readonly myVote = computed(() => {
    const id = this.meId();
    return this.view()?.workshop?.options.find((o) => id && o.votes.includes(id))?.id ?? null;
  });

  protected readonly emergencyFraction = computed(() => {
    const e = this.view()?.emergency;
    return e ? this.fraction({ remainingMs: e.remainingMs, at: this.viewAt }, e.totalMs) : 0;
  });

  /** End-of-voyage awards, for something to laugh about on the call. */
  protected readonly awards = computed(() => {
    const crew = this.view()?.crew ?? [];
    const top = (score: (c: (typeof crew)[number]) => number) =>
      crew.reduce<(typeof crew)[number] | null>((best, c) => (score(c) > (best ? score(best) : 0) ? c : best), null);
    const out: { title: string; who: string; why: string }[] = [];
    const hands = top((c) => c.stats.done);
    if (hands) out.push({ title: 'Fastest hands', who: hands.displayName, why: `${hands.stats.done} orders done on their panel` });
    const voice = top((c) => c.stats.relayed);
    if (voice) out.push({ title: 'Loudest voice', who: voice.displayName, why: `${voice.stats.relayed} of their orders got done` });
    const fingers = top((c) => c.stats.strays);
    if (fingers) out.push({ title: 'Butterfingers', who: fingers.displayName, why: `${fingers.stats.strays} stray clicks` });
    return out;
  });

  protected readonly myOrder = computed(() => {
    const o = this.me()?.order;
    return o ? [o] : [];
  });

  /** Order time left per crew member (0–1), for the timers over their heads in the scene. */
  protected readonly timers = computed(() => {
    const out: Record<string, number> = {};
    for (const c of this.view()?.crew ?? []) if (c.order) out[c.userId] = this.crewFraction(c.userId);
    return out;
  });

  protected readonly orderFraction = computed(() => {
    const o = this.me()?.order;
    if (!o) return 0;
    return this.fraction({ remainingMs: o.remainingMs, at: this.meAt }, o.totalMs);
  });

  protected readonly countdown = computed(() => {
    const ms = this.view()?.countdownMs;
    if (ms == null) return '';
    return String(Math.max(1, Math.ceil(this.left({ remainingMs: ms, at: this.viewAt }) / 1000)));
  });

  constructor() {
    this.offs.push(
      this.sockets.on('engine:state', (v) => {
        if (v.gameId === this.gameId()) this.applyView(v);
      }),
      this.sockets.on('engine:me', (u) => {
        if (u.gameId === this.gameId()) this.applyMe(u.me, u.version);
      }),
    );
    effect(() => {
      const gameId = this.gameId();
      if (this.sockets.connected()) void this.load(gameId);
    });
  }

  ngOnDestroy(): void {
    clearInterval(this.ticker);
    for (const off of this.offs) off();
  }

  protected crewFraction(userId: string): number {
    const c = this.view()?.crew.find((x) => x.userId === userId);
    if (!c?.order) return 0;
    return this.fraction({ remainingMs: c.order.remainingMs, at: this.viewAt }, c.order.totalMs);
  }

  protected nameOf(userId: string): string {
    return this.view()?.crew.find((c) => c.userId === userId)?.displayName ?? 'Someone';
  }

  protected vote(repair: EngineRepair): void {
    void this.send({ type: 'vote', repair });
  }

  protected pausedText(v: EngineView): string {
    switch (v.paused?.reason) {
      case 'crew':
        return 'Fewer than two of the crew are here. Anyone can resume when enough are back.';
      case 'restart':
        return 'The host computer restarted. Timers stood still; resume when everyone is back.';
      default:
        return `${v.paused?.byName ?? 'Someone'} paused the shift. Timers stand still; anyone can resume.`;
    }
  }

  protected setControl(c: EngineControlView, value: number): void {
    // Show it at once; the host's answer confirms or corrects it.
    const m = this.me();
    if (m && c.kind !== 'button') this.me.set({ ...m, panel: m.panel.map((x) => (x.id === c.id ? { ...x, value } : x)) });
    void this.send({ type: 'set', controlId: c.id, value }, false);
  }

  protected async send(body: Record<string, unknown>, block = true): Promise<void> {
    if (block) this.busy.set(true);
    this.error.set(null);
    try {
      const res = await this.api.post<EngineActionResponse>(`/api/games/${this.gameId()}/actions`, { actionId: uuid(), ...body });
      this.applyView(res.view);
      this.applyMe(res.me, res.view.version);
    } catch (err) {
      this.error.set((err as Error).message);
    } finally {
      if (block) this.busy.set(false);
    }
  }

  private async load(gameId: string): Promise<void> {
    try {
      const res = await this.api.get<EngineStateResponse>(`/api/games/${gameId}/state`);
      this.applyView(res.view, true);
      this.applyMe(res.me, res.view.version, true);
    } catch (err) {
      this.error.set((err as Error).message);
    }
  }

  private applyView(v: EngineView, force = false): void {
    const current = this.view();
    if (current && v.version < current.version && !(force && current.gameId !== v.gameId)) return;
    this.view.set(v);
    this.viewAt = Date.now();
  }

  private applyMe(me: EnginePrivateView, version: number, force = false): void {
    if (version < this.meVersion && !(force && this.meGame !== this.gameId())) return;
    this.meVersion = version;
    this.meGame = this.gameId();
    this.me.set(me);
    this.meAt = Date.now();
  }

  private left(t: Timed): number {
    if (this.view()?.paused) return t.remainingMs; // timers stand still while paused
    return Math.max(0, t.remainingMs - (this.clock() - t.at));
  }

  private fraction(t: Timed, total: number): number {
    return total > 0 ? Math.min(1, this.left(t) / total) : 0;
  }
}
