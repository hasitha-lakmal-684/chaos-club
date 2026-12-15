import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { SpecMood } from '@chaos-club/shared-contracts';

export type ClientMood = SpecMood | 'waiting';

const SKIN = ['#f1c27d', '#8d5524', '#e0ac69', '#c68642', '#ffdbac', '#a26a42'];
const HAIR = ['#2b1d14', '#7a4b22', '#c9a15b', '#5c3317', '#9a9a9a', '#8e3b2b'];
const SUIT = ['#3a4a7a', '#5a3a6a', '#2f5a4a', '#6a4a2a', '#444a55', '#7a2f3a'];

/** A small stable number from the company's name, so each client keeps one look. */
function seedOf(name: string): number {
  let h = 7;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h;
}

/**
 * The client, drawn: the look comes from the company's name, the face from their mood. Waiting is
 * polite and blinks; fine raises an eyebrow; upset frowns, goes red and steams; delighted beams.
 */
@Component({
  selector: 'cc-spec-client-face',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg viewBox="0 0 120 120" role="img" [attr.aria-label]="label()" [attr.data-mood]="mood()" data-testid="spec-client-face">
      <!-- shoulders -->
      <path d="M18 120 Q22 92 60 90 Q98 92 102 120 Z" [attr.fill]="suit()" />
      <path d="M52 91 L60 104 L68 91 Z" fill="#f4f1ea" />
      <path d="M58 94 L62 94 L63 112 L60 116 L57 112 Z" class="tie" />
      <!-- head -->
      <g class="head">
        <rect x="52" y="74" width="16" height="16" [attr.fill]="skin()" />
        <ellipse cx="60" cy="52" rx="28" ry="31" [attr.fill]="skin()" />
        @if (mood() === 'upset') {
          <ellipse cx="60" cy="52" rx="28" ry="31" class="flush" />
        }
        @if (look() % 3 === 0) {
          <path d="M31 46 Q32 18 60 18 Q88 18 89 46 Q82 30 60 30 Q38 30 31 46 Z" [attr.fill]="hair()" />
        } @else if (look() % 3 === 1) {
          <path d="M30 52 Q26 16 60 17 Q94 16 90 52 L86 40 Q74 26 52 32 Q38 36 34 44 Z" [attr.fill]="hair()" />
        } @else {
          <path d="M33 40 Q40 22 60 22 Q80 22 87 40 Q74 34 60 34 Q46 34 33 40 Z" [attr.fill]="hair()" />
          <circle cx="60" cy="19" r="8" [attr.fill]="hair()" />
        }
        @if (look() % 2 === 0) {
          <g class="glasses">
            <circle cx="48" cy="52" r="7" />
            <circle cx="72" cy="52" r="7" />
            <path d="M55 52 L65 52" />
          </g>
        }
        <!-- eyebrows -->
        <g class="brows">
          @switch (mood()) {
            @case ('upset') {
              <path d="M40 40 L54 45" />
              <path d="M80 40 L66 45" />
            }
            @case ('fine') {
              <path d="M41 43 L54 43" />
              <path d="M66 39 Q73 34 80 38" />
            }
            @default {
              <path d="M41 42 Q47 38 54 41" />
              <path d="M66 41 Q73 38 79 42" />
            }
          }
        </g>
        <!-- eyes -->
        <g class="eyes">
          @if (mood() === 'delighted') {
            <path d="M43 53 Q48 47 53 53" />
            <path d="M67 53 Q72 47 77 53" />
          } @else {
            <circle cx="48" cy="52" r="3" class="pupil" />
            <circle cx="72" cy="52" r="3" class="pupil" />
          }
        </g>
        <!-- cheeks -->
        @if (mood() === 'delighted') {
          <circle cx="40" cy="63" r="5" class="blush" />
          <circle cx="80" cy="63" r="5" class="blush" />
        }
        <!-- mouth -->
        <g class="mouth">
          @switch (mood()) {
            @case ('delighted') {
              <path d="M45 66 Q60 84 75 66 Z" class="open" />
            }
            @case ('fine') {
              <path d="M49 71 Q58 69 71 67" />
            }
            @case ('upset') {
              <path d="M47 74 Q60 63 73 74" />
            }
            @default {
              <path d="M50 68 Q60 74 70 68" />
            }
          }
        </g>
      </g>
      @if (mood() === 'upset') {
        <g class="steam">
          <path d="M22 26 q-4 -6 0 -12 q4 -6 0 -12" />
          <path d="M98 26 q4 -6 0 -12 q-4 -6 0 -12" />
        </g>
      }
      @if (mood() === 'delighted') {
        <g class="sparkles">
          <path d="M16 30 l3 -8 l3 8 l8 3 l-8 3 l-3 8 l-3 -8 l-8 -3 Z" />
          <path d="M100 18 l2 -5 l2 5 l5 2 l-5 2 l-2 5 l-2 -5 l-5 -2 Z" />
        </g>
      }
    </svg>
  `,
  styles: `
    :host {
      display: inline-block;
      width: 72px;
      aspect-ratio: 1;
    }
    svg {
      width: 100%;
      height: 100%;
      overflow: visible;
    }
    .tie {
      fill: #c0392b;
    }
    .glasses {
      fill: rgba(255, 255, 255, 0.15);
      stroke: #1f2430;
      stroke-width: 2;
    }
    .brows path,
    .eyes path,
    .mouth path {
      fill: none;
      stroke: #1f2430;
      stroke-width: 3;
      stroke-linecap: round;
    }
    .mouth .open {
      fill: #7a1f2a;
      stroke-width: 2.5;
    }
    .pupil {
      fill: #1f2430;
    }
    .blush {
      fill: #ff8a9a;
      opacity: 0.55;
    }
    .steam path {
      fill: none;
      stroke: #c8ccd6;
      stroke-width: 3;
      stroke-linecap: round;
      animation: steam 1.4s ease-in-out infinite;
    }
    .sparkles path {
      fill: #ffe066;
      animation: twinkle 1.2s ease-in-out infinite alternate;
    }
    .flush {
      fill: #e0302a;
      opacity: 0.28;
    }
    [data-mood='waiting'] .eyes {
      animation: blink 4s infinite;
      transform-origin: 60px 52px;
    }
    [data-mood='delighted'] .head {
      animation: bounce 0.9s ease-in-out 2;
      transform-origin: 60px 90px;
    }
    [data-mood='upset'] .head {
      animation: shake 0.35s ease-in-out 3;
      transform-origin: 60px 90px;
    }
    @keyframes blink {
      0%,
      92%,
      100% {
        transform: scaleY(1);
      }
      95% {
        transform: scaleY(0.1);
      }
    }
    @keyframes bounce {
      50% {
        transform: translateY(-5px) rotate(-3deg);
      }
    }
    @keyframes shake {
      25% {
        transform: rotate(-4deg);
      }
      75% {
        transform: rotate(4deg);
      }
    }
    @keyframes steam {
      0% {
        opacity: 0;
        transform: translateY(6px);
      }
      50% {
        opacity: 1;
      }
      100% {
        opacity: 0;
        transform: translateY(-6px);
      }
    }
    @keyframes twinkle {
      to {
        opacity: 0.3;
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .head,
      .eyes,
      .steam path,
      .sparkles path {
        animation: none !important;
      }
    }
  `,
})
export class SpecClientFaceComponent {
  /** The company's name: it picks the look. */
  readonly company = input('');
  readonly mood = input<ClientMood>('waiting');

  protected readonly look = computed(() => seedOf(this.company()));
  protected readonly skin = computed(() => SKIN[this.look() % SKIN.length]!);
  protected readonly hair = computed(() => HAIR[(this.look() >> 3) % HAIR.length]!);
  protected readonly suit = computed(() => SUIT[(this.look() >> 6) % SUIT.length]!);
  protected readonly label = computed(() => {
    const m = this.mood();
    return m === 'waiting' ? 'The client, waiting' : `The client looks ${m}`;
  });
}
