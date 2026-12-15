import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import type { SpecWidget } from '@chaos-club/shared-contracts';
import { colourHex, ICON_EMOJI } from './spec-ui';

/**
 * A build on a phone: the widgets top to bottom, drawn from the kit. Marks (✓ / ✗) show which
 * widgets the client's checklist paired at the demo.
 */
@Component({
  selector: 'cc-spec-phone',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="phone" [class.compact]="compact()" [attr.aria-label]="caption() || 'A phone screen'" role="img" data-testid="spec-phone">
      <div class="notch" aria-hidden="true"></div>
      <div class="bar">{{ app() }}</div>
      <div class="screen">
        @for (w of widgets(); track $index) {
          <div class="w" [class]="'w ' + w.kind" [style.--c]="hex(w)" [attr.data-mark]="marks()[$index] ?? null" [class.flash]="flash().includes($index)">
            @switch (w.kind) {
              @case ('button') {
                <span class="pill">
                  @if (w.icon) {
                    <span class="ic">{{ emoji(w) }}</span>
                  }
                  {{ w.label || ' ' }}
                </span>
              }
              @case ('toggle') {
                <span class="row">
                  @if (w.icon) {
                    <span class="ic">{{ emoji(w) }}</span>
                  }
                  <span class="lbl">{{ w.label }}</span>
                  <span class="switch"><span class="knob"></span></span>
                </span>
              }
              @case ('slider') {
                <span class="col">
                  <span class="row">
                    @if (w.icon) {
                      <span class="ic">{{ emoji(w) }}</span>
                    }
                    <span class="lbl">{{ w.label }}</span>
                  </span>
                  <span class="track"><span class="fill"></span><span class="knob"></span></span>
                </span>
              }
              @case ('text') {
                <span class="big">
                  @if (w.icon) {
                    <span class="ic">{{ emoji(w) }}</span>
                  }
                  {{ w.label || '…' }}
                </span>
              }
              @case ('picture') {
                <span class="pic">
                  <span class="art">{{ w.icon ? emoji(w) : '🖼️' }}</span>
                  @if (w.label) {
                    <span class="cap">{{ w.label }}</span>
                  }
                </span>
              }
              @case ('counter') {
                <span class="row">
                  @if (w.icon) {
                    <span class="ic">{{ emoji(w) }}</span>
                  }
                  <span class="lbl">{{ w.label }}</span>
                  <span class="num">42</span>
                </span>
              }
            }
            @if (numbered()) {
              <span class="no">#{{ $index + 1 }}</span>
            }
          </div>
        } @empty {
          <p class="empty">{{ emptyText() }}</p>
        }
      </div>
    </div>
  `,
  styles: `
    :host {
      display: block;
    }
    .phone {
      position: relative;
      width: 100%;
      max-width: 260px;
      aspect-ratio: 240 / 420;
      margin: 0 auto;
      border-radius: 28px;
      background: #f7f5f0;
      border: 8px solid #1b2030;
      box-shadow: 0 12px 30px rgba(0, 0, 0, 0.4);
      overflow: hidden;
      color: #1f2430;
      display: flex;
      flex-direction: column;
    }
    .phone.compact {
      max-width: 170px;
      border-width: 6px;
      border-radius: 20px;
      font-size: 0.7rem;
    }
    .notch {
      position: absolute;
      top: 0;
      left: 50%;
      width: 34%;
      height: 12px;
      transform: translateX(-50%);
      background: #1b2030;
      border-radius: 0 0 10px 10px;
    }
    .bar {
      padding: 1.1em 0.8em 0.4em;
      font-weight: 700;
      font-size: 0.8em;
      text-align: center;
      border-bottom: 1px solid #e3ddd0;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .screen {
      flex: 1;
      display: flex;
      flex-direction: column;
      gap: 0.55em;
      padding: 0.7em;
      overflow: hidden;
    }
    .w {
      position: relative;
      border-radius: 10px;
      transition: box-shadow 0.3s ease;
    }
    .w[data-mark='ok'] {
      box-shadow: 0 0 0 2px #2f9e5a;
    }
    .w[data-mark='bad'] {
      box-shadow: 0 0 0 2px #d93f3f;
    }
    .w[data-mark='creep'] {
      box-shadow: 0 0 0 2px #e0a020;
      opacity: 0.75;
    }
    .w.flash {
      animation: flash 1.2s ease 2;
    }
    @keyframes flash {
      50% {
        box-shadow: 0 0 0 4px #7cb8ff;
      }
    }
    .no {
      position: absolute;
      top: -0.5em;
      left: -0.4em;
      font: 700 0.65em var(--mono);
      background: #1b2030;
      color: #fff;
      border-radius: 6px;
      padding: 0 0.3em;
    }
    .ic {
      font-size: 1.15em;
      line-height: 1;
    }
    .pill {
      display: flex;
      justify-content: center;
      align-items: center;
      gap: 0.4em;
      background: var(--c);
      color: #fff;
      font-weight: 700;
      border-radius: 999px;
      padding: 0.55em 0.8em;
      text-shadow: 0 1px 1px rgba(0, 0, 0, 0.25);
      min-height: 1.2em;
    }
    .row {
      display: flex;
      align-items: center;
      gap: 0.45em;
      padding: 0.3em 0.2em;
    }
    .col {
      display: grid;
      gap: 0.3em;
    }
    .lbl {
      flex: 1;
      font-weight: 600;
      color: var(--c);
    }
    .switch {
      width: 2.4em;
      height: 1.35em;
      border-radius: 999px;
      background: var(--c);
      position: relative;
      flex: none;
    }
    .switch .knob {
      position: absolute;
      right: 0.15em;
      top: 0.15em;
      width: 1.05em;
      height: 1.05em;
      border-radius: 50%;
      background: #fff;
    }
    .track {
      position: relative;
      height: 0.4em;
      border-radius: 999px;
      background: #e3ddd0;
      margin: 0.4em 0.3em;
    }
    .track .fill {
      position: absolute;
      inset: 0 40% 0 0;
      border-radius: 999px;
      background: var(--c);
    }
    .track .knob {
      position: absolute;
      left: 60%;
      top: 50%;
      width: 1em;
      height: 1em;
      transform: translate(-50%, -50%);
      border-radius: 50%;
      background: #fff;
      border: 3px solid var(--c);
    }
    .big {
      display: block;
      font-size: 1.35em;
      font-weight: 800;
      color: var(--c);
      line-height: 1.15;
      overflow-wrap: anywhere;
    }
    .pic {
      display: grid;
      justify-items: center;
      gap: 0.2em;
      background: color-mix(in srgb, var(--c) 22%, #fff);
      border: 2px solid var(--c);
      border-radius: 12px;
      padding: 0.4em;
    }
    .art {
      font-size: 2.3em;
      line-height: 1.1;
    }
    .cap {
      font-size: 0.8em;
      font-weight: 600;
    }
    .num {
      font: 800 1.3em var(--mono);
      color: var(--c);
    }
    .empty {
      margin: auto;
      text-align: center;
      color: #8a8577;
      font-size: 0.85em;
    }
  `,
})
export class SpecPhoneComponent {
  readonly widgets = input<SpecWidget[]>([]);
  readonly app = input('');
  readonly compact = input(false);
  readonly numbered = input(false);
  readonly caption = input('');
  readonly emptyText = input('An empty screen');
  /** Per widget index: 'ok', 'bad' or 'creep'. */
  readonly marks = input<Partial<Record<number, 'ok' | 'bad' | 'creep'>>>({});
  /** Widget indexes to flash (QA's fixes). */
  readonly flash = input<number[]>([]);

  protected hex(w: SpecWidget): string {
    return colourHex(w.color);
  }

  protected emoji(w: SpecWidget): string {
    return w.icon ? ICON_EMOJI[w.icon] : '';
  }
}
