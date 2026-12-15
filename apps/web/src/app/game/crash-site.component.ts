import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import type { CrewMemberView, GamePhase, OutcomeTier } from '@chaos-club/shared-contracts';

/** Visor colour per Alien Survival role, so each survivor is recognisable in the scene. */
export const ROLE_COLOUR: Record<string, string> = {
  scientist: '#7cf5c4',
  engineer: '#ffb454',
  explorer: '#7cb8ff',
  commander: '#ff6b7a',
  medic: '#ff9bd2',
  pilot: '#c6a3ff',
  linguist: '#ffe066',
  quartermaster: '#9be07c',
};

type Mood = 'day' | 'night' | 'storm' | 'escape';

interface Sky {
  top: string;
  bottom: string;
  ground: string;
  far: string;
  near: string;
}

const SKIES: Record<Mood, Sky> = {
  day: { top: '#1d3b5c', bottom: '#5a8f8a', ground: '#2b2440', far: '#35506b', near: '#283a52' },
  night: { top: '#060a1a', bottom: '#1c1f45', ground: '#15122a', far: '#1d2547', near: '#161c38' },
  storm: { top: '#2a0b12', bottom: '#6b2a1d', ground: '#2a1414', far: '#4a2420', near: '#351a1a' },
  escape: { top: '#2b2d6b', bottom: '#f2a65a', ground: '#2f2440', far: '#5b4a7a', near: '#3b3157' },
};

interface Survivor {
  member: CrewMemberView;
  x: number;
  colour: string;
  delay: number;
  me: boolean;
  signalling: boolean;
}

const STARS = Array.from({ length: 38 }, (_, i) => ({
  x: (i * 211) % 800,
  y: 8 + ((i * 97) % 120),
  r: i % 5 === 0 ? 1.6 : 0.9,
  d: (i % 7) * 0.45,
}));
const SPORES = Array.from({ length: 12 }, (_, i) => ({ x: 30 + ((i * 67) % 760), d: i * 0.9, s: 7 + (i % 4) * 2 }));
const STREAKS = Array.from({ length: 16 }, (_, i) => ({ y: 20 + ((i * 53) % 220), d: (i % 8) * 0.3, w: 40 + (i % 5) * 25 }));

/**
 * The crash site: sky, wreck and one astronaut per survivor. Purely visual (no rules, no AI).
 * The sky follows the phase (day while the crew plans, night after the debrief, a red storm on
 * defeat, a dawn launch on victory). Survivors who shared intel today hold up a signal light.
 * Hover or tap a survivor to see who they are; they wave back.
 */
@Component({
  selector: 'cc-crash-site',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <figure class="scene" [attr.data-mood]="mood()" [attr.data-tier]="tier()" data-testid="crash-site">
      <svg viewBox="0 0 800 260" role="img" [attr.aria-label]="label()" preserveAspectRatio="xMidYMax slice">
        <defs>
          <linearGradient id="cs-sky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" [attr.stop-color]="sky().top" />
            <stop offset="1" [attr.stop-color]="sky().bottom" />
          </linearGradient>
          <radialGradient id="cs-glow" cx="0.5" cy="0.5" r="0.5">
            <stop offset="0" stop-color="#fff6c8" stop-opacity="0.9" />
            <stop offset="1" stop-color="#fff6c8" stop-opacity="0" />
          </radialGradient>
        </defs>

        <rect width="800" height="260" fill="url(#cs-sky)" class="sky" />

        <!-- Stars (night and dawn) -->
        <g class="stars">
          @for (s of stars; track $index) {
            <circle [attr.cx]="s.x" [attr.cy]="s.y" [attr.r]="s.r" fill="#fff" class="star" [style.animation-delay.s]="s.d" />
          }
        </g>

        <!-- The sun crosses the sky over the seven days; two moons hang about. -->
        <g class="sun" [attr.transform]="'translate(' + sunX() + ' ' + sunY() + ')'">
          <circle r="34" fill="url(#cs-glow)" />
          <circle r="13" fill="#fff1b8" />
        </g>
        <circle cx="660" cy="46" r="16" fill="#c9c3ff" opacity="0.75" class="moon" />
        <circle cx="700" cy="70" r="7" fill="#ffc9e0" opacity="0.65" class="moon small-moon" />

        <!-- Mountains -->
        <path d="M0 170 L70 120 L130 150 L210 95 L290 150 L360 118 L440 160 L520 105 L610 150 L690 112 L800 160 L800 260 L0 260 Z" [attr.fill]="sky().far" />
        <path d="M0 195 L90 160 L170 185 L250 150 L340 190 L430 165 L520 192 L620 158 L720 188 L800 170 L800 260 L0 260 Z" [attr.fill]="sky().near" />
        <rect y="212" width="800" height="48" [attr.fill]="sky().ground" />

        <!-- Glowing alien plants -->
        @for (p of plants; track $index) {
          <g [attr.transform]="'translate(' + p.x + ' 214)'">
            <g class="plant" [style.animation-delay.s]="p.d">
              <path [attr.d]="'M0 0 Q ' + p.bend + ' -' + p.h / 2 + ' 0 -' + p.h" stroke="#3fae8c" stroke-width="2.5" fill="none" />
              <circle [attr.cy]="-p.h" r="4.5" [attr.fill]="p.c" class="bulb" />
            </g>
          </g>
        }

        <!-- A critter that peeks out from behind a rock -->
        <g transform="translate(470 214)">
          <g class="critter">
            <ellipse cx="0" cy="-6" rx="11" ry="9" fill="#6b5bd6" />
            <circle cx="-4" cy="-9" r="2.6" fill="#fff" />
            <circle cx="4" cy="-9" r="2.6" fill="#fff" />
            <circle cx="-4" cy="-9" r="1.2" fill="#140c2a" class="pupil" />
            <circle cx="4" cy="-9" r="1.2" fill="#140c2a" class="pupil" />
            <path d="M-6 -15 L-9 -22 M6 -15 L9 -22" stroke="#6b5bd6" stroke-width="2" stroke-linecap="round" />
          </g>
          <path d="M-22 0 Q -18 -16 0 -14 Q 18 -16 22 0 Z" fill="#3a3352" />
        </g>

        <!-- The wreck: smoking while stranded, lifting off on victory -->
        <g transform="translate(560 150)">
          <g class="ship">
            <g class="smoke">
              <circle cx="40" cy="-8" r="9" class="puff" />
              <circle cx="46" cy="-8" r="7" class="puff p2" />
              <circle cx="36" cy="-8" r="8" class="puff p3" />
            </g>
            <g class="flame">
              <path d="M70 62 L84 96 L98 62 Z" fill="#ffb454" />
              <path d="M76 62 L84 84 L92 62 Z" fill="#fff1b8" />
            </g>
            <g transform="rotate(-12 80 40)">
              <path d="M0 40 Q 20 0 80 4 L170 18 Q 186 40 170 60 L80 74 Q 20 78 0 40 Z" fill="#8f9bb8" stroke="#c9d3ea" stroke-width="2" />
              <path d="M34 30 Q 52 18 74 20 L74 46 Q 52 48 34 42 Z" fill="#7cb8ff" opacity="0.7" class="window" />
              <path d="M110 18 L150 -6 L160 22 Z" fill="#6c7896" />
              <path d="M110 62 L150 84 L160 58 Z" fill="#6c7896" />
              <rect x="88" y="30" width="56" height="5" rx="2" fill="#5d6886" />
              <rect x="88" y="42" width="40" height="5" rx="2" fill="#5d6886" />
            </g>
          </g>
        </g>

        <!-- Survivors -->
        @for (s of survivors(); track s.member.userId) {
          <g
            class="astro-pos"
            [attr.transform]="'translate(' + s.x + ' 213) scale(1.2)'"
            tabindex="0"
            role="button"
            [attr.aria-label]="s.member.displayName + ', ' + s.member.role.name"
            (mouseenter)="focus.set(s.member.userId)"
            (mouseleave)="focus.set(null)"
            (focus)="focus.set(s.member.userId)"
            (blur)="focus.set(null)"
            (click)="toggle(s.member.userId)"
            [attr.data-testid]="'survivor'"
          >
            <title>{{ s.member.displayName }} · {{ s.member.role.name }} · {{ s.member.cluesShared }} clues shared</title>
            <g class="astro" [class.waving]="focus() === s.member.userId" [style.animation-delay.s]="s.delay">
              <ellipse cx="0" cy="1" rx="13" ry="3" fill="#000" opacity="0.3" class="shadow" />
              <rect x="-8" y="-14" width="6" height="14" rx="2.5" fill="#cfd8ec" />
              <rect x="2" y="-14" width="6" height="14" rx="2.5" fill="#cfd8ec" />
              <rect x="-14" y="-38" width="7" height="18" rx="2" fill="#9aa6c4" />
              <rect x="-10" y="-40" width="20" height="28" rx="7" fill="#e6ecff" />
              <rect x="-6" y="-32" width="12" height="7" rx="1.5" [attr.fill]="s.colour" opacity="0.8" />
              <rect x="-15" y="-37" width="6" height="16" rx="3" fill="#e6ecff" class="arm-l" />
              <g class="arm-r">
                <rect x="9" y="-37" width="6" height="16" rx="3" fill="#e6ecff" />
              </g>
              <circle cx="0" cy="-50" r="13" fill="#e6ecff" />
              <ellipse cx="1" cy="-50" rx="9" ry="7" [attr.fill]="s.colour" class="visor" />
              <ellipse cx="-2" cy="-53" rx="3" ry="1.8" fill="#fff" opacity="0.7" />
              <line x1="6" y1="-61" x2="9" y2="-70" stroke="#cfd8ec" stroke-width="1.5" />
              <circle cx="9" cy="-71" r="2.2" [attr.fill]="s.signalling ? s.colour : '#5d6886'" [class.beacon]="s.signalling" />
            </g>
            @if (s.me || focus() === s.member.userId) {
              <g class="tag">
                <rect x="-44" y="-102" width="88" height="20" rx="10" fill="rgba(7,11,22,0.85)" [attr.stroke]="s.colour" />
                <text x="0" y="-88" text-anchor="middle">{{ s.me ? 'You' : s.member.displayName }}</text>
              </g>
            }
          </g>
        }

        <!-- Weather -->
        <g class="spores">
          @for (p of spores; track $index) {
            <circle [attr.cx]="p.x" cy="250" r="2" fill="#b6ffde" class="spore" [style.animation-delay.s]="p.d" [style.animation-duration.s]="p.s" />
          }
        </g>
        <g class="streaks">
          @for (st of streaks; track $index) {
            <line x1="0" [attr.y1]="st.y" [attr.x2]="st.w" [attr.y2]="st.y + 4" stroke="#ffb08a" stroke-width="1.4" class="streak" [style.animation-delay.s]="st.d" />
          }
        </g>
      </svg>
      <figcaption class="caption">
        <span class="eyebrow">{{ caption() }}</span>
        @if (focused(); as f) {
          <span class="who" data-testid="survivor-card">
            <span class="dot" [style.background]="colourOf(f)"></span>
            {{ f.displayName }} · {{ f.role.name }} · {{ f.cluesShared }} {{ f.cluesShared === 1 ? 'clue' : 'clues' }} shared
          </span>
        }
      </figcaption>
    </figure>
  `,
  styles: `
    :host {
      display: block;
    }
    .scene {
      margin: 0 0 0.75rem;
      border-radius: 12px;
      overflow: hidden;
      border: 1px solid var(--border);
      position: relative;
    }
    svg {
      display: block;
      width: 100%;
      height: auto;
      max-height: 240px;
      aspect-ratio: 800 / 260;
    }
    .sky {
      transition: fill 1s ease;
    }
    .caption {
      position: absolute;
      left: 0.6rem;
      right: 0.6rem;
      top: 0.45rem;
      display: flex;
      gap: 0.6rem;
      align-items: center;
      flex-wrap: wrap;
      pointer-events: none;
      text-shadow: 0 1px 3px #000;
    }
    .who {
      font-size: 0.82rem;
      background: rgba(7, 11, 22, 0.75);
      padding: 0.15rem 0.55rem;
      border-radius: 999px;
    }
    .dot {
      display: inline-block;
      width: 0.6rem;
      height: 0.6rem;
      border-radius: 50%;
      margin-right: 0.25rem;
    }
    text {
      fill: var(--text);
      font: 600 11px system-ui, sans-serif;
    }

    /* Sky by mood */
    .stars {
      opacity: 0;
      transition: opacity 1.2s ease;
    }
    [data-mood='night'] .stars,
    [data-mood='escape'] .stars {
      opacity: 1;
    }
    [data-mood='escape'] .stars {
      opacity: 0.4;
    }
    .star {
      animation: twinkle 2.6s ease-in-out infinite;
    }
    .sun {
      transition: transform 1.5s ease;
    }
    [data-mood='night'] .sun,
    [data-mood='storm'] .sun {
      opacity: 0;
    }
    .moon {
      transition: opacity 1s ease;
    }
    [data-mood='storm'] .moon {
      opacity: 0.15;
    }

    /* Plants sway; bulbs glow brighter at night */
    .plant {
      transform-box: fill-box;
      transform-origin: bottom center;
      animation: sway 4s ease-in-out infinite;
    }
    .bulb {
      filter: drop-shadow(0 0 4px currentColor);
      opacity: 0.75;
    }
    [data-mood='night'] .bulb {
      opacity: 1;
      animation: glow 2s ease-in-out infinite;
    }

    /* Critter peeks out every few seconds */
    .critter {
      animation: peek 9s ease-in-out infinite;
    }
    .pupil {
      animation: look 9s ease-in-out infinite;
    }

    /* Wreck */
    .puff {
      fill: #9aa3b8;
      opacity: 0;
      transform-box: fill-box;
      transform-origin: center;
      animation: smoke 3.5s ease-out infinite;
    }
    .p2 {
      animation-delay: 1.2s;
    }
    .p3 {
      animation-delay: 2.3s;
    }
    .flame {
      opacity: 0;
    }
    .window {
      animation: flicker 5s steps(1) infinite;
    }
    [data-mood='escape'] .smoke {
      opacity: 0;
    }
    [data-mood='escape'] .flame {
      opacity: 1;
      animation: flame 0.15s linear infinite alternate;
    }
    [data-mood='escape'] .ship {
      animation: launch 4s ease-in 0.6s forwards;
    }

    /* Survivors */
    .astro-pos {
      cursor: pointer;
      outline: none;
    }
    .astro {
      animation: bob 3.2s ease-in-out infinite;
    }
    .arm-r {
      transform-box: fill-box;
      transform-origin: 50% 10%;
    }
    .astro.waving .arm-r {
      animation: wave 0.5s ease-in-out infinite alternate;
    }
    .astro-pos:focus-visible .visor {
      stroke: #fff;
      stroke-width: 2;
    }
    .beacon {
      animation: beacon 1.1s ease-in-out infinite;
    }
    [data-mood='night'] .astro {
      animation-duration: 5s;
    }
    [data-mood='escape'] .astro {
      animation: cheer 0.6s ease-in-out infinite alternate;
    }
    [data-mood='storm'] .astro {
      animation: shiver 0.25s linear infinite alternate;
    }
    [data-tier='failure'] .astro {
      animation: shiver 0.25s linear 6 alternate;
    }
    [data-tier='success'] .astro {
      animation: cheer 0.5s ease-in-out 4 alternate;
    }

    /* Weather */
    .spore {
      opacity: 0;
      animation: rise linear infinite;
    }
    [data-mood='storm'] .spores,
    [data-mood='escape'] .spores {
      display: none;
    }
    .streaks {
      display: none;
    }
    [data-mood='storm'] .streaks {
      display: inline;
    }
    .streak {
      animation: blow 1.2s linear infinite;
      opacity: 0.6;
    }

    @keyframes twinkle {
      50% {
        opacity: 0.25;
      }
    }
    @keyframes sway {
      0%,
      100% {
        transform: rotate(-4deg);
      }
      50% {
        transform: rotate(4deg);
      }
    }
    @keyframes glow {
      50% {
        opacity: 0.55;
      }
    }
    @keyframes peek {
      0%,
      70%,
      100% {
        transform: translateY(14px);
      }
      76%,
      92% {
        transform: translateY(0);
      }
    }
    @keyframes look {
      0%,
      80% {
        transform: translateX(0);
      }
      84%,
      88% {
        transform: translateX(-1.2px);
      }
    }
    @keyframes smoke {
      0% {
        opacity: 0.55;
        transform: translate(0, 0) scale(0.6);
      }
      100% {
        opacity: 0;
        transform: translate(-18px, -60px) scale(2);
      }
    }
    @keyframes flicker {
      0%,
      100% {
        opacity: 0.7;
      }
      62% {
        opacity: 0.25;
      }
      64% {
        opacity: 0.7;
      }
    }
    @keyframes flame {
      to {
        transform: scaleY(1.25);
      }
    }
    @keyframes launch {
      0% {
        transform: translate(0, 0) rotate(0);
      }
      20% {
        transform: translate(0, 4px) rotate(8deg);
      }
      100% {
        transform: translate(60px, -320px) rotate(14deg);
      }
    }
    @keyframes bob {
      0%,
      100% {
        transform: translateY(0);
      }
      50% {
        transform: translateY(-3px);
      }
    }
    @keyframes wave {
      from {
        transform: rotate(-20deg);
      }
      to {
        transform: rotate(-150deg);
      }
    }
    @keyframes beacon {
      50% {
        opacity: 0.3;
      }
    }
    @keyframes cheer {
      from {
        transform: translateY(0);
      }
      to {
        transform: translateY(-10px);
      }
    }
    @keyframes shiver {
      from {
        transform: translateX(-1.5px);
      }
      to {
        transform: translateX(1.5px);
      }
    }
    @keyframes rise {
      0% {
        opacity: 0;
        transform: translateY(0);
      }
      15% {
        opacity: 0.8;
      }
      100% {
        opacity: 0;
        transform: translateY(-220px) translateX(20px);
      }
    }
    @keyframes blow {
      from {
        transform: translateX(-120px);
      }
      to {
        transform: translateX(900px);
      }
    }

    @media (prefers-reduced-motion: reduce) {
      *,
      .astro,
      .ship {
        animation: none !important;
        transition: none !important;
      }
      .spores,
      .streaks,
      .smoke {
        display: none;
      }
    }
  `,
})
export class CrashSiteComponent {
  readonly day = input.required<number>();
  readonly totalDays = input.required<number>();
  readonly phase = input.required<GamePhase>();
  readonly crew = input.required<CrewMemberView[]>();
  readonly meId = input<string | null>(null);
  /** Today's outcome, once the crew has decided. */
  readonly tier = input<OutcomeTier | null>(null);
  /** Survivors who shared intel in today's challenge. */
  readonly sharedToday = input<string[]>([]);

  protected readonly focus = signal<string | null>(null);
  protected readonly stars = STARS;
  protected readonly spores = SPORES;
  protected readonly streaks = STREAKS;
  protected readonly plants = [
    { x: 40, h: 26, bend: 6, d: 0, c: '#7cf5c4' },
    { x: 150, h: 18, bend: -5, d: 1.1, c: '#c6a3ff' },
    { x: 330, h: 30, bend: 7, d: 0.5, c: '#7cf5c4' },
    { x: 420, h: 20, bend: -6, d: 1.6, c: '#ff9bd2' },
    { x: 760, h: 24, bend: 5, d: 0.8, c: '#c6a3ff' },
  ];

  protected readonly mood = computed<Mood>(() => {
    const phase = this.phase();
    if (phase === 'victory') return 'escape';
    if (phase === 'defeat') return 'storm';
    return phase === 'debrief' ? 'night' : 'day';
  });
  protected readonly sky = computed(() => SKIES[this.mood()]);

  /** The sun travels left to right across the campaign, highest mid-week. */
  private readonly progress = computed(() => (this.totalDays() <= 1 ? 0.5 : (this.day() - 1) / (this.totalDays() - 1)));
  protected readonly sunX = computed(() => Math.round(80 + this.progress() * 520));
  protected readonly sunY = computed(() => Math.round(110 - Math.sin(this.progress() * Math.PI) * 70));

  protected readonly survivors = computed<Survivor[]>(() => {
    const crew = this.crew();
    const shared = new Set(this.sharedToday());
    const span = 400;
    const step = crew.length > 1 ? span / (crew.length - 1) : 0;
    return crew.map((m, i) => ({
      member: m,
      x: Math.round(crew.length > 1 ? 50 + i * step : 240),
      colour: ROLE_COLOUR[m.role.id] ?? '#e6ecff',
      delay: (i * 0.37) % 1.6,
      me: m.userId === this.meId(),
      signalling: shared.has(m.userId),
    }));
  });

  protected readonly focused = computed(() => this.crew().find((m) => m.userId === this.focus()) ?? null);

  protected readonly caption = computed(() => {
    switch (this.mood()) {
      case 'escape':
        return 'Lift-off';
      case 'storm':
        return 'The storm closes in';
      case 'night':
        return `Night ${this.day()}`;
      default:
        return `Day ${this.day()} · crash site`;
    }
  });

  protected readonly label = computed(
    () => `${this.caption()}. ${this.crew().length} survivors by the wreck. ${this.sharedToday().length} have shared intel today.`,
  );

  protected colourOf(m: CrewMemberView): string {
    return ROLE_COLOUR[m.role.id] ?? '#e6ecff';
  }

  protected toggle(userId: string): void {
    this.focus.set(this.focus() === userId ? null : userId);
  }
}
