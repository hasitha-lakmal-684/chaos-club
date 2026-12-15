import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RESOURCE_KEYS, type ResourceKey, type Resources } from '@chaos-club/shared-contracts';

/** Simple line icons (24x24 paths). */
const ICONS: Record<ResourceKey, string> = {
  health: 'M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z',
  oxygen: 'M6 15a3 3 0 1 0 6 0a3 3 0 1 0 -6 0M12 8a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0 -7 0M15 17a2 2 0 1 0 4 0a2 2 0 1 0 -4 0',
  food: 'M7 3v8M5 3v5a2 2 0 0 0 4 0V3M7 11v10M16 3c-2 0-3 3-3 6s1 3 3 3v9',
  water: 'M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z',
  energy: 'M13 2L5 14h6l-1 8 8-12h-6z',
  minerals: 'M6 9l6-6 6 6-6 12zM6 9h12M12 3v18',
  equipment: 'M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.5-.5-.5-2.5z',
};

const LABELS: Record<ResourceKey, string> = {
  health: 'Health',
  oxygen: 'Oxygen',
  food: 'Food',
  water: 'Water',
  energy: 'Energy',
  minerals: 'Minerals',
  equipment: 'Equipment',
};

/** The crew's shared resources. Optionally shows the change from the last outcome. */
@Component({
  selector: 'cc-resources-bar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ul class="res" aria-label="Shared resources">
      @for (k of keys; track k) {
        <li [class.low]="resources()[k] < 25" [attr.data-testid]="'res-' + k">
          <div class="top">
            <span class="name">
              <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path [attr.d]="icons[k]" /></svg>
              {{ labels[k] }}
            </span>
            <span class="val mono">
              @for (v of [resources()[k]]; track v) {
                <span class="num">{{ v }}</span>
              }
              @if (delta()?.[k]; as d) {
                <span class="delta" [class.up]="d > 0">{{ d > 0 ? '+' : '' }}{{ d }}</span>
              }
            </span>
          </div>
          <div class="track"><div class="fill" [style.width.%]="resources()[k]"></div></div>
        </li>
      }
    </ul>
  `,
  styles: `
    .res {
      list-style: none;
      margin: 0;
      padding: 0;
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(138px, 1fr));
      gap: 0.6rem;
    }
    li {
      background: rgba(255, 255, 255, 0.03);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 0.5rem 0.65rem;
    }
    .top {
      display: flex;
      justify-content: space-between;
      gap: 0.4rem;
      font-size: 0.82rem;
    }
    .val {
      white-space: nowrap;
    }
    .name {
      color: var(--muted);
      display: inline-flex;
      align-items: center;
      gap: 0.3rem;
    }
    .icon {
      width: 14px;
      height: 14px;
      fill: none;
      stroke: currentColor;
      stroke-width: 2;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    .num {
      display: inline-block;
      animation: bump 0.6s ease-out;
    }
    .low .icon {
      color: var(--danger);
      animation: throb 1.4s ease-in-out infinite;
    }
    .track {
      height: 6px;
      border-radius: 3px;
      background: rgba(255, 255, 255, 0.08);
      margin-top: 0.35rem;
      overflow: hidden;
    }
    .fill {
      height: 100%;
      background: var(--accent);
      transition: width 0.6s ease;
    }
    .low .fill {
      background: var(--danger);
    }
    .low .val {
      color: var(--danger);
    }
    .delta {
      color: var(--danger);
      font-size: 0.75rem;
      margin-left: 0.2rem;
      display: inline-block;
      animation: float-in 0.9s ease-out;
    }
    .low {
      border-color: rgba(255, 107, 122, 0.35);
    }
    @keyframes bump {
      0% {
        transform: scale(1.5);
        color: var(--accent-2);
      }
    }
    @keyframes float-in {
      0% {
        opacity: 0;
        transform: translateY(8px);
      }
    }
    @keyframes throb {
      50% {
        transform: scale(1.25);
      }
    }
    @media (prefers-reduced-motion: reduce) {
      * {
        animation: none !important;
        transition: none !important;
      }
    }
    .delta.up {
      color: var(--accent);
    }
  `,
})
export class ResourcesBarComponent {
  readonly resources = input.required<Resources>();
  readonly delta = input<Partial<Resources> | null>(null);
  protected readonly keys = RESOURCE_KEYS;
  protected readonly labels = LABELS;
  protected readonly icons = ICONS;
}
