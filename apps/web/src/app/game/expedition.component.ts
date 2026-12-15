import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, type OnDestroy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import type {
  ActionResponse,
  CrewView,
  GameStateResponse,
  PrivateView,
  ProposalView,
  Resources,
  StoryEntryView,
} from '@chaos-club/shared-contracts';
import { ApiService } from '../core/api.service';
import { SocketService } from '../core/socket.service';
import { uuid } from '../core/uuid';
import { AgentBriefingComponent } from './agent-briefing.component';
import { CrashSiteComponent, ROLE_COLOUR } from './crash-site.component';
import { GameSummaryComponent } from './game-summary.component';
import { ResourcesBarComponent } from './resources-bar.component';

const TIER_TITLE = { success: 'The crew pulled it off', partial: 'It worked, sort of', failure: 'That went badly' } as const;

/** The live Alien Survival challenge: private role and clues, shared board, proposals, votes. */
@Component({
  selector: 'cc-expedition',
  imports: [FormsModule, ResourcesBarComponent, AgentBriefingComponent, GameSummaryComponent, CrashSiteComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (crew(); as c) {
      <section class="panel">
        <cc-crash-site
          [day]="c.day"
          [totalDays]="c.totalDays"
          [phase]="c.phase"
          [crew]="c.crew"
          [meId]="meId()"
          [tier]="c.challenge.outcome?.tier ?? null"
          [sharedToday]="sharedToday()"
        />
        <div class="track" aria-label="Campaign progress">
          <span class="eyebrow">Day {{ c.day }} of {{ c.totalDays }}</span>
          <ol>
            @for (d of days(c); track d.day) {
              <li [attr.data-tier]="d.tier" [class.now]="d.day === c.day" [title]="d.title">{{ d.day }}</li>
            }
          </ol>
        </div>
        <cc-resources-bar [resources]="c.resources" [delta]="c.challenge.outcome?.delta ?? null" />
      </section>

      @if (c.phase === 'victory' || c.phase === 'defeat') {
        <cc-game-summary [gameId]="c.gameId" [version]="c.version" />
      }

      @if (me(); as m) {
        <section class="panel role" data-testid="my-role" [style.--role]="roleColour(m.role.id)">
          <p class="eyebrow">Your role · private</p>
          <h2>{{ m.role.name }} <span class="muted tagline">{{ m.role.tagline }}</span></h2>
          <p class="muted">{{ m.role.description }}</p>
          <ul class="clues">
            @for (clue of m.clues; track clue.clueId) {
              <li [class.shared]="clue.shared" data-testid="my-clue">
                <p>{{ clue.text }}</p>
                @if (clue.shared) {
                  <span class="chip ok">Shared</span>
                } @else if (c.phase === 'challenge') {
                  <button class="small" (click)="shareClue(clue.clueId)" [disabled]="busy()">Share with crew</button>
                }
              </li>
            }
          </ul>
          <p class="muted small">Only you can see these until you share them.</p>
          @if (c.phase === 'challenge') {
            <cc-agent-briefing [gameId]="c.gameId" [challengeTitle]="c.challenge.title" [agentReady]="agentReady()" />
          }
        </section>
      }

      <section class="panel">
        <p class="eyebrow">Challenge · Day {{ c.day }}</p>
        <h2>{{ c.challenge.title }}</h2>
        <p>{{ c.challenge.briefing }}</p>

        <h3>Crew intel</h3>
        @if (c.challenge.sharedClues.length === 0) {
          <p class="muted">Nobody has shared anything yet. Your role card has clues the others don't.</p>
        }
        <ul class="board">
          @for (s of c.challenge.sharedClues; track s.clueId) {
            <li data-testid="shared-clue" [style.border-left-color]="colourOfMember(c, s.sharedBy)">
              <span class="who" [style.color]="colourOfMember(c, s.sharedBy)">{{ s.sharedByName }} · {{ s.roleName }}</span>
              <p>{{ s.text }}</p>
            </li>
          }
        </ul>
        @if (c.phase === 'challenge') {
          <div class="intel-meter" aria-hidden="true">
            <div class="intel-fill" [style.width.%]="intelPercent(c)"></div>
          </div>
          <p class="intel" [class.met]="c.challenge.intel.met" data-testid="intel">{{ intelText(c) }}</p>
        }
      </section>

      @if (c.challenge.outcome; as o) {
        <section class="panel debrief" [attr.data-tier]="o.tier" data-testid="debrief">
          <p class="eyebrow">{{ c.phase === 'defeat' ? 'Mission lost' : 'Debrief' }}</p>
          <h2>{{ tierTitle(o.tier) }}</h2>
          <p class="muted">The plan: {{ planText(c, o.choices) }}</p>
          @for (line of o.narrative; track $index) {
            <p>{{ line }}</p>
          }
          @for (e of tonight(c); track e.id) {
            <div class="event" data-testid="director-event" [style.animation-delay.ms]="300 + $index * 250">
              <p class="eyebrow">That night · {{ e.title }}</p>
              <p>{{ e.text }}</p>
              <p class="muted small">
                {{ deltaText(e.delta) }}
                @if (e.narrationPending) {
                  · a field agent is writing this up…
                } @else if (e.narratedByName) {
                  · as told by {{ e.narratedByName }}'s field agent
                }
              </p>
            </div>
          }
          @if (c.phase === 'debrief') {
            <div class="ready">
              @if (meId() && c.ready.includes(meId()!)) {
                <span class="chip ok">You're ready</span>
              } @else {
                <button class="primary" (click)="ready()" [disabled]="busy()">Ready for the night</button>
              }
              <span class="muted" data-testid="ready-count">{{ c.ready.length }}/{{ c.readyNeeded }} survivors ready for day {{ c.day + 1 }}</span>
            </div>
          }
        </section>
      } @else {
        <section class="panel">
          <p class="eyebrow">Plans</p>
          <h3>Proposals · {{ c.challenge.votesNeeded }} votes carry a plan</h3>
          @if (c.challenge.proposals.length === 0) {
            <p class="muted">No plans yet. Talk it through, then propose one.</p>
          }
          @for (p of c.challenge.proposals; track p.proposalId) {
            <article class="proposal" data-testid="proposal">
              <div>
                <strong>{{ p.proposedByName }}'s plan</strong>
                <p class="muted">{{ planText(c, p.choices) }}</p>
              </div>
              <div class="votes">
                <span class="vote-dots" aria-hidden="true">
                  @for (n of voteSlots(c); track n) {
                    <span class="vdot" [class.on]="n < p.votes.length"></span>
                  }
                </span>
                <span class="chip" [class.ok]="p.votes.length > 0">{{ p.votes.length }}/{{ c.challenge.votesNeeded }} votes</span>
                @if (myVote() === p.proposalId) {
                  <span class="chip ok">Your vote</span>
                } @else {
                  <button class="small" (click)="vote(p)" [disabled]="busy() || !c.challenge.intel.met">Vote for this</button>
                }
              </div>
            </article>
          }

          <form class="propose" (ngSubmit)="propose(c)">
            <h3>Propose a plan</h3>
            @for (slot of c.challenge.slots; track slot.id) {
              <label [for]="'slot-' + slot.id">{{ slot.label }}</label>
              <select [id]="'slot-' + slot.id" [name]="slot.id" [(ngModel)]="draft[slot.id]">
                <option value="" disabled>Choose…</option>
                @for (o of slot.options; track o.id) {
                  <option [value]="o.id">{{ o.label }}: {{ o.description }}</option>
                }
              </select>
            }
            <button class="primary" type="submit" [disabled]="busy() || !draftComplete(c)">Propose plan</button>
          </form>
        </section>
      }
      @if (error()) {
        <p class="error" role="alert">{{ error() }}</p>
      }

      @if (c.history.length > 0) {
        <section class="panel">
          <details>
            <summary class="eyebrow">Expedition log · {{ c.history.length }} {{ c.history.length === 1 ? 'day' : 'days' }}</summary>
            <ol class="log">
              @for (d of c.history; track d.day) {
                <li>
                  <strong>Day {{ d.day }}: {{ d.challengeTitle }}</strong>
                  <span class="chip" [class.ok]="d.tier === 'success'" [class.warn]="d.tier === 'partial'" [class.bad]="d.tier === 'failure'">{{ d.tier }}</span>
                  <div class="muted small">{{ d.plan }} · {{ deltaText(d.delta) }}</div>
                  @for (e of storyFor(c, d.day); track e.id) {
                    <div class="muted small">{{ e.title }}: {{ e.text }} {{ deltaText(e.delta) }}</div>
                  }
                </li>
              }
            </ol>
          </details>
        </section>
      }
    } @else if (error()) {
      <p class="error" role="alert">{{ error() }}</p>
    } @else {
      <p class="muted">Waking the crew…</p>
    }
  `,
  styles: `
    :host {
      display: grid;
      gap: 1rem;
    }
    h2 {
      margin-top: 0.3rem;
    }
    h3 {
      margin-top: 1.2rem;
      font-size: 1rem;
    }
    .tagline {
      font-size: 0.9rem;
      font-weight: 400;
    }
    .role {
      border-color: color-mix(in srgb, var(--role, #ffb454) 45%, transparent);
      box-shadow: inset 4px 0 0 var(--role, #ffb454);
    }
    .role h2 {
      color: var(--role, var(--text));
    }
    .clues,
    .board {
      list-style: none;
      padding: 0;
      display: grid;
      gap: 0.6rem;
    }
    .clues li {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 0.75rem;
      padding: 0.6rem 0.75rem;
      border-radius: 10px;
      background: rgba(255, 180, 84, 0.06);
    }
    .clues li.shared {
      opacity: 0.7;
      animation: sent 0.6s ease-out;
    }
    .clues p,
    .board p {
      margin: 0;
    }
    .board li {
      border-left: 3px solid var(--accent);
      padding-left: 0.75rem;
      animation: arrive 0.5s ease-out;
    }
    .intel-meter {
      height: 6px;
      border-radius: 3px;
      background: rgba(255, 255, 255, 0.08);
      margin-top: 1rem;
      overflow: hidden;
    }
    .intel-fill {
      height: 100%;
      background: linear-gradient(90deg, var(--accent-2), var(--accent));
      transition: width 0.6s ease;
    }
    .vote-dots {
      display: inline-flex;
      gap: 3px;
    }
    .vdot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      border: 1px solid var(--border);
      transition: background 0.3s ease;
    }
    .vdot.on {
      background: var(--accent);
      border-color: var(--accent);
      animation: pop 0.4s ease-out;
    }
    .proposal {
      animation: arrive 0.45s ease-out;
    }
    .who {
      font-size: 0.8rem;
      color: var(--accent);
    }
    .intel {
      color: var(--accent-2);
    }
    .intel.met {
      color: var(--accent);
    }
    .proposal {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 1rem;
      flex-wrap: wrap;
      border-top: 1px solid var(--border);
      padding: 0.75rem 0;
    }
    .proposal p {
      margin: 0.2rem 0 0;
    }
    .votes {
      display: flex;
      gap: 0.5rem;
      align-items: center;
    }
    .propose {
      display: grid;
      gap: 0.4rem;
      border-top: 1px solid var(--border);
      margin-top: 0.5rem;
    }
    .propose button {
      margin-top: 0.5rem;
      justify-self: start;
    }
    .debrief {
      animation: arrive 0.6s ease-out;
    }
    .debrief[data-tier='success'] {
      border-color: rgba(124, 245, 196, 0.5);
      animation:
        arrive 0.6s ease-out,
        good 1.6s ease-out 0.4s;
    }
    .debrief[data-tier='partial'] {
      border-color: rgba(255, 180, 84, 0.5);
    }
    .debrief[data-tier='failure'] {
      border-color: rgba(255, 107, 122, 0.5);
      animation:
        arrive 0.6s ease-out,
        shake 0.5s ease-in-out 0.5s;
    }
    .track {
      display: flex;
      align-items: center;
      gap: 1rem;
      margin-bottom: 0.75rem;
      flex-wrap: wrap;
    }
    .track ol {
      list-style: none;
      display: flex;
      gap: 0.35rem;
      padding: 0;
      margin: 0;
    }
    .track li {
      width: 1.7rem;
      height: 1.7rem;
      border-radius: 50%;
      display: grid;
      place-items: center;
      font-size: 0.75rem;
      border: 1px solid var(--border);
      color: var(--muted);
    }
    .track li[data-tier='success'] {
      background: rgba(124, 245, 196, 0.25);
      color: var(--text);
    }
    .track li[data-tier='partial'] {
      background: rgba(255, 180, 84, 0.25);
      color: var(--text);
    }
    .track li[data-tier='failure'] {
      background: rgba(255, 107, 122, 0.3);
      color: var(--text);
    }
    .track li.now {
      border-color: var(--accent);
      box-shadow: 0 0 8px rgba(124, 245, 196, 0.5);
      animation: now 2.4s ease-in-out infinite;
    }
    .track li[data-tier] {
      animation: pop 0.5s ease-out;
    }
    .event {
      animation: arrive 0.6s ease-out backwards;
      margin-top: 1rem;
      padding: 0.6rem 0.8rem;
      border-radius: 10px;
      background: rgba(124, 184, 255, 0.07);
    }
    .event p {
      margin: 0.2rem 0;
    }
    .ready {
      display: flex;
      align-items: center;
      gap: 0.8rem;
      margin-top: 1rem;
      flex-wrap: wrap;
    }
    .log {
      padding-left: 1.2rem;
    }
    .log li {
      margin: 0.5rem 0;
    }
    .log .chip {
      margin-left: 0.4rem;
    }
    details summary {
      cursor: pointer;
    }
    .small {
      font-size: 0.82rem;
    }

    @keyframes arrive {
      from {
        opacity: 0;
        transform: translateY(8px);
      }
    }
    @keyframes sent {
      40% {
        transform: translateX(10px);
        opacity: 0.4;
      }
    }
    @keyframes pop {
      0% {
        transform: scale(0.6);
      }
      60% {
        transform: scale(1.25);
      }
    }
    @keyframes now {
      50% {
        box-shadow: 0 0 16px rgba(124, 245, 196, 0.85);
      }
    }
    @keyframes good {
      0% {
        box-shadow: 0 0 0 0 rgba(124, 245, 196, 0.6);
      }
      100% {
        box-shadow: 0 0 0 18px rgba(124, 245, 196, 0);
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
    @media (prefers-reduced-motion: reduce) {
      * {
        animation: none !important;
        transition: none !important;
      }
    }
  `,
})
export class ExpeditionComponent implements OnDestroy {
  private readonly api = inject(ApiService);
  private readonly sockets = inject(SocketService);
  readonly gameId = input.required<string>();
  readonly meId = input<string | null>(null);
  readonly agentReady = input(false);

  protected readonly crew = signal<CrewView | null>(null);
  protected readonly me = signal<PrivateView | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected draft: Record<string, string> = {};
  protected readonly myVote = computed(() => {
    const id = this.meId();
    return this.crew()?.challenge.proposals.find((p) => id !== null && p.votes.includes(id))?.proposalId ?? null;
  });
  /** Survivors who have shared intel in today's challenge (they raise a signal in the scene). */
  protected readonly sharedToday = computed(() => [...new Set(this.crew()?.challenge.sharedClues.map((s) => s.sharedBy) ?? [])]);
  private readonly off: () => void;

  constructor() {
    this.off = this.sockets.on('game:state', (c) => {
      if (c.gameId === this.gameId()) this.applyCrew(c);
    });
    // Load on open and after every reconnect.
    effect(() => {
      const gameId = this.gameId();
      if (this.sockets.connected()) void this.load(gameId);
    });
  }

  ngOnDestroy(): void {
    this.off();
  }

  protected roleColour(roleId: string): string {
    return ROLE_COLOUR[roleId] ?? '#ffb454';
  }

  protected colourOfMember(c: CrewView, userId: string): string {
    return this.roleColour(c.crew.find((m) => m.userId === userId)?.role.id ?? '');
  }

  /** How close the crew is to opening the vote: contributors so far, capped, or full once met. */
  protected intelPercent(c: CrewView): number {
    const i = c.challenge.intel;
    if (i.met) return 100;
    const have = Math.min(i.contributors.length, i.minContributors) - (i.missingRoles.length > 0 ? 0.5 : 0);
    return Math.max(0, Math.round((have / Math.max(1, i.minContributors)) * 100));
  }

  protected voteSlots(c: CrewView): number[] {
    return Array.from({ length: c.challenge.votesNeeded }, (_, i) => i);
  }

  protected tierTitle(tier: keyof typeof TIER_TITLE): string {
    return TIER_TITLE[tier];
  }

  protected days(c: CrewView): { day: number; tier: string | null; title: string }[] {
    return Array.from({ length: c.totalDays }, (_, i) => {
      const record = c.history.find((h) => h.day === i + 1);
      return { day: i + 1, tier: record?.tier ?? null, title: record ? `${record.challengeTitle}: ${record.tier}` : `Day ${i + 1}` };
    });
  }

  protected tonight(c: CrewView): StoryEntryView[] {
    return c.story.filter((e) => e.kind === 'event' && e.day === c.day);
  }

  protected storyFor(c: CrewView, day: number): StoryEntryView[] {
    return c.story.filter((e) => e.day === day);
  }

  protected deltaText(delta: Partial<Resources>): string {
    return Object.entries(delta)
      .map(([k, v]) => `${(v ?? 0) > 0 ? '+' : ''}${v} ${k}`)
      .join(', ');
  }

  async ready(): Promise<void> {
    await this.act({ type: 'ready' });
  }

  protected intelText(c: CrewView): string {
    const intel = c.challenge.intel;
    if (intel.met) return 'Enough intel is on the table. Voting is open.';
    const missing = intel.missingRoles.map((r) => r.name).join(', ');
    return (
      `Voting opens when ${intel.minContributors} survivors have shared (${intel.contributors.length} so far)` +
      (missing ? `, including the ${missing}.` : '.')
    );
  }

  protected planText(c: CrewView, choices: Record<string, string>): string {
    return c.challenge.slots
      .map((s) => s.options.find((o) => o.id === choices[s.id])?.label ?? '?')
      .join(' · ');
  }

  protected draftComplete(c: CrewView): boolean {
    return c.challenge.slots.every((s) => !!this.draft[s.id]);
  }

  async shareClue(clueId: string): Promise<void> {
    await this.act({ type: 'share-clue', clueId });
  }

  async vote(p: ProposalView): Promise<void> {
    await this.act({ type: 'vote', proposalId: p.proposalId });
  }

  async propose(c: CrewView): Promise<void> {
    const choices = Object.fromEntries(c.challenge.slots.map((s) => [s.id, this.draft[s.id]!]));
    await this.act({ type: 'propose', choices });
    this.draft = {};
  }

  private async load(gameId: string): Promise<void> {
    try {
      const res = await this.api.get<GameStateResponse>(`/api/games/${gameId}/state`);
      this.me.set(res.me);
      this.crew.set(null);
      this.applyCrew(res.crew);
    } catch (err) {
      this.error.set((err as Error).message);
    }
  }

  /** Ignores stale updates; keeps the private clue "shared" flags in sync with the board. */
  private applyCrew(c: CrewView): void {
    const current = this.crew();
    if (current && c.version < current.version) return;
    this.crew.set(c);
    const shared = new Set(c.challenge.sharedClues.map((s) => s.clueId));
    const me = this.me();
    if (me) this.me.set({ ...me, clues: me.clues.map((cl) => ({ ...cl, shared: shared.has(cl.clueId) })) });
  }

  private async act(body: Record<string, unknown>): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      const res = await this.api.post<ActionResponse>(`/api/games/${this.gameId()}/actions`, { actionId: uuid(), ...body });
      this.applyCrew(res.crew);
    } catch (err) {
      this.error.set((err as Error).message);
    } finally {
      this.busy.set(false);
    }
  }
}
