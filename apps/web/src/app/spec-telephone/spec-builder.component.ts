import { ChangeDetectionStrategy, Component, input, output, signal } from '@angular/core';
import { SPEC_COLORS, SPEC_ICONS, SPEC_KINDS, SPEC_RULES, type SpecColor, type SpecIcon, type SpecKind, type SpecWidget } from '@chaos-club/shared-contracts';
import { colourHex, ICON_EMOJI, KIND_NAMES } from './spec-ui';

/**
 * The Developer's kit: up to six widgets, top to bottom, each a kind, a colour, an optional icon
 * and a label. Every change is emitted, so the preview next to it stays live.
 */
@Component({
  selector: 'cc-spec-builder',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="kit" [class.off]="disabled()" data-testid="spec-builder">
      <ol class="list">
        @for (w of widgets(); track $index; let i = $index, first = $first, last = $last) {
          <li class="card" [attr.data-testid]="'spec-widget-' + i">
            <div class="head">
              <strong>#{{ i + 1 }}</strong>
              <span class="kinds" role="radiogroup" [attr.aria-label]="'Kind of widget ' + (i + 1)">
                @for (k of kinds; track k) {
                  <button type="button" class="ghost small" role="radio" [attr.aria-checked]="w.kind === k" [class.on]="w.kind === k" (click)="set(i, { kind: k })" [disabled]="disabled()">
                    {{ kindName(k) }}
                  </button>
                }
              </span>
            </div>
            <div class="props">
              <span class="swatches" role="radiogroup" [attr.aria-label]="'Colour of widget ' + (i + 1)">
                @for (c of colours; track c) {
                  <button
                    type="button"
                    class="swatch"
                    role="radio"
                    [attr.aria-checked]="w.color === c"
                    [attr.aria-label]="c"
                    [title]="c"
                    [class.on]="w.color === c"
                    [style.background]="hex(c)"
                    (click)="set(i, { color: c })"
                    [disabled]="disabled()"
                  ></button>
                }
              </span>
              <select [attr.aria-label]="'Icon of widget ' + (i + 1)" [value]="w.icon ?? ''" (change)="setIcon(i, $any($event.target).value)" [disabled]="disabled()">
                <option value="">No icon</option>
                @for (ic of icons; track ic) {
                  <option [value]="ic" [selected]="w.icon === ic">{{ emoji(ic) }} {{ ic }}</option>
                }
              </select>
              <input
                type="text"
                [attr.aria-label]="'Label of widget ' + (i + 1)"
                placeholder="Label"
                [maxLength]="maxLabel"
                [value]="w.label"
                (input)="set(i, { label: $any($event.target).value })"
                [disabled]="disabled()"
              />
            </div>
            <div class="moves">
              <button type="button" class="ghost small" (click)="shift(i, -1)" [disabled]="disabled() || first" aria-label="Move up">↑</button>
              <button type="button" class="ghost small" (click)="shift(i, 1)" [disabled]="disabled() || last" aria-label="Move down">↓</button>
              <button type="button" class="ghost small danger-btn" (click)="remove(i)" [disabled]="disabled()">Remove</button>
            </div>
          </li>
        } @empty {
          <li class="muted small">Nothing on the screen yet. Add a widget below.</li>
        }
      </ol>
      @if (widgets().length < max) {
        <div class="add">
          <span class="muted small">Add:</span>
          @for (k of kinds; track k) {
            <button type="button" class="small" (click)="add(k)" [disabled]="disabled()" [attr.data-testid]="'spec-add-' + k">+ {{ kindName(k) }}</button>
          }
        </div>
      } @else {
        <p class="muted small">That's six: the screen is full.</p>
      }
    </div>
  `,
  styles: `
    .kit {
      display: grid;
      gap: 0.6rem;
    }
    .kit.off {
      opacity: 0.55;
    }
    .list {
      list-style: none;
      margin: 0;
      padding: 0;
      display: grid;
      gap: 0.5rem;
    }
    .card {
      display: grid;
      gap: 0.4rem;
      padding: 0.55rem 0.65rem;
      border: 1px solid var(--border);
      border-radius: 10px;
      background: rgba(5, 9, 20, 0.45);
    }
    .head,
    .props,
    .moves,
    .add {
      display: flex;
      gap: 0.35rem;
      align-items: center;
      flex-wrap: wrap;
    }
    .kinds {
      display: flex;
      gap: 0.25rem;
      flex-wrap: wrap;
    }
    .kinds .on {
      border-color: var(--accent);
      color: var(--accent);
    }
    .swatches {
      display: flex;
      gap: 0.25rem;
    }
    .swatch {
      width: 24px;
      height: 24px;
      padding: 0;
      border-radius: 50%;
      border: 2px solid rgba(255, 255, 255, 0.2);
    }
    .swatch.on {
      outline: 3px solid var(--accent);
      outline-offset: 1px;
    }
    select {
      width: auto;
      padding: 0.3rem 0.4rem;
    }
    input {
      width: auto;
      flex: 1;
      min-width: 8rem;
      padding: 0.3rem 0.5rem;
    }
    .moves {
      justify-content: flex-end;
    }
    .small {
      font-size: 0.8rem;
    }
  `,
})
export class SpecBuilderComponent {
  readonly disabled = input(false);
  readonly changed = output<SpecWidget[]>();

  protected readonly widgets = signal<SpecWidget[]>([]);
  protected readonly kinds = SPEC_KINDS;
  protected readonly colours = SPEC_COLORS;
  protected readonly icons = SPEC_ICONS;
  protected readonly max = SPEC_RULES.maxWidgets;
  protected readonly maxLabel = SPEC_RULES.labelMaxChars;

  /** Starts from a screen (the one built so far, or a reload's draft). */
  load(widgets: SpecWidget[]): void {
    this.widgets.set(widgets.map((w) => ({ ...w })));
  }

  current(): SpecWidget[] {
    return this.widgets().map((w) => ({ ...w, label: w.label.trim() }));
  }

  protected kindName(k: SpecKind): string {
    return KIND_NAMES[k];
  }

  protected hex(c: SpecColor): string {
    return colourHex(c);
  }

  protected emoji(ic: SpecIcon): string {
    return ICON_EMOJI[ic];
  }

  protected set(i: number, patch: Partial<SpecWidget>): void {
    this.update(this.widgets().map((w, j) => (j === i ? { ...w, ...patch, label: (patch.label ?? w.label).slice(0, this.maxLabel) } : w)));
  }

  protected setIcon(i: number, value: string): void {
    this.set(i, { icon: (SPEC_ICONS as readonly string[]).includes(value) ? (value as SpecIcon) : null });
  }

  protected add(kind: SpecKind): void {
    if (this.widgets().length >= this.max) return;
    this.update([...this.widgets(), { kind, color: 'blue', icon: null, label: '' }]);
  }

  protected remove(i: number): void {
    this.update(this.widgets().filter((_, j) => j !== i));
  }

  protected shift(i: number, by: number): void {
    const list = [...this.widgets()];
    const j = i + by;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j]!, list[i]!];
    this.update(list);
  }

  private update(list: SpecWidget[]): void {
    this.widgets.set(list);
    this.changed.emit(this.current());
  }
}
