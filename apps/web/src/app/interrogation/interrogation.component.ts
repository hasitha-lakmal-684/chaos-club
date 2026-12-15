import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, type OnDestroy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import type {
  InterrogationActionResponse,
  InterrogationEvidenceView,
  InterrogationPrivateView,
  InterrogationStateResponse,
  InterrogationSuspectView,
  InterrogationTopic,
  InterrogationView,
  SuspectId,
} from '@chaos-club/shared-contracts';
import { ApiService } from '../core/api.service';
import { SocketService } from '../core/socket.service';
import { uuid } from '../core/uuid';
import { InterviewRoomComponent } from './interview-room.component';
import { SuspectFaceComponent } from './suspect-face.component';

const TOPICS: { id: InterrogationTopic; label: string }[] = [
  { id: 'alibi', label: 'Where were you?' },
  { id: 'incident', label: 'What happened?' },
  { id: 'others', label: 'The others?' },
];

/** The Interrogation: the case, the suspects, questions, cards, the accusation and the reveal. */
@Component({
  selector: 'cc-interrogation',
  imports: [FormsModule, InterviewRoomComponent, SuspectFaceComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (view(); as v) {
      @if (v.case; as c) {
        <section class="panel case" data-testid="case-file">
          <div class="row">
            <div>
              <p class="eyebrow">{{ phaseLabel(v) }}</p>
              <h2>{{ c.title }}</h2>
            </div>
            @if (v.phase === 'interview') {
              <div class="round">
                <span class="chip">Round {{ v.round }} of {{ v.roundsTotal }}</span>
                <span class="chip" [class.low]="v.questionsLeft <= 2" data-testid="questions-left">{{ v.questionsLeft }} questions left</span>
                <button class="ghost small" (click)="endRound(v)" [disabled]="busy() || waiting()" data-testid="end-round">
                  {{ v.round === v.roundsTotal ? 'Go to the accusation' : 'End round ' + v.round }}
                </button>
                <button class="danger-btn small" (click)="openAccusation(target())" [disabled]="accusing()" data-testid="accuse-now">Accuse now</button>
              </div>
            }
          </div>
          <p class="muted">{{ c.setting }}</p>
          <p>{{ c.incident }}</p>
          <p class="credits small" data-testid="case-credits">
            {{ v.caseSource === 'ai' ? 'Case written by ' + v.aiSeat + '’s AI' : 'A built-in case' }} ·
            {{ v.aiMode ? 'Suspects played by ' + v.aiSeat + '’s AI: type any question' : 'Pre-written answers: pick a topic' }}
          </p>
        </section>
      } @else {
        <section class="panel writing" data-testid="case-writing">
          <p class="eyebrow">Opening the case</p>
          <p>
            <span class="typewriter" aria-hidden="true">✎</span>
            {{ v.aiSeat ? v.aiSeat + '’s AI is writing tonight’s case: the suspects, their lies and the evidence. This takes a minute or two.' : 'The case file is being written…' }}
          </p>
          <p class="muted small">If it takes too long or goes wrong, a built-in case is used instead.</p>
        </section>
      }

      @if (v.case) {
        <cc-interview-room
          [suspect]="focus()"
          [exchange]="focusExchange()"
          [confession]="v.outcome?.confession ?? null"
          [accusedBy]="roomAccusedBy()"
          [canAccuse]="v.phase === 'interview' || v.phase === 'accusation'"
          (accuse)="openAccusation($event)"
        />
      }

      @if (v.outcome; as o) {
        <section class="panel outcome" [attr.data-solved]="o.solved" data-testid="case-outcome">
          <p class="eyebrow">{{ o.solved ? 'Case solved' : 'Case unsolved' }}</p>
          <h2>{{ o.solved ? 'You got them!' : 'Wrong suspect…' }} <span class="stars">{{ stars(o.stars) }}</span></h2>
          <p class="confession"><strong>{{ suspectName(o.culpritId) }}:</strong> “{{ o.confession }}”</p>
          <p>{{ o.solution }}</p>
          <p class="muted"><strong>Motive:</strong> {{ o.motive }}</p>
          <p class="muted"><strong>The proof:</strong> {{ titles(o.keyEvidence) }}</p>
          <details>
            <summary>Everyone's secrets</summary>
            <ul>
              @for (x of o.secrets; track x.suspectId) {
                <li><strong>{{ suspectName(x.suspectId) }}:</strong> {{ x.secret }}</li>
              }
            </ul>
          </details>
        </section>
      }

      <section class="suspects" data-testid="suspects">
        @for (s of v.suspects; track s.id) {
          <button
            type="button"
            class="panel suspect"
            [class.selected]="target() === s.id"
            [class.cracked]="s.cracked"
            [class.culprit]="v.outcome?.culpritId === s.id"
            [class.accused]="!v.outcome && v.accusation?.suspectId === s.id"
            [class.pointing]="accusing() && accSuspect === s.id"
            (click)="clickSuspect(s.id)"
            [disabled]="v.phase !== 'interview' && v.phase !== 'accusation'"
            [attr.aria-label]="accusing() ? 'Accuse ' + s.name : null"
            data-testid="suspect"
          >
            <cc-suspect-face [look]="s.look" [name]="s.name" [stress]="s.stress" [cracked]="s.cracked" [size]="76" />
            <strong>{{ s.name }}</strong>
            <span class="muted small">{{ s.role }}</span>
            <span class="stress" [attr.aria-label]="'Stress ' + s.stress + ' of 3'">
              @for (i of [1, 2, 3]; track i) {
                <span class="dot" [class.on]="s.stress >= i"></span>
              }
              @if (s.cracked) {
                <span class="chip crack">Cracked</span>
              }
            </span>
            <span class="alibi small">“{{ s.alibi }}”</span>
            @if (s.revealed.length) {
              <ul class="facts small">
                @for (f of s.revealed; track f) {
                  <li>{{ f }}</li>
                }
              </ul>
            }
          </button>
        }
      </section>

      @if (v.phase === 'interview') {
        <section class="panel ask" data-testid="ask">
          @if (targetSuspect(); as s) {
            <p class="eyebrow">Question {{ s.name }}</p>
            @if (v.aiMode) {
              <textarea
                [(ngModel)]="question"
                (ngModelChange)="topic.set(null)"
                rows="2"
                maxlength="200"
                placeholder="Type your question…"
                aria-label="Your question"
                [disabled]="waiting()"
              ></textarea>
              <p class="muted small">Or a quick question, answered at once:</p>
            } @else if (v.aiSeat) {
              <p class="muted small" data-testid="topics-only">The host’s AI stopped answering, so the suspects stick to their prepared answers: pick a topic.</p>
            }
            <div class="topics">
              @for (t of topics; track t.id) {
                <button type="button" class="topic" [class.on]="topic() === t.id" (click)="pickTopic(t.id)" [disabled]="waiting()">{{ t.label }}</button>
              }
            </div>
            <div class="row">
              <label class="small">
                Show a card
                <select [(ngModel)]="show" aria-label="Show a card">
                  <option [ngValue]="null">No card</option>
                  @for (e of showable(); track e.id) {
                    <option [ngValue]="e.id">{{ e.title }}</option>
                  }
                </select>
              </label>
              <button class="primary" (click)="ask(v)" [disabled]="busy() || waiting() || v.questionsLeft === 0 || !canAsk(v)" data-testid="ask-button">Ask</button>
            </div>
            @if (waiting()) {
              <p class="muted small">{{ suspectName(pendingSuspect()!) }} is thinking…</p>
            }
          } @else {
            <p class="muted">Pick a suspect to question.</p>
          }
        </section>
      }

      @if (v.phase === 'accusation' || accusing() || v.accusation) {
        <section class="panel accuse" data-testid="accusation">
          <div class="row">
            <p class="eyebrow">{{ v.phase === 'interview' ? 'Accuse now' : 'The accusation' }}</p>
            @if (v.phase === 'interview' && accusing()) {
              <button class="ghost small" (click)="accusing.set(false)">Back to questions</button>
            }
          </div>
          @if (accusing()) {
          <p class="muted small">
            Point at the culprit (click them, or "It was you!" in the room), then pick the motive and two cards that prove it.
            {{ needed(v) }} of you must agree{{ v.phase === 'interview' ? ', and that ends the interviews' : '' }}.
          </p>
          <div class="form">
            <label>Who did it?
              <select [(ngModel)]="accSuspect" aria-label="Culprit">
                @for (s of v.suspects; track s.id) {
                  <option [ngValue]="s.id">{{ s.name }}</option>
                }
              </select>
            </label>
            <label>Why?
              <select [(ngModel)]="accMotive" aria-label="Motive">
                @for (m of v.case?.motives ?? []; track m.id) {
                  <option [ngValue]="m.id">{{ m.text }}</option>
                }
              </select>
            </label>
            <fieldset>
              <legend>The proof (pick two)</legend>
              @for (e of showable(); track e.id) {
                <label class="check"><input type="checkbox" [checked]="proof().includes(e.id)" (change)="toggleProof(e.id)" /> {{ e.title }}</label>
              }
            </fieldset>
            <button class="primary" (click)="propose()" [disabled]="busy() || waiting() || proof().length !== 2" data-testid="propose">Propose</button>
          </div>
          } @else {
            <button class="ghost small" (click)="openAccusation(null)">Make a different accusation</button>
          }
          @if (v.accusation; as a) {
            <div class="proposal" data-testid="proposal">
              <p>
                <strong>{{ a.proposedBy }}</strong> accuses <strong>{{ suspectName(a.suspectId) }}</strong>,
                {{ motiveText(a.motiveId) }}, proved by {{ titles(a.evidence) }}.
              </p>
              <p class="muted small">Agreed: {{ a.confirmedBy.join(', ') }} ({{ a.confirmedBy.length }}/{{ a.needed }})</p>
              @if (!a.confirmedBy.includes(myName())) {
                <button class="primary" (click)="confirm(a.proposalId)" [disabled]="busy() || waiting()" data-testid="confirm">Agree</button>
              }
            </div>
          }
        </section>
      }

      <div class="cols">
        <section class="panel" data-testid="my-cards">
          <p class="eyebrow">Your evidence</p>
          @if ((me()?.hand ?? []).length === 0) {
            <p class="muted small">No cards in your hand.</p>
          }
          @for (e of me()?.hand ?? []; track e.id) {
            <article class="card">
              <strong>{{ e.title }}</strong>
              <p class="small">{{ e.text }}</p>
              @if (v.phase === 'interview' || v.phase === 'accusation') {
                <button class="ghost small" (click)="share(e.id)" [disabled]="busy()">Share with the team</button>
              }
            </article>
          }
        </section>
        <section class="panel" data-testid="board">
          <p class="eyebrow">Team board</p>
          @if (v.board.length === 0) {
            <p class="muted small">Shared cards appear here.</p>
          }
          @for (e of v.board; track e.id) {
            <article class="card shared">
              <strong>{{ e.title }}</strong> <span class="muted small">· {{ e.sharedBy }}</span>
              <p class="small">{{ e.text }}</p>
            </article>
          }
          <p class="muted small hands">
            @for (h of v.hands; track h.userId) {
              <span>{{ h.displayName }}: {{ h.cards }}</span>
            }
          </p>
        </section>
      </div>

      <section class="panel" data-testid="transcript">
        <p class="eyebrow">Interview transcript</p>
        @if (v.transcript.length === 0) {
          <p class="muted small">No questions yet.</p>
        }
        <ol class="transcript">
          @for (x of transcriptNewestFirst(); track x.id) {
            <li [class.cracked]="x.cracked">
              <p class="q"><strong>{{ x.askerName }}</strong> → {{ suspectName(x.suspectId) }}: {{ x.question }}
                @if (x.shownEvidence; as e) {
                  <span class="chip">shows {{ e.title }}</span>
                }
              </p>
              <p class="a">{{ x.answer ?? '…' }} @if (x.cracked) { <span class="chip crack">cracked!</span> }</p>
            </li>
          }
        </ol>
      </section>

      @if (error()) {
        <p class="error" role="alert">{{ error() }}</p>
      }
    } @else if (error()) {
      <p class="error" role="alert">{{ error() }}</p>
    } @else {
      <p class="muted">Opening the case file…</p>
    }
  `,
  styles: `
    :host {
      display: grid;
      gap: 1rem;
    }
    h2 {
      margin: 0.2rem 0;
    }
    .row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 0.8rem;
      flex-wrap: wrap;
    }
    .round {
      display: flex;
      gap: 0.4rem;
      align-items: center;
      flex-wrap: wrap;
    }
    .chip.low {
      border-color: var(--danger);
      color: var(--danger);
    }
    .credits {
      margin: 0.4rem 0 0;
      color: var(--muted);
    }
    .writing .typewriter {
      display: inline-block;
      animation: scribble 0.9s ease-in-out infinite;
    }
    @keyframes scribble {
      0%,
      100% {
        transform: translateX(0) rotate(0);
      }
      50% {
        transform: translateX(4px) rotate(-12deg);
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .writing .typewriter {
        animation: none;
      }
    }
    .suspects {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 0.75rem;
    }
    @media (max-width: 520px) {
      .suspects {
        gap: 0.5rem;
      }
      .suspect {
        padding: 0.7rem 0.5rem;
      }
      .suspect .alibi,
      .suspect .facts {
        font-size: 0.75rem;
      }
    }
    .suspect {
      display: grid;
      gap: 0.3rem;
      justify-items: center;
      text-align: center;
      cursor: pointer;
    }
    .suspect:disabled {
      opacity: 1;
      cursor: default;
    }
    .suspect.selected {
      border-color: var(--accent);
      box-shadow: 0 0 14px rgba(124, 245, 196, 0.3);
    }
    .suspect.cracked {
      border-color: var(--accent-2);
    }
    .suspect.culprit {
      border-color: var(--danger);
    }
    .suspect.accused {
      border-color: rgba(255, 107, 122, 0.6);
    }
    .suspect.pointing {
      border-color: var(--danger);
      box-shadow: 0 0 16px rgba(255, 107, 122, 0.35);
    }
    .suspect.pointing::before {
      content: '👉 Accused';
      justify-self: start;
      font-size: 0.75rem;
      font-weight: 800;
      color: var(--danger);
    }
    .stress {
      display: flex;
      gap: 0.25rem;
      align-items: center;
    }
    .dot {
      width: 10px;
      height: 10px;
      border-radius: 50%;
      background: rgba(255, 255, 255, 0.12);
    }
    .dot.on {
      background: var(--danger);
    }
    .chip.crack {
      border-color: var(--accent-2);
      color: var(--accent-2);
    }
    .alibi {
      color: var(--muted);
      font-style: italic;
    }
    .facts {
      text-align: left;
      margin: 0;
      padding-left: 1rem;
    }
    textarea {
      width: 100%;
      resize: vertical;
    }
    .topics {
      display: flex;
      gap: 0.4rem;
      flex-wrap: wrap;
      margin-bottom: 0.5rem;
    }
    .topic.on {
      border-color: var(--accent);
      color: var(--accent);
    }
    .cols {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 1rem;
    }
    @media (max-width: 720px) {
      .cols {
        grid-template-columns: 1fr;
      }
    }
    .card {
      padding: 0.5rem 0.7rem;
      margin-top: 0.5rem;
      border-radius: 10px;
      background: #f3ecd9;
      color: #2a1c08;
    }
    .card p {
      margin: 0.25rem 0;
    }
    .card button {
      color: #5a3b0c;
      border-color: rgba(90, 59, 12, 0.35);
      background: rgba(255, 255, 255, 0.5);
    }
    .card button:hover:not(:disabled) {
      border-color: #9a5a17;
    }
    .card.shared {
      background: #e2ecf6;
    }
    .card .muted {
      color: #5a5040;
    }
    .hands {
      display: flex;
      gap: 0.8rem;
      flex-wrap: wrap;
    }
    .transcript {
      list-style: none;
      padding: 0;
      margin: 0;
      display: grid;
      gap: 0.6rem;
    }
    .transcript li {
      border-left: 3px solid var(--border);
      padding-left: 0.6rem;
    }
    .transcript li.cracked {
      border-left-color: var(--accent-2);
    }
    .q,
    .a {
      margin: 0.15rem 0;
    }
    .a {
      font-style: italic;
    }
    .form {
      display: grid;
      gap: 0.6rem;
      max-width: 520px;
    }
    .check {
      display: flex;
      gap: 0.4rem;
      align-items: center;
    }
    .proposal {
      margin-top: 0.8rem;
      padding: 0.6rem 0.8rem;
      border-radius: 10px;
      background: rgba(255, 180, 84, 0.08);
    }
    .outcome[data-solved='true'] {
      border-color: var(--accent);
    }
    .outcome[data-solved='false'] {
      border-color: var(--danger);
    }
    .stars {
      color: #ffd166;
      letter-spacing: 0.1em;
    }
    .confession {
      font-size: 1.05rem;
    }
    .small {
      font-size: 0.85rem;
    }
  `,
})
export class InterrogationComponent implements OnDestroy {
  private readonly api = inject(ApiService);
  private readonly sockets = inject(SocketService);
  readonly gameId = input.required<string>();
  readonly meId = input<string | null>(null);

  protected readonly view = signal<InterrogationView | null>(null);
  protected readonly me = signal<InterrogationPrivateView | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly target = signal<SuspectId | null>(null);
  protected readonly topic = signal<InterrogationTopic | null>(null);
  protected readonly proof = signal<string[]>([]);
  protected readonly topics = TOPICS;
  protected question = '';
  protected show: string | null = null;
  protected accSuspect: SuspectId = 's1';
  protected accMotive = 'm1';
  private meVersion = 0;
  /** The game `meVersion` belongs to. */
  private meGame = '';
  private readonly offs: (() => void)[] = [];

  /**
   * What last took the room: a suspect you picked or a new accusation, with the newest exchange id
   * at that moment (newer questions, anyone's, take the room).
   */
  private readonly roomSource = signal<{ kind: 'pick' | 'accuse'; after: number }>({ kind: 'pick', after: 0 });
  private seenProposal = 0;
  /** The accusation form is open (always, once the interviews are over). */
  protected readonly accusing = signal(false);
  /** Who sits in the interview room. */
  protected readonly focus = computed<InterrogationSuspectView | null>(() => {
    const v = this.view();
    if (!v) return null;
    const by = (id: string | null | undefined) => v.suspects.find((s) => s.id === id) ?? null;
    if (v.outcome) return by(v.outcome.culpritId);
    const latest = v.transcript.at(-1);
    const src = this.roomSource();
    if (latest && (latest.answer === null || latest.id > src.after)) return by(latest.suspectId);
    if (src.kind === 'accuse' && v.accusation) return by(v.accusation.suspectId);
    return by(this.target()) ?? by(latest?.suspectId);
  });
  /** The accuser's name while the accused sits in the room. */
  protected readonly roomAccusedBy = computed(() => {
    const v = this.view();
    const a = v?.accusation;
    return a && !v.outcome && this.roomSource().kind === 'accuse' && this.focus()?.id === a.suspectId ? a.proposedBy : null;
  });
  protected readonly focusExchange = computed(() => {
    const id = this.focus()?.id;
    return [...(this.view()?.transcript ?? [])].reverse().find((x) => x.suspectId === id) ?? null;
  });
  protected readonly targetSuspect = computed(() => this.view()?.suspects.find((s) => s.id === this.target()) ?? null);
  protected readonly waiting = computed(() => this.view()?.transcript.some((x) => x.answer === null) ?? false);
  protected readonly pendingSuspect = computed(() => this.view()?.transcript.find((x) => x.answer === null)?.suspectId ?? null);
  protected readonly transcriptNewestFirst = computed(() => [...(this.view()?.transcript ?? [])].reverse());
  /** Cards you can show or cite: your own and the team board. */
  protected readonly showable = computed<InterrogationEvidenceView[]>(() => [...(this.me()?.hand ?? []), ...(this.view()?.board ?? [])]);
  protected readonly myName = computed(() => this.view()?.hands.find((h) => h.userId === this.meId())?.displayName ?? '');

  constructor() {
    this.offs.push(
      this.sockets.on('interrogation:state', (v) => {
        if (v.gameId === this.gameId()) this.applyView(v);
      }),
      this.sockets.on('interrogation:me', (u) => {
        if (u.gameId === this.gameId()) this.applyMe(u.me, u.version);
      }),
    );
    effect(() => {
      const gameId = this.gameId();
      if (this.sockets.connected()) void this.load(gameId);
    });
  }

  ngOnDestroy(): void {
    for (const off of this.offs) off();
  }

  protected phaseLabel(v: InterrogationView): string {
    return { case: 'Opening the case', interview: 'Interviews', accusation: 'Time to accuse', solved: 'Case closed', unsolved: 'Case closed' }[v.phase];
  }

  protected suspectName(id: string): string {
    return this.view()?.suspects.find((s) => s.id === id)?.name ?? id;
  }

  protected motiveText(id: string): string {
    return (this.view()?.case?.motives.find((m) => m.id === id)?.text ?? '').replace(/^To /, 'to ');
  }

  protected titles(cards: InterrogationEvidenceView[]): string {
    return cards.map((c) => c.title).join(' and ');
  }

  protected stars(n: number): string {
    return '★'.repeat(n) + '☆'.repeat(3 - n);
  }

  protected canAsk(v: InterrogationView): boolean {
    return this.typed(v) || this.topic() !== null;
  }

  /** A typed question (AI mode, at least 3 characters) wins over a picked topic. */
  private typed(v: InterrogationView): boolean {
    return v.aiMode && this.question.trim().length >= 3;
  }

  protected pickTopic(t: InterrogationTopic): void {
    this.topic.set(t);
    this.question = '';
  }

  protected pick(id: SuspectId): void {
    this.target.set(id);
    this.roomSource.set({ kind: 'pick', after: this.latestId() });
  }

  /** A suspect card: question them, or point at them while accusing. */
  protected clickSuspect(id: SuspectId): void {
    if (this.accusing()) this.accSuspect = id;
    if (this.view()?.phase === 'interview') this.pick(id);
  }

  /** Open the accusation form, pointing at `id` if given ("It was you!"). */
  protected openAccusation(id: string | null): void {
    if (id) this.accSuspect = id as SuspectId;
    this.accusing.set(true);
    setTimeout(() => document.querySelector('[data-testid="accusation"]')?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
  }

  protected needed(v: InterrogationView): number {
    return v.accusation?.needed ?? Math.max(1, Math.ceil(v.hands.length / 2));
  }

  private latestId(): number {
    return this.view()?.transcript.at(-1)?.id ?? 0;
  }

  protected toggleProof(id: string): void {
    this.proof.update((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id].slice(-2)));
  }

  protected async ask(v: InterrogationView): Promise<void> {
    const body: Record<string, unknown> = { type: 'ask', suspectId: this.target() };
    if (this.typed(v)) body['question'] = this.question.trim();
    else body['topic'] = this.topic();
    if (this.show) body['evidenceId'] = this.show;
    await this.send(body);
    if (!this.error()) {
      this.question = '';
      this.show = null;
      this.topic.set(null);
    }
  }

  protected endRound(v: InterrogationView): void {
    const last = v.round === v.roundsTotal;
    if (confirm(last ? 'End the interviews and move to the accusation?' : `End round ${v.round} for everyone?`)) void this.send({ type: 'end-round', round: v.round });
  }

  protected share(evidenceId: string): Promise<void> {
    return this.send({ type: 'share', evidenceId });
  }

  protected propose(): Promise<void> {
    return this.send({ type: 'propose', suspectId: this.accSuspect, motiveId: this.accMotive, evidenceIds: this.proof() });
  }

  protected confirm(proposalId: number): Promise<void> {
    return this.send({ type: 'confirm', proposalId });
  }

  private async send(body: Record<string, unknown>): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      const res = await this.api.post<InterrogationActionResponse>(`/api/games/${this.gameId()}/actions`, { actionId: uuid(), ...body });
      this.applyView(res.view);
      this.applyMe(res.me, res.view.version);
    } catch (err) {
      this.error.set((err as Error).message);
    } finally {
      this.busy.set(false);
    }
  }

  private async load(gameId: string): Promise<void> {
    try {
      const res = await this.api.get<InterrogationStateResponse>(`/api/games/${gameId}/state`);
      this.applyView(res.view, true);
      this.applyMe(res.me, res.view.version, true);
    } catch (err) {
      this.error.set((err as Error).message);
    }
  }

  private applyView(v: InterrogationView, force = false): void {
    const current = this.view();
    if (current && v.version < current.version && !(force && current.gameId !== v.gameId)) return;
    this.view.set(v);
    if (v.phase === 'accusation') this.accusing.set(true);
    // A new accusation takes the room until someone asks another question or picks a suspect.
    const proposal = v.accusation?.proposalId ?? 0;
    if (proposal !== this.seenProposal) {
      this.seenProposal = proposal;
      if (proposal) this.roomSource.set({ kind: 'accuse', after: v.transcript.at(-1)?.id ?? 0 });
    }
  }

  private applyMe(me: InterrogationPrivateView, version: number, force = false): void {
    if (version < this.meVersion && !(force && this.meGame !== this.gameId())) return;
    this.meVersion = version;
    this.meGame = this.gameId();
    this.me.set(me);
  }
}
