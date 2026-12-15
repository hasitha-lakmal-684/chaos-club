import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { CREATURE_PALETTE, CREATURE_RULES, CREATURE_WIDTHS, type CreaturePart, type CreatureStroke } from '@chaos-club/shared-contracts';
import { FRAME, ghostsFor, strokeColour, strokePath, strokeWidth } from './creature-geometry';

/**
 * The drawing board for your one part: strokes as whole-number points in the part's frame.
 * Ghost outlines show where the other parts join yours. Pointer events, so mouse, pen, touch and
 * trackpads all work; `touch-action: none` keeps phones from scrolling while you draw.
 */
@Component({
  selector: 'cc-creature-canvas',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="board">
      <svg
        #pad
        class="pad"
        [attr.viewBox]="'0 0 ' + frame + ' ' + frame"
        role="img"
        [attr.aria-label]="'Drawing board for the ' + part()"
        data-testid="creature-canvas"
        (pointerdown)="down($event, pad)"
        (pointermove)="move($event, pad)"
        (pointerup)="up()"
        (pointercancel)="up()"
        (lostpointercapture)="up()"
      >
        <rect width="100%" height="100%" class="paper" />
        <g class="ghosts" aria-hidden="true">
          @for (g of ghosts(); track g.part) {
            <path [attr.transform]="g.transform" [attr.d]="g.d" />
          }
        </g>
        @for (s of strokes(); track $index) {
          <path [attr.d]="path(s)" [attr.stroke]="colour(s)" [attr.stroke-width]="width(s)" />
        }
        @if (live(); as l) {
          <path [attr.d]="path(l)" [attr.stroke]="colour(l)" [attr.stroke-width]="width(l)" />
        }
      </svg>
      <div class="tools" [class.off]="disabled()">
        <div class="swatches" role="radiogroup" aria-label="Colour">
          @for (c of palette; track $index) {
            <button
              type="button"
              class="swatch"
              role="radio"
              [attr.aria-checked]="colourIdx() === $index"
              [attr.aria-label]="$index === palette.length - 1 ? 'Paper (rubber)' : 'Colour ' + ($index + 1)"
              [class.on]="colourIdx() === $index"
              [style.background]="c"
              (click)="colourIdx.set($index)"
              [disabled]="disabled()"
            ></button>
          }
        </div>
        <div class="row">
          <button type="button" class="ghost small" [class.on]="widthIdx() === 0" (click)="widthIdx.set(0)" [disabled]="disabled()">Thin</button>
          <button type="button" class="ghost small" [class.on]="widthIdx() === 1" (click)="widthIdx.set(1)" [disabled]="disabled()">Thick</button>
          <span class="spacer"></span>
          <button type="button" class="ghost small" (click)="undo()" [disabled]="disabled() || !strokes().length" data-testid="canvas-undo">Undo</button>
          <button type="button" class="ghost small" (click)="clear()" [disabled]="disabled() || !strokes().length">Clear</button>
        </div>
        @if (inkLeft() <= 0) {
          <p class="small warn-text">Out of ink: undo something to keep drawing.</p>
        }
      </div>
    </div>
  `,
  styles: `
    .board {
      display: grid;
      gap: 0.6rem;
    }
    .pad {
      width: 100%;
      max-width: 420px;
      aspect-ratio: 1;
      border-radius: 12px;
      touch-action: none;
      cursor: crosshair;
      box-shadow: 0 0 0 1px var(--border), 0 10px 30px rgba(0, 0, 0, 0.35);
      user-select: none;
    }
    .paper {
      fill: #fbf7ee;
    }
    .ghosts path {
      fill: rgba(70, 90, 140, 0.1);
      stroke: rgba(70, 90, 140, 0.5);
      stroke-width: 2.5;
      stroke-dasharray: 6 6;
    }
    path {
      fill: none;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    .tools {
      display: grid;
      gap: 0.5rem;
      max-width: 420px;
    }
    .tools.off {
      opacity: 0.5;
    }
    .swatches {
      display: flex;
      gap: 0.4rem;
      flex-wrap: wrap;
    }
    .swatch {
      width: 30px;
      height: 30px;
      padding: 0;
      border-radius: 50%;
      border: 2px solid rgba(255, 255, 255, 0.25);
    }
    .swatch.on {
      outline: 3px solid var(--accent);
      outline-offset: 2px;
    }
    .row {
      display: flex;
      gap: 0.4rem;
      align-items: center;
    }
    .row .on {
      border-color: var(--accent);
      color: var(--accent);
    }
    .spacer {
      flex: 1;
    }
    .small {
      font-size: 0.85rem;
    }
    .warn-text {
      color: var(--accent-2);
      margin: 0;
    }
  `,
})
export class CreatureCanvasComponent {
  readonly part = input.required<CreaturePart>();
  /** Every part in this crew's creature (for the ghost outlines). */
  readonly crew = input<CreaturePart[]>([]);
  readonly disabled = input(false);
  /** The whole drawing, after every finished stroke, undo or clear. */
  readonly changed = output<CreatureStroke[]>();

  protected readonly frame = FRAME;
  protected readonly palette = CREATURE_PALETTE;
  protected readonly colourIdx = signal(0);
  protected readonly widthIdx = signal(0);
  protected readonly strokes = signal<CreatureStroke[]>([]);
  protected readonly live = signal<CreatureStroke | null>(null);
  protected readonly ghosts = computed(() => ghostsFor(this.part(), this.crew()));
  protected readonly inkLeft = computed(
    () => CREATURE_RULES.maxPoints - this.strokes().reduce((n, s) => n + s.p.length / 2, 0) - (this.live()?.p.length ?? 0) / 2,
  );

  protected readonly path = (s: CreatureStroke) => strokePath(s.p);
  protected readonly colour = strokeColour;
  protected readonly width = strokeWidth;

  /** Shows a drawing already handed in (after a reload). */
  load(strokes: CreatureStroke[]): void {
    this.strokes.set(strokes.map((s) => ({ ...s, p: [...s.p] })));
  }

  current(): CreatureStroke[] {
    return this.strokes();
  }

  protected down(e: PointerEvent, pad: Element): void {
    if (this.disabled() || this.strokes().length >= CREATURE_RULES.maxStrokes || this.inkLeft() <= 0) return;
    if (e.button !== undefined && e.button > 0) return;
    pad.setPointerCapture?.(e.pointerId);
    const [x, y] = this.point(e, pad);
    this.live.set({ c: this.colourIdx(), w: Math.min(this.widthIdx(), CREATURE_WIDTHS.length - 1), p: [x, y] });
    e.preventDefault();
  }

  protected move(e: PointerEvent, pad: Element): void {
    const l = this.live();
    if (!l || this.inkLeft() <= 0) return;
    const [x, y] = this.point(e, pad);
    const lx = l.p[l.p.length - 2]!;
    const ly = l.p[l.p.length - 1]!;
    if (Math.abs(x - lx) + Math.abs(y - ly) < 3) return; // skip jitter, save ink
    this.live.set({ ...l, p: [...l.p, x, y] });
  }

  protected up(): void {
    const l = this.live();
    if (!l) return;
    this.live.set(null);
    this.strokes.update((s) => [...s, l]);
    this.changed.emit(this.strokes());
  }

  protected undo(): void {
    this.strokes.update((s) => s.slice(0, -1));
    this.changed.emit(this.strokes());
  }

  protected clear(): void {
    this.strokes.set([]);
    this.changed.emit([]);
  }

  private point(e: PointerEvent, pad: Element): [number, number] {
    const r = pad.getBoundingClientRect();
    const clamp = (v: number) => Math.max(0, Math.min(FRAME, Math.round(v)));
    return [clamp(((e.clientX - r.left) / r.width) * FRAME), clamp(((e.clientY - r.top) / r.height) * FRAME)];
  }
}
