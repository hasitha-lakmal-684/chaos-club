import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, type OnDestroy } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { ApiService } from '../core/api.service';
import { SessionService } from '../core/session.service';
import { SocketService } from '../core/socket.service';
import { AgentPanelComponent } from '../game/agent-panel.component';
import { AiUsageComponent } from '../game/ai-usage.component';
import { CrewRosterComponent } from '../game/crew-roster.component';
import { ExpeditionComponent } from '../game/expedition.component';
import { SurveyComponent } from '../game/survey.component';
import { OmegaAvatarComponent } from '../omega/omega-avatar.component';
import { OmegaComponent } from '../omega/omega.component';
import { EngineRoomComponent } from '../engine-room/engine-room.component';
import { LaunchNightComponent } from '../launch-night/launch-night.component';
import { InterrogationComponent } from '../interrogation/interrogation.component';
import { CreatureLabComponent } from '../creature-lab/creature-lab.component';
import { SpecTelephoneComponent } from '../spec-telephone/spec-telephone.component';
import { IncidentComponent } from '../incident/incident.component';
import { ShipItComponent } from '../ship-it/ship-it.component';

const PRESENTER_KEY = 'chaos-club.presenter';

@Component({
  selector: 'cc-game',
  imports: [RouterLink, CrewRosterComponent, AgentPanelComponent, AiUsageComponent, ExpeditionComponent, SurveyComponent, OmegaComponent, OmegaAvatarComponent, EngineRoomComponent, InterrogationComponent, CreatureLabComponent, LaunchNightComponent, SpecTelephoneComponent, IncidentComponent, ShipItComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <a routerLink="/" class="back muted">← All games</a>
      @if (snapshot()?.game?.eventId; as eventId) {
        <a [routerLink]="['/events', eventId]" class="back event-link" data-testid="event-board-link">Event board →</a>
      }

      @if (sockets.watchError(); as err) {
        <div class="panel">
          <p class="error" role="alert">{{ error() ?? err }}</p>
          <button class="primary" (click)="join()" [disabled]="busy()">Join this crew</button>
        </div>
      } @else if (snapshot(); as snap) {
        <header class="title">
          <div>
            <p class="eyebrow">{{ eyebrow() }}</p>
            <h1>{{ snap.game.name }}</h1>
          </div>
          <div class="controls">
            @if (snap.game.status === 'lobby') {
              @if (isHost()) {
                <button class="primary" (click)="start()" [disabled]="busy() || onlineCount() < 1 || snap.players.length < snap.game.minPlayersToStart">
                  {{
                    isOmega()
                      ? 'Start mission'
                      : isEngine()
                        ? 'Start the engine'
                        : isInterrogation()
                          ? 'Open the case'
                          : isCreature()
                            ? 'Open the lab'
                            : isLaunch()
                              ? 'Start the night'
                              : isSpec()
                                ? 'Start the project'
                                : isIncident()
                                  ? 'Start the week'
                                  : isShipIt()
                                    ? 'Found the startup'
                                  : 'Launch expedition'
                  }}
                </button>
              }
              <button class="ghost" (click)="leave()" [disabled]="busy()">{{ isOmega() ? 'Leave team' : 'Leave crew' }}</button>
            }
            @if (isHost() && (snap.game.status === 'lobby' || snap.game.status === 'active')) {
              <button class="ghost danger-btn" (click)="end()" [disabled]="busy()" data-testid="end-game">End game</button>
            }
            @if (isOmega() && snap.game.status !== 'lobby' && snap.game.status !== 'closed') {
              <button class="ghost" [attr.aria-pressed]="presenter()" (click)="togglePresenter()" title="Hides your private intel so you can share this screen on the call">
                {{ presenter() ? 'Presenting: intel hidden' : 'Presenter view' }}
              </button>
            }
          </div>
        </header>
        @if (error()) {
          <p class="error" role="alert">{{ error() }}</p>
        }

        <div class="layout" [class.omega]="isOmega() || isEngine() || isInterrogation() || isCreature() || isLaunch() || isSpec() || isIncident() || isShipIt()">
          <aside class="side">
            <section class="panel">
              <p class="eyebrow">Crew · {{ snap.players.length }}/{{ snap.game.maxPlayers }}</p>
              <cc-crew-roster [players]="snap.players" [maxPlayers]="snap.game.maxPlayers" [meId]="session.me()?.id ?? null" />
            </section>
            <!-- Engine Room Panic, The Interrogation, Creature Lab, Launch Night, Spec Telephone and 3 AM Incident have no player agents (only the host's AI). -->
            @if (myAgent(); as agent) {
              @if (!isEngine() && !isInterrogation() && !isCreature() && !isLaunch() && !isSpec() && !isIncident() && !isShipIt()) {
                <cc-agent-panel [agent]="agent" />
              }
            }
            @if (snap.game.status !== 'lobby') {
              <cc-ai-usage
                [gameId]="snap.game.id"
                [hostLabel]="isEngine() ? 'Voyage design' : isInterrogation() ? 'The suspects' : isLaunch() ? 'Product and post-mortem' : isSpec() ? 'The client' : isIncident() ? 'The staff' : isShipIt() ? 'The startup' : 'OMEGA'"
              />
            }
          </aside>

          <div class="main">
            @if (snap.game.status === 'closed') {
              <section class="panel briefing" data-testid="game-ended">
                <p class="eyebrow">Game over</p>
                <h2>{{ snap.game.hostName }} ended this game</h2>
                <p class="muted">It stays in everyone's past games. Nothing more can happen in it.</p>
                <a routerLink="/" class="button-link">Back to all games</a>
              </section>
            } @else if (snap.game.status === 'lobby' && isCreature()) {
              <section class="panel briefing" data-testid="creature-briefing">
                <p class="eyebrow warn-text">Creature Lab</p>
                <h2>Everyone draws one part. Nobody knows what the others are drawing.</h2>
                <p>
                  Each of you gets a <strong>secret word</strong> and a body part: the tail of "a tangled cable", the head of "a grumpy pufferfish". The
                  parts are stitched into one creature. Then the team decodes it, one part at a time, on the call. While your part is in the
                  spotlight you can't talk: you can only squirm.
                </p>
                <p class="muted">
                  Two creatures and a job interview, about 25–35 minutes. Best on a call. A mouse, pen or touchscreen helps, but a trackpad
                  works. If the host has Claude Code connected on this machine, their AI writes a fresh commission, the field guides and the
                  panel's letter (it never sees your drawings); otherwise a built-in commission is used.
                </p>
                @if (snap.players.length < snap.game.minPlayersToStart) {
                  <p>Need at least <strong>{{ snap.game.minPlayersToStart }}</strong> lab assistants to start.</p>
                } @else if (isHost()) {
                  <p>The team is ready. Open the lab when everyone is on the call.</p>
                } @else {
                  <p>The team is ready. Waiting for {{ snap.game.hostName }} to open the lab.</p>
                }
              </section>
            } @else if (snap.game.status === 'lobby' && isInterrogation()) {
              <section class="panel briefing" data-testid="interrogation-briefing">
                <p class="eyebrow warn-text">The Interrogation</p>
                <h2>Four suspects. One of them did it. All of them are lying about something.</h2>
                <p>
                  Each of you gets a few private <strong>evidence cards</strong>. Question the suspects, show them a card that breaks
                  their story, share what you know, and talk it through on the call. When you're sure (or after three rounds) the team makes
                  <strong>one accusation</strong>: who, why, and the two cards that prove it.
                </p>
                <p class="muted">
                  If the host has Claude Code connected on this machine, their AI writes a fresh case and plays the suspects: type any
                  question. Otherwise you get a built-in case and pick from prepared questions. Best on a call. A case takes 25–40 minutes.
                </p>
                @if (snap.players.length < snap.game.minPlayersToStart) {
                  <p>Need at least <strong>{{ snap.game.minPlayersToStart }}</strong> detectives to start.</p>
                } @else if (isHost()) {
                  <p>The team is ready. Open the case when everyone is on the call.</p>
                } @else {
                  <p>The team is ready. Waiting for {{ snap.game.hostName }} to open the case.</p>
                }
              </section>
            } @else if (snap.game.status === 'lobby' && isIncident()) {
              <section class="panel briefing" data-testid="incident-briefing">
                <p class="eyebrow warn-text">3 AM Incident</p>
                <h2>You're on call this week. The pager will go off.</h2>
                <p>
                  Three nights, three outages. Each of you watches different <strong>dashboards</strong> (logs, graphs, tickets, deploys, badges,
                  the database) and holds clues nobody else can see until you share them. Page the sleepy staff, work out what broke, and agree on
                  a <strong>fix</strong> before the users-affected counter runs away.
                </p>
                <p class="muted">
                  Somebody at the company is behind all three nights. On Friday morning you write the post-mortem: who, why, and the evidence.
                  Best on a call. A week takes 35–45 minutes.
                </p>
                <p class="muted">
                  With an AI connected on the host's computer, it writes a fresh week and plays the staff: you type your questions. Without one, you
                  play a built-in week and page the staff by topic.
                </p>
                @if (snap.players.length < snap.game.minPlayersToStart) {
                  <p>
                    Need at least <strong>{{ snap.game.minPlayersToStart }}</strong> people to start. Share this page's address with your colleagues
                    so they can join.
                  </p>
                } @else if (isHost()) {
                  <p>The rota is full. Start when everyone is on the call.</p>
                } @else {
                  <p>The rota is full. Waiting for {{ snap.game.hostName }} to start the week.</p>
                }
              </section>
            } @else if (snap.game.status === 'lobby' && isShipIt()) {
              <section class="panel briefing" data-testid="shipit-briefing">
                <p class="eyebrow warn-text">Ship It</p>
                <h2>Ten sprints to Demo Day. The money runs out first.</h2>
                <p>
                  You're the founders of a small startup with a ridiculous product. Every sprint you plan cards onto the board, with too little time
                  for everything. Do a card <strong>properly</strong>, or take a <strong>shortcut</strong>: half the time now, and a sticky note on
                  the wall that comes back to bite you a few sprints later.
                </p>
                <p class="muted">
                  Each of you is a founder who sees something the others can't: the CTO knows which shortcuts are about to blow up, the Designer
                  which features users really want, the CEO what the next investor will ask for. Say it on the call. Reach the users target on
                  Demo Day to win. Best on a call. A game takes 35–45 minutes.
                </p>
                <p class="muted">
                  With an AI connected on the host's computer, it founds a fresh startup for you and tells its story on Demo Day. Without one,
                  you play a built-in startup.
                </p>
                @if (snap.players.length < snap.game.minPlayersToStart) {
                  <p>
                    Need at least <strong>{{ snap.game.minPlayersToStart }}</strong> people to start. Share this page's address with your colleagues
                    so they can join.
                  </p>
                } @else if (isHost()) {
                  <p>The founding team is complete. Start when everyone is on the call.</p>
                } @else {
                  <p>The founding team is complete. Waiting for {{ snap.game.hostName }} to found the startup.</p>
                }
              </section>
            } @else if (snap.game.status === 'lobby' && isSpec()) {
              <section class="panel briefing" data-testid="spec-briefing">
                <p class="eyebrow warn-text">Spec Telephone</p>
                <h2>A client wants an app. What could go wrong?</h2>
                <p>
                  Every screen of the client's app goes down a chain: the <strong>PM</strong> reads the client's request and writes a short spec,
                  the <strong>Designer</strong> sketches it from the spec alone, the <strong>Developer</strong> builds it from the sketch alone, and
                  <strong>QA</strong> gets two fixes. Everyone does one job in each step, on a different screen.
                </p>
                <p class="muted">
                  At the demo the whole chain goes on screen and the client reacts. Three sprints: what you got wrong comes back, and what you got
                  right, the client changes their mind about. Best on a call. A project takes 25–30 minutes.
                </p>
                @if (snap.players.length < snap.game.minPlayersToStart) {
                  <p>
                    Need at least <strong>{{ snap.game.minPlayersToStart }}</strong> people to start. Share this page's address with your colleagues
                    so they can join.
                  </p>
                } @else if (isHost()) {
                  <p>The team is ready. Start when everyone is on the call.</p>
                } @else {
                  <p>The team is ready. Waiting for {{ snap.game.hostName }} to start.</p>
                }
              </section>
            } @else if (snap.game.status === 'lobby' && isLaunch()) {
              <section class="panel briefing" data-testid="launch-briefing">
                <p class="eyebrow warn-text">Launch Night</p>
                <h2>Tonight a ridiculous product goes live. You're on call.</h2>
                <p>
                  Each of you looks after one part of the system and gets a <strong>panel</strong> of controls: buttons, feature flags,
                  replica counts, sliders. Orders arrive one at a time with a timer, and most of them are for a control on
                  <strong>someone else's</strong> panel: read yours out loud and listen for your own control names. Done orders keep the
                  launch going; missed ones cost uptime.
                </p>
                <p class="muted">
                  Four acts, from the code freeze to the morning after, with a stand-up between each where the team decides what to do.
                  Best on a call with everyone's microphone on. A night takes 12–18 minutes.
                </p>
                @if (snap.players.length < snap.game.minPlayersToStart) {
                  <p>
                    Need at least <strong>{{ snap.game.minPlayersToStart }}</strong> people on call to start. Share this page's address
                    with your colleagues so they can join.
                  </p>
                } @else if (isHost()) {
                  <p>The team is ready. Start when everyone is on the call.</p>
                } @else {
                  <p>The team is ready. Waiting for {{ snap.game.hostName }} to start.</p>
                }
              </section>
            } @else if (snap.game.status === 'lobby' && isEngine()) {
              <section class="panel briefing" data-testid="engine-briefing">
                <p class="eyebrow warn-text">Engine Room Panic</p>
                <h2>The ship is falling apart. You are the engine room.</h2>
                <p>
                  Everyone gets a <strong>panel</strong> of silly controls and one <strong>order</strong> at a time, with a timer. Most
                  orders are for a control on <strong>someone else's</strong> panel, so read yours out loud and listen for your own
                  control names. Done orders move the ship; missed orders crack the hull. Four shifts, each faster. Reach port together.
                </p>
                <p class="muted">Best on a call with everyone's microphone on. A voyage takes 10–15 minutes.</p>
                @if (snap.players.length < snap.game.minPlayersToStart) {
                  <p>
                    Need at least <strong>{{ snap.game.minPlayersToStart }}</strong> crew to start. Share this page's address with
                    your colleagues so they can join.
                  </p>
                } @else if (isHost()) {
                  <p>The crew is ready. Start when everyone is on the call.</p>
                } @else {
                  <p>The crew is ready. Waiting for {{ snap.game.hostName }} to start.</p>
                }
              </section>
            } @else if (snap.game.status === 'lobby' && isOmega()) {
              <section class="panel briefing" data-testid="omega-briefing">
                <div class="omega-head">
                  <cc-omega-avatar mood="calm" [size]="88" />
                  <div>
                    <p class="eyebrow danger">OMEGA: The Last Protocol</p>
                    <h2>An AI is about to run its final protocol</h2>
                  </div>
                </div>
                <p>
                  Your team has to find OMEGA's <strong>three weaknesses</strong> and then name its <strong>core</strong> before the
                  Protocol meter reaches <strong>10</strong>. Each of you sees different intel. Talk it through on the call, agree on a
                  plan, and anyone can submit it for the team.
                </p>
                <p data-testid="omega-link">
                  <span class="eyebrow">OMEGA link</span>
                  @if (snap.omegaLink; as link) {
                    @if (link.simulated) {
                      <span class="chip warn">{{ link.displayName }}'s agent will play OMEGA (simulated, no AI)</span>
                      <span class="muted small">This is the fixed test villain. For a live OMEGA, restart the agent with <span class="mono">--provider claude</span>.</span>
                    } @else {
                      <span class="chip ok">{{ link.displayName }}'s agent will play OMEGA</span>
                    }
                  } @else {
                    <span class="chip warn">No agent on the host computer can play OMEGA</span>
                    <span class="muted small">OMEGA only runs on the computer hosting the game. Without an agent there, the game uses a built-in scenario and the team picks from three options each round.</span>
                  }
                </p>
                @if (snap.players.length < snap.game.minPlayersToStart) {
                  <p>
                    Need at least <strong>{{ snap.game.minPlayersToStart }}</strong> players to start. Share this page's address with
                    your colleagues so they can join.
                  </p>
                } @else if (isHost()) {
                  <p>The team is ready. Start when everyone is on the call.</p>
                } @else {
                  <p>The team is ready. Waiting for {{ snap.game.hostName }} to start.</p>
                }
              </section>
            } @else if (snap.game.status === 'lobby') {
              <section class="panel briefing">
                <p class="eyebrow">Pre-flight briefing</p>
                <h2>Waiting for survivors</h2>
                @if (snap.players.length < snap.game.minPlayersToStart) {
                  <p>
                    Need at least <strong>{{ snap.game.minPlayersToStart }}</strong> survivors to launch. Share this page's address with
                    your colleagues so they can join.
                  </p>
                } @else if (isHost()) {
                  <p>The crew is ready. Launch when everyone has connected their agent.</p>
                } @else {
                  <p>The crew is ready. Waiting for {{ snap.game.hostName }} to launch.</p>
                }
                <p class="muted">
                  While you wait: connect your field agent. It runs on your own laptop and helps you investigate. If you can't
                  connect one, you can always answer tasks yourself.
                </p>
              </section>
            } @else if (isCreature()) {
              <cc-creature-lab [gameId]="snap.game.id" [meId]="session.me()?.id ?? null" />
            } @else if (isInterrogation()) {
              <cc-interrogation [gameId]="snap.game.id" [meId]="session.me()?.id ?? null" />
            } @else if (isIncident()) {
              <cc-incident [gameId]="snap.game.id" [meId]="session.me()?.id ?? null" />
            } @else if (isShipIt()) {
              <cc-ship-it [gameId]="snap.game.id" [meId]="session.me()?.id ?? null" />
            } @else if (isSpec()) {
              <cc-spec-telephone [gameId]="snap.game.id" [meId]="session.me()?.id ?? null" />
            } @else if (isLaunch()) {
              <cc-launch-night [gameId]="snap.game.id" [meId]="session.me()?.id ?? null" />
            } @else if (isEngine()) {
              <cc-engine-room [gameId]="snap.game.id" [meId]="session.me()?.id ?? null" />
            } @else if (isOmega()) {
              <cc-omega [gameId]="snap.game.id" [meId]="session.me()?.id ?? null" [presenter]="presenter()" [agentReady]="myAgent()?.available ?? false" />
            } @else {
              <cc-expedition [gameId]="snap.game.id" [meId]="session.me()?.id ?? null" [agentReady]="myAgent()?.available ?? false" />
              @if (snap.game.status === 'active') {
                <cc-survey [gameId]="snap.game.id" [isHost]="isHost()" />
              }
            }
          </div>
        </div>
      } @else {
        <p class="muted">Tuning into the expedition channel…</p>
      }
    </div>
  `,
  styles: `
    .button-link {
      display: inline-block;
      margin-top: 0.4rem;
      color: var(--accent);
    }
    .event-link {
      margin-left: 1rem;
      color: var(--accent-2);
    }
    .back {
      text-decoration: none;
      font-size: 0.9rem;
    }
    .title {
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      gap: 1rem;
      flex-wrap: wrap;
      margin: 1rem 0 1.25rem;
    }
    .title h1 {
      font-size: clamp(1.6rem, 4vw, 2.4rem);
      margin: 0;
    }
    .controls {
      display: flex;
      gap: 0.6rem;
    }
    .layout {
      display: grid;
      grid-template-columns: 340px 1fr;
      gap: 1.25rem;
      align-items: start;
    }
    @media (max-width: 900px) {
      .layout {
        grid-template-columns: 1fr;
      }
      /* On a phone, OMEGA's situation comes first; the roster and agent follow. */
      .layout.omega .main {
        order: -1;
      }
    }
    .side {
      display: grid;
      gap: 1rem;
    }
    .briefing h2 {
      margin-top: 0.3rem;
    }
    .warn-text {
      color: var(--accent-2);
    }
    .danger {
      color: var(--omega);
    }
    .small {
      font-size: 0.85rem;
    }
    .omega-head {
      display: flex;
      align-items: center;
      gap: 1rem;
    }
    .omega-head h2 {
      margin: 0.2rem 0 0;
    }
    [data-testid='omega-link'] {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.5rem;
    }
    [data-testid='omega-link'] .eyebrow {
      margin: 0;
    }
  `,
})
export class GameComponent implements OnDestroy {
  protected readonly sockets = inject(SocketService);
  protected readonly session = inject(SessionService);
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);

  /** Bound from the route parameter. */
  readonly gameId = input.required<string>();
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly snapshot = this.sockets.snapshot;
  protected readonly isOmega = computed(() => this.snapshot()?.game.gameType === 'omega');
  protected readonly isEngine = computed(() => this.snapshot()?.game.gameType === 'engine-room');
  protected readonly isInterrogation = computed(() => this.snapshot()?.game.gameType === 'interrogation');
  protected readonly isCreature = computed(() => this.snapshot()?.game.gameType === 'creature-lab');
  protected readonly isLaunch = computed(() => this.snapshot()?.game.gameType === 'launch-night');
  protected readonly isSpec = computed(() => this.snapshot()?.game.gameType === 'spec-telephone');
  protected readonly isIncident = computed(() => this.snapshot()?.game.gameType === 'incident');
  protected readonly isShipIt = computed(() => this.snapshot()?.game.gameType === 'ship-it');
  protected readonly presenter = signal(readPresenter());
  protected readonly eyebrow = computed(() => {
    const game = this.snapshot()?.game;
    if (!game) return '';
    if (game.status === 'closed') return 'Ended by the host';
    if (game.gameType === 'ship-it') return game.status === 'lobby' ? 'The founding team' : game.status === 'active' ? 'Sprinting' : 'After Demo Day';
    if (game.gameType === 'incident') return game.status === 'lobby' ? 'The on-call rota' : game.status === 'active' ? 'On call' : 'The week is over';
    if (game.gameType === 'spec-telephone') return game.status === 'lobby' ? 'The agency opens' : game.status === 'active' ? 'Sprint in progress' : 'Project over';
    if (game.gameType === 'launch-night') return game.status === 'lobby' ? 'On-call team assembling' : game.status === 'active' ? 'Launch night' : 'Night over';
    if (game.gameType === 'creature-lab') return game.status === 'lobby' ? 'Lab assistants arriving' : game.status === 'active' ? 'The lab' : 'Lab closed';
    if (game.gameType === 'interrogation') return game.status === 'lobby' ? 'Detectives gathering' : game.status === 'active' ? 'Interview room' : 'Case closed';
    if (game.gameType === 'engine-room') return game.status === 'lobby' ? 'Crew boarding' : game.status === 'active' ? 'Engine room' : 'Voyage over';
    if (game.gameType === 'omega') return game.status === 'lobby' ? 'Assembling the team' : game.status === 'active' ? 'OMEGA online' : 'Mission over';
    return game.status === 'lobby' ? 'Boarding' : game.status === 'active' ? 'Stranded · Crash site' : 'Expedition over';
  });
  protected readonly isHost = computed(() => this.snapshot()?.game.hostUserId === this.session.me()?.id);
  protected readonly onlineCount = computed(() => this.snapshot()?.players.filter((p) => p.presence === 'online').length ?? 0);
  protected readonly myAgent = computed(() => {
    const me = this.session.me()?.id;
    return this.snapshot()?.players.find((p) => p.userId === me)?.agent ?? null;
  });

  constructor() {
    effect(() => this.sockets.watch(this.gameId()));
  }

  ngOnDestroy(): void {
    this.sockets.unwatch();
  }

  protected togglePresenter(): void {
    const on = !this.presenter();
    this.presenter.set(on);
    try {
      localStorage.setItem(PRESENTER_KEY, on ? '1' : '0');
    } catch {
      // Storage can be unavailable (private windows); the toggle still works for this page.
    }
  }

  async join(): Promise<void> {
    await this.act(async () => {
      await this.api.post(`/api/games/${this.gameId()}/join`);
      this.sockets.watch(this.gameId());
    });
  }

  async start(): Promise<void> {
    await this.act(() => this.api.post(`/api/games/${this.gameId()}/start`));
  }

  async end(): Promise<void> {
    const ok = confirm('End this game for everyone? It moves to past games and nothing more can happen in it.');
    if (!ok) return;
    await this.act(() => this.api.post(`/api/games/${this.gameId()}/close`));
  }

  async leave(): Promise<void> {
    await this.act(async () => {
      await this.api.post(`/api/games/${this.gameId()}/leave`);
      await this.router.navigate(['/']);
    });
  }

  private async act(fn: () => Promise<unknown>): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      await fn();
    } catch (err) {
      this.error.set((err as Error).message);
    } finally {
      this.busy.set(false);
    }
  }
}

function readPresenter(): boolean {
  try {
    return localStorage.getItem(PRESENTER_KEY) === '1';
  } catch {
    return false;
  }
}
