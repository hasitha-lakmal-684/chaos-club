import { ChangeDetectionStrategy, Component, computed, effect, input, signal, untracked, type OnDestroy } from '@angular/core';
import type { LaunchCrewView, LaunchView } from '@chaos-club/shared-contracts';

/** Headset colour per seat, so each player is recognisable in the scene. */
export const DESK_COLOURS = ['#7cb8ff', '#7cf5c4', '#ffb454', '#ff6b7a', '#ff9bd2', '#c6a3ff', '#ffe066', '#9be07c'];
const SKIN = ['#f1c27d', '#8d5524', '#e0ac69', '#c68642', '#ffdbac', '#a26a42', '#f5cfa0', '#6b4226'];
const HAIR = ['#2b1d14', '#0f0f0f', '#7a4b22', '#c9a15b', '#3b2a1d', '#5c3317', '#1d1d2b', '#8e3b2b'];

/** How much trouble the office is in; each stage adds to the ones before it. */
type Damage = 'fine' | 'warn' | 'smoke' | 'fire';
type DeskState = 'idle' | 'busy' | 'hurry' | 'offline';

interface Desk {
  crew: LaunchCrewView;
  x: number;
  scale: number;
  colour: string;
  skin: string;
  hair: string;
  state: DeskState;
  timer: number | null;
  jump: boolean;
  me: boolean;
}

/** The sky through the window, by act: evening, night, the small hours, dawn. */
const SKIES: [string, string][] = [
  ['#3b3b6e', '#e08a5a'],
  ['#0d1430', '#26346a'],
  ['#05081a', '#121a3a'],
  ['#2a3a6e', '#ffb98a'],
];
/** The wall clock, by act. */
const CLOCK = [
  { h: 18, m: 0 },
  { h: 23, m: 0 },
  { h: 3, m: 0 },
  { h: 6, m: 0 },
];
const SKYLINE = [
  { x: 36, w: 26, h: 52 },
  { x: 64, w: 18, h: 78 },
  { x: 84, w: 30, h: 40 },
  { x: 116, w: 22, h: 92 },
  { x: 140, w: 34, h: 58 },
  { x: 176, w: 20, h: 70 },
  { x: 198, w: 30, h: 46 },
  { x: 230, w: 22, h: 84 },
];
const STARS = Array.from({ length: 14 }, (_, i) => ({ x: 40 + ((i * 53) % 210), y: 40 + ((i * 29) % 50), d: (i % 5) * 0.6 }));
const CONFETTI = Array.from({ length: 28 }, (_, i) => ({
  x: 20 + ((i * 113) % 760),
  d: (i % 9) * 0.35,
  c: DESK_COLOURS[i % DESK_COLOURS.length]!,
}));
const LEDS = Array.from({ length: 18 }, (_, i) => ({ row: Math.floor(i / 3), col: i % 3, d: ((i * 37) % 10) / 10 }));

/**
 * The launch-night war room: a window on the city, the status page on the wall, the server rack,
 * the CTO pacing with a coffee, and one desk per player. Purely visual: no rules, no AI. As uptime
 * drops the status page turns amber then red, the rack smokes, then catches fire. The incident
 * spins the beacon; the pager storm makes every pager flash; victory brings the sunrise.
 */
@Component({
  selector: 'cc-launch-scene',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="scene" [attr.data-damage]="damage()" [attr.data-phase]="view().phase" data-testid="launch-scene">
      @if (view().speaker.line) {
        <p class="bubble" [attr.data-mood]="view().speaker.mood" aria-live="polite" data-testid="launch-bubble">
          <strong>{{ view().speaker.name }}</strong>
          <span>{{ view().speaker.line }}</span>
        </p>
      }
      <svg viewBox="0 0 800 320" role="img" [attr.aria-label]="label()">
        <defs>
          <linearGradient id="ln-sky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" [attr.stop-color]="sky()[0]" />
            <stop offset="1" [attr.stop-color]="sky()[1]" />
          </linearGradient>
          <linearGradient id="ln-wall" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stop-color="#232a3a" />
            <stop offset="1" stop-color="#1a1f2c" />
          </linearGradient>
          <clipPath id="ln-window"><rect x="30" y="24" width="230" height="104" rx="4" /></clipPath>
        </defs>

        <g [class.shake]="shaking()" [class.dark]="view().outcome?.result === 'defeat'">
          <!-- Wall and floor -->
          <rect width="800" height="250" fill="url(#ln-wall)" />
          <rect y="250" width="800" height="70" fill="#141821" />
          <rect y="250" width="800" height="3" fill="#2d3546" />

          <!-- The window: the city through the night -->
          <g clip-path="url(#ln-window)">
            <rect x="30" y="24" width="230" height="104" fill="url(#ln-sky)" />
            @if (view().act <= 3 && view().outcome?.result !== 'victory') {
              @for (s of stars; track $index) {
                <circle class="star" [attr.cx]="s.x" [attr.cy]="s.y" r="1.2" fill="#fff" [style.animation-delay.s]="s.d" />
              }
              <circle cx="220" cy="58" r="12" fill="#f3efd8" [attr.opacity]="view().act >= 2 ? 1 : 0.35" />
            } @else {
              <circle class="sun" cx="150" cy="128" r="26" fill="#ffd27a" />
            }
            @for (b of skyline; track b.x) {
              <rect [attr.x]="b.x" [attr.y]="128 - b.h * 0.8" [attr.width]="b.w" [attr.height]="b.h * 0.8" fill="#0e1220" />
              @for (k of [0, 1, 2]; track k) {
                <rect
                  [attr.x]="b.x + 4 + (k % 2) * 8"
                  [attr.y]="128 - b.h * 0.8 + 6 + k * 10"
                  width="4"
                  height="5"
                  [attr.fill]="(b.x + k) % 3 === 0 ? '#ffe9a8' : '#2c3550'"
                />
              }
            }
          </g>
          <rect x="30" y="24" width="230" height="104" rx="4" fill="none" stroke="#3f4a63" stroke-width="5" />
          <line x1="145" y1="24" x2="145" y2="128" stroke="#3f4a63" stroke-width="3" />

          <!-- Wall clock -->
          <g transform="translate(286 52)">
            <circle r="17" fill="#e9e4d4" stroke="#55607a" stroke-width="3" />
            <line [attr.transform]="'rotate(' + clockAngles().h + ')'" y2="-8" stroke="#1d1d1d" stroke-width="2.5" stroke-linecap="round" />
            <line [attr.transform]="'rotate(' + clockAngles().m + ')'" y2="-12" stroke="#1d1d1d" stroke-width="1.6" stroke-linecap="round" />
            <circle r="2" fill="#1d1d1d" />
            <text y="30" text-anchor="middle" class="tiny">{{ clockText() }}</text>
          </g>

          <!-- The status page on the wall -->
          <g transform="translate(320 24)" data-testid="launch-status-page">
            <rect width="220" height="104" rx="6" fill="#0a0d14" stroke="#3f4a63" stroke-width="4" />
            @if (view().outcome?.result === 'defeat') {
              <text x="110" y="62" text-anchor="middle" class="big-code">503</text>
              <text x="110" y="84" text-anchor="middle" class="screen-small">Service Unavailable</text>
            } @else {
              <text x="12" y="20" class="screen-small">{{ view().product?.name ?? 'Platform · code freeze' }}</text>
              <circle cx="206" cy="15" r="5" [attr.fill]="statusColour()" [class.blinky]="!!view().incident && view().incident!.status === 'active'" />
              <text x="12" y="52" class="uptime-big" [attr.fill]="statusColour()">{{ uptimePercent() }}%</text>
              <text x="12" y="66" class="screen-small dim">uptime</text>
              <polyline
                [attr.points]="sparkline()"
                fill="none"
                [attr.stroke]="statusColour()"
                stroke-width="2"
                stroke-linejoin="round"
                transform="translate(96 28)"
              />
              @if (view().incident?.status === 'active') {
                <rect class="incident-banner" x="8" y="72" width="204" height="24" rx="4" fill="#ff3b4e" />
                <text x="110" y="89" text-anchor="middle" class="banner-text">INCIDENT</text>
              } @else if (view().storm) {
                <rect class="incident-banner" x="8" y="72" width="204" height="24" rx="4" fill="#ffb454" />
                <text x="110" y="89" text-anchor="middle" class="banner-text dark-text">PAGER STORM</text>
              } @else {
                <text x="12" y="90" class="screen-small dim">{{ statusLine() }}</text>
              }
            }
          </g>

          <!-- The server rack, with its beacon -->
          <g transform="translate(572 70)">
            <rect width="54" height="180" rx="3" fill="#2a303e" stroke="#3f4a63" stroke-width="2" />
            @for (u of [0, 1, 2, 3, 4, 5]; track u) {
              <rect x="5" [attr.y]="8 + u * 28" width="44" height="22" rx="2" fill="#1b202b" />
            }
            @for (l of leds; track $index) {
              <circle
                class="led"
                [class.busy]="view().phase === 'running' && !view().paused"
                [attr.cx]="14 + l.col * 12"
                [attr.cy]="19 + l.row * 28"
                r="2.4"
                [attr.fill]="damage() === 'fine' ? '#7cf5c4' : damage() === 'warn' ? '#ffb454' : '#ff6b7a'"
                [style.animation-delay.s]="l.d"
              />
            }
            <g transform="translate(27 -6)">
              <rect x="-7" y="-2" width="14" height="6" fill="#444b5c" />
              <path d="M -9 -2 A 9 9 0 0 1 9 -2 Z" class="beacon" [class.on]="alarm()" />
              @if (alarm()) {
                <g class="beam-spin"><path d="M 0 -6 L 60 -22 L 60 6 Z" fill="#ff3b4e" opacity="0.25" /></g>
              }
            </g>
            @if (damage() === 'smoke' || damage() === 'fire') {
              @for (k of [0, 1, 2]; track k) {
                <circle class="smoke" [attr.cx]="16 + k * 11" cy="0" r="7" [style.animation-delay.s]="k * 0.6" />
              }
            }
            @if (damage() === 'fire') {
              <g transform="translate(27 180)">
                <g class="flame">
                  <path d="M0 0 C -14 -6 -8 -22 -2 -30 C 0 -20 8 -22 6 -34 C 18 -22 16 -6 0 0 Z" fill="#ff6b3d" />
                  <path d="M0 0 C -6 -4 -4 -12 0 -18 C 2 -12 8 -10 4 -2 Z" fill="#ffe066" />
                </g>
              </g>
            }
          </g>

          <!-- Office life: a plant, the pizza stack, the coffee machine -->
          <g transform="translate(660 250)">
            <rect x="-10" y="-22" width="20" height="22" rx="3" fill="#8a5a3c" />
            <path d="M0 -22 C -18 -40 -14 -58 -2 -66 C -4 -50 4 -44 2 -22 Z M0 -22 C 16 -36 20 -50 12 -62 C 10 -46 6 -40 0 -22 Z" fill="#4f9a5a" />
          </g>
          <g transform="translate(720 250)">
            @for (k of pizzaBoxes(); track k) {
              <rect x="-24" [attr.y]="-8 - k * 8" width="48" height="7" rx="1" fill="#d9b382" stroke="#a17c4f" />
            }
          </g>
          <g transform="translate(770 250)">
            <rect x="-14" y="-46" width="28" height="46" rx="3" fill="#3a4152" />
            <rect x="-9" y="-40" width="18" height="10" rx="2" fill="#0a0d14" />
            <circle cx="0" cy="-35" r="2" [attr.fill]="view().phase === 'running' ? '#7cf5c4' : '#555'" />
            <rect x="-6" y="-16" width="12" height="12" rx="2" fill="#e9e4d4" />
          </g>

          <!-- The CTO (or the on-call lead), pacing with a coffee -->
          <g transform="translate(96 250)">
            <g class="cto" [attr.data-mood]="view().speaker.mood" data-testid="launch-cto">
              <g transform="scale(1.3)">
                <rect x="-10" y="-22" width="8" height="22" fill="#2b2f3a" />
                <rect x="2" y="-22" width="8" height="22" fill="#2b2f3a" />
                <ellipse cx="-6" cy="-1" rx="7" ry="3" fill="#e9e4d4" />
                <ellipse cx="6" cy="-1" rx="7" ry="3" fill="#e9e4d4" />
                <!-- hoodie -->
                <path d="M -15 -54 Q 0 -60 15 -54 L 13 -20 L -13 -20 Z" fill="#5b4bb7" />
                <rect x="-6" y="-38" width="12" height="7" rx="2" fill="#4a3c99" />
                <!-- head -->
                <circle cy="-68" r="12" fill="#c68642" />
                <path d="M -12 -70 Q -10 -84 0 -83 Q 12 -84 12 -70 Q 6 -76 -12 -70 Z" fill="#1d1d2b" />
                <rect x="-9" y="-71" width="7" height="5" rx="1.5" fill="none" stroke="#1d1d1d" stroke-width="1.2" />
                <rect x="2" y="-71" width="7" height="5" rx="1.5" fill="none" stroke="#1d1d1d" stroke-width="1.2" />
                <line x1="-2" y1="-69" x2="2" y2="-69" stroke="#1d1d1d" stroke-width="1.2" />
                @switch (view().speaker.mood) {
                  @case ('shouting') {
                    <ellipse cy="-60" rx="3.5" ry="3" fill="#3a1010" />
                    <path d="M 14 -52 l 14 -22" stroke="#c68642" stroke-width="5" stroke-linecap="round" />
                    <path d="M -14 -52 q -6 12 0 22" stroke="#c68642" stroke-width="5" fill="none" stroke-linecap="round" />
                  }
                  @case ('panic') {
                    <ellipse cy="-60" rx="3.5" ry="4" fill="#3a1010" />
                    <path d="M -14 -52 q -10 -12 -6 -24 M 14 -52 q 10 -12 6 -24" stroke="#c68642" stroke-width="5" fill="none" stroke-linecap="round" />
                    <path class="drop" d="M 14 -78 q 3 5 0 7 q -3 -2 0 -7" fill="#9fd8ff" />
                  }
                  @case ('cheer') {
                    <path d="M -5 -61 q 5 5 10 0" stroke="#3a1010" stroke-width="2" fill="none" />
                    <path d="M -14 -52 l -10 -22 M 14 -52 l 10 -22" stroke="#c68642" stroke-width="5" stroke-linecap="round" />
                  }
                  @case ('gloom') {
                    <path d="M -5 -58 q 5 -4 10 0" stroke="#3a1010" stroke-width="2" fill="none" />
                    <path d="M -14 -52 q -4 14 -2 26 M 14 -52 q 4 14 2 26" stroke="#c68642" stroke-width="5" fill="none" stroke-linecap="round" />
                    <g class="cloud">
                      <ellipse cx="0" cy="-104" rx="16" ry="7" fill="#6b7389" />
                      <line x1="-6" y1="-97" x2="-8" y2="-90" stroke="#9fd8ff" stroke-width="1.5" />
                      <line x1="4" y1="-97" x2="2" y2="-90" stroke="#9fd8ff" stroke-width="1.5" />
                    </g>
                  }
                  @default {
                    <line x1="-4" y1="-60" x2="4" y2="-60" stroke="#3a1010" stroke-width="2" />
                    <path d="M -14 -52 q -6 12 0 22" stroke="#c68642" stroke-width="5" fill="none" stroke-linecap="round" />
                    <path d="M 14 -52 q 8 8 4 18" stroke="#c68642" stroke-width="5" fill="none" stroke-linecap="round" />
                    <g class="mug">
                      <rect x="14" y="-38" width="9" height="11" rx="1.5" fill="#e9e4d4" />
                      <path d="M 23 -35 q 4 2 0 6" stroke="#e9e4d4" stroke-width="1.5" fill="none" />
                    </g>
                  }
                }
              </g>
            </g>
          </g>

          <!-- One desk per person on call -->
          @for (d of desks(); track d.crew.userId) {
            <g [attr.transform]="'translate(' + d.x + ' 250) scale(' + d.scale + ')'">
              <g class="desk" [attr.data-state]="d.state" [class.jump]="d.jump" [attr.aria-label]="d.crew.displayName" data-testid="launch-desk">
                <!-- chair and person -->
                <rect x="-12" y="-30" width="24" height="26" rx="5" fill="#2d3546" />
                <g class="person">
                  <rect x="-12" y="-52" width="24" height="26" rx="8" [attr.fill]="'#3b4a6b'" />
                  <g class="head">
                    <circle cy="-62" r="10" [attr.fill]="d.skin" />
                    <path d="M -10 -64 Q -9 -75 0 -74 Q 10 -75 10 -64 Q 4 -69 -10 -64 Z" [attr.fill]="d.hair" />
                    <!-- headset -->
                    <path d="M -11 -62 Q -11 -76 0 -76 Q 11 -76 11 -62" [attr.stroke]="d.colour" stroke-width="2.5" fill="none" />
                    <rect x="-13" y="-65" width="4" height="7" rx="1.5" [attr.fill]="d.colour" />
                    <path d="M -11 -59 q 2 6 8 5" [attr.stroke]="d.colour" stroke-width="1.5" fill="none" />
                    @if (d.state === 'offline') {
                      <line x1="-5" y1="-61" x2="-1" y2="-61" stroke="#1a1a1a" stroke-width="1.5" />
                      <line x1="2" y1="-61" x2="6" y2="-61" stroke="#1a1a1a" stroke-width="1.5" />
                      <text class="zzz" x="12" y="-76">z</text>
                    } @else {
                      <circle cx="-3.5" cy="-61" [attr.r]="d.state === 'hurry' ? 2.2 : 1.5" fill="#1a1a1a" />
                      <circle cx="3.5" cy="-61" [attr.r]="d.state === 'hurry' ? 2.2 : 1.5" fill="#1a1a1a" />
                    }
                    @if (d.state === 'hurry') {
                      <ellipse cy="-56" rx="2.4" ry="2" fill="#3a1010" />
                      <path class="drop" d="M 11 -70 q 3 5 0 7 q -3 -2 0 -7" fill="#9fd8ff" />
                    } @else if (d.jump) {
                      <path d="M -4 -57 q 4 4 8 0" stroke="#3a1010" stroke-width="1.5" fill="none" />
                    } @else if (d.state === 'busy') {
                      <ellipse cy="-56" rx="2" ry="1.6" fill="#3a1010" />
                    } @else {
                      <line x1="-3" y1="-56" x2="3" y2="-56" stroke="#3a1010" stroke-width="1.3" />
                    }
                  </g>
                  @if (d.jump) {
                    <path d="M -11 -48 l -8 -16 M 11 -48 l 8 -16" [attr.stroke]="d.skin" stroke-width="4.5" stroke-linecap="round" />
                  } @else {
                    <g class="typing"><path d="M -11 -46 l 4 14 M 11 -46 l -4 14" [attr.stroke]="d.skin" stroke-width="4.5" stroke-linecap="round" /></g>
                  }
                </g>
                <!-- desk, monitor and pager -->
                <rect x="-30" y="-28" width="60" height="5" rx="1.5" fill="#6b5a48" />
                <rect x="-26" y="-23" width="4" height="23" fill="#4a3d31" />
                <rect x="22" y="-23" width="4" height="23" fill="#4a3d31" />
                <g transform="translate(-24 -52)">
                  <rect width="20" height="15" rx="1.5" fill="#0a0d14" stroke="#4b556b" stroke-width="1.5" />
                  <g class="code" [class.busy]="d.state === 'busy' || d.state === 'hurry'">
                    <rect x="3" y="3" width="10" height="1.6" [attr.fill]="d.colour" />
                    <rect x="5" y="6" width="12" height="1.6" fill="#7cf5c4" />
                    <rect x="3" y="9" width="8" height="1.6" fill="#ffb454" />
                  </g>
                  <rect x="8" y="15" width="4" height="4" fill="#4b556b" />
                </g>
                <rect x="14" y="-33" width="9" height="5" rx="1" class="pager" [class.ringing]="!!view().storm && d.state !== 'offline'" />
                @if (d.timer !== null) {
                  <rect x="-22" y="-90" width="44" height="5" rx="2.5" fill="rgba(0,0,0,0.45)" />
                  <rect x="-22" y="-90" [attr.width]="44 * d.timer" height="5" rx="2.5" [attr.fill]="d.timer < 0.3 ? '#ff6b7a' : '#7cb8ff'" />
                }
                @if (d.me) {
                  <path class="you" d="M -5 -99 L 5 -99 L 0 -93 Z" fill="#7cf5c4" />
                }
              </g>
              <text y="14" text-anchor="middle" class="name" [class.me]="d.me">{{ d.crew.displayName }}</text>
              <text y="25" text-anchor="middle" class="role">{{ d.crew.role }}</text>
            </g>
          }
        </g>

        @if (view().outcome?.result === 'victory') {
          @for (c of confetti; track $index) {
            <g [attr.transform]="'translate(' + c.x + ' 0)'">
              <rect class="confetti" x="-3" y="-10" width="6" height="10" [attr.fill]="c.c" [style.animation-delay.s]="c.d" />
            </g>
          }
        }
        @if (view().incident?.status === 'active' && running()) {
          <rect class="wash slow" width="800" height="320" fill="#ff3b4e" />
        }
        @if (view().storm) {
          <rect class="wash" width="800" height="320" fill="#ffb454" />
        }
        @for (n of [damageTaken()]; track n) {
          @if (n > baselineDamage) {
            <rect class="hit" width="800" height="320" fill="#ff3b4e" />
          }
        }
      </svg>

      <svg class="timeline" viewBox="0 0 800 44" role="img" [attr.aria-label]="'The night is ' + nightPercent() + '% over'">
        <line x1="40" y1="26" x2="750" y2="26" stroke="#3a4560" stroke-width="3" stroke-dasharray="6 6" />
        <line x1="40" y1="26" [attr.x2]="40 + 710 * night()" y2="26" stroke="#7cb8ff" stroke-width="3" />
        @for (k of [0, 1, 2, 3]; track k) {
          <line [attr.x1]="40 + (710 * k) / 4" y1="19" [attr.x2]="40 + (710 * k) / 4" y2="33" stroke="#5a6684" stroke-width="2" />
          <text [attr.x]="40 + (710 * k) / 4 + 6" y="14" class="tiny" [class.now]="view().act === k + 1">{{ clockLabels[k] }}</text>
        }
        <g transform="translate(766 26)">
          <circle r="8" fill="#ffd27a" />
          @for (a of [0, 45, 90, 135, 180, 225, 270, 315]; track a) {
            <line [attr.transform]="'rotate(' + a + ')'" x1="11" x2="14" stroke="#ffd27a" stroke-width="2" />
          }
        </g>
        <g class="rocket-pos" [style.transform]="'translate(' + (40 + 710 * night()) + 'px, 0px)'">
          <g class="rocket" transform="translate(0 26) rotate(90)">
            <path d="M 0 -12 C 6 -6 6 4 4 8 L -4 8 C -6 4 -6 -6 0 -12 Z" fill="#e9e4d4" />
            <circle cy="-2" r="2.4" fill="#7cb8ff" />
            <path d="M -4 4 L -8 10 L -4 8 Z M 4 4 L 8 10 L 4 8 Z" fill="#ff6b7a" />
            <path class="exhaust" d="M -3 9 Q 0 18 3 9 Z" fill="#ffb454" />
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
    /* Above the room (never over the status page), with a tail towards the speaker on the left. */
    .bubble {
      position: relative;
      margin: 0.6rem 0.6rem 0.2rem;
      padding: 0.5rem 0.75rem;
      border-radius: 12px;
      background: rgba(250, 247, 238, 0.96);
      color: #1d1d1d;
      font-size: 0.85rem;
      line-height: 1.3;
      box-shadow: 0 6px 18px rgba(0, 0, 0, 0.35);
      display: grid;
      gap: 0.1rem;
      z-index: 1;
    }
    .bubble::after {
      content: '';
      position: absolute;
      left: 11%;
      bottom: -7px;
      border: 7px solid transparent;
      border-bottom: 0;
      border-top-color: rgba(250, 247, 238, 0.96);
    }
    .bubble strong {
      font-size: 0.7rem;
      color: #5b4bb7;
    }
    .bubble[data-mood='panic'] {
      background: #ffe1e1;
    }
    .bubble[data-mood='panic']::after {
      border-top-color: #ffe1e1;
    }
    .bubble[data-mood='cheer'] {
      background: #e3fff2;
    }
    .bubble[data-mood='cheer']::after {
      border-top-color: #e3fff2;
    }
    .tiny {
      font: 600 9px var(--mono), monospace;
      fill: #8e9ab5;
    }
    .tiny.now {
      fill: #7cb8ff;
    }
    .screen-small {
      font: 600 10px var(--mono), monospace;
      fill: #c8d4ee;
    }
    .screen-small.dim {
      fill: #6f7a94;
    }
    .uptime-big {
      font: 900 30px var(--mono), monospace;
    }
    .big-code {
      font: 900 52px var(--mono), monospace;
      fill: #ff3b4e;
    }
    .banner-text {
      font: 900 14px var(--mono), monospace;
      fill: #fff;
      letter-spacing: 0.2em;
    }
    .banner-text.dark-text {
      fill: #2a1c08;
    }
    .incident-banner {
      animation: pulse 0.9s ease-in-out infinite alternate;
    }
    .blinky {
      animation: pulse 0.5s ease-in-out infinite alternate;
    }
    .name {
      font: 700 11px var(--sans, system-ui), sans-serif;
      fill: #d6deef;
    }
    .name.me {
      fill: #7cf5c4;
    }
    .role {
      font: 600 8px var(--mono), monospace;
      fill: #7c88a3;
      text-transform: uppercase;
      letter-spacing: 0.08em;
    }
    .zzz {
      font: 700 10px var(--mono), monospace;
      fill: #9aa3b5;
      animation: float 2s ease-in-out infinite;
    }
    .star {
      animation: twinkle 3s ease-in-out infinite alternate;
    }
    .sun {
      animation: rise-sun 4s ease-out forwards;
    }
    .led {
      opacity: 0.55;
    }
    .led.busy {
      animation: blink 0.6s steps(2) infinite;
    }
    .beacon {
      fill: #6b2830;
    }
    .beacon.on {
      fill: #ff3b4e;
      animation: pulse 0.4s ease-in-out infinite alternate;
    }
    .beam-spin {
      animation: spin 1.2s linear infinite;
      transform-origin: 0 0;
    }
    .smoke {
      fill: #8a91a3;
      opacity: 0.7;
      animation: rise 2.6s ease-out infinite;
    }
    .flame {
      transform-origin: 0 0;
      animation: flicker 0.25s ease-in-out infinite alternate;
    }
    .pager {
      fill: #3a4152;
    }
    .pager.ringing {
      animation: ring 0.25s steps(2) infinite;
    }
    .desk .person {
      transition: transform 0.2s ease;
    }
    .desk[data-state='offline'] .person {
      transform: translateY(10px) rotate(-8deg);
      opacity: 0.6;
    }
    .desk.jump .person {
      animation: hop 0.5s ease-out;
    }
    .desk[data-state='busy'] .typing,
    .desk[data-state='hurry'] .typing {
      animation: type 0.3s steps(2) infinite;
    }
    .desk[data-state='hurry'] .head {
      animation: jitter 0.2s linear infinite;
    }
    .code.busy {
      animation: scroll 0.8s steps(3) infinite;
    }
    .you {
      animation: float 1.4s ease-in-out infinite;
    }
    .cto {
      animation: pace 6s ease-in-out infinite;
    }
    .cto[data-mood='panic'] {
      animation: jitter 0.18s linear infinite;
    }
    .cto[data-mood='cheer'] {
      animation: hop 0.6s ease-in-out infinite;
    }
    .cto[data-mood='gloom'] {
      animation: none;
      transform: translateY(4px);
    }
    .drop {
      animation: drip 1s ease-in infinite;
    }
    .cloud {
      animation: float 2.5s ease-in-out infinite;
    }
    .confetti {
      animation: fall 3.2s linear infinite;
    }
    .wash {
      opacity: 0;
      animation: wash 0.8s ease-in-out infinite alternate;
    }
    .wash.slow {
      animation-duration: 1.6s;
    }
    .hit {
      opacity: 0;
      animation: hit 0.45s ease-out;
    }
    .shake {
      animation: shake 0.35s linear;
    }
    .dark {
      filter: brightness(0.45) saturate(0.6);
      transition: filter 1.2s ease;
    }
    .rocket-pos {
      transition: transform 0.6s ease;
    }
    .exhaust {
      animation: flicker 0.2s ease-in-out infinite alternate;
    }
    @keyframes pulse {
      from {
        opacity: 0.55;
      }
      to {
        opacity: 1;
      }
    }
    @keyframes blink {
      50% {
        opacity: 1;
      }
    }
    @keyframes twinkle {
      from {
        opacity: 0.2;
      }
      to {
        opacity: 1;
      }
    }
    @keyframes rise-sun {
      from {
        transform: translateY(40px);
      }
      to {
        transform: translateY(-60px);
      }
    }
    @keyframes spin {
      to {
        transform: rotate(360deg);
      }
    }
    @keyframes rise {
      from {
        transform: translateY(0) scale(0.6);
        opacity: 0.8;
      }
      to {
        transform: translateY(-70px) scale(1.6);
        opacity: 0;
      }
    }
    @keyframes flicker {
      from {
        transform: scale(1, 1);
      }
      to {
        transform: scale(1.1, 0.88);
      }
    }
    @keyframes ring {
      50% {
        fill: #ff3b4e;
      }
    }
    @keyframes hop {
      40% {
        transform: translateY(-12px);
      }
    }
    @keyframes type {
      50% {
        transform: translateY(1.5px);
      }
    }
    @keyframes jitter {
      25% {
        transform: translateX(-1.5px);
      }
      75% {
        transform: translateX(1.5px);
      }
    }
    @keyframes scroll {
      to {
        transform: translateY(-2px);
      }
    }
    @keyframes float {
      50% {
        transform: translateY(-3px);
      }
    }
    @keyframes pace {
      0%,
      100% {
        transform: translateX(0);
      }
      50% {
        transform: translateX(14px);
      }
    }
    @keyframes drip {
      from {
        transform: translateY(0);
        opacity: 1;
      }
      to {
        transform: translateY(12px);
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
    @keyframes wash {
      from {
        opacity: 0;
      }
      to {
        opacity: 0.16;
      }
    }
    @keyframes hit {
      from {
        opacity: 0.35;
      }
      to {
        opacity: 0;
      }
    }
    @keyframes shake {
      25% {
        transform: translate(-4px, 2px);
      }
      50% {
        transform: translate(3px, -2px);
      }
      75% {
        transform: translate(-2px, 1px);
      }
    }
    @media (prefers-reduced-motion: reduce) {
      :host *,
      :host *::after {
        animation: none !important;
        transition: none !important;
      }
      .wash {
        opacity: 0.12;
      }
    }
  `,
})
export class LaunchSceneComponent implements OnDestroy {
  readonly view = input.required<LaunchView>();
  readonly meId = input<string | null>(null);
  /** Order time left per player (0–1); players without an order are absent. */
  readonly timers = input<Record<string, number>>({});

  protected readonly stars = STARS;
  protected readonly skyline = SKYLINE;
  protected readonly confetti = CONFETTI;
  protected readonly leds = LEDS;
  protected readonly clockLabels = CLOCK.map((c) => `${String(c.h).padStart(2, '0')}:00`);
  protected readonly shaking = signal(false);
  protected readonly cheering = signal<ReadonlySet<string>>(new Set());
  /** Uptime readings for the status page's graph (one per change, newest last). */
  private readonly history = signal<number[]>([]);
  /** Damage when this screen opened: only later damage flashes. */
  protected baselineDamage = Number.POSITIVE_INFINITY;
  private lastDamage: number | null = null;
  private readonly lastTotals = new Map<string, number>();
  private shakeTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly cheerTimers = new Map<string, ReturnType<typeof setTimeout>>();

  protected readonly running = computed(() => this.view().phase === 'running' && !this.view().paused);
  protected readonly damageTaken = computed(() => this.view().uptimeMax - this.view().uptime);
  protected readonly uptimePercent = computed(() => Math.round((100 * this.view().uptime) / this.view().uptimeMax));

  protected readonly damage = computed<Damage>(() => {
    const share = this.view().uptime / this.view().uptimeMax;
    if (share > 0.7) return 'fine';
    if (share > 0.35) return 'warn';
    if (share > 0.15) return 'smoke';
    return 'fire';
  });

  protected readonly statusColour = computed(() => {
    const d = this.damage();
    return d === 'fine' ? '#7cf5c4' : d === 'warn' ? '#ffb454' : '#ff6b7a';
  });

  protected readonly statusLine = computed(() => {
    const v = this.view();
    if (v.outcome?.result === 'victory') return 'All systems operational';
    if (v.paused) return 'Paused';
    if (v.phase === 'between') return v.act === 1 ? 'Waiting for the team' : 'Stand-up in progress';
    return this.damage() === 'fine' ? 'All systems operational' : 'Degraded performance';
  });

  protected readonly alarm = computed(() => (!!this.view().storm || this.view().incident?.status === 'active') && !this.view().outcome);

  protected readonly sky = computed<[string, string]>(() => {
    const v = this.view();
    if (v.outcome?.result === 'victory') return ['#5b8ad6', '#ffd9a0'];
    if (v.outcome?.result === 'defeat') return ['#020309', '#0a0d18'];
    return SKIES[Math.min(SKIES.length, Math.max(1, v.act)) - 1]!;
  });

  /** How far through the night, 0–1 (one quarter per act). */
  protected readonly night = computed(() => {
    const v = this.view();
    if (v.outcome?.result === 'victory') return 1;
    const inAct = v.phase === 'running' && v.target > 0 ? Math.min(1, v.progress / v.target) : 0;
    return Math.min(1, (v.act - 1 + inAct) / v.actsTotal);
  });
  protected readonly nightPercent = computed(() => Math.round(this.night() * 100));

  /** The wall clock: the act's hour, plus up to four hours as the act goes on. */
  private readonly clockMinutes = computed(() => {
    const v = this.view();
    const base = CLOCK[Math.min(CLOCK.length, v.act) - 1]!;
    const inAct = v.phase === 'running' && v.target > 0 ? Math.min(1, v.progress / v.target) : 0;
    return (base.h * 60 + base.m + Math.round(inAct * 4 * 60)) % (24 * 60);
  });
  protected readonly clockText = computed(() => {
    const m = this.clockMinutes();
    return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  });
  protected readonly clockAngles = computed(() => {
    const m = this.clockMinutes();
    return { h: ((m / 60) % 12) * 30, m: (m % 60) * 6 };
  });

  /** A stack of pizza boxes that grows through the night. */
  protected readonly pizzaBoxes = computed(() => Array.from({ length: Math.min(4, this.view().act) }, (_, i) => i));

  /** The uptime graph: the last readings, scaled into a 110×36 box. */
  protected readonly sparkline = computed(() => {
    const h = this.history();
    const max = this.view().uptimeMax || 1;
    if (h.length < 2) return '0,4 110,4';
    return h.map((u, i) => `${Math.round((i * 110) / (h.length - 1))},${Math.round(36 - (36 * u) / max)}`).join(' ');
  });

  protected readonly desks = computed<Desk[]>(() => {
    const v = this.view();
    const timers = this.timers();
    const n = Math.max(1, v.crew.length);
    const left = 180;
    const width = 455;
    const spacing = width / n;
    // Capped so the order timers over people's heads stay below the window and the status page.
    const scale = Math.min(1.15, spacing / 66);
    const cheering = this.cheering();
    return v.crew.map((crew, i) => {
      const timer = timers[crew.userId] ?? null;
      const state: DeskState = !crew.online
        ? 'offline'
        : timer === null || v.phase !== 'running' || v.paused
          ? 'idle'
          : timer < 0.3
            ? 'hurry'
            : 'busy';
      return {
        crew,
        x: left + spacing * (i + 0.5),
        scale,
        colour: DESK_COLOURS[i % DESK_COLOURS.length]!,
        skin: SKIN[i % SKIN.length]!,
        hair: HAIR[i % HAIR.length]!,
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
    const incident = v.incident?.status === 'active' ? ' An incident is open.' : '';
    return `The launch-night war room: uptime ${this.uptimePercent()}%, ${online} of ${v.crew.length} people at their desks.${incident}`;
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
      const u = this.view().uptime;
      const h = untracked(() => this.history());
      if (h.at(-1) !== u) this.history.set([...h, u].slice(-40));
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

  private shake(): void {
    this.shaking.set(false);
    if (this.shakeTimer) clearTimeout(this.shakeTimer);
    queueMicrotask(() => this.shaking.set(true));
    this.shakeTimer = setTimeout(() => this.shaking.set(false), 400);
  }

  private cheer(userId: string): void {
    const next = new Set(this.cheering());
    next.add(userId);
    this.cheering.set(next);
    const old = this.cheerTimers.get(userId);
    if (old) clearTimeout(old);
    this.cheerTimers.set(
      userId,
      setTimeout(() => {
        const rest = new Set(this.cheering());
        rest.delete(userId);
        this.cheering.set(rest);
      }, 600),
    );
  }
}
