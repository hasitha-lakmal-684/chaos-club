import { afterNextRender, afterRenderEffect, ChangeDetectionStrategy, Component, computed, DestroyRef, inject, input, output, signal, viewChild, type ElementRef } from '@angular/core';
import type { IncidentView, SuspectLook } from '@chaos-club/shared-contracts';
import { SuspectFaceComponent } from '../interrogation/suspect-face.component';

const DAYS = ['Monday', 'Wednesday', 'Friday'];

type BoardItem = IncidentView['weekBoard'][number];

/**
 * The post-mortem's week board: every night's shared clues on index cards, the odd details on
 * sticky notes, and the suspect's photo. Ticking a card runs red string from it to the photo.
 * The checkboxes are the real inputs; the string is drawn from their measured positions.
 */
@Component({
  selector: 'cc-incident-corkboard',
  imports: [SuspectFaceComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="cork" #board data-testid="incident-corkboard">
      <div class="days">
        @for (d of days(); track d.night) {
          <div class="day">
            <p class="label">{{ d.name }}</p>
            @for (e of d.items; track e.id) {
              <label class="card" [class.odd]="e.kind === 'odd'" [class.on]="selected().includes(e.id)" [attr.data-card]="e.id" [style.--tilt]="tilt(e.id)">
                <span class="pin" aria-hidden="true"></span>
                <input type="checkbox" [checked]="selected().includes(e.id)" (change)="toggle.emit(e.id)" [attr.data-testid]="'incident-evidence-' + e.id" />
                <span class="text">{{ e.kind === 'odd' ? '📌 ' : '' }}{{ e.text }}</span>
              </label>
            } @empty {
              <p class="empty">Nothing was shared.</p>
            }
          </div>
        }
      </div>
      <figure class="photo" #photo>
        <span class="pin" aria-hidden="true"></span>
        @if (suspect(); as s) {
          <cc-suspect-face [look]="s.look" [name]="s.name" [size]="84" />
          <figcaption>
            <strong>{{ s.name }}</strong>
            <span>{{ s.job }}</span>
          </figcaption>
        }
      </figure>
      <svg class="threads" [attr.viewBox]="'0 0 ' + size().w + ' ' + size().h" [attr.width]="size().w" [attr.height]="size().h" aria-hidden="true">
        @for (t of threads(); track t.id) {
          <path [attr.d]="t.d" />
        }
      </svg>
    </div>
  `,
  styles: `
    :host {
      display: block;
    }
    .cork {
      position: relative;
      display: grid;
      grid-template-columns: minmax(0, 1fr) 150px;
      gap: 1rem;
      padding: 1rem;
      border-radius: 10px;
      border: 6px solid #5b3f26;
      background:
        radial-gradient(circle at 20% 30%, rgba(0, 0, 0, 0.08) 0 2px, transparent 3px) 0 0 / 14px 14px,
        radial-gradient(circle at 70% 60%, rgba(255, 255, 255, 0.06) 0 2px, transparent 3px) 0 0 / 18px 18px,
        #b07c4f;
    }
    .days {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 0.8rem;
      align-items: start;
    }
    .day {
      display: grid;
      gap: 0.6rem;
      min-width: 0;
    }
    .label {
      margin: 0;
      font: 800 0.75rem var(--mono);
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: #2b1a0c;
      background: rgba(255, 255, 255, 0.6);
      justify-self: start;
      padding: 0.1rem 0.4rem;
      border-radius: 3px;
    }
    .card {
      position: relative;
      display: flex;
      gap: 0.4rem;
      align-items: flex-start;
      padding: 0.7rem 0.55rem 0.5rem;
      background: #fbfaf5;
      color: #1f2430;
      font-size: 0.82rem;
      line-height: 1.35;
      box-shadow: 0 3px 6px rgba(0, 0, 0, 0.35);
      transform: rotate(var(--tilt, 0deg));
      cursor: pointer;
      transition: transform 0.2s ease;
    }
    .card.odd {
      background: #fff3a8;
      color: #2b2410;
    }
    .card.on {
      outline: 2px solid #c8102e;
      transform: rotate(0deg) scale(1.02);
    }
    .card input {
      width: auto;
      margin-top: 0.15rem;
      accent-color: #c8102e;
    }
    .text {
      min-width: 0;
      overflow-wrap: anywhere;
    }
    .pin {
      position: absolute;
      top: -5px;
      left: calc(50% - 6px);
      width: 12px;
      height: 12px;
      border-radius: 50%;
      background: radial-gradient(circle at 35% 35%, #f0f0f0, #8a8a8a);
      box-shadow: 0 2px 2px rgba(0, 0, 0, 0.4);
      z-index: 2;
    }
    .card.on .pin,
    .photo .pin {
      background: radial-gradient(circle at 35% 35%, #ff8a8a, #b00020);
    }
    .empty {
      margin: 0;
      font-size: 0.8rem;
      color: #2b1a0c;
      font-style: italic;
    }
    .photo {
      position: relative;
      margin: 0;
      align-self: start;
      display: grid;
      justify-items: center;
      gap: 0.3rem;
      padding: 0.7rem 0.6rem 0.6rem;
      background: #fbfaf5;
      color: #1f2430;
      box-shadow: 0 4px 8px rgba(0, 0, 0, 0.4);
      transform: rotate(2deg);
    }
    .photo cc-suspect-face {
      background: #cfd6e4;
      padding: 0.3rem 0.6rem 0;
    }
    figcaption {
      display: grid;
      text-align: center;
      font-size: 0.78rem;
    }
    figcaption span {
      color: #5a6070;
      font-size: 0.7rem;
    }
    .threads {
      position: absolute;
      inset: 0;
      pointer-events: none;
      overflow: visible;
      z-index: 3;
    }
    .threads path {
      fill: none;
      stroke: #c8102e;
      stroke-width: 2.5;
      stroke-linecap: round;
      filter: drop-shadow(0 1px 1px rgba(0, 0, 0, 0.5));
      stroke-dasharray: 2000;
      stroke-dashoffset: 2000;
      animation: string 0.7s ease-out forwards;
    }
    @keyframes string {
      to {
        stroke-dashoffset: 0;
      }
    }
    @media (max-width: 760px) {
      .cork {
        grid-template-columns: 1fr;
      }
      .photo {
        grid-row: 1;
        justify-self: center;
      }
      .days {
        grid-template-columns: 1fr;
      }
      /* One column: the string runs down the right-hand side instead of through the cards. */
      .card {
        margin-right: 26px;
      }
      .pin {
        left: auto;
        right: 8px;
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .threads path {
        animation: none;
        stroke-dashoffset: 0;
      }
      .card {
        transition: none;
      }
    }
  `,
})
export class IncidentCorkboardComponent {
  readonly items = input.required<BoardItem[]>();
  readonly selected = input.required<string[]>();
  readonly suspect = input<{ name: string; job: string; look: SuspectLook } | null>(null);
  readonly toggle = output<string>();

  private readonly board = viewChild.required<ElementRef<HTMLElement>>('board');
  private readonly photo = viewChild.required<ElementRef<HTMLElement>>('photo');
  protected readonly threads = signal<{ id: string; d: string }[]>([]);
  protected readonly size = signal({ w: 0, h: 0 });

  protected readonly days = computed(() =>
    DAYS.map((name, i) => ({ night: i + 1, name, items: this.items().filter((e) => e.night === i + 1) })).filter((d) => d.night <= Math.max(1, ...this.items().map((e) => e.night))),
  );

  constructor() {
    afterRenderEffect(() => {
      this.selected();
      this.items();
      this.suspect();
      this.measure();
    });
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      if (typeof ResizeObserver === 'undefined') return;
      const ro = new ResizeObserver(() => this.measure());
      ro.observe(this.board().nativeElement);
      destroyRef.onDestroy(() => ro.disconnect());
    });
  }

  /** A small, stable tilt per card so the board looks pinned up by hand. */
  protected tilt(id: string): string {
    let h = 0;
    for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) | 0;
    return `${((Math.abs(h) % 5) - 2) * 0.6}deg`;
  }

  /** Red string from each ticked card's pin to the photo's pin, sagging a little. */
  private measure(): void {
    const board = this.board().nativeElement;
    // The string's layer sits inside the frame, so measure from the inside of the border.
    const outer = board.getBoundingClientRect();
    const origin = { left: outer.left + board.clientLeft, top: outer.top + board.clientTop, width: board.clientWidth, height: board.clientHeight };
    const centre = (el: Element | null) => {
      const r = el?.getBoundingClientRect();
      return r ? { x: r.left + r.width / 2 - origin.left, y: r.top + r.height / 2 - origin.top } : null;
    };
    const to = centre(this.photo().nativeElement.querySelector('.pin'));
    const stacked = getComputedStyle(board).gridTemplateColumns.trim().split(/\s+/).length === 1;
    const threads = this.selected().flatMap((id) => {
      const from = centre(board.querySelector(`[data-card="${CSS.escape(id)}"] .pin`));
      if (!from || !to) return [];
      // Side by side the string sags between the pins; in one column (a phone) it runs down the gutter.
      const cx = stacked ? origin.width - 6 : (from.x + to.x) / 2;
      const cy = stacked ? (from.y + to.y) / 2 : Math.max(from.y, to.y) + Math.abs(to.x - from.x) * 0.12 + 18;
      return [{ id, d: `M${from.x.toFixed(1)},${from.y.toFixed(1)} Q${cx.toFixed(1)},${cy.toFixed(1)} ${to.x.toFixed(1)},${to.y.toFixed(1)}` }];
    });
    const size = { w: Math.round(origin.width), h: Math.round(origin.height) };
    if (JSON.stringify(threads) !== JSON.stringify(this.threads())) this.threads.set(threads);
    if (size.w !== this.size().w || size.h !== this.size().h) this.size.set(size);
  }
}
