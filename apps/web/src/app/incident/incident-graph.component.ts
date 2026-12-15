import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { INCIDENT_RULES, usersAffected } from '@chaos-club/shared-contracts';

const W = 600;
const H = 200;
const PAD = { left: 8, right: 8, top: 14, bottom: 22 };
const SAMPLES = 80;

/**
 * Tonight's users affected as a monitoring graph: the curve so far, the dashed curve of what
 * happens if nobody fixes it, the CTO's line at ten minutes and what is left of the week's SLA.
 * Purely visual; the numbers are the same formula the counter uses.
 */
@Component({
  selector: 'cc-incident-graph',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg [attr.viewBox]="'0 0 ' + w + ' ' + h" role="img" [attr.aria-label]="label()" data-testid="incident-graph">
      <defs>
        <linearGradient id="incident-fill" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stop-color="#ff6b7a" stop-opacity="0.45" />
          <stop offset="1" stop-color="#ff6b7a" stop-opacity="0.02" />
        </linearGradient>
      </defs>
      @for (g of grid; track g) {
        <line [attr.x1]="x(g)" [attr.x2]="x(g)" [attr.y1]="pad.top" [attr.y2]="h - pad.bottom" class="grid" />
      }
      <line [attr.x1]="pad.left" [attr.x2]="w - pad.right" [attr.y1]="h - pad.bottom" [attr.y2]="h - pad.bottom" class="axis" />

      <!-- the SLA left this week -->
      @if (budgetY(); as by) {
        <line [attr.x1]="pad.left" [attr.x2]="w - pad.right" [attr.y1]="by" [attr.y2]="by" class="sla" />
        <text [attr.x]="pad.left + 4" [attr.y]="by - 5" class="tag sla-tag">SLA left this week: {{ budgetLeft().toLocaleString('en-GB') }}</text>
      }

      <!-- the CTO at ten minutes -->
      <line [attr.x1]="x(1)" [attr.x2]="x(1)" [attr.y1]="pad.top" [attr.y2]="h - pad.bottom" class="cto" />
      <text [attr.x]="x(1) - 4" [attr.y]="pad.top + 10" text-anchor="end" class="tag cto-tag">the CTO</text>

      <path [attr.d]="ghost()" class="ghost" />
      <path [attr.d]="area()" fill="url(#incident-fill)" />
      <path [attr.d]="line()" class="live" />
      @if (head(); as p) {
        <circle [attr.cx]="p.x" [attr.cy]="p.y" r="9" class="pulse" />
        <circle [attr.cx]="p.x" [attr.cy]="p.y" r="4" class="dot" />
      }

      <text [attr.x]="x(0)" [attr.y]="h - 6" class="tick">03:00</text>
      <text [attr.x]="x(0.5)" [attr.y]="h - 6" text-anchor="middle" class="tick">+5 min</text>
      <text [attr.x]="x(1)" [attr.y]="h - 6" text-anchor="end" class="tick">+10 min</text>
    </svg>
  `,
  styles: `
    :host {
      display: block;
    }
    svg {
      width: 100%;
      height: auto;
      display: block;
      background: linear-gradient(180deg, #0a1020, #060a14);
      border: 1px solid rgba(124, 184, 255, 0.18);
      border-radius: 10px;
    }
    .grid {
      stroke: rgba(124, 184, 255, 0.08);
    }
    .axis {
      stroke: rgba(124, 184, 255, 0.3);
    }
    .ghost {
      fill: none;
      stroke: rgba(255, 107, 122, 0.35);
      stroke-width: 2;
      stroke-dasharray: 4 5;
    }
    .live {
      fill: none;
      stroke: #ff6b7a;
      stroke-width: 3;
      stroke-linejoin: round;
      filter: drop-shadow(0 0 4px rgba(255, 107, 122, 0.7));
    }
    .dot {
      fill: #fff;
    }
    .pulse {
      fill: rgba(255, 107, 122, 0.4);
      transform-box: fill-box;
      transform-origin: center;
      animation: pulse 1.2s ease-out infinite;
    }
    .sla {
      stroke: #ffb454;
      stroke-dasharray: 8 5;
      stroke-width: 1.5;
    }
    .cto {
      stroke: rgba(255, 255, 255, 0.35);
      stroke-dasharray: 2 4;
    }
    .tag,
    .tick {
      font: 600 11px ui-monospace, 'Cascadia Code', Consolas, monospace;
    }
    .tick {
      fill: #8d9ac0;
    }
    .sla-tag {
      fill: #ffb454;
    }
    .cto-tag {
      fill: rgba(255, 255, 255, 0.6);
    }
    @keyframes pulse {
      from {
        transform: scale(0.6);
        opacity: 1;
      }
      to {
        transform: scale(2);
        opacity: 0;
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .pulse {
        animation: none;
      }
    }
  `,
})
export class IncidentGraphComponent {
  /** Milliseconds since the counter started. */
  readonly elapsed = input.required<number>();
  /** Users added by wrong fixes. */
  readonly penalty = input(0);
  /** What the week's SLA still allows tonight. */
  readonly budgetLeft = input(0);

  protected readonly w = W;
  protected readonly h = H;
  protected readonly pad = PAD;
  protected readonly grid = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9];

  private readonly top = computed(() => Math.max(usersAffected(INCIDENT_RULES.nightMs) + this.penalty(), this.budgetLeft()) * 1.08);
  /** Fraction of the night so far (0–1). */
  private readonly f = computed(() => Math.min(1, Math.max(0, this.elapsed() / INCIDENT_RULES.nightMs)));

  protected x(f: number): number {
    return PAD.left + f * (W - PAD.left - PAD.right);
  }

  private y(users: number): number {
    const span = H - PAD.top - PAD.bottom;
    return H - PAD.bottom - Math.min(1, users / this.top()) * span;
  }

  private path(from: number, to: number): string {
    const pts: string[] = [];
    for (let i = 0; i <= SAMPLES; i++) {
      const f = from + ((to - from) * i) / SAMPLES;
      pts.push(`${this.x(f).toFixed(1)},${this.y(usersAffected(f * INCIDENT_RULES.nightMs) + this.penalty()).toFixed(1)}`);
    }
    return `M${pts.join(' L')}`;
  }

  protected readonly line = computed(() => this.path(0, this.f()));
  protected readonly ghost = computed(() => this.path(this.f(), 1));
  protected readonly area = computed(() => `${this.line()} L${this.x(this.f()).toFixed(1)},${H - PAD.bottom} L${PAD.left},${H - PAD.bottom} Z`);
  protected readonly head = computed(() => {
    const f = this.f();
    return { x: this.x(f), y: this.y(usersAffected(f * INCIDENT_RULES.nightMs) + this.penalty()) };
  });
  protected readonly budgetY = computed(() => (this.budgetLeft() > 0 ? this.y(this.budgetLeft()) : null));
  protected readonly label = computed(() => {
    const now = usersAffected(this.f() * INCIDENT_RULES.nightMs) + this.penalty();
    return `Users affected tonight: ${now.toLocaleString('en-GB')}. The SLA allows ${this.budgetLeft().toLocaleString('en-GB')} more this week.`;
  });
}
