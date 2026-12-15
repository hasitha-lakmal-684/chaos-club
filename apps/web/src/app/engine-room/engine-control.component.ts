import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import type { EngineControlView } from '@chaos-club/shared-contracts';

/** Where the dial's five stops sit around the knob (px inside a 132 × 92 box), left to right over the top. */
const DIAL_STOPS = [-90, -45, 0, 45, 90].map((deg) => {
  const a = (deg * Math.PI) / 180;
  return { left: 66 + 46 * Math.sin(a) - 13, top: 62 - 46 * Math.cos(a) - 13, deg };
});
const SELECTOR_ANGLES = [-50, 0, 50];

/**
 * One chunky control on a player's panel: a red push button, a toggle switch, a dial, a lever or a
 * three-stop selector. Every value is a real button, so it works with a keyboard and on a phone.
 * Emits the value the player picked (a button press is 1).
 */
@Component({
  selector: 'cc-engine-control',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      class="control"
      [class.off]="disabled()"
      [attr.data-kind]="control().kind"
      role="group"
      [attr.aria-label]="control().name"
      data-testid="engine-control"
    >
      <span class="name">{{ control().name }}</span>
      @for (k of [presses()]; track k) {
        <span class="lamp" [class.flash]="k > 0" aria-hidden="true"></span>
      }
      @switch (control().kind) {
        @case ('button') {
          <div class="housing">
            <button class="push" type="button" [disabled]="disabled()" (click)="pick(1)" [attr.aria-label]="'Press ' + control().name">
              <span class="shine"></span>
            </button>
          </div>
        }
        @case ('switch') {
          <button
            class="toggle"
            type="button"
            role="switch"
            [attr.aria-checked]="control().value === 1"
            [class.on]="control().value === 1"
            [disabled]="disabled()"
            (click)="pick(control().value === 1 ? 0 : 1)"
          >
            <span class="mark top">ON</span>
            <span class="bat"></span>
            <span class="mark bottom">OFF</span>
            <span class="state">{{ control().labels[control().value] }}</span>
          </button>
        }
        @case ('dial') {
          <div class="dial">
            <div class="knob" [style.transform]="'rotate(' + dialAngle() + 'deg)'"><span class="pointer"></span></div>
            @for (label of control().labels; track $index) {
              <button
                type="button"
                class="stop round"
                [style.left.px]="dialStops[$index]!.left"
                [style.top.px]="dialStops[$index]!.top"
                [class.active]="control().value === $index"
                [attr.aria-pressed]="control().value === $index"
                [disabled]="disabled()"
                (click)="pick($index)"
              >
                {{ label }}
              </button>
            }
          </div>
        }
        @case ('selector') {
          <div class="knob small" [style.transform]="'rotate(' + selectorAngle() + 'deg)'"><span class="pointer"></span></div>
          <div class="stops">
            @for (label of control().labels; track $index) {
              <button
                type="button"
                class="stop"
                [class.active]="control().value === $index"
                [attr.aria-pressed]="control().value === $index"
                [disabled]="disabled()"
                (click)="pick($index)"
              >
                {{ label }}
              </button>
            }
          </div>
        }
        @default {
          <div class="lever">
            <div class="slot"><span class="handle" [style.top.%]="control().value * 50"></span></div>
            <div class="stops vertical">
              @for (label of control().labels; track $index) {
                <button
                  type="button"
                  class="stop"
                  [class.active]="control().value === $index"
                  [attr.aria-pressed]="control().value === $index"
                  [disabled]="disabled()"
                  (click)="pick($index)"
                >
                  {{ label }}
                </button>
              }
            </div>
          </div>
        }
      }
    </div>
  `,
  styles: `
    .control {
      position: relative;
      display: grid;
      gap: 0.55rem;
      justify-items: center;
      align-content: start;
      padding: 0.8rem 0.6rem 0.9rem;
      border-radius: 14px;
      min-height: 170px;
      background:
        radial-gradient(circle at 9px 9px, #8a93a8 2px, transparent 3px),
        radial-gradient(circle at calc(100% - 9px) 9px, #8a93a8 2px, transparent 3px),
        radial-gradient(circle at 9px calc(100% - 9px), #8a93a8 2px, transparent 3px),
        radial-gradient(circle at calc(100% - 9px) calc(100% - 9px), #8a93a8 2px, transparent 3px),
        linear-gradient(160deg, #3a4254, #232a38 55%, #1b2130);
      border: 1px solid rgba(255, 255, 255, 0.1);
      box-shadow:
        inset 0 1px 0 rgba(255, 255, 255, 0.12),
        0 6px 14px rgba(0, 0, 0, 0.4);
      transition: opacity 0.2s ease;
    }
    .control.off {
      opacity: 0.75;
    }
    .name {
      font-weight: 800;
      font-size: 0.8rem;
      text-align: center;
      line-height: 1.15;
      color: #2a1c08;
      background: linear-gradient(180deg, #f3cf7a, #c9962f);
      border: 1px solid #8a6420;
      border-radius: 5px;
      padding: 0.25rem 0.5rem;
      text-transform: uppercase;
      letter-spacing: 0.03em;
      box-shadow: 0 2px 0 rgba(0, 0, 0, 0.35);
      max-width: 100%;
    }
    .lamp {
      position: absolute;
      top: 8px;
      right: 22px;
      width: 9px;
      height: 9px;
      border-radius: 50%;
      background: #2a3a30;
      box-shadow: inset 0 1px 2px rgba(0, 0, 0, 0.6);
    }
    .lamp.flash {
      animation: lamp 0.6s ease-out;
    }

    button:disabled {
      cursor: default;
    }
    button:focus-visible {
      outline: 3px solid #7cf5c4;
      outline-offset: 3px;
    }

    /* Red push button */
    .housing {
      padding: 8px;
      border-radius: 50%;
      background: repeating-linear-gradient(45deg, #f2c230 0 7px, #1d1d1d 7px 14px);
      box-shadow: 0 3px 8px rgba(0, 0, 0, 0.5);
    }
    .push {
      position: relative;
      display: block;
      width: 72px;
      height: 72px;
      border-radius: 50%;
      padding: 0;
      border: 3px solid #5a1520;
      background: radial-gradient(circle at 35% 30%, #ff9a9a, #e0303f 55%, #8c1424);
      box-shadow:
        0 7px 0 #5a1520,
        0 10px 16px rgba(0, 0, 0, 0.5);
      transform: translateY(-4px);
      transition:
        transform 0.06s ease,
        box-shadow 0.06s ease;
    }
    .push .shine {
      position: absolute;
      top: 10px;
      left: 16px;
      width: 22px;
      height: 12px;
      border-radius: 50%;
      background: rgba(255, 255, 255, 0.45);
      transform: rotate(-20deg);
    }
    .push:active:not(:disabled) {
      transform: translateY(3px);
      box-shadow:
        0 1px 0 #5a1520,
        0 2px 6px rgba(0, 0, 0, 0.5);
    }

    /* Toggle switch: a metal bat that flips up (ON) or down (OFF) */
    .toggle {
      position: relative;
      width: 76px;
      height: 104px;
      padding: 0;
      border-radius: 10px;
      background: linear-gradient(180deg, #c9cfdc, #8f97a8);
      border: 2px solid #5d6475;
      box-shadow: inset 0 2px 0 rgba(255, 255, 255, 0.5);
      color: #1b2130;
    }
    .toggle .mark {
      position: absolute;
      left: 0;
      right: 0;
      font: 800 0.68rem var(--mono, monospace);
      opacity: 0.45;
    }
    .toggle .top {
      top: 4px;
    }
    .toggle .bottom {
      bottom: 4px;
    }
    .toggle.on .top,
    .toggle:not(.on) .bottom {
      opacity: 1;
    }
    .toggle.on .top {
      color: #11663f;
    }
    .toggle::before {
      content: '';
      position: absolute;
      left: 50%;
      top: 50%;
      width: 26px;
      height: 26px;
      margin: -13px 0 0 -13px;
      border-radius: 50%;
      background: radial-gradient(circle at 40% 35%, #e8ebf2, #6b7385);
      border: 2px solid #4a5162;
    }
    .toggle .bat {
      position: absolute;
      left: 50%;
      top: 50%;
      width: 12px;
      height: 22px;
      margin-left: -6px;
      margin-top: -22px;
      border-radius: 6px 6px 3px 3px;
      background: linear-gradient(90deg, #8a91a3, #f1f3f8 45%, #8a91a3);
      transform-origin: 50% 100%;
      transform: rotate(180deg);
      transition: transform 0.18s cubic-bezier(0.3, 1.7, 0.5, 1);
    }
    .toggle.on .bat {
      transform: rotate(0deg);
    }
    .toggle .bat::after {
      content: '';
      position: absolute;
      left: -3px;
      top: -6px;
      width: 18px;
      height: 12px;
      border-radius: 50%;
      background: radial-gradient(circle at 40% 35%, #ffffff, #9aa1b2);
    }
    .toggle .state {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
    }

    /* Knobs (dial and selector) */
    .knob {
      position: relative;
      width: 54px;
      height: 54px;
      border-radius: 50%;
      background:
        repeating-conic-gradient(from 0deg, rgba(0, 0, 0, 0.25) 0 6deg, transparent 6deg 12deg),
        radial-gradient(circle at 40% 35%, #59627a, #232a38);
      border: 3px solid #12161f;
      box-shadow: 0 4px 8px rgba(0, 0, 0, 0.5);
      transition: transform 0.25s cubic-bezier(0.3, 1.5, 0.5, 1);
    }
    .knob.small {
      width: 46px;
      height: 46px;
    }
    .pointer {
      position: absolute;
      left: 50%;
      top: 4px;
      width: 6px;
      height: 16px;
      margin-left: -3px;
      border-radius: 3px;
      background: #ffb454;
      box-shadow: 0 0 6px rgba(255, 180, 84, 0.8);
    }
    .dial {
      position: relative;
      width: 132px;
      height: 92px;
    }
    .dial .knob {
      position: absolute;
      left: 39px;
      top: 35px;
    }
    .stop {
      font: 800 0.72rem var(--mono, monospace);
      padding: 0.42rem 0.55rem;
      min-width: 2.2rem;
      border-radius: 8px;
      background: #141a26;
      color: #c9d1e6;
      border: 1px solid #3a4458;
      box-shadow: 0 3px 0 #0b0e15;
      transition:
        background 0.12s ease,
        transform 0.06s ease;
    }
    .stop:active:not(:disabled) {
      transform: translateY(2px);
      box-shadow: 0 1px 0 #0b0e15;
    }
    .stop.round {
      position: absolute;
      width: 26px;
      height: 26px;
      min-width: 0;
      padding: 0;
      border-radius: 50%;
    }
    .stop.active {
      background: #ffb454;
      color: #1d1203;
      border-color: #ffd18a;
      box-shadow:
        0 3px 0 #8a5a14,
        0 0 12px rgba(255, 180, 84, 0.6);
    }
    .stops {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: 5px;
    }
    .stops.vertical {
      flex-direction: column;
      align-items: stretch;
    }

    /* Lever: a handle sliding in a slot */
    .lever {
      display: flex;
      align-items: stretch;
      gap: 0.7rem;
    }
    .slot {
      position: relative;
      width: 16px;
      margin: 12px 0;
      border-radius: 8px;
      background: #0b0e15;
      box-shadow: inset 0 2px 4px rgba(0, 0, 0, 0.8);
    }
    .handle {
      position: absolute;
      left: 50%;
      width: 30px;
      height: 22px;
      margin-left: -15px;
      transform: translateY(-50%);
      border-radius: 11px;
      background: radial-gradient(circle at 40% 35%, #ff8a6a, #c0392b);
      border: 2px solid #6b1d14;
      box-shadow: 0 3px 6px rgba(0, 0, 0, 0.5);
      transition: top 0.2s cubic-bezier(0.3, 1.6, 0.5, 1);
    }

    @keyframes lamp {
      0% {
        background: #7cf5c4;
        box-shadow: 0 0 12px #7cf5c4;
      }
      100% {
        background: #2a3a30;
      }
    }
    @media (prefers-reduced-motion: reduce) {
      :host * {
        animation: none !important;
        transition: none !important;
      }
    }
  `,
})
export class EngineControlComponent {
  readonly control = input.required<EngineControlView>();
  readonly disabled = input(false);
  readonly set = output<number>();

  protected readonly dialStops = DIAL_STOPS;
  /** Counts this player's own clicks: each one flashes the lamp. */
  protected readonly presses = signal(0);
  protected readonly dialAngle = computed(() => DIAL_STOPS[this.control().value]?.deg ?? -90);
  protected readonly selectorAngle = computed(() => SELECTOR_ANGLES[this.control().value] ?? 0);

  protected pick(value: number): void {
    this.presses.update((n) => n + 1);
    this.set.emit(value);
  }
}
