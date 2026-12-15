import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { SPEC_PALETTE, SPEC_RULES, SPEC_WIDTHS, type SpecStroke, type SpecWidget } from '@chaos-club/shared-contracts';
import { SpecPhoneComponent } from './spec-phone.component';
import { strokeColour, strokePath, strokeWidth } from './spec-ui';

const W = SPEC_RULES.frameW;
const H = SPEC_RULES.frameH;

/** A sketch, read-only (the Developer's view, the demo). */
@Component({
  selector: 'cc-spec-sketch-view',
  imports: [SpecPhoneComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="frame" [class.compact]="compact()">
      @if (before().length) {
        <div class="under" aria-hidden="true"><cc-spec-phone [widgets]="before()" [compact]="compact()" /></div>
      }
      <svg [attr.viewBox]="'0 0 ' + w + ' ' + h" role="img" [attr.aria-label]="label()" data-testid="spec-sketch-view">
        @if (!before().length) {
          <rect width="100%" height="100%" class="paper" />
        }
        @for (s of strokes(); track $index) {
          <path [attr.d]="path(s)" [attr.stroke]="colour(s.c)" [attr.stroke-width]="width(s.w)" />
        }
      </svg>
      @if (!strokes().length) {
        <p class="blank">{{ blankText() }}</p>
      }
    </div>
  `,
  styles: `
    .frame {
      position: relative;
      width: 100%;
      max-width: 260px;
      aspect-ratio: 240 / 420;
      margin: 0 auto;
      border-radius: 28px;
      border: 8px solid #2a3148;
      overflow: hidden;
      background: #fbf7ee;
    }
    .frame.compact {
      max-width: 170px;
      border-width: 6px;
      border-radius: 20px;
    }
    .under {
      position: absolute;
      inset: -8px;
      opacity: 0.28;
      filter: grayscale(0.6);
    }
    svg {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
    }
    .paper {
      fill: #fbf7ee;
    }
    path {
      fill: none;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    .blank {
      position: absolute;
      inset: auto 0 40% 0;
      text-align: center;
      color: #8a8577;
      font-size: 0.85rem;
    }
  `,
})
export class SpecSketchViewComponent {
  readonly strokes = input<SpecStroke[]>([]);
  readonly before = input<SpecWidget[]>([]);
  readonly compact = input(false);
  readonly label = input('A sketch of a phone screen');
  readonly blankText = input('A blank sketch');
  protected readonly w = W;
  protected readonly h = H;
  protected readonly path = (s: SpecStroke) => strokePath(s.p);
  protected readonly colour = strokeColour;
  protected readonly width = strokeWidth;
}

/**
 * The Designer's board: a phone-shaped canvas, ink, the six kit colours and a rubber. From sprint
 * 2 the screen as built so far shows faintly underneath, so you can scribble the changes on it.
 * Pointer events, so mouse, pen, touch and trackpads all work.
 */
@Component({
  selector: 'cc-spec-sketch',
  imports: [SpecPhoneComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="board">
      <div class="frame">
        @if (before().length) {
          <div class="under" aria-hidden="true"><cc-spec-phone [widgets]="before()" /></div>
        }
        <svg
          #pad
          class="pad"
          [attr.viewBox]="'0 0 ' + w + ' ' + h"
          role="img"
          aria-label="Sketch board"
          data-testid="spec-sketch"
          (pointerdown)="down($event, pad)"
          (pointermove)="move($event, pad)"
          (pointerup)="up()"
          (pointercancel)="up()"
          (lostpointercapture)="up()"
        >
          @if (!before().length) {
            <rect width="100%" height="100%" class="paper" />
          }
          @for (s of strokes(); track $index) {
            <path [attr.d]="path(s)" [attr.stroke]="colour(s.c)" [attr.stroke-width]="width(s.w)" />
          }
          @if (live(); as l) {
            <path [attr.d]="path(l)" [attr.stroke]="colour(l.c)" [attr.stroke-width]="width(l.w)" />
          }
        </svg>
      </div>
      <div class="tools" [class.off]="disabled()">
        <div class="swatches" role="radiogroup" aria-label="Colour">
          @for (c of palette; track $index) {
            <button
              type="button"
              class="swatch"
              role="radio"
              [attr.aria-checked]="colourIdx() === $index"
              [attr.aria-label]="swatchName($index)"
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
          <button type="button" class="ghost small" (click)="undo()" [disabled]="disabled() || !strokes().length">Undo</button>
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
      justify-items: center;
    }
    .frame {
      position: relative;
      width: 100%;
      max-width: 300px;
      aspect-ratio: 240 / 420;
      border-radius: 28px;
      border: 8px solid #2a3148;
      overflow: hidden;
      background: #fbf7ee;
      box-shadow: 0 10px 30px rgba(0, 0, 0, 0.35);
    }
    .under {
      position: absolute;
      inset: -8px;
      opacity: 0.3;
      filter: grayscale(0.6);
      pointer-events: none;
    }
    .pad {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      touch-action: none;
      cursor: crosshair;
      user-select: none;
    }
    .paper {
      fill: #fbf7ee;
    }
    path {
      fill: none;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    .tools {
      display: grid;
      gap: 0.5rem;
      width: 100%;
      max-width: 300px;
    }
    .tools.off {
      opacity: 0.5;
    }
    .swatches {
      display: flex;
      gap: 0.35rem;
      flex-wrap: wrap;
    }
    .swatch {
      width: 28px;
      height: 28px;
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
export class SpecSketchComponent {
  readonly before = input<SpecWidget[]>([]);
  readonly disabled = input(false);
  /** The whole sketch, after every finished stroke, undo or clear. */
  readonly changed = output<SpecStroke[]>();

  protected readonly w = W;
  protected readonly h = H;
  protected readonly palette = SPEC_PALETTE;
  protected readonly colourIdx = signal(0);
  protected readonly widthIdx = signal(0);
  protected readonly strokes = signal<SpecStroke[]>([]);
  protected readonly live = signal<SpecStroke | null>(null);
  protected readonly inkLeft = computed(() => SPEC_RULES.maxPoints - this.strokes().reduce((n, s) => n + s.p.length / 2, 0) - (this.live()?.p.length ?? 0) / 2);
  protected readonly path = (s: SpecStroke) => strokePath(s.p);
  protected readonly colour = strokeColour;
  protected readonly width = strokeWidth;

  protected swatchName(i: number): string {
    return ['Ink', 'Red', 'Orange', 'Yellow', 'Green', 'Blue', 'Purple', 'Rubber'][i] ?? `Colour ${i + 1}`;
  }

  current(): SpecStroke[] {
    return this.strokes();
  }

  reset(): void {
    this.strokes.set([]);
    this.live.set(null);
  }

  /** Starts from a saved draft (after a reload). */
  load(strokes: SpecStroke[]): void {
    this.strokes.set(strokes.slice(0, SPEC_RULES.maxStrokes));
    this.live.set(null);
  }

  protected down(e: PointerEvent, pad: Element): void {
    if (this.disabled() || this.strokes().length >= SPEC_RULES.maxStrokes || this.inkLeft() <= 0) return;
    if (e.button !== undefined && e.button > 0) return;
    pad.setPointerCapture?.(e.pointerId);
    const [x, y] = this.point(e, pad);
    this.live.set({ c: this.colourIdx(), w: Math.min(this.widthIdx(), SPEC_WIDTHS.length - 1), p: [x, y] });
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
    const x = Math.max(0, Math.min(W, Math.round(((e.clientX - r.left) / r.width) * W)));
    const y = Math.max(0, Math.min(H, Math.round(((e.clientY - r.top) / r.height) * H)));
    return [x, y];
  }
}
