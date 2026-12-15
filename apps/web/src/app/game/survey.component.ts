import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, type OnDestroy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { isFieldReport, type FieldReport, type PlayerTaskView, type SharedFinding, type SiteSurveyResult } from '@chaos-club/shared-contracts';
import { ApiService } from '../core/api.service';
import { SocketService } from '../core/socket.service';

const STATUS_TEXT: Record<PlayerTaskView['status'], string> = {
  pending: 'Waiting for your agent',
  assigned: 'Your agent is scanning…',
  completed: 'Scan complete',
  failed: 'Scan failed',
  timed_out: 'Scanner went quiet',
  cancelled: 'Cancelled',
};

/**
 * Phase 2 demo: "Scan the crash site". Each survivor's own agent surveys a different spot.
 * Results are private until their owner shares them with the crew.
 */
@Component({
  selector: 'cc-survey',
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="panel">
      <div class="head">
        <div>
          <p class="eyebrow">Field scanners · agents</p>
          <h2>Scan the crash site</h2>
        </div>
        @if (isHost()) {
          <button class="primary" (click)="dispatch()" [disabled]="busy() || surveyRunning()">
            {{ surveyRunning() ? 'Scanners out…' : 'Send scanners out' }}
          </button>
        }
      </div>
      @if (error()) {
        <p class="error" role="alert">{{ error() }}</p>
      }

      @if (tasks().length === 0) {
        <p class="muted">
          {{ isHost() ? 'Send everyone\\'s scanners out. Each survivor surveys a different spot, and only they see what comes back.' : 'Waiting for the host to send the scanners out.' }}
        </p>
      }

      @for (t of tasks(); track t.taskId) {
        <article class="task" [attr.data-status]="t.status" data-testid="my-task">
          <header>
            <h3>{{ t.title }}</h3>
            <span class="chip" [class.ok]="t.status === 'completed'" [class.warn]="t.status === 'assigned' || t.status === 'pending'" [class.bad]="t.status === 'failed' || t.status === 'timed_out'">
              {{ statusText(t.status) }}
            </span>
          </header>
          @if (report(t); as r) {
            <p class="summary">{{ r.summary }}</p>
            <ul>
              @for (f of r.findings; track $index) {
                <li>{{ f }}</li>
              }
            </ul>
            <p class="muted small">
              Confidence: {{ r.confidence }} · {{ t.source === 'manual' ? 'reported by you' : 'reported by your agent' }}
            </p>
            @if (t.sharedAt) {
              <span class="chip ok">Shared with the crew</span>
            } @else {
              <button (click)="share(t)" [disabled]="busy()">Share with the crew</button>
              <span class="muted small private">Only you can see this until you share it.</span>
            }
          } @else {
            @if (t.error) {
              <p class="error">{{ t.error }}</p>
            }
            @if (t.status !== 'cancelled') {
              @if (manualFor() === t.taskId) {
                <form class="manual" (ngSubmit)="submitManual(t)">
                  <label [for]="'sum-' + t.taskId">What do you see?</label>
                  <textarea [id]="'sum-' + t.taskId" name="summary" rows="2" maxlength="600" [(ngModel)]="manual.summary" required></textarea>
                  <label [for]="'find-' + t.taskId">Findings (one per line, up to 5)</label>
                  <textarea [id]="'find-' + t.taskId" name="findings" rows="3" [(ngModel)]="manual.findings" required></textarea>
                  <label [for]="'conf-' + t.taskId">Confidence</label>
                  <select [id]="'conf-' + t.taskId" name="confidence" [(ngModel)]="manual.confidence">
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                  </select>
                  <div class="row">
                    <button class="primary" type="submit" [disabled]="busy()">Report</button>
                    <button type="button" class="ghost" (click)="manualFor.set(null)">Cancel</button>
                  </div>
                </form>
              } @else {
                <button class="ghost small" (click)="startManual(t)">Report it yourself instead</button>
              }
            }
          }
        </article>
      }
    </section>

    <section class="panel findings">
      <p class="eyebrow">Crew findings</p>
      @if (findings().length === 0) {
        <p class="muted">Nothing shared yet. Findings appear here when survivors share them.</p>
      }
      @for (f of findings(); track f.taskId) {
        <article class="finding" data-testid="finding">
          <h4>{{ f.displayName }} · {{ f.title }}</h4>
          <p>{{ f.result.summary }}</p>
          <ul>
            @for (x of f.result.findings; track $index) {
              <li>{{ x }}</li>
            }
          </ul>
        </article>
      }
    </section>
  `,
  styles: `
    :host {
      display: grid;
      gap: 1rem;
    }
    .head {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 1rem;
      flex-wrap: wrap;
    }
    .task {
      border-top: 1px solid var(--border);
      padding-top: 1rem;
      margin-top: 1rem;
    }
    .task header {
      display: flex;
      justify-content: space-between;
      gap: 0.75rem;
      align-items: center;
      flex-wrap: wrap;
    }
    .task h3 {
      margin: 0;
    }
    .task[data-status='assigned'] .chip {
      animation: pulse 1.4s ease-in-out infinite;
    }
    @keyframes pulse {
      50% {
        opacity: 0.5;
      }
    }
    .summary {
      font-size: 1.05rem;
    }
    .small {
      font-size: 0.85rem;
    }
    .private {
      margin-left: 0.6rem;
    }
    .manual {
      display: grid;
      gap: 0.5rem;
      margin-top: 0.75rem;
    }
    .row {
      display: flex;
      gap: 0.5rem;
    }
    .finding {
      border-left: 3px solid var(--accent);
      padding-left: 0.8rem;
      margin-top: 0.9rem;
    }
    .finding h4 {
      margin: 0;
      color: var(--accent);
    }
    .finding p {
      margin: 0.3rem 0;
    }
  `,
})
export class SurveyComponent implements OnDestroy {
  private readonly api = inject(ApiService);
  private readonly sockets = inject(SocketService);
  readonly gameId = input.required<string>();
  readonly isHost = input(false);

  protected readonly tasks = signal<PlayerTaskView[]>([]);
  protected readonly findings = signal<SharedFinding[]>([]);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly manualFor = signal<string | null>(null);
  protected manual = { summary: '', findings: '', confidence: 'medium' as SiteSurveyResult['confidence'] };
  protected readonly surveyRunning = computed(() => this.tasks().some((t) => t.status === 'pending' || t.status === 'assigned'));
  private readonly offs: (() => void)[] = [];

  constructor() {
    this.offs.push(
      this.sockets.on('task:update', (view) => {
        if (view.gameId !== this.gameId() || view.taskType !== 'site-survey') return;
        this.tasks.update((list) => {
          const i = list.findIndex((t) => t.taskId === view.taskId);
          return i === -1 ? [...list, view] : list.map((t) => (t.taskId === view.taskId ? view : t));
        });
      }),
      this.sockets.on('finding:shared', (f) => {
        if (f.gameId !== this.gameId()) return;
        this.findings.update((list) => (list.some((x) => x.taskId === f.taskId) ? list : [...list, f]));
      }),
    );
    // Load on open and again after every reconnect, in case updates were missed while offline.
    effect(() => {
      const gameId = this.gameId();
      if (this.sockets.connected()) void this.load(gameId);
    });
  }

  ngOnDestroy(): void {
    for (const off of this.offs) off();
  }

  protected report(t: PlayerTaskView): FieldReport | null {
    return isFieldReport(t.result) ? t.result : null;
  }

  protected statusText(s: PlayerTaskView['status']): string {
    return STATUS_TEXT[s];
  }

  async dispatch(): Promise<void> {
    await this.act(() => this.api.post(`/api/games/${this.gameId()}/survey`));
  }

  async share(t: PlayerTaskView): Promise<void> {
    await this.act(() => this.api.post(`/api/games/${this.gameId()}/tasks/${t.taskId}/share`));
  }

  startManual(t: PlayerTaskView): void {
    this.manual = { summary: '', findings: '', confidence: 'medium' };
    this.manualFor.set(t.taskId);
  }

  async submitManual(t: PlayerTaskView): Promise<void> {
    const body: SiteSurveyResult = {
      summary: this.manual.summary.trim(),
      findings: this.manual.findings
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
        .slice(0, 5),
      confidence: this.manual.confidence,
    };
    await this.act(async () => {
      const view = await this.api.post<PlayerTaskView>(`/api/games/${this.gameId()}/tasks/${t.taskId}/manual`, body);
      this.tasks.update((list) => list.map((x) => (x.taskId === view.taskId ? view : x)));
      this.manualFor.set(null);
    });
  }

  private async load(gameId: string): Promise<void> {
    try {
      const [tasks, findings] = await Promise.all([
        this.api.get<PlayerTaskView[]>(`/api/games/${gameId}/tasks/mine`),
        this.api.get<SharedFinding[]>(`/api/games/${gameId}/findings`),
      ]);
      // Merge rather than replace: a load that started before the scanners went out can land after
      // the pushed tasks and would otherwise wipe them. Per task, the newer copy wins.
      this.tasks.update((current) => mergeTasks(current, tasks.filter((t) => t.taskType === 'site-survey')));
      this.findings.update((current) => [...findings, ...current.filter((f) => !findings.some((x) => x.taskId === f.taskId))]);
    } catch (err) {
      this.error.set((err as Error).message);
    }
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

/** Tasks never disappear, so the union is safe; for the same task the later `updatedAt` wins. */
function mergeTasks(current: PlayerTaskView[], loaded: PlayerTaskView[]): PlayerTaskView[] {
  const byId = new Map(current.map((t) => [t.taskId, t]));
  for (const t of loaded) {
    const mine = byId.get(t.taskId);
    if (!mine || Date.parse(t.updatedAt) >= Date.parse(mine.updatedAt)) byId.set(t.taskId, t);
  }
  return [...byId.values()];
}
