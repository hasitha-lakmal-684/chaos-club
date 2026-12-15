import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, type OnDestroy } from '@angular/core';
import type { AgentStatusSummary, BridgeInfo, PairingCodeResponse } from '@chaos-club/shared-contracts';
import { ApiService } from '../core/api.service';

/**
 * Lets the player pair their local agent bridge and manage paired bridges. In "host" mode (the
 * admin's home page) it explains that this agent writes the AI games, and that it must run on the
 * host computer to do so.
 */
@Component({
  selector: 'cc-agent-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="panel" [class.host]="role() === 'host'" data-testid="agent-panel">
      @if (role() === 'host') {
        <p class="eyebrow">Your AI · writes the games</p>
        @if (agent().available && onServerMachine()) {
          <h3>AI ready <span class="dot on"></span></h3>
          <p class="muted">
            Games and events you create get AI-written content: a fresh case, week, startup, client or villain every time
            ({{ agent().providerId }}).
          </p>
        } @else if (agent().bridgeConnected && !onServerMachine()) {
          <h3>Connected from another computer</h3>
          <p class="warn-text" data-testid="agent-not-host">
            The AI-written games only use an agent running on the host computer (the one running Chaos Club). Connect it there; until
            then, games use their built-in content.
          </p>
        } @else if (agent().bridgeConnected) {
          <h3>Agent connected, not ready</h3>
          <p class="muted">{{ agent().detail ?? 'The bridge reports its AI runtime is unavailable.' }}</p>
        } @else {
          <h3>AI not connected <span class="muted small">(recommended)</span></h3>
          <p class="muted">
            Connect your agent <strong>on this host computer</strong> so the games you create get fresh, AI-written content every time. Without
            it they use their built-in content. It uses your own Claude Code and its sign-in.
          </p>
        }
      } @else {
        <p class="eyebrow">Your field agent</p>
        @if (agent().available) {
          <h3>Agent online <span class="dot on"></span></h3>
          <p class="muted">Your bridge is connected ({{ agent().providerId }}). Tasks for you will run on your own laptop.</p>
        } @else if (agent().bridgeConnected) {
          <h3>Agent connected, not ready</h3>
          <p class="muted">{{ agent().detail ?? 'The bridge reports its AI runtime is unavailable.' }}</p>
        } @else {
          <h3>No agent connected <span class="muted small">(optional)</span></h3>
          <p class="muted">
            You don't need one to play. Only OMEGA and Alien Survival use your own agent, for "Ask my agent" on your private clues; the other
            games' AI runs on the host. If you have Claude Code (signed in) and Node.js 20 or newer, you can connect
            it here.
          </p>
        }
      }

      @if (code(); as c) {
        <div class="code" data-testid="pairing-code">
          <span class="mono big">{{ c.code }}</span>
          <span class="muted">expires in {{ secondsLeft() }}s</span>
        </div>
        <p class="muted small">
          In a terminal on your laptop (Command Prompt or PowerShell, any folder): paste both lines. The first downloads the bridge from this
          game, the second connects it.
        </p>
        <pre class="mono cmd" data-testid="bridge-command">{{ command(c.code) }}</pre>
        <button class="small" (click)="copy(c.code)">{{ copied() ? 'Copied' : 'Copy command' }}</button>
        <p class="muted small">
          On a Mac or Linux, use <span class="mono">curl</span> instead of <span class="mono">curl.exe</span>. Leave the window open while
          you play. It uses your own Claude Code, never anyone else's. Next time, in the same folder:
          <span class="mono">node chaos-bridge.mjs connect</span>.
        </p>
      } @else {
        <button (click)="newCode()" [disabled]="busy()">{{ agent().bridgeConnected ? 'Pair another laptop' : 'Connect your agent' }}</button>
      }
      @if (error()) {
        <p class="error" role="alert">{{ error() }}</p>
      }

      @if (bridges().length > 0) {
        <details>
          <summary class="muted">Paired laptops ({{ bridges().length }})</summary>
          <ul class="bridges">
            @for (b of bridges(); track b.id) {
              <li>
                <span class="dot" [class.on]="b.online"></span>
                <span>{{ b.name }}</span>
                <button class="ghost small warn" (click)="revoke(b)">Revoke</button>
              </li>
            }
          </ul>
        </details>
      }
    </section>
  `,
  styles: `
    .host {
      border-color: rgba(255, 180, 84, 0.45);
    }
    .warn-text {
      color: var(--accent-2);
      font-size: 0.9rem;
    }
    h3 {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      margin-top: 0.3rem;
    }
    .code {
      display: flex;
      align-items: baseline;
      gap: 0.8rem;
      margin: 0.75rem 0 0.25rem;
    }
    .big {
      font-size: 1.6rem;
      letter-spacing: 0.15em;
      color: var(--accent);
    }
    .cmd {
      white-space: pre-wrap;
      overflow-wrap: anywhere;
      background: rgba(0, 0, 0, 0.35);
      padding: 0.6rem 0.75rem;
      border-radius: 8px;
      font-size: 0.8rem;
      margin: 0.25rem 0 0.5rem;
    }
    .small {
      font-size: 0.82rem;
    }
    details {
      margin-top: 1rem;
    }
    .bridges {
      list-style: none;
      padding: 0;
      display: grid;
      gap: 0.4rem;
    }
    .bridges li {
      display: flex;
      align-items: center;
      gap: 0.5rem;
    }
    .bridges button {
      margin-left: auto;
    }
  `,
})
export class AgentPanelComponent implements OnDestroy {
  private readonly api = inject(ApiService);
  readonly agent = input.required<AgentStatusSummary>();
  /** "host": the admin, whose agent (on the host computer) writes the AI games. */
  readonly role = input<'player' | 'host'>('player');
  /** Whether the connected bridge runs on the host computer (host mode). */
  readonly onServerMachine = input(false);
  protected readonly code = signal<PairingCodeResponse | null>(null);
  protected readonly bridges = signal<BridgeInfo[]>([]);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly copied = signal(false);
  private readonly tick = signal(Date.now());
  private timer: ReturnType<typeof setInterval> | null = null;

  protected readonly secondsLeft = computed(() => {
    const c = this.code();
    return c ? Math.max(0, Math.round((Date.parse(c.expiresAt) - this.tick()) / 1000)) : 0;
  });

  constructor() {
    // Refresh the paired-laptop list whenever this player's agent status changes;
    // a newly connected bridge also means the pairing code was used.
    effect(() => {
      const a = this.agent();
      if (a.bridgeConnected) this.code.set(null);
      void this.loadBridges();
    });
  }

  ngOnDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** Downloads the one-file bridge from this host, pairs it with the code and starts it. */
  protected command(code: string): string {
    const host = location.origin;
    // Two lines, not one joined with ";" or "&&": Command Prompt treats ";" as part of curl's
    // arguments, and Windows PowerShell 5 has no "&&". Pasted together, each line runs in turn.
    return `curl.exe -fsSLo chaos-bridge.mjs ${host}/bridge/chaos-bridge.mjs\nnode chaos-bridge.mjs connect --host ${host} --code ${code}`;
  }

  async newCode(): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      this.code.set(await this.api.post<PairingCodeResponse>('/api/bridges/pairing-codes'));
      this.copied.set(false);
      if (this.timer) clearInterval(this.timer);
      this.timer = setInterval(() => {
        this.tick.set(Date.now());
        if (this.secondsLeft() === 0) {
          this.code.set(null);
          if (this.timer) clearInterval(this.timer);
        }
      }, 1000);
    } catch (err) {
      this.error.set((err as Error).message);
    } finally {
      this.busy.set(false);
    }
  }

  async copy(code: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.command(code));
      this.copied.set(true);
    } catch {
      this.error.set('Copy failed; select the command and copy it manually.');
    }
  }

  async revoke(b: BridgeInfo): Promise<void> {
    try {
      await this.api.delete(`/api/bridges/${b.id}`);
      await this.loadBridges();
    } catch (err) {
      this.error.set((err as Error).message);
    }
  }

  private async loadBridges(): Promise<void> {
    try {
      this.bridges.set(await this.api.get<BridgeInfo[]>('/api/bridges'));
    } catch {
      /* non-critical */
    }
  }
}
