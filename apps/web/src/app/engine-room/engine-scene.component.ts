import { ChangeDetectionStrategy, Component, computed, effect, input, signal, type OnDestroy } from '@angular/core';
import type { EngineCrewView, EngineView } from '@chaos-club/shared-contracts';

/** Hard-hat colour per crew seat, so each player is recognisable in the scene. */
export const CREW_COLOURS = ['#ffb454', '#7cf5c4', '#7cb8ff', '#ff6b7a', '#ff9bd2', '#c6a3ff', '#ffe066', '#9be07c'];
const SKIN = ['#f1c27d', '#8d5524', '#e0ac69', '#c68642', '#ffdbac', '#a26a42', '#f5cfa0', '#6b4226'];

/** How battered the room looks; each stage adds to the ones before it. */
type Damage = 'fine' | 'sparks' | 'cracks' | 'fire';
type CrewState = 'idle' | 'busy' | 'hurry' | 'offline';

interface Station {
  crew: EngineCrewView;
  x: number;
  scale: number;
  colour: string;
  skin: string;
  state: CrewState;
  /** Order time left, 0–1, or null without an order. */
  timer: number | null;
  /** Just helped finish an order: jumps for a moment. */
  jump: boolean;
  me: boolean;
}

const STEAM = [
  { x: 214, d: 0 },
  { x: 214, d: 1.3 },
  { x: 434, d: 0.6 },
  { x: 654, d: 1.9 },
  { x: 654, d: 0.2 },
];
const CONFETTI = Array.from({ length: 28 }, (_, i) => ({
  x: 20 + ((i * 113) % 760),
  d: (i % 9) * 0.35,
  c: CREW_COLOURS[i % CREW_COLOURS.length]!,
  r: (i * 47) % 360,
}));
const BUBBLES = Array.from({ length: 10 }, (_, i) => ({ x: 40 + ((i * 89) % 720), d: i * 0.5, r: 3 + (i % 3) * 2 }));
const RIVETS = Array.from({ length: 8 }, (_, i) => i * 100 + 50);

/**
 * The engine room: pipes, gauges, a porthole, the Chief on his crate, and one crewmate per player
 * at a console. Purely visual: no rules, no AI. As the hull drops the room sparks, cracks, catches
 * fire and rocks harder. Crewmates work while they hold an order, sweat when it is nearly out,
 * jump when they help finish one, and doze when offline.
 */
@Component({
  selector: 'cc-engine-scene',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="scene" [attr.data-damage]="damage()" [attr.data-phase]="view().phase" data-testid="engine-scene">
      @if (view().chief.line) {
        <p class="bubble" [attr.data-mood]="view().chief.mood" aria-live="polite" data-testid="engine-bubble">
          <strong>{{ view().ship.captain }}</strong>
          <span>{{ view().chief.line }}</span>
        </p>
      }
      <svg viewBox="0 0 800 320" role="img" [attr.aria-label]="label()">
        <defs>
          <linearGradient id="er-wall" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stop-color="#2b3140" />
            <stop offset="1" stop-color="#1a1e29" />
          </linearGradient>
          <linearGradient id="er-sky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" [attr.stop-color]="view().outcome?.result === 'defeat' ? '#0b2a4a' : '#24345e'" />
            <stop offset="1" [attr.stop-color]="view().outcome?.result === 'defeat' ? '#06182c' : '#e08a5a'" />
          </linearGradient>
          <clipPath id="er-port"><circle cx="590" cy="105" r="40" /></clipPath>
        </defs>

        <g class="rock" [class.rough]="damage() === 'cracks' || damage() === 'fire'" [class.calm]="view().phase !== 'running'">
          <g [class.shake]="shaking()">
            <!-- Walls, plates and rivets -->
            <rect width="800" height="252" fill="url(#er-wall)" />
            @for (x of rivets; track x) {
              <line [attr.x1]="x + 50" y1="48" [attr.x2]="x + 50" y2="252" stroke="#141822" stroke-width="2" />
              <circle [attr.cx]="x + 42" cy="60" r="2" fill="#4a5265" />
              <circle [attr.cx]="x + 42" cy="236" r="2" fill="#4a5265" />
            }

            <!-- Pipes -->
            <rect x="0" y="22" width="800" height="18" fill="#a8652f" />
            <rect x="0" y="24" width="800" height="4" fill="#d48a4c" opacity="0.6" />
            @for (x of [210, 430, 650]; track x) {
              <rect [attr.x]="x - 4" y="17" width="16" height="28" rx="3" fill="#7d4a22" />
            }
            <rect x="22" y="40" width="16" height="212" fill="#8f5428" />
            <rect x="762" y="40" width="16" height="212" fill="#8f5428" />
            @for (p of steam; track $index) {
              <circle class="puff" [attr.cx]="p.x" cy="16" r="7" [style.animation-delay.s]="p.d" />
            }

            <!-- Porthole: the sea, the port, or the deep -->
            <circle cx="590" cy="105" r="48" fill="#b8862f" />
            <circle cx="590" cy="105" r="42" fill="#5e4418" />
            <g clip-path="url(#er-port)">
              <rect x="540" y="55" width="100" height="100" fill="url(#er-sky)" />
              @if (view().outcome?.result === 'defeat') {
                @for (b of [0, 1, 2]; track b) {
                  <circle class="bubble-up" [attr.cx]="572 + b * 16" cy="140" r="4" [style.animation-delay.s]="b * 0.7" />
                }
              } @else {
                @if (view().outcome?.result === 'victory') {
                  <rect x="608" y="78" width="9" height="38" fill="#f1f1f1" />
                  <rect x="608" y="88" width="9" height="6" fill="#ff6b7a" />
                  <polygon class="beam" points="612,80 660,66 660,96" fill="#ffe9a8" />
                  <rect x="540" y="112" width="100" height="8" fill="#4b3a2a" />
                }
                <g class="waves" [class.fast]="view().phase === 'running' && !view().paused">
                  <path d="M520 118 q10 -6 20 0 t20 0 t20 0 t20 0 t20 0 t20 0 t20 0 t20 0 t20 0 V160 H520 Z" fill="#2f6f9a" />
                  <path d="M510 126 q10 -5 20 0 t20 0 t20 0 t20 0 t20 0 t20 0 t20 0 t20 0 t20 0 V160 H510 Z" fill="#245a80" />
                </g>
              }
            </g>
            <circle cx="590" cy="105" r="42" fill="none" stroke="#e2b55a" stroke-width="3" />

            <!-- Gauges: hull pressure and engine speed -->
            <g transform="translate(470 90)">
              <circle r="26" fill="#d9d2bd" stroke="#8a6a2a" stroke-width="4" />
              <path d="M -17 12 A 21 21 0 0 1 -12 -17" stroke="#ff6b7a" stroke-width="4" fill="none" />
              <g class="needle" [style.transform]="'rotate(' + hullAngle() + 'deg)'">
                <line y2="-19" stroke="#1d1d1d" stroke-width="2.5" stroke-linecap="round" />
              </g>
              <circle r="3" fill="#1d1d1d" />
              <text y="17" text-anchor="middle" class="tiny">HULL</text>
            </g>
            <g transform="translate(712 90)">
              <circle r="26" fill="#d9d2bd" stroke="#8a6a2a" stroke-width="4" />
              <g class="needle wobble" [class.idle]="view().phase !== 'running' || !!view().paused">
                <line y2="-19" stroke="#1d1d1d" stroke-width="2.5" stroke-linecap="round" />
              </g>
              <circle r="3" fill="#1d1d1d" />
              <text y="17" text-anchor="middle" class="tiny">STEAM</text>
            </g>

            <!-- Alarm lamp -->
            <g transform="translate(530 40)">
              <rect x="-3" y="0" width="6" height="8" fill="#555" />
              <path d="M -11 20 A 11 11 0 0 1 11 20 Z" [class.alarm]="(view().hull <= view().hullMax * 0.35 || !!view().emergency) && !view().outcome" class="lamp" />
            </g>

            <!-- Damage -->
            @if (damage() !== 'fine') {
              @for (x of [430, 650]; track x) {
                <g class="sparks" [attr.transform]="'translate(' + (x + 4) + ' 44)'">
                  <path d="M0 0 l-8 10 M0 0 l3 12 M0 0 l9 8 M0 0 l-2 14" stroke="#ffe066" stroke-width="2" />
                </g>
              }
            }
            @if (damage() === 'cracks' || damage() === 'fire') {
              <path d="M150 70 l8 18 l-6 10 l10 16 l-4 14 l8 12" stroke="#0c0e14" stroke-width="3" fill="none" />
              <path d="M700 160 l-10 12 l6 9 l-8 14" stroke="#0c0e14" stroke-width="3" fill="none" />
              <g transform="translate(300 31)">
                <ellipse class="jet" cx="0" cy="0" rx="14" ry="5" />
              </g>
            }
            @if (damage() === 'fire') {
              @for (x of [44, 345, 748]; track x) {
                <g [attr.transform]="'translate(' + x + ' 252)'">
                  <g class="flame">
                    <path d="M0 0 C -14 -6 -8 -22 -2 -30 C 0 -20 8 -22 6 -34 C 18 -22 16 -6 0 0 Z" fill="#ff6b3d" />
                    <path d="M0 0 C -6 -4 -4 -12 0 -18 C 2 -12 8 -10 4 -2 Z" fill="#ffe066" />
                  </g>
                </g>
              }
            }

            <!-- Floor -->
            <rect y="252" width="800" height="68" fill="#151821" />
            <rect y="252" width="800" height="4" fill="#3a4152" />
            @for (x of rivets; track x) {
              <line [attr.x1]="x - 30" y1="258" [attr.x2]="x - 50" y2="320" stroke="#232836" stroke-width="2" />
            }

            <!-- The Chief on his crate -->
            <g transform="translate(95 252)">
              <rect x="-34" y="-20" width="68" height="20" fill="#6b4a2b" />
              <line x1="-34" y1="-10" x2="34" y2="-10" stroke="#4a321c" stroke-width="2" />
              <g transform="translate(0 -20)">
                <g class="chief" [attr.data-mood]="view().chief.mood" data-testid="engine-chief">
                  <g transform="scale(1.35)">
                    <rect x="-12" y="-20" width="9" height="20" fill="#3b2a1d" />
                    <rect x="3" y="-20" width="9" height="20" fill="#3b2a1d" />
                    <ellipse cx="-8" cy="-1" rx="8" ry="3" fill="#1a1410" />
                    <ellipse cx="8" cy="-1" rx="8" ry="3" fill="#1a1410" />
                    <ellipse cx="0" cy="-38" rx="20" ry="22" fill="#8a5a2b" />
                    <line x1="-10" y1="-58" x2="-8" y2="-28" stroke="#5e3b1a" stroke-width="3" />
                    <line x1="10" y1="-58" x2="8" y2="-28" stroke="#5e3b1a" stroke-width="3" />
                    <rect x="-7" y="-36" width="14" height="10" rx="2" fill="#6d4520" />
                    <!-- left arm on hip -->
                    <path d="M -18 -50 q -12 8 -6 20" stroke="#e8b98a" stroke-width="6" fill="none" stroke-linecap="round" />
                    <!-- head -->
                    <circle cy="-70" r="14" fill="#e8b98a" />
                    <path d="M -15 -76 q 15 -16 30 0 z" fill="#2d3e50" />
                    <rect x="-16" y="-78" width="32" height="4" rx="2" fill="#22303e" />
                    <circle cx="-6" cy="-81" r="5" fill="#7cb8ff" fill-opacity="0.6" stroke="#d4a24c" stroke-width="2" />
                    <circle cx="6" cy="-81" r="5" fill="#7cb8ff" fill-opacity="0.6" stroke="#d4a24c" stroke-width="2" />
                    <g class="eyes">
                      <circle cx="-5" cy="-70" r="2" fill="#1a1a1a" />
                      <circle cx="5" cy="-70" r="2" fill="#1a1a1a" />
                    </g>
                    <path
                      d="M0 -64 C -6 -69 -14 -67 -18 -61 C -14 -63 -8 -62 0 -60 C 8 -62 14 -63 18 -61 C 14 -67 6 -69 0 -64 Z"
                      fill="#c0662b"
                    />
                    @switch (view().chief.mood) {
                      @case ('shouting') {
                        <ellipse cy="-56" rx="4" ry="3" fill="#3a1010" />
                      }
                      @case ('panic') {
                        <ellipse cy="-55" rx="4" ry="4.5" fill="#3a1010" />
                        <path class="drop" d="M 15 -78 q 3 5 0 7 q -3 -2 0 -7" fill="#9fd8ff" />
                      }
                      @case ('cheer') {
                        <path d="M -5 -57 q 5 5 10 0" stroke="#3a1010" stroke-width="2" fill="none" />
                      }
                      @case ('gloom') {
                        <path d="M -5 -54 q 5 -4 10 0" stroke="#3a1010" stroke-width="2" fill="none" />
                        <g class="cloud">
                          <ellipse cx="0" cy="-104" rx="16" ry="7" fill="#6b7389" />
                          <line x1="-6" y1="-97" x2="-8" y2="-90" stroke="#9fd8ff" stroke-width="1.5" />
                          <line x1="4" y1="-97" x2="2" y2="-90" stroke="#9fd8ff" stroke-width="1.5" />
                        </g>
                      }
                      @default {
                        <line x1="-4" y1="-56" x2="4" y2="-56" stroke="#3a1010" stroke-width="2" />
                      }
                    }
                    <!-- right arm and the giant wrench -->
                    <path d="M 18 -50 q 10 2 12 -8" stroke="#e8b98a" stroke-width="6" fill="none" stroke-linecap="round" />
                    <g transform="translate(30 -58)">
                      <g class="wrench">
                        <rect x="-2.5" y="-40" width="5" height="44" rx="2" fill="#9aa3b5" />
                        <path d="M -9 -40 a 9 9 0 1 1 18 0 l -4 0 l 0 -6 l -10 0 l 0 6 z" fill="#9aa3b5" />
                      </g>
                    </g>
                  </g>
                </g>
              </g>
            </g>

            <!-- The crew at their consoles -->
            @for (st of stations(); track st.crew.userId) {
              <g [attr.transform]="'translate(' + st.x + ' 252) scale(' + st.scale + ')'">
                  <g
                    class="mate"
                    [attr.data-state]="st.state"
                    [class.jump]="st.jump"
                    [attr.aria-label]="st.crew.displayName"
                    data-testid="engine-crewmate"
                  >
                    <g class="body">
                      <rect x="-13" y="-56" width="26" height="34" rx="9" fill="#3b4a6b" />
                      <rect x="-8" y="-50" width="16" height="10" rx="2" fill="#2e3a55" />
                      <circle cy="-66" r="11" [attr.fill]="st.skin" />
                      <path d="M -12 -68 a 12 12 0 0 1 24 0 z" [attr.fill]="st.colour" />
                      <rect x="-14" y="-69" width="28" height="3" rx="1.5" [attr.fill]="st.colour" />
                      @if (st.state === 'offline') {
                        <line x1="-6" y1="-64" x2="-2" y2="-64" stroke="#1a1a1a" stroke-width="1.5" />
                        <line x1="2" y1="-64" x2="6" y2="-64" stroke="#1a1a1a" stroke-width="1.5" />
                        <text class="zzz" x="12" y="-80">z</text>
                      } @else {
                        <circle cx="-4" cy="-64" [attr.r]="st.state === 'hurry' ? 2.4 : 1.6" fill="#1a1a1a" />
                        <circle cx="4" cy="-64" [attr.r]="st.state === 'hurry' ? 2.4 : 1.6" fill="#1a1a1a" />
                      }
                      @if (st.state === 'hurry') {
                        <ellipse cy="-59" rx="2.5" ry="2" fill="#3a1010" />
                        <path class="drop" d="M 12 -72 q 3 5 0 7 q -3 -2 0 -7" fill="#9fd8ff" />
                        <path class="drop late" d="M -12 -70 q 3 5 0 7 q -3 -2 0 -7" fill="#9fd8ff" />
                      } @else if (st.jump) {
                        <path d="M -4 -60 q 4 4 8 0" stroke="#3a1010" stroke-width="1.5" fill="none" />
                      } @else {
                        <line x1="-3" y1="-59" x2="3" y2="-59" stroke="#3a1010" stroke-width="1.3" />
                      }
                    </g>
                    @if (st.jump) {
                      <path d="M -12 -50 l -8 -16 M 12 -50 l 8 -16" [attr.stroke]="st.skin" stroke-width="5" stroke-linecap="round" />
                    } @else {
                      <g transform="translate(-12 -50)"><g class="arm"><path d="M0 0 l -4 18" [attr.stroke]="st.skin" stroke-width="5" stroke-linecap="round" /></g></g>
                      <g transform="translate(12 -50)"><g class="arm right"><path d="M0 0 l 4 18" [attr.stroke]="st.skin" stroke-width="5" stroke-linecap="round" /></g></g>
                    }
                    <!-- console in front -->
                    <path d="M -26 -28 L 26 -28 L 22 -32 L -22 -32 Z" fill="#4c5568" />
                    <rect x="-26" y="-28" width="52" height="28" rx="2" fill="#363d4d" />
                    <rect x="-20" y="-24" width="40" height="7" rx="1.5" class="screen" />
                    <circle cx="-12" cy="-9" r="2.5" class="blink" fill="#7cf5c4" />
                    <circle cx="0" cy="-9" r="2.5" class="blink b2" fill="#ffb454" />
                    <circle cx="12" cy="-9" r="2.5" class="blink b3" fill="#7cb8ff" />
                    @if (st.timer !== null) {
                      <rect x="-22" y="-92" width="44" height="5" rx="2.5" fill="rgba(0,0,0,0.45)" />
                      <rect x="-22" y="-92" [attr.width]="44 * st.timer" height="5" rx="2.5" [attr.fill]="st.timer < 0.3 ? '#ff6b7a' : '#ffb454'" />
                    }
                    @if (st.me) {
                      <path class="you" d="M -5 -104 L 5 -104 L 0 -97 Z" fill="#7cf5c4" />
                    }
                  </g>
                <text y="17" text-anchor="middle" class="name" [class.me]="st.me">{{ st.crew.displayName }}</text>
              </g>
            }

            @if (view().outcome?.result === 'defeat') {
              <g class="flood">
                <rect x="0" y="150" width="800" height="200" fill="#1f5f8f" fill-opacity="0.55" />
                @for (b of bubbles; track $index) {
                  <circle class="bubble-up" [attr.cx]="b.x" cy="310" [attr.r]="b.r" [style.animation-delay.s]="b.d" />
                }
              </g>
            }
          </g>
        </g>

        @if (view().outcome?.result === 'victory') {
          @for (c of confetti; track $index) {
            <g [attr.transform]="'translate(' + c.x + ' 0)'">
              <rect class="confetti" x="-3" y="-10" width="6" height="10" [attr.fill]="c.c" [style.animation-delay.s]="c.d" />
            </g>
          }
        }
        @if (view().emergency) {
          <rect class="wash" width="800" height="320" fill="#ff3b4e" />
        }
        @for (n of [damageTaken()]; track n) {
          @if (n > baselineDamage) {
            <rect class="hit" width="800" height="320" fill="#ff3b4e" />
          }
        }
      </svg>

      <svg class="voyage" viewBox="0 0 800 44" role="img" [attr.aria-label]="'Voyage ' + voyagePercent() + '% of the way to port'">
        <line x1="30" y1="28" x2="760" y2="28" stroke="#3a4560" stroke-width="3" stroke-dasharray="6 6" />
        <line x1="30" y1="28" [attr.x2]="30 + 730 * voyage()" y2="28" stroke="#7cf5c4" stroke-width="3" />
        @for (k of [1, 2, 3]; track k) {
          <line [attr.x1]="30 + (730 * k) / 4" y1="21" [attr.x2]="30 + (730 * k) / 4" y2="35" stroke="#5a6684" stroke-width="2" />
        }
        <g transform="translate(772 28)">
          <rect x="-3" y="-22" width="6" height="22" fill="#f1f1f1" />
          <rect x="-3" y="-16" width="6" height="4" fill="#ff6b7a" />
          <circle cy="-24" r="3" fill="#ffe066" />
        </g>
        <g class="ship-pos" [style.transform]="'translate(' + (30 + 730 * voyage()) + 'px, 0px)'">
          <g class="ship">
            <path d="M -16 20 L 16 20 L 11 30 L -11 30 Z" fill="#c0662b" />
            <rect x="-8" y="12" width="12" height="8" fill="#d9d2bd" />
            <rect x="5" y="6" width="5" height="14" fill="#444" />
            <circle class="smoke" cx="8" cy="3" r="3" fill="#8a91a3" />
          </g>
        </g>
      </svg>
    </div>
  `,
  styles: `
    .scene {
      position: relative;
      border-radius: 14px;
      overflow: hidden;
      background: #10131b;
      border: 1px solid rgba(255, 255, 255, 0.08);
    }
    svg {
      display: block;
      width: 100%;
      height: auto;
    }
    .voyage {
      background: #0d1018;
    }
    .bubble {
      position: absolute;
      left: 2%;
      top: 4%;
      max-width: 50%;
      margin: 0;
      padding: 0.5rem 0.75rem;
      border-radius: 14px;
      background: #fff6e2;
      color: #2a1c08;
      font-size: clamp(0.78rem, 1.6vw, 0.95rem);
      line-height: 1.3;
      box-shadow: 0 6px 18px rgba(0, 0, 0, 0.45);
      display: grid;
      gap: 0.1rem;
      animation: pop 0.25s ease-out;
      z-index: 1;
    }
    .bubble::after {
      content: '';
      position: absolute;
      left: 22%;
      bottom: -9px;
      border: 10px solid transparent;
      border-bottom: 0;
      border-top-color: #fff6e2;
    }
    .bubble strong {
      font-size: 0.72em;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: #9a5a17;
    }
    .bubble[data-mood='panic'] {
      background: #ffe1e1;
      animation: pop 0.25s ease-out, jitter 0.25s linear infinite;
    }
    .bubble[data-mood='panic']::after {
      border-top-color: #ffe1e1;
    }
    @media (max-width: 560px) {
      .bubble {
        position: static;
        max-width: none;
        border-radius: 0;
        box-shadow: none;
      }
      .bubble::after {
        display: none;
      }
    }

    text.tiny {
      font: 700 7px var(--mono, monospace);
      fill: #4a3a1a;
    }
    text.name {
      font: 600 15px system-ui, sans-serif;
      fill: #c9d1e6;
    }
    text.name.me {
      fill: #7cf5c4;
      font-weight: 800;
    }
    text.zzz {
      font: 700 12px system-ui, sans-serif;
      fill: #c9d1e6;
      animation: zzz 2.4s ease-in-out infinite;
    }

    .rock {
      animation: rock 6s ease-in-out infinite;
      transform-origin: 400px 320px;
    }
    .rock.rough {
      animation-duration: 2.6s;
      animation-name: rock-hard;
    }
    .rock.calm {
      animation-duration: 9s;
    }
    .shake {
      animation: shake 0.45s linear;
    }
    .wash {
      pointer-events: none;
      animation: wash 0.8s ease-in-out infinite alternate;
    }
    @keyframes wash {
      from {
        opacity: 0.04;
      }
      to {
        opacity: 0.28;
      }
    }
    .hit {
      opacity: 0;
      animation: hit 0.5s ease-out;
      pointer-events: none;
    }

    .puff {
      fill: rgba(230, 235, 245, 0.55);
      animation: puff 3.2s ease-out infinite;
      transform-box: fill-box;
      transform-origin: center;
    }
    .waves {
      animation: waves 6s linear infinite;
    }
    .waves.fast {
      animation-duration: 1.6s;
    }
    .beam {
      animation: beam 2s ease-in-out infinite;
    }
    .needle {
      transition: transform 0.6s cubic-bezier(0.3, 1.6, 0.5, 1);
    }
    .wobble {
      animation: wobble 0.5s ease-in-out infinite alternate;
    }
    .wobble.idle {
      animation-duration: 3s;
    }
    .lamp {
      fill: #5a1a20;
    }
    .lamp.alarm {
      animation: alarm 0.6s steps(2) infinite;
    }
    .sparks {
      animation: flicker 0.35s steps(2) infinite;
    }
    .jet {
      fill: rgba(235, 240, 250, 0.7);
      animation: jet 0.8s ease-out infinite;
      transform-box: fill-box;
      transform-origin: left center;
    }
    .flame {
      animation: flame 0.5s ease-in-out infinite alternate;
    }

    .chief {
      animation: bob 3s ease-in-out infinite;
    }
    .chief .wrench {
      animation: none;
    }
    .chief[data-mood='shouting'] .wrench {
      animation: wave 0.5s ease-in-out infinite alternate;
    }
    .chief[data-mood='panic'] {
      animation: jitter 0.18s linear infinite;
    }
    .chief[data-mood='panic'] .wrench {
      animation: wave 0.2s ease-in-out infinite alternate;
    }
    .chief[data-mood='cheer'] {
      animation: dance 0.7s ease-in-out infinite alternate;
    }
    .chief[data-mood='cheer'] .wrench {
      animation: twirl 1.4s linear infinite;
    }
    .chief[data-mood='gloom'] {
      animation: slump 4s ease-in-out infinite;
    }
    .cloud {
      animation: bob 2s ease-in-out infinite;
    }

    .mate {
      transition: opacity 0.3s ease;
    }
    .mate .body {
      animation: bob 3.4s ease-in-out infinite;
    }
    .mate[data-state='busy'] .arm {
      animation: tap 0.35s ease-in-out infinite alternate;
    }
    .mate[data-state='busy'] .arm.right {
      animation-delay: 0.17s;
    }
    .mate[data-state='hurry'] .body {
      animation: jitter 0.2s linear infinite;
    }
    .mate[data-state='hurry'] .arm {
      animation: tap 0.15s ease-in-out infinite alternate;
    }
    .mate[data-state='offline'] {
      opacity: 0.35;
    }
    .mate[data-state='offline'] .body {
      animation: none;
      transform: translateY(3px) rotate(-6deg);
    }
    .mate.jump {
      animation: jump 0.6s ease-out;
    }
    .screen {
      fill: #1d2a2b;
    }
    .mate[data-state='busy'] .screen {
      fill: #2c8a62;
    }
    .mate[data-state='hurry'] .screen {
      animation: alarm 0.4s steps(2) infinite;
    }
    .blink {
      animation: blink 1.6s steps(2) infinite;
    }
    .blink.b2 {
      animation-delay: 0.5s;
    }
    .blink.b3 {
      animation-delay: 1.1s;
    }
    .drop {
      animation: drop 0.9s ease-in infinite;
    }
    .drop.late {
      animation-delay: 0.45s;
    }
    .you {
      animation: bob 1.2s ease-in-out infinite;
    }

    .flood {
      animation: flood 2.5s ease-out both;
    }
    .bubble-up {
      fill: rgba(200, 235, 255, 0.6);
      animation: rise 2.6s ease-in infinite;
    }
    .confetti {
      animation: fall 2.8s linear infinite;
    }
    .ship-pos {
      transition: transform 0.8s ease;
    }
    .ship {
      animation: bob 1.8s ease-in-out infinite;
    }
    .smoke {
      animation: puff 2s ease-out infinite;
      transform-box: fill-box;
      transform-origin: center;
    }

    @keyframes pop {
      from {
        transform: scale(0.9);
        opacity: 0;
      }
    }
    @keyframes rock {
      0%,
      100% {
        transform: rotate(-0.4deg);
      }
      50% {
        transform: rotate(0.4deg);
      }
    }
    @keyframes rock-hard {
      0%,
      100% {
        transform: rotate(-1.4deg);
      }
      50% {
        transform: rotate(1.4deg);
      }
    }
    @keyframes shake {
      0%,
      100% {
        transform: translate(0, 0);
      }
      20% {
        transform: translate(-6px, 2px);
      }
      40% {
        transform: translate(5px, -2px);
      }
      60% {
        transform: translate(-4px, 1px);
      }
      80% {
        transform: translate(3px, 0);
      }
    }
    @keyframes hit {
      0% {
        opacity: 0.35;
      }
      100% {
        opacity: 0;
      }
    }
    @keyframes puff {
      0% {
        transform: translateY(0) scale(0.4);
        opacity: 0;
      }
      20% {
        opacity: 0.8;
      }
      100% {
        transform: translateY(-26px) scale(1.8);
        opacity: 0;
      }
    }
    @keyframes waves {
      to {
        transform: translateX(-40px);
      }
    }
    @keyframes beam {
      0%,
      100% {
        opacity: 0.2;
      }
      50% {
        opacity: 0.85;
      }
    }
    @keyframes wobble {
      from {
        transform: rotate(-40deg);
      }
      to {
        transform: rotate(55deg);
      }
    }
    @keyframes alarm {
      0% {
        fill: #ff3b4e;
      }
      100% {
        fill: #5a1a20;
      }
    }
    @keyframes flicker {
      0% {
        opacity: 1;
      }
      100% {
        opacity: 0;
      }
    }
    @keyframes jet {
      from {
        transform: scaleX(0.4);
        opacity: 0.9;
      }
      to {
        transform: scaleX(2.2);
        opacity: 0;
      }
    }
    @keyframes flame {
      from {
        transform: scale(1, 1);
      }
      to {
        transform: scale(1.12, 1.25);
      }
    }
    @keyframes bob {
      0%,
      100% {
        transform: translateY(0);
      }
      50% {
        transform: translateY(-2px);
      }
    }
    @keyframes jitter {
      0%,
      100% {
        transform: translate(0, 0);
      }
      25% {
        transform: translate(-1.5px, 0.5px);
      }
      75% {
        transform: translate(1.5px, -0.5px);
      }
    }
    @keyframes wave {
      from {
        transform: rotate(-25deg);
      }
      to {
        transform: rotate(20deg);
      }
    }
    @keyframes twirl {
      to {
        transform: rotate(360deg);
      }
    }
    @keyframes dance {
      from {
        transform: translateY(0) rotate(-5deg);
      }
      to {
        transform: translateY(-8px) rotate(5deg);
      }
    }
    @keyframes slump {
      0%,
      100% {
        transform: translateY(2px) scaleY(0.97);
      }
      50% {
        transform: translateY(3px) scaleY(0.95);
      }
    }
    @keyframes tap {
      from {
        transform: rotate(0deg);
      }
      to {
        transform: rotate(-18deg);
      }
    }
    @keyframes jump {
      0%,
      100% {
        transform: translateY(0);
      }
      40% {
        transform: translateY(-16px);
      }
      70% {
        transform: translateY(2px);
      }
    }
    @keyframes blink {
      0% {
        opacity: 1;
      }
      100% {
        opacity: 0.25;
      }
    }
    @keyframes drop {
      from {
        transform: translateY(0);
        opacity: 1;
      }
      to {
        transform: translateY(12px);
        opacity: 0;
      }
    }
    @keyframes zzz {
      0%,
      100% {
        transform: translate(0, 0);
        opacity: 0.3;
      }
      50% {
        transform: translate(4px, -6px);
        opacity: 1;
      }
    }
    @keyframes flood {
      from {
        transform: translateY(180px);
      }
    }
    @keyframes rise {
      from {
        transform: translateY(0);
        opacity: 0.9;
      }
      to {
        transform: translateY(-160px);
        opacity: 0;
      }
    }
    @keyframes fall {
      from {
        transform: translateY(-10px) rotate(0deg);
      }
      to {
        transform: translateY(340px) rotate(540deg);
      }
    }

    @media (prefers-reduced-motion: reduce) {
      :host *,
      :host *::after {
        animation: none !important;
        transition: none !important;
      }
    }
  `,
})
export class EngineSceneComponent implements OnDestroy {
  readonly view = input.required<EngineView>();
  readonly meId = input<string | null>(null);
  /** Order time left per player (0–1); players without an order are absent. */
  readonly timers = input<Record<string, number>>({});

  protected readonly steam = STEAM;
  protected readonly confetti = CONFETTI;
  protected readonly bubbles = BUBBLES;
  protected readonly rivets = RIVETS;
  protected readonly shaking = signal(false);
  /** Players who just helped finish an order (done on their panel, or it was theirs). */
  protected readonly cheering = signal<ReadonlySet<string>>(new Set());
  /** Damage when this screen opened: only later damage flashes. */
  protected baselineDamage = Number.POSITIVE_INFINITY;
  private lastDamage: number | null = null;
  private readonly lastTotals = new Map<string, number>();
  private shakeTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly cheerTimers = new Map<string, ReturnType<typeof setTimeout>>();

  protected readonly damageTaken = computed(() => this.view().hullMax - this.view().hull);

  protected readonly damage = computed<Damage>(() => {
    const share = this.view().hull / this.view().hullMax;
    if (share > 0.7) return 'fine';
    if (share > 0.35) return 'sparks';
    if (share > 0.15) return 'cracks';
    return 'fire';
  });

  /** −110° (empty) to +110° (full hull). */
  protected readonly hullAngle = computed(() => -110 + 220 * (this.view().hull / this.view().hullMax));

  /** How far across the voyage the ship is, 0–1. */
  protected readonly voyage = computed(() => {
    const v = this.view();
    if (v.outcome?.result === 'victory') return 1;
    const inShift = v.phase === 'running' && v.target > 0 ? Math.min(1, v.progress / v.target) : 0;
    return Math.min(1, (v.shift - 1 + inShift) / v.shiftsTotal);
  });
  protected readonly voyagePercent = computed(() => Math.round(this.voyage() * 100));

  protected readonly stations = computed<Station[]>(() => {
    const v = this.view();
    const timers = this.timers();
    const n = Math.max(1, v.crew.length);
    const spacing = 570 / n;
    const scale = Math.min(1.3, spacing / 72);
    const cheering = this.cheering();
    return v.crew.map((crew, i) => {
      const timer = timers[crew.userId] ?? null;
      const state: CrewState = !crew.online
        ? 'offline'
        : timer === null || v.phase !== 'running' || v.paused
          ? 'idle'
          : timer < 0.3
            ? 'hurry'
            : 'busy';
      return {
        crew,
        x: 210 + spacing * (i + 0.5),
        scale,
        colour: CREW_COLOURS[i % CREW_COLOURS.length]!,
        skin: SKIN[i % SKIN.length]!,
        state,
        timer: v.phase === 'running' ? timer : null,
        jump: cheering.has(crew.userId) && crew.online,
        me: crew.userId === this.meId(),
      };
    });
  });

  protected readonly label = computed(() => {
    const v = this.view();
    const online = v.crew.filter((c) => c.online).length;
    return `The engine room: hull ${v.hull} of ${v.hullMax}, ${online} of ${v.crew.length} crew at their stations.`;
  });

  constructor() {
    effect(() => {
      const damage = this.damageTaken();
      if (this.lastDamage === null) {
        this.baselineDamage = damage;
      } else if (damage > this.lastDamage) {
        this.shake();
      }
      this.lastDamage = damage;
    });
    effect(() => {
      for (const c of this.view().crew) {
        const total = c.stats.done + c.stats.relayed;
        const last = this.lastTotals.get(c.userId);
        if (last !== undefined && total > last) this.cheer(c.userId);
        this.lastTotals.set(c.userId, total);
      }
    });
  }

  ngOnDestroy(): void {
    if (this.shakeTimer) clearTimeout(this.shakeTimer);
    for (const t of this.cheerTimers.values()) clearTimeout(t);
  }

  private cheer(userId: string): void {
    const old = this.cheerTimers.get(userId);
    if (old) clearTimeout(old);
    this.cheering.update((s) => new Set(s).add(userId));
    this.cheerTimers.set(
      userId,
      setTimeout(() => {
        this.cheerTimers.delete(userId);
        this.cheering.update((s) => {
          const next = new Set(s);
          next.delete(userId);
          return next;
        });
      }, 900),
    );
  }

  private shake(): void {
    this.shaking.set(false);
    if (this.shakeTimer) clearTimeout(this.shakeTimer);
    // Next frame, so the class comes back and the animation restarts.
    this.shakeTimer = setTimeout(() => {
      this.shaking.set(true);
      this.shakeTimer = setTimeout(() => this.shaking.set(false), 500);
    }, 16);
  }
}
