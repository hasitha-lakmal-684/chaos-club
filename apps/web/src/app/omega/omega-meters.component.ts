import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { OmegaDiscoveryView } from '@chaos-club/shared-contracts';

/** The only two numbers in OMEGA: the Protocol meter and the weaknesses found. */
@Component({
  selector: 'cc-omega-meters',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="meters">
      <div class="meter" data-testid="protocol" [attr.aria-label]="'Protocol ' + protocol() + ' of ' + max()">
        <div class="label">
          <span class="eyebrow danger">Protocol</span>
          <strong class="num">{{ protocol() }}<span class="muted">/{{ max() }}</span></strong>
        </div>
        <ol class="bar" aria-hidden="true" [class.danger]="protocol() > 0 && protocol() >= max() - 3">
          @for (s of segments(); track s.n) {
            <li [class.on]="s.on" [class.hot]="s.hot"></li>
          }
        </ol>
        <p class="hint muted">{{ protocolHint() }}</p>
      </div>
      <div class="meter" data-testid="weaknesses" [attr.aria-label]="found() + ' of ' + total() + ' weaknesses found'">
        <div class="label">
          <span class="eyebrow">Weaknesses found</span>
          <strong class="num">{{ found() }}<span class="muted">/{{ total() }}</span></strong>
        </div>
        <ol class="slots">
          @for (w of slots(); track $index) {
            <li [class.on]="!!w" [attr.title]="w?.name ?? null">{{ w ? w.name : '?' }}</li>
          }
        </ol>
      </div>
    </div>
  `,
  styles: `
    .meters {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 1.25rem;
    }
    @media (max-width: 640px) {
      .meters {
        grid-template-columns: 1fr;
      }
    }
    .label {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
    }
    .num {
      font-family: var(--mono);
      font-size: 1.8rem;
    }
    .num .muted {
      font-size: 1rem;
    }
    .danger {
      color: var(--omega);
    }
    .bar {
      list-style: none;
      padding: 0;
      margin: 0.35rem 0 0;
      display: grid;
      grid-template-columns: repeat(10, 1fr);
      gap: 4px;
    }
    .bar li {
      height: 14px;
      border-radius: 3px;
      background: rgba(255, 77, 109, 0.08);
      border: 1px solid rgba(255, 77, 109, 0.25);
      transition: background 0.4s ease;
    }
    .bar li.on {
      background: var(--accent-2);
      border-color: transparent;
    }
    .bar li.on.hot {
      background: var(--omega);
      box-shadow: 0 0 10px rgba(255, 77, 109, 0.6);
    }
    .bar li.on {
      animation: seg-on 0.5s cubic-bezier(0.2, 0.9, 0.3, 1.4) both;
    }
    .bar.danger li.on {
      animation: seg-on 0.5s cubic-bezier(0.2, 0.9, 0.3, 1.4) both, danger 1.2s ease-in-out 0.5s infinite;
    }
    @keyframes seg-on {
      from {
        transform: scaleY(0.2);
        filter: brightness(2.2);
      }
    }
    @keyframes danger {
      50% {
        filter: brightness(1.6);
        box-shadow: 0 0 14px rgba(255, 77, 109, 0.9);
      }
    }
    .hint {
      font-size: 0.8rem;
      margin: 0.35rem 0 0;
    }
    .slots {
      list-style: none;
      padding: 0;
      margin: 0.35rem 0 0;
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 6px;
    }
    .slots li {
      font-size: 0.8rem;
      text-align: center;
      padding: 0.2rem 0.3rem;
      border-radius: 6px;
      border: 1px dashed var(--border);
      color: var(--muted);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .slots li.on {
      border-style: solid;
      border-color: rgba(124, 245, 196, 0.5);
      color: var(--accent);
      background: rgba(124, 245, 196, 0.08);
      animation: unlock 0.9s ease-out both;
    }
    @keyframes unlock {
      0% {
        transform: scale(0.85);
        box-shadow: 0 0 0 0 rgba(124, 245, 196, 0.8);
        background: rgba(124, 245, 196, 0.45);
      }
      60% {
        transform: scale(1.06);
      }
      100% {
        box-shadow: 0 0 0 12px rgba(124, 245, 196, 0);
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .bar li,
      .slots li {
        animation: none !important;
      }
    }
  `,
})
export class OmegaMetersComponent {
  readonly protocol = input.required<number>();
  readonly max = input.required<number>();
  readonly found = input.required<number>();
  readonly total = input.required<number>();
  readonly discoveries = input<OmegaDiscoveryView[]>([]);

  protected readonly segments = computed(() =>
    Array.from({ length: this.max() }, (_, i) => ({ n: i + 1, on: i < this.protocol(), hot: i >= 6 })),
  );
  protected readonly slots = computed(() => Array.from({ length: this.total() }, (_, i) => this.discoveries()[i] ?? null));
  protected readonly protocolHint = computed(() => {
    const left = this.max() - this.protocol();
    if (left <= 0) return 'OMEGA has executed its protocol.';
    if (left <= 3) return `Danger: OMEGA wins in ${left} more ${left === 1 ? 'step' : 'steps'}.`;
    return `OMEGA wins at ${this.max()}.`;
  });
}
