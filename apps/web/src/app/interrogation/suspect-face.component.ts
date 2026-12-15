import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { SuspectLook } from '@chaos-club/shared-contracts';

const SKIN: Record<SuspectLook['skin'], string> = {
  light: '#f5d3b3',
  tan: '#dba774',
  brown: '#a86b3c',
  dark: '#6b4226',
  green: '#9fd8a0',
  lilac: '#cdb6ec',
};
const HAIR: Record<SuspectLook['hairColour'], string> = {
  black: '#1d1d24',
  brown: '#5a3b22',
  blond: '#e8c66a',
  red: '#c0502b',
  grey: '#9aa0ab',
  white: '#eef0f4',
  blue: '#4f7fe0',
  pink: '#ef7fb4',
};
const OUTFIT: Record<SuspectLook['outfit'], string> = {
  red: '#d9474f',
  blue: '#3f6fd1',
  green: '#3e9e66',
  yellow: '#e6b93b',
  purple: '#8657c9',
  orange: '#e0803a',
  grey: '#7d8596',
  white: '#e8e8ec',
};

/**
 * A suspect's face, drawn from their traits (no images). Blinks and breathes; the mouth moves
 * while `talking`; the eyes slide away when `lying`; sweat and brows follow `stress`; `cracked`
 * drops the jaw; `sleepy` (3 AM Incident) adds heavy lids, a nightcap and pyjamas. Purely visual.
 */
@Component({
  selector: 'cc-suspect-face',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg
      viewBox="0 0 120 140"
      [attr.width]="size()"
      [attr.height]="size() * 1.1667"
      role="img"
      [attr.aria-label]="label()"
      [class.talking]="talking()"
      [class.cracked]="cracked()"
      [class.nervous]="stress() >= 2"
      [class.sleepy]="sleepy()"
    >
      <g class="breathe">
        <!-- shoulders -->
        <path d="M14 140 C16 112 36 102 60 102 C84 102 104 112 106 140 Z" [attr.fill]="outfit()" />
        <path d="M48 104 L60 118 L72 104" fill="none" stroke="rgba(0,0,0,0.25)" stroke-width="3" />
        <rect x="52" y="90" width="16" height="16" [attr.fill]="skin()" />
        @if (sleepy()) {
          <!-- pyjama stripes -->
          <g stroke="rgba(255,255,255,0.45)" stroke-width="3">
            <line x1="30" y1="112" x2="30" y2="140" />
            <line x1="44" y1="105" x2="44" y2="140" />
            <line x1="76" y1="105" x2="76" y2="140" />
            <line x1="90" y1="112" x2="90" y2="140" />
          </g>
        }

        <!-- hair behind the face -->
        @if (look().hair === 'long') {
          <path d="M22 56 C20 92 30 104 40 106 L80 106 C90 104 100 92 98 56 Z" [attr.fill]="hair()" />
        }

        <!-- face -->
        @switch (look().face) {
          @case ('long') {
            <ellipse cx="60" cy="58" rx="30" ry="40" [attr.fill]="skin()" />
          }
          @case ('square') {
            <rect x="28" y="22" width="64" height="72" rx="16" [attr.fill]="skin()" />
          }
          @case ('heart') {
            <path d="M60 98 C40 90 26 74 26 54 C26 34 40 22 60 26 C80 22 94 34 94 54 C94 74 80 90 60 98 Z" [attr.fill]="skin()" />
          }
          @default {
            <circle cx="60" cy="60" r="36" [attr.fill]="skin()" />
          }
        }
        <circle cx="42" cy="72" r="6" class="cheek" />
        <circle cx="78" cy="72" r="6" class="cheek" />

        <!-- hair on top -->
        @switch (look().hair) {
          @case ('short') {
            <path d="M26 50 C26 24 46 16 60 16 C76 16 94 24 94 50 C86 36 74 32 60 32 C46 32 34 36 26 50 Z" [attr.fill]="hair()" />
          }
          @case ('curly') {
            @for (c of curls; track $index) {
              <circle [attr.cx]="c.x" [attr.cy]="c.y" r="10" [attr.fill]="hair()" />
            }
          }
          @case ('long') {
            <path d="M24 56 C22 26 42 14 60 14 C80 14 98 26 96 56 C88 36 76 30 60 30 C44 30 32 36 24 56 Z" [attr.fill]="hair()" />
          }
          @case ('bun') {
            <circle cx="60" cy="12" r="12" [attr.fill]="hair()" />
            <path d="M26 48 C26 24 44 20 60 20 C76 20 94 24 94 48 C84 34 72 30 60 30 C48 30 36 34 26 48 Z" [attr.fill]="hair()" />
          }
          @case ('mohawk') {
            <path d="M52 30 L56 2 L60 22 L64 0 L68 24 L72 6 L72 32 Z" [attr.fill]="hair()" />
          }
          @case ('wild') {
            <path d="M22 50 L18 30 L32 34 L30 14 L44 24 L50 6 L60 20 L70 4 L76 24 L90 12 L88 32 L102 30 L96 50 C86 34 74 30 60 30 C46 30 34 34 22 50 Z" [attr.fill]="hair()" />
          }
        }

        <!-- brows -->
        <g class="brows" [attr.transform]="'translate(0 ' + -stress() + ')'">
          <line x1="38" [attr.y1]="46 - stress()" x2="52" y2="46" stroke="#2a1d14" stroke-width="3" stroke-linecap="round" />
          <line x1="68" y1="46" x2="82" [attr.y2]="46 - stress()" stroke="#2a1d14" stroke-width="3" stroke-linecap="round" />
        </g>

        <!-- eyes -->
        <g class="eyes">
          <ellipse cx="46" cy="58" rx="7" [attr.ry]="cracked() ? 8 : 6" fill="#fff" />
          <ellipse cx="74" cy="58" rx="7" [attr.ry]="cracked() ? 8 : 6" fill="#fff" />
          <g class="pupils" [style.transform]="'translateX(' + (lying() ? 4 : 0) + 'px)'">
            <circle cx="46" cy="59" [attr.r]="cracked() ? 2 : 3" fill="#1d1d24" />
            <circle cx="74" cy="59" [attr.r]="cracked() ? 2 : 3" fill="#1d1d24" />
          </g>
          <g class="lids">
            <rect x="38" y="51" width="16" height="14" [attr.fill]="skin()" />
            <rect x="66" y="51" width="16" height="14" [attr.fill]="skin()" />
          </g>
        </g>

        @if (sleepy() && !talking()) {
          <!-- heavy lids: it's 3 AM -->
          <rect x="38" y="51" width="16" height="7" [attr.fill]="skin()" />
          <rect x="66" y="51" width="16" height="7" [attr.fill]="skin()" />
          <line x1="39" y1="58" x2="53" y2="58" stroke="#2a1d14" stroke-width="1.5" />
          <line x1="67" y1="58" x2="81" y2="58" stroke="#2a1d14" stroke-width="1.5" />
        }

        <!-- nose and mouth -->
        <path d="M60 62 Q57 72 61 74" fill="none" stroke="rgba(0,0,0,0.3)" stroke-width="2" stroke-linecap="round" />
        @if (cracked()) {
          <ellipse cx="60" cy="84" rx="9" ry="8" fill="#3a1414" />
        } @else {
          <g class="mouth">
            <path [attr.d]="mouthPath()" fill="#3a1414" stroke="#3a1414" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" />
          </g>
        }

        <!-- accessories -->
        @switch (look().accessory) {
          @case ('glasses') {
            <g fill="none" stroke="#1d1d24" stroke-width="2.5">
              <circle cx="46" cy="58" r="10" />
              <circle cx="74" cy="58" r="10" />
              <line x1="56" y1="58" x2="64" y2="58" />
            </g>
          }
          @case ('monocle') {
            <circle cx="74" cy="58" r="11" fill="none" stroke="#d4a24c" stroke-width="2.5" />
            <path d="M85 60 Q92 80 86 98" fill="none" stroke="#d4a24c" stroke-width="1.5" />
          }
          @case ('hat') {
            <rect x="34" y="0" width="52" height="28" rx="3" fill="#2a2a33" />
            <rect x="24" y="24" width="72" height="7" rx="3" fill="#2a2a33" />
            <rect x="34" y="18" width="52" height="5" fill="#a83a3a" />
          }
          @case ('bow') {
            <path d="M74 22 L64 14 L64 30 Z M74 22 L84 14 L84 30 Z" fill="#ef5f8f" />
            <circle cx="74" cy="22" r="3" fill="#c23e6c" />
          }
          @case ('headphones') {
            <path d="M24 60 C24 20 96 20 96 60" fill="none" stroke="#2a2a33" stroke-width="5" />
            <rect x="16" y="52" width="12" height="20" rx="5" fill="#e0803a" />
            <rect x="92" y="52" width="12" height="20" rx="5" fill="#e0803a" />
          }
          @case ('eyepatch') {
            <ellipse cx="74" cy="58" rx="10" ry="9" fill="#1d1d24" />
            <line x1="28" y1="42" x2="94" y2="66" stroke="#1d1d24" stroke-width="2" />
          }
          @case ('moustache') {
            <path d="M60 76 C54 70 44 72 40 78 C46 76 52 78 60 80 C68 78 74 76 80 78 C76 72 66 70 60 76 Z" fill="#3a2a1d" />
          }
        }

        @if (sleepy() && look().accessory !== 'hat') {
          <!-- nightcap -->
          <path d="M26 40 C30 18 50 8 66 10 C84 12 100 30 108 52 L100 56 C94 40 86 30 76 28 C64 26 44 28 32 44 Z" fill="#5a6fd1" />
          <path d="M24 42 C40 30 80 28 98 40" fill="none" stroke="#e8e8ec" stroke-width="6" stroke-linecap="round" />
          <circle cx="106" cy="58" r="7" fill="#e8e8ec" />
        }
        @if (sleepy() && !talking()) {
          <g class="zzz" fill="#cfd8ff" font-family="ui-monospace, monospace" font-weight="700">
            <text x="100" y="20" font-size="12">z</text>
            <text x="110" y="8" font-size="9">z</text>
          </g>
        }

        <!-- sweat -->
        @for (d of drops(); track d) {
          <path class="drop" [style.animation-delay.s]="d * 0.35" [attr.d]="'M ' + (d === 2 ? 30 : 92) + ' ' + (36 + d * 6) + ' q 3 6 0 8 q -3 -2 0 -8'" fill="#9fd8ff" />
        }
      </g>
    </svg>
  `,
  styles: `
    :host {
      display: inline-block;
      line-height: 0;
    }
    svg {
      overflow: visible;
    }
    .breathe {
      animation: breathe 3.6s ease-in-out infinite;
      transform-origin: 60px 140px;
    }
    .nervous .breathe {
      animation: jitter 0.25s linear infinite;
    }
    .cheek {
      fill: transparent;
      transition: fill 0.4s ease;
    }
    .nervous .cheek {
      fill: rgba(255, 90, 90, 0.35);
    }
    .lids {
      transform: scaleY(0);
      transform-origin: 60px 51px;
      animation: blink 4.5s infinite;
    }
    .pupils {
      transition: transform 0.25s ease;
    }
    .talking .mouth {
      animation: talk 0.18s ease-in-out infinite alternate;
      transform-origin: 60px 84px;
    }
    .drop {
      animation: drop 1.2s ease-in infinite;
    }
    .zzz {
      animation: zzz 2.6s ease-in-out infinite;
    }
    @keyframes zzz {
      0%,
      100% {
        opacity: 0.2;
        transform: translateY(2px);
      }
      50% {
        opacity: 1;
        transform: translateY(-3px);
      }
    }
    @keyframes breathe {
      0%,
      100% {
        transform: translateY(0);
      }
      50% {
        transform: translateY(-1.5px);
      }
    }
    @keyframes jitter {
      0%,
      100% {
        transform: translateX(0);
      }
      25% {
        transform: translateX(-1px);
      }
      75% {
        transform: translateX(1px);
      }
    }
    @keyframes blink {
      0%,
      94%,
      100% {
        transform: scaleY(0);
      }
      96% {
        transform: scaleY(1);
      }
    }
    @keyframes talk {
      from {
        transform: scaleY(0.4);
      }
      to {
        transform: scaleY(1.5);
      }
    }
    @keyframes drop {
      from {
        transform: translateY(0);
        opacity: 1;
      }
      to {
        transform: translateY(14px);
        opacity: 0;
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
export class SuspectFaceComponent {
  readonly look = input.required<SuspectLook>();
  readonly name = input('');
  readonly stress = input(0);
  readonly lying = input(false);
  readonly talking = input(false);
  readonly cracked = input(false);
  readonly sleepy = input(false);
  readonly size = input(72);

  protected readonly curls = [
    { x: 30, y: 40 },
    { x: 40, y: 26 },
    { x: 54, y: 20 },
    { x: 68, y: 20 },
    { x: 82, y: 26 },
    { x: 90, y: 40 },
  ];
  protected readonly skin = computed(() => SKIN[this.look().skin]);
  protected readonly hair = computed(() => HAIR[this.look().hairColour]);
  protected readonly outfit = computed(() => OUTFIT[this.look().outfit]);
  protected readonly drops = computed(() => Array.from({ length: Math.min(3, this.stress()) }, (_, i) => i + 1));
  /** A smile when calm, flat when uneasy, a wobbly frown when sweating. */
  protected readonly mouthPath = computed(() => {
    const s = this.stress();
    if (s === 0) return 'M50 82 Q60 90 70 82';
    if (s === 1) return 'M50 84 L70 84';
    if (s === 2) return 'M50 86 Q60 80 70 86';
    return 'M48 86 Q52 80 56 86 Q60 80 64 86 Q68 80 72 86';
  });
  protected readonly label = computed(() => `${this.name()}${this.cracked() ? ', cracked' : this.stress() >= 2 ? ', sweating' : ''}`);
}
