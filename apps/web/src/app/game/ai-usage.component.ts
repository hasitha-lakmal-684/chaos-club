import { ChangeDetectionStrategy, Component, effect, inject, input, signal, type OnDestroy } from '@angular/core';
import type { AiUsageTotals, GameAiUsage } from '@chaos-club/shared-contracts';
import { ApiService } from '../core/api.service';
import { SocketService } from '../core/socket.service';

/** 48213 → "48.2k", 1250000 → "1.25M". */
export function formatTokens(n: number): string {
  if (n < 1000) return String(n);
  if (n < 1_000_000) return `${(n / 1000).toFixed(n < 100_000 ? 1 : 0)}k`;
  return `${(n / 1_000_000).toFixed(2)}M`;
}

export function formatCost(usd: number): string {
  if (usd === 0) return '$0';
  if (usd < 0.01) return '<$0.01';
  return `$${usd.toFixed(2)}`;
}

/**
 * The game's AI usage, the same for everyone: OMEGA's (the host's seat), each player's own agent,
 * and the total. Figures come from each player's Claude Code; costs are its estimates.
 */
@Component({
  selector: 'cc-ai-usage',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (usage(); as u) {
      @if (compact()) {
        <p class="line" data-testid="ai-usage-line">
          <span class="eyebrow">AI usage</span>
          @if (u.total.tasks === 0) {
            This game used no live AI.
          } @else {
            This game used <strong>{{ tokens(u.total.totalTokens) }} tokens</strong>, about
            <strong>{{ cost(u.total.costUsd) }}</strong> at Claude's list prices.
          }
        </p>
      } @else {
        <section class="panel usage" data-testid="ai-usage">
          <p class="eyebrow">AI usage · this game</p>
          @if (u.total.tasks === 0) {
            <p class="muted small">No live AI used yet. Simulated agents and built-in scenarios cost nothing.</p>
          } @else {
            <div class="total">
              <span class="big">{{ tokens(u.total.totalTokens) }}</span>
              <span class="muted">tokens</span>
              <span class="cost" [class.high]="u.total.costUsd >= 2">≈ {{ cost(u.total.costUsd) }}</span>
            </div>
            <ul>
              @for (s of u.omega; track s.userId) {
                <li data-testid="ai-usage-omega">
                  <span><span class="tag omega">{{ hostLabel() }}</span> on {{ s.displayName }}'s seat</span>
                  <span class="num">{{ tokens(s.totalTokens) }} · {{ cost(s.costUsd) }}</span>
                </li>
              }
              @for (s of u.players; track s.userId) {
                <li data-testid="ai-usage-player">
                  <span>{{ s.displayName }}'s agent <span class="muted">({{ s.tasks }} {{ s.tasks === 1 ? 'task' : 'tasks' }})</span></span>
                  <span class="num">{{ tokens(s.totalTokens) }} · {{ cost(s.costUsd) }}</span>
                </li>
              }
            </ul>
            <details>
              <summary class="muted small">What do these numbers mean?</summary>
              <p class="muted small">
                Each player's Claude Code reports the tokens it used: {{ tokens(u.total.inputTokens) }} in,
                {{ tokens(u.total.outputTokens) }} out, {{ tokens(u.total.cacheReadTokens) }} cache reads and
                {{ tokens(u.total.cacheWriteTokens) }} cache writes. The cost is Claude Code's estimate at Claude's API list
                prices (or your organization's own rates, if set). On a Claude plan or seat it shows how much of it a game uses, not a bill.
                @if (anyUncertain(u)) {
                  Some prices were unknown, so the cost is a rough guess.
                }
                @if (u.models.length > 0) {
                  Models: {{ u.models.join(', ') }}.
                }
              </p>
            </details>
          }
        </section>
      }
    }
  `,
  styles: `
    .usage .total {
      display: flex;
      align-items: baseline;
      gap: 0.4rem;
      margin: 0.2rem 0 0.6rem;
    }
    .usage .big {
      font-size: 1.6rem;
      font-weight: 700;
      font-variant-numeric: tabular-nums;
    }
    .usage .cost {
      margin-left: auto;
      font-weight: 600;
      font-variant-numeric: tabular-nums;
    }
    .usage .cost.high {
      color: var(--accent-2);
    }
    ul {
      list-style: none;
      margin: 0 0 0.5rem;
      padding: 0;
      display: grid;
      gap: 0.35rem;
      font-size: 0.9rem;
    }
    li {
      display: flex;
      justify-content: space-between;
      gap: 0.5rem;
    }
    .num {
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .tag.omega {
      color: var(--omega, #ff4d6d);
      font-weight: 700;
      font-size: 0.75rem;
      letter-spacing: 0.08em;
    }
    summary {
      cursor: pointer;
    }
    .line {
      margin: 0.75rem 0 0;
    }
    .line .eyebrow {
      margin-right: 0.5rem;
    }
  `,
})
export class AiUsageComponent implements OnDestroy {
  private readonly api = inject(ApiService);
  private readonly sockets = inject(SocketService);
  readonly gameId = input.required<string>();
  /** One sentence instead of the panel (for the end-of-game file). */
  readonly compact = input(false);
  /** What the host's AI is called in this game (OMEGA, or the Engine Room's voyage design). */
  readonly hostLabel = input('OMEGA');

  protected readonly usage = signal<GameAiUsage | null>(null);
  protected readonly tokens = formatTokens;
  protected readonly cost = formatCost;
  private readonly off: () => void;

  constructor() {
    this.off = this.sockets.on('ai:usage', (u) => {
      if (u.gameId === this.gameId()) this.usage.set(u);
    });
    effect(() => {
      const gameId = this.gameId();
      if (this.sockets.connected()) void this.load(gameId);
    });
  }

  ngOnDestroy(): void {
    this.off();
  }

  protected anyUncertain(u: GameAiUsage): boolean {
    const all: AiUsageTotals[] = [u.total, ...u.omega, ...u.players];
    return all.some((t) => t.costUncertain);
  }

  private async load(gameId: string): Promise<void> {
    try {
      this.usage.set(await this.api.get<GameAiUsage>(`/api/games/${gameId}/ai-usage`));
    } catch {
      // Not a member (yet) or offline: show nothing; a push or reconnect refreshes it.
    }
  }
}
