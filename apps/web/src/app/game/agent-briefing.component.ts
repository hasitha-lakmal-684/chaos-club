import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, type OnDestroy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { isFieldReport, type FieldReport, type PlayerTaskView } from '@chaos-club/shared-contracts';
import { ApiService } from '../core/api.service';
import { SocketService } from '../core/socket.service';

/**
 * "Ask your field agent": the player's own agent analyses their private clues for today's
 * challenge. The report is private until the player shares it with the crew.
 */
@Component({
  selector: 'cc-agent-briefing',
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="briefing">
      <h3>Ask your field agent</h3>
      @if (!agentReady()) {
        <p class="muted small">Connect your field agent and it can analyse your {{ notes() }} for you.</p>
      } @else {
        <form (ngSubmit)="ask()">
          <label for="agent-q">Question (optional)</label>
          <input id="agent-q" name="q" [(ngModel)]="question" maxlength="300" [placeholder]="placeholder()" />
          <button type="submit" [disabled]="busy() || working()">{{ working() ? 'Your agent is thinking…' : 'Ask my agent' }}</button>
        </form>
      }
      @if (error()) {
        <p class="error" role="alert">{{ error() }}</p>
      }
      @for (t of todays(); track t.taskId) {
        <article class="report" data-testid="agent-report">
          @if (report(t); as r) {
            <p>{{ r.summary }}</p>
            <ul>
              @for (f of r.findings; track $index) {
                <li>{{ f }}</li>
              }
            </ul>
            <p class="muted small">Confidence: {{ r.confidence }} · only you can see this</p>
            @if (t.sharedAt) {
              <span class="chip ok">Shared with the {{ team() }}</span>
            } @else {
              <button class="small" (click)="share(t)" [disabled]="busy()">Share with the {{ team() }}</button>
            }
          } @else if (t.status === 'pending' || t.status === 'assigned') {
            <p class="muted">Your agent is reading your notes…</p>
          } @else {
            <p class="error">{{ t.error ?? 'Your agent could not answer.' }}</p>
          }
        </article>
      }
    </div>
  `,
  styles: `
    .briefing {
      border-top: 1px solid var(--border);
      margin-top: 1rem;
      padding-top: 0.5rem;
    }
    form {
      display: grid;
      gap: 0.4rem;
    }
    form button {
      justify-self: start;
    }
    .report {
      margin-top: 0.75rem;
      padding: 0.6rem 0.8rem;
      border-radius: 10px;
      background: rgba(124, 184, 255, 0.07);
      border-left: 3px solid var(--info);
    }
    .report p {
      margin: 0.2rem 0;
    }
    .small {
      font-size: 0.82rem;
    }
  `,
})
export class AgentBriefingComponent implements OnDestroy {
  private readonly api = inject(ApiService);
  private readonly sockets = inject(SocketService);
  readonly gameId = input.required<string>();
  readonly challengeTitle = input.required<string>();
  readonly agentReady = input(false);
  /** Wording per game: Alien Survival's crew and clues, OMEGA's team and intel. */
  readonly team = input('crew');
  readonly notes = input('clues');
  readonly placeholder = input('e.g. Which water source looks safest to you?');

  protected question = '';
  protected readonly tasks = signal<PlayerTaskView[]>([]);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly todays = computed(() =>
    this.tasks().filter((t) => t.taskType === 'role-briefing' && t.title === `Briefing: ${this.challengeTitle()}`),
  );
  protected readonly working = computed(() => this.todays().some((t) => t.status === 'pending' || t.status === 'assigned'));
  private readonly off: () => void;

  constructor() {
    this.off = this.sockets.on('task:update', (view) => {
      if (view.gameId !== this.gameId() || view.taskType !== 'role-briefing') return;
      this.tasks.update((list) => (list.some((t) => t.taskId === view.taskId) ? list.map((t) => (t.taskId === view.taskId ? view : t)) : [...list, view]));
    });
    effect(() => {
      const gameId = this.gameId();
      if (this.sockets.connected()) void this.load(gameId);
    });
  }

  ngOnDestroy(): void {
    this.off();
  }

  protected report(t: PlayerTaskView): FieldReport | null {
    return t.status === 'completed' && isFieldReport(t.result) ? t.result : null;
  }

  async ask(): Promise<void> {
    await this.run(async () => {
      const q = this.question.trim();
      const view = await this.api.post<PlayerTaskView>(`/api/games/${this.gameId()}/agent/briefing`, q ? { question: q } : {});
      this.tasks.update((list) => (list.some((t) => t.taskId === view.taskId) ? list : [...list, view]));
      this.question = '';
    });
  }

  async share(t: PlayerTaskView): Promise<void> {
    await this.run(() => this.api.post(`/api/games/${this.gameId()}/tasks/${t.taskId}/share`));
  }

  private async load(gameId: string): Promise<void> {
    try {
      this.tasks.set(await this.api.get<PlayerTaskView[]>(`/api/games/${gameId}/tasks/mine`));
    } catch {
      /* the expedition view reports load errors */
    }
  }

  private async run(fn: () => Promise<unknown>): Promise<void> {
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
