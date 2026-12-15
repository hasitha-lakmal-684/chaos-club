import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, type OnDestroy } from '@angular/core';
import type {
  SharedFinding,
  OmegaActionResponse,
  OmegaRoleId,
  OmegaPrivateView,
  OmegaStateResponse,
  OmegaTransmissionView,
  OmegaView,
} from '@chaos-club/shared-contracts';
import { ApiError, ApiService } from '../core/api.service';
import { SocketService } from '../core/socket.service';
import { uuid } from '../core/uuid';
import { AgentBriefingComponent } from '../game/agent-briefing.component';
import { OmegaDecisionComponent, type OmegaDecision } from './omega-decision.component';
import { OmegaDossierComponent } from './omega-dossier.component';
import { OmegaMetersComponent } from './omega-meters.component';
import { OmegaAvatarComponent, omegaMood } from './omega-avatar.component';
import { OmegaBackdropComponent, THEME_ACCENT } from './omega-backdrop.component';
import { RoleIconComponent } from './role-icon.component';
import { TypewriterComponent } from './typewriter.component';

const TIER_TEXT = { success: 'Success', partial: 'Partial', failure: 'Failure' } as const;

/**
 * The OMEGA game screen. Built for a voice call: one shared situation to read out, private intel
 * per role, one team decision per round, and OMEGA's transmissions. In presenter mode (for
 * screen sharing) private intel is hidden.
 */
@Component({
  selector: 'cc-omega',
  imports: [
    OmegaMetersComponent,
    OmegaDecisionComponent,
    OmegaDossierComponent,
    AgentBriefingComponent,
    OmegaAvatarComponent,
    OmegaBackdropComponent,
    RoleIconComponent,
    TypewriterComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.presenter]': 'presenter()', '[style.--theme-accent]': 'accent()', '[attr.data-theme]': 'theme()' },
  template: `
    <cc-omega-backdrop [theme]="theme()" />
    @if (view(); as v) {
      <section class="panel status">
        <div class="who">
          <cc-omega-avatar [mood]="mood()" [protocol]="v.protocol" [max]="v.protocolMax" [size]="64" data-testid="omega-avatar" />
          <div class="name">
            @if (v.omega; as o) {
              <p class="eyebrow danger">{{ o.codename }}</p>
              <p class="muted small archetype">{{ o.archetype }}</p>
            } @else {
              <p class="eyebrow danger">OMEGA · coming online</p>
            }
          </div>
          @if (v.round > 0 && !v.outcome) {
            <span class="chip round">Round {{ v.round }}</span>
          }
        </div>
        <cc-omega-meters [protocol]="v.protocol" [max]="v.protocolMax" [found]="v.weaknessesFound" [total]="v.weaknessesTotal" [discoveries]="v.discoveries" />
        <ul class="crew" aria-label="Team roles">
          @for (c of v.crew; track c.userId) {
            <li class="chip" [class.ok]="c.userId === meId()"><cc-role-icon [role]="c.roleId" />{{ c.displayName }} · {{ c.roleName }}</li>
          }
        </ul>
      </section>

      <section class="panel transmission" aria-live="polite" data-testid="omega-transmission">
        <p class="eyebrow danger">Incoming transmission</p>
        @if (v.phase === 'genesis') {
          <div class="genesis">
            <cc-omega-avatar mood="thinking" [protocol]="0" [size]="140" />
            <p class="tx thinking">OMEGA is preparing your mission<span class="dots"><i>.</i><i>.</i><i>.</i></span></p>
          </div>
        } @else if (latest(); as t) {
          <p class="tx" [attr.data-kind]="t.kind"><cc-typewriter [text]="t.text" [instant]="t.id === initialTxId()" /></p>
          @if (t.kind === 'link-lost') {
            <p class="muted small">From now on, pick from the options each round.</p>
          }
        }
      </section>

      @if (v.outcome) {
        <cc-omega-dossier [view]="v" />
      } @else if (v.phase !== 'genesis') {
        @if (v.mission; as m) {
          <details class="panel mission" [open]="v.rounds.length === 0">
            <summary class="eyebrow">Mission · {{ m.name }}</summary>
            <p>{{ m.briefing }}</p>
          </details>
        }

        @for (r of lastRoundList(); track r.round) {
          <section class="panel result" [attr.data-tier]="r.tier" [class.found-weakness]="!!r.weaknessFound" data-testid="omega-last-round">
            <p class="eyebrow">Round {{ r.round }} · {{ r.title }}</p>
            <p class="headline">
              <span class="chip" [class.ok]="r.tier === 'success'" [class.warn]="r.tier === 'partial'" [class.bad]="r.tier === 'failure'">{{ tierText(r.tier) }}</span>
              Protocol {{ r.protocolBefore }} → {{ r.protocolAfter }}
              @if (r.weaknessFound) {
                · <strong class="found">Weakness found: {{ r.weaknessFound }}</strong>
              } @else {
                · No weakness found
              }
            </p>
            @if (r.assessment) {
              <p class="muted">{{ r.assessment }}</p>
            }
          </section>
        }

        @if (v.challenge; as c) {
          <section class="panel challenge" data-testid="omega-challenge">
            <p class="eyebrow">Round {{ c.round }} · Challenge</p>
            <h2>{{ c.title }}</h2>
            @if (c.opportunity) {
              <p class="chip ok opportunity">Opportunity: OMEGA is stretched thin, so this round costs less</p>
            }
            <p class="situation">{{ c.situation }}</p>
            <p class="objective"><span class="eyebrow">Goal</span> {{ c.objective }}</p>
          </section>

          <div class="intel">
            <section class="panel mine" data-testid="omega-my-intel">
              @if (presenter()) {
                <p class="eyebrow">Your intel</p>
                <p class="muted">Hidden while presenting. Read it on your own screen, then say it out loud.</p>
              } @else if (me(); as m) {
                <p class="eyebrow"><cc-role-icon [role]="m.roleId" />Your intel · {{ m.roleName }}</p>
                <p class="muted small">
                  {{ m.roleBrief }}
                  @if (m.partners.length) {
                    Shared with {{ m.partners.join(', ') }}.
                  }
                </p>
                @for (line of m.intel; track $index) {
                  <p class="line">{{ line }}</p>
                }
                @if (m.intel.length) {
                  <button class="small" (click)="shareIntel()" [disabled]="busy() || mySharedThisRound()">
                    {{ mySharedThisRound() ? 'Pinned to the team board' : 'Pin to team board' }}
                  </button>
                  <cc-agent-briefing
                    [gameId]="v.gameId"
                    [challengeTitle]="'Round ' + c.round + ' · ' + c.title"
                    [agentReady]="agentReady()"
                    team="team"
                    notes="intel"
                    placeholder="e.g. What does my intel rule out?"
                  />
                }
              }
            </section>
            <section class="panel board" data-testid="omega-board">
              <p class="eyebrow">Team board</p>
              @for (s of boardThisRound(); track s.userId) {
                <div class="pin">
                  @if (roleOf(s.userId); as role) {
                    <cc-role-icon [role]="role" />
                  }<strong>{{ s.roleName }}</strong>&nbsp;<span class="muted">({{ s.displayName }})</span>
                  <p>{{ s.text }}</p>
                </div>
              } @empty {
                @if (!reportsThisRound().length) {
                  <p class="muted">Nothing pinned yet. Say your intel on the call, or pin it here so everyone can read it.</p>
                }
              }
              @for (f of reportsThisRound(); track f.taskId) {
                <div class="pin report" data-testid="omega-board-report">
                  <strong>{{ f.displayName }}'s agent</strong>
                  <p>{{ f.result.summary }}</p>
                  <ul>
                    @for (x of f.result.findings; track $index) {
                      <li>{{ x }}</li>
                    }
                  </ul>
                </div>
              }
            </section>
          </div>
        }

        @if (v.discoveries.length && v.phase === 'confrontation') {
          <section class="panel">
            <p class="eyebrow">What you know about OMEGA</p>
            <ul class="known">
              @for (d of v.discoveries; track d.name) {
                <li><strong>{{ d.name }}</strong>: {{ d.reveal }}</li>
              }
            </ul>
          </section>
        }

        <section class="panel decision" data-testid="omega-decision" [attr.data-step]="v.step">
          <cc-omega-decision [view]="v" [busy]="busy()" (decided)="decide($event)" />
          @if (error()) {
            <p class="error" role="alert">{{ error() }}</p>
          }
        </section>
      }

      @if (v.rounds.length || v.transmissions.length > 1) {
        <section class="panel">
          <details>
            <summary class="eyebrow">Mission log · {{ v.rounds.length }} {{ v.rounds.length === 1 ? 'round' : 'rounds' }}</summary>
            <ol class="log">
              @for (r of v.rounds; track $index) {
                <li>
                  <strong>Round {{ r.round }}: {{ r.title }}</strong>
                  <span class="chip" [class.ok]="r.tier === 'success'" [class.warn]="r.tier === 'partial'" [class.bad]="r.tier === 'failure'">{{ tierText(r.tier) }}</span>
                  <div class="muted small">“{{ r.decision }}”{{ r.decidedBy ? ' · ' + r.decidedBy : '' }} · protocol {{ r.protocolBefore }} → {{ r.protocolAfter }}{{ r.weaknessFound ? ' · found ' + r.weaknessFound : '' }}</div>
                </li>
              }
            </ol>
            <p class="eyebrow">Transmissions</p>
            <ol class="log tx-log">
              @for (t of v.transmissions; track t.id) {
                <li class="mono small">{{ t.text }}</li>
              }
            </ol>
          </details>
        </section>
      }
    } @else if (error()) {
      <p class="error" role="alert">{{ error() }}</p>
    } @else {
      <p class="muted">Opening a channel to OMEGA…</p>
    }
  `,
  styles: `
    :host {
      display: grid;
      gap: 1rem;
    }
    .danger {
      color: var(--omega);
    }
    .small {
      font-size: 0.85rem;
    }
    .who {
      display: flex;
      align-items: center;
      gap: 0.9rem;
      margin-bottom: 0.6rem;
    }
    .who .name {
      flex: 1;
      min-width: 0;
    }
    .who .eyebrow {
      margin: 0;
      font-size: 0.95rem;
    }
    .who .archetype {
      margin: 0.1rem 0 0;
    }
    .status {
      border-color: color-mix(in srgb, var(--theme-accent, var(--omega)) 35%, transparent);
    }
    .genesis {
      display: grid;
      justify-items: center;
      gap: 0.75rem;
      padding: 1rem 0 0.5rem;
      text-align: center;
    }
    /* Each new round result slides in; tier sets the flash. */
    .result {
      animation: result-in 0.6s cubic-bezier(0.2, 0.9, 0.3, 1.2) both;
    }
    .result[data-tier='success'] {
      animation: result-in 0.6s cubic-bezier(0.2, 0.9, 0.3, 1.2) both, glow-ok 1.6s ease-out 0.3s both;
    }
    .result[data-tier='failure'] {
      animation: result-in 0.5s ease-out both, shake 0.5s ease-in-out 0.35s both, glow-bad 1.6s ease-out 0.3s both;
    }
    .result.found-weakness .found {
      display: inline-block;
      animation: pop 0.7s cubic-bezier(0.2, 0.9, 0.3, 1.5) 0.5s both;
    }
    @keyframes result-in {
      from {
        opacity: 0;
        transform: translateY(-12px) scale(0.98);
      }
    }
    @keyframes glow-ok {
      from {
        box-shadow: 0 0 0 0 rgba(124, 245, 196, 0.55);
      }
      to {
        box-shadow: 0 0 0 18px rgba(124, 245, 196, 0);
      }
    }
    @keyframes glow-bad {
      from {
        box-shadow: 0 0 0 0 rgba(255, 77, 109, 0.55);
      }
      to {
        box-shadow: 0 0 0 18px rgba(255, 77, 109, 0);
      }
    }
    @keyframes shake {
      20%,
      60% {
        transform: translateX(-6px);
      }
      40%,
      80% {
        transform: translateX(6px);
      }
    }
    @keyframes pop {
      from {
        transform: scale(0.6);
        opacity: 0;
      }
    }
    .challenge {
      animation: result-in 0.5s ease-out both;
    }
    @media (prefers-reduced-motion: reduce) {
      .result,
      .result .found,
      .challenge {
        animation: none !important;
      }
    }
    .crew {
      list-style: none;
      padding: 0;
      margin: 0.9rem 0 0;
      display: flex;
      flex-wrap: wrap;
      gap: 0.4rem;
    }
    .transmission {
      border-color: rgba(255, 77, 109, 0.35);
      background: linear-gradient(180deg, rgba(40, 8, 18, 0.7), rgba(18, 10, 24, 0.7));
    }
    .tx {
      font-family: var(--mono);
      font-size: 1.05rem;
      color: #ffd6de;
      margin: 0.3rem 0 0;
      white-space: pre-wrap;
    }
    .tx.thinking {
      color: var(--omega);
    }
    .dots i {
      font-style: normal;
      animation: blink 1.4s infinite;
    }
    .dots i:nth-child(2) {
      animation-delay: 0.2s;
    }
    .dots i:nth-child(3) {
      animation-delay: 0.4s;
    }
    @keyframes blink {
      0%,
      100% {
        opacity: 0.2;
      }
      50% {
        opacity: 1;
      }
    }
    .mission summary {
      cursor: pointer;
    }
    .mission p {
      margin-bottom: 0;
    }
    .result[data-tier='success'] {
      border-color: rgba(124, 245, 196, 0.5);
    }
    .result[data-tier='failure'] {
      border-color: rgba(255, 77, 109, 0.5);
    }
    .headline {
      margin: 0.2rem 0;
    }
    .found {
      color: var(--accent);
    }
    .challenge h2 {
      margin-top: 0.2rem;
    }
    .situation {
      font-size: 1.1rem;
    }
    .objective .eyebrow {
      margin-right: 0.4rem;
    }
    .opportunity {
      margin: 0.2rem 0 0.4rem;
    }
    .intel {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 1rem;
    }
    @media (max-width: 760px) {
      .intel {
        grid-template-columns: 1fr;
      }
    }
    .mine {
      border-color: rgba(124, 184, 255, 0.35);
    }
    .line {
      padding: 0.5rem 0.75rem;
      border-radius: 8px;
      background: rgba(124, 184, 255, 0.08);
    }
    .pin {
      margin-bottom: 0.6rem;
    }
    .pin p {
      margin: 0.15rem 0 0;
      white-space: pre-wrap;
    }
    .pin.report {
      padding-left: 0.6rem;
      border-left: 3px solid var(--info);
    }
    .pin.report ul {
      margin: 0.2rem 0 0;
      padding-left: 1.1rem;
    }
    .known {
      padding-left: 1.1rem;
      margin: 0;
    }
    .known li {
      margin-bottom: 0.4rem;
    }
    .log {
      padding-left: 1.1rem;
    }
    .log li {
      margin-bottom: 0.5rem;
    }
    .log .chip {
      margin-left: 0.5rem;
    }
    details summary {
      cursor: pointer;
    }
    /* Presenter mode: bigger shared text for screen sharing on a call. */
    :host(.presenter) .situation,
    :host(.presenter) .tx {
      font-size: 1.3rem;
    }
    :host(.presenter) .challenge h2 {
      font-size: 1.9rem;
    }
  `,
})
export class OmegaComponent implements OnDestroy {
  private readonly api = inject(ApiService);
  private readonly sockets = inject(SocketService);
  readonly gameId = input.required<string>();
  readonly meId = input<string | null>(null);
  /** Screen-sharing mode: hide private intel. */
  readonly presenter = input(false);
  /** The player's own agent is connected and ready ("Ask my agent"). */
  readonly agentReady = input(false);

  protected readonly view = signal<OmegaView | null>(null);
  protected readonly me = signal<OmegaPrivateView | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly latest = computed<OmegaTransmissionView | null>(() => this.view()?.transmissions.at(-1) ?? null);
  protected readonly theme = computed(() => this.view()?.omega?.theme ?? 'neon');
  protected readonly accent = computed(() => THEME_ACCENT[this.theme()]);
  protected readonly mood = computed(() => omegaMood(this.view()));
  /** The transmission on screen when the page opened is shown at once; later ones are typed out. */
  protected readonly initialTxId = signal<string | null | undefined>(undefined);
  protected readonly lastRound = computed(() => {
    const v = this.view();
    const r = v?.rounds.at(-1);
    // Only while it's news: the round that just ended, until the next decision.
    return r && v && r.round === v.round - 1 && (v.phase === 'investigation' || v.phase === 'confrontation') ? r : null;
  });
  protected readonly boardThisRound = computed(() => {
    const v = this.view();
    return v ? v.sharedIntel.filter((s) => s.round === v.round) : [];
  });
  /** Agent reports teammates chose to share, for this round's challenge. */
  private readonly findings = signal<SharedFinding[]>([]);
  protected readonly reportsThisRound = computed(() => {
    const c = this.view()?.challenge;
    const title = c ? `Briefing: Round ${c.round} · ${c.title}` : null;
    return this.findings().filter((f) => f.taskType === 'role-briefing' && f.title === title);
  });
  /** As a list, so each new round's result is a new element and its entrance animation plays. */
  protected readonly lastRoundList = computed(() => {
    const r = this.lastRound();
    return r ? [r] : [];
  });
  protected roleOf(userId: string): OmegaRoleId | null {
    return this.view()?.crew.find((c) => c.userId === userId)?.roleId ?? null;
  }
  protected readonly mySharedThisRound = computed(() => this.boardThisRound().some((s) => s.userId === this.meId()));
  private readonly offs: (() => void)[] = [];

  constructor() {
    this.offs.push(
      this.sockets.on('omega:state', (v) => {
        if (v.gameId === this.gameId()) this.apply(v);
      }),
      this.sockets.on('finding:shared', (f) => {
        if (f.gameId === this.gameId()) this.findings.update((list) => (list.some((x) => x.taskId === f.taskId) ? list : [...list, f]));
      }),
    );
    // Load on open and after every reconnect.
    effect(() => {
      const gameId = this.gameId();
      if (this.sockets.connected()) void this.load(gameId);
    });
  }

  ngOnDestroy(): void {
    for (const off of this.offs) off();
  }

  protected tierText(tier: keyof typeof TIER_TEXT): string {
    return TIER_TEXT[tier];
  }

  async shareIntel(): Promise<void> {
    await this.act({ type: 'share-intel' });
  }

  async decide(decision: OmegaDecision): Promise<void> {
    await this.act(decision);
  }

  private async load(gameId: string): Promise<void> {
    try {
      const [res, findings] = await Promise.all([
        this.api.get<OmegaStateResponse>(`/api/games/${gameId}/state`),
        this.api.get<SharedFinding[]>(`/api/games/${gameId}/findings`),
      ]);
      this.findings.set(findings);
      this.me.set(res.me);
      if (this.initialTxId() === undefined) this.initialTxId.set(res.view.transmissions.at(-1)?.id ?? null);
      this.apply(res.view, false, true);
    } catch (err) {
      this.error.set((err as Error).message);
    }
  }

  /** Drops stale updates. A new challenge or phase brings new private intel, so fetch it. */
  private apply(v: OmegaView, refreshPrivate = true, force = false): void {
    const current = this.view();
    if (current && v.version < current.version && !(force && current.gameId !== v.gameId)) return;
    this.view.set(v);
    if (refreshPrivate && current && (current.phase !== v.phase || current.challenge?.round !== v.challenge?.round)) {
      void this.load(v.gameId);
    }
  }

  private async act(body: Record<string, unknown>): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      const res = await this.api.post<OmegaActionResponse>(`/api/games/${this.gameId()}/actions`, { actionId: uuid(), ...body });
      this.apply(res.view);
    } catch (err) {
      const conflict = err instanceof ApiError && err.status === 409;
      this.error.set(conflict ? `${(err as Error).message}. Here's where things stand now.` : (err as Error).message);
      if (conflict) await this.load(this.gameId());
    } finally {
      this.busy.set(false);
    }
  }
}
