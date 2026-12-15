import { ChangeDetectionStrategy, Component, effect, inject, input, signal } from '@angular/core';
import type { GameSummaryView } from '@chaos-club/shared-contracts';
import { ApiService } from '../core/api.service';
import { FeedbackComponent } from './feedback.component';

/** End-of-expedition screen: result, decisions, events, contributions, and pilot feedback. */
@Component({
  selector: 'cc-game-summary',
  imports: [FeedbackComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (summary(); as s) {
      <section class="panel end" [attr.data-result]="s.result" data-testid="game-summary">
        <p class="eyebrow">{{ s.result === 'victory' ? 'Rescued' : 'Lost' }} · Day {{ s.daysSurvived }} of {{ s.totalDays }}</p>
        <h2>{{ s.result === 'victory' ? 'The crew made it home' : 'The expedition is over' }}</h2>
        <p class="reason">{{ s.endReason }}</p>
        @if (s.durationMinutes !== null) {
          <p class="muted">Played in {{ s.durationMinutes }} minutes.</p>
        }

        <h3>The crew</h3>
        <table>
          <thead>
            <tr><th>Survivor</th><th>Role</th><th>Clues shared</th><th>Plans proposed</th><th>Plans adopted</th><th>Votes</th><th>Agent reports</th></tr>
          </thead>
          <tbody>
            @for (p of s.players; track p.userId) {
              <tr>
                <td>{{ p.displayName }}</td>
                <td>{{ p.role.name }}</td>
                <td>{{ p.cluesShared }}</td>
                <td>{{ p.proposals }}</td>
                <td>{{ p.adopted }}</td>
                <td>{{ p.votes }}</td>
                <td>{{ p.agentReports }} ({{ p.agentReportsShared }} shared)</td>
              </tr>
            }
          </tbody>
        </table>

        <h3>Key decisions</h3>
        <ol class="days">
          @for (d of s.history; track d.day) {
            <li>
              <strong>Day {{ d.day }}: {{ d.challengeTitle }}</strong>
              <span class="chip" [class.ok]="d.tier === 'success'" [class.warn]="d.tier === 'partial'" [class.bad]="d.tier === 'failure'">{{ d.tier }}</span>
              <div class="muted">{{ d.plan }} · proposed by {{ d.proposedByName }}</div>
            </li>
          }
        </ol>

        <cc-feedback [gameId]="gameId()" />
      </section>
    } @else if (error()) {
      <p class="error" role="alert">{{ error() }}</p>
    }
  `,
  styles: `
    .end[data-result='victory'] {
      border-color: rgba(124, 245, 196, 0.6);
    }
    .end[data-result='defeat'] {
      border-color: rgba(255, 107, 122, 0.6);
    }
    .reason {
      font-size: 1.1rem;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 0.88rem;
    }
    th,
    td {
      text-align: left;
      padding: 0.35rem 0.5rem;
      border-bottom: 1px solid var(--border);
    }
    th {
      color: var(--muted);
      font-weight: 500;
    }
    .days li {
      margin-bottom: 0.5rem;
    }
    .days .chip {
      margin-left: 0.5rem;
    }
    @media (max-width: 700px) {
      table {
        display: block;
        overflow-x: auto;
      }
    }
  `,
})
export class GameSummaryComponent {
  private readonly api = inject(ApiService);
  readonly gameId = input.required<string>();
  /** Re-fetch when the game version changes. */
  readonly version = input(0);

  protected readonly summary = signal<GameSummaryView | null>(null);
  protected readonly error = signal<string | null>(null);

  constructor() {
    effect(() => {
      this.version();
      void this.load(this.gameId());
    });
  }

  private async load(gameId: string): Promise<void> {
    try {
      this.summary.set(await this.api.get<GameSummaryView>(`/api/games/${gameId}/summary`));
    } catch (err) {
      this.error.set((err as Error).message);
    }
  }
}
