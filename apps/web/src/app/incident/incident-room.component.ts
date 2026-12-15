import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { IncidentView } from '@chaos-club/shared-contracts';

const HOODIES = ['#5a6fd1', '#3e9e66', '#d9474f', '#e0803a', '#8657c9', '#2f8f9d', '#c2549a', '#7d8596'];
const SKIN = ['#f5d3b3', '#dba774', '#a86b3c', '#6b4226', '#f1c27d', '#c68642'];
const HAIR = ['#1d1d24', '#5a3b22', '#e8c66a', '#c0502b', '#9aa0ab', '#3b2a1d'];

/** What a desk is doing: asleep, awake with coffee, typing, cheering, or slumped. */
type DeskState = 'asleep' | 'awake' | 'typing' | 'cheer' | 'slump';
type ScreenState = 'alert' | 'suspect' | 'ok' | 'calm';

function hash(text: string): number {
  let h = 2166136261;
  for (const ch of text) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}

/**
 * The war room at 3 AM: a monitor per system, the window, the wall clock and a desk per player.
 * It reads the public view only, so it never shows tonight's cause before the debrief. Purely
 * visual: the screens flicker during the night, the fixed system goes green, and the CTO turns up
 * in the doorway when she takes over.
 */
@Component({
  selector: 'cc-incident-room',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="room" [attr.data-phase]="view().phase" [attr.data-mood]="mood()" data-testid="incident-room">
      <div class="wall">
        <div class="window" [class.day]="daytime()" aria-hidden="true">
          @if (daytime()) {
            <span class="sun"></span>
          } @else {
            <span class="moon"></span>
            <span class="star s1"></span><span class="star s2"></span><span class="star s3"></span>
          }
        </div>
        <ul class="screens" aria-label="The monitoring wall">
          @for (s of screens(); track $index) {
            <li [attr.data-state]="s.state" [attr.aria-label]="s.name + ': ' + s.say">
              <svg viewBox="0 0 60 30" aria-hidden="true">
                <path [attr.d]="s.state === 'ok' || s.state === 'calm' ? flat : spiky[$index % spiky.length]" />
              </svg>
              <span class="sys">{{ s.name }}</span>
              @if (s.state === 'ok') {
                <span class="tick" aria-hidden="true">✓</span>
              }
            </li>
          }
        </ul>
        <div class="clock" data-testid="incident-clock" [attr.aria-label]="'The time: ' + clock()">{{ clock() }}</div>
        @if (cto(); as name) {
          <div class="door" data-testid="incident-cto">
            <svg viewBox="0 0 40 70" aria-hidden="true">
              <circle cx="20" cy="14" r="9" />
              <path d="M6 70 C6 40 12 26 20 26 C28 26 34 40 34 70 Z" />
            </svg>
            <span>{{ name }}</span>
          </div>
        }
        @if (view().phase === 'page') {
          <span class="siren" aria-hidden="true"></span>
        }
      </div>
      <ul class="desks">
        @for (d of desks(); track d.userId) {
          <li class="desk" [attr.data-state]="d.state" [class.me]="d.me">
            <svg viewBox="0 0 80 64" aria-hidden="true">
              <g class="person">
                <path class="body" d="M22 54 C22 36 30 30 40 30 C50 30 58 36 58 54 Z" [attr.fill]="d.hoodie" />
                <g class="head">
                  <circle cx="40" cy="20" r="11" [attr.fill]="d.skin" />
                  <path d="M29 18 C29 8 51 8 51 18 C46 13 34 13 29 18 Z" [attr.fill]="d.hair" />
                  <g class="eyes">
                    <circle cx="36" cy="21" r="1.4" fill="#1d1d24" />
                    <circle cx="44" cy="21" r="1.4" fill="#1d1d24" />
                  </g>
                  <g class="shut">
                    <line x1="34" y1="21" x2="38" y2="21" stroke="#1d1d24" stroke-width="1.4" />
                    <line x1="42" y1="21" x2="46" y2="21" stroke="#1d1d24" stroke-width="1.4" />
                  </g>
                </g>
                <g class="arms" [attr.stroke]="d.hoodie" stroke-width="5" stroke-linecap="round">
                  <line class="arm l" x1="26" y1="40" x2="20" y2="50" />
                  <line class="arm r" x1="54" y1="40" x2="60" y2="50" />
                </g>
              </g>
              <rect class="laptop" x="27" y="42" width="26" height="12" rx="1.5" />
              <rect x="6" y="54" width="68" height="5" rx="1.5" class="top" />
              <g class="mug">
                <rect x="62" y="45" width="7" height="9" rx="1.5" fill="#e8e8ec" />
                <path d="M69 47 q4 2 0 5" fill="none" stroke="#e8e8ec" stroke-width="1.5" />
              </g>
              <text class="zz" x="56" y="12">z z</text>
            </svg>
            <span class="who">{{ d.name }}{{ d.me ? ' (you)' : '' }}</span>
            @if (d.shared) {
              <span class="shared" [attr.aria-label]="d.shared + ' shared'">📋 {{ d.shared }}</span>
            }
          </li>
        }
      </ul>
    </div>
  `,
  styles: `
    :host {
      display: block;
    }
    .room {
      position: relative;
      border-radius: var(--radius);
      overflow: hidden;
      border: 1px solid rgba(124, 184, 255, 0.18);
      background: linear-gradient(180deg, #0b1124 0%, #0a0f1d 62%, #151a2a 62%, #10141f 100%);
      transition: background 0.6s ease;
    }
    .room[data-mood='won'] {
      background: linear-gradient(180deg, #0f2a2a 0%, #0c1f22 62%, #18241f 62%, #121a17 100%);
    }
    .room[data-mood='lost'] {
      background: linear-gradient(180deg, #2a0f16 0%, #1d0b10 62%, #241318 62%, #180d10 100%);
    }
    .room[data-mood='day'] {
      background: linear-gradient(180deg, #24324f 0%, #1d2840 62%, #2a2f3c 62%, #20242e 100%);
    }
    .wall {
      position: relative;
      display: grid;
      grid-template-columns: auto 1fr auto;
      gap: 0.8rem;
      align-items: center;
      padding: 0.8rem 0.9rem 0.6rem;
    }
    .window {
      position: relative;
      width: 64px;
      height: 54px;
      border: 3px solid #2a3350;
      border-radius: 4px;
      background: linear-gradient(180deg, #050816, #0e1636);
      overflow: hidden;
    }
    .window.day {
      background: linear-gradient(180deg, #7fb2ff, #ffd7a0);
    }
    .moon {
      position: absolute;
      top: 8px;
      right: 10px;
      width: 16px;
      height: 16px;
      border-radius: 50%;
      box-shadow: -5px 3px 0 0 #f4f1d8;
    }
    .sun {
      position: absolute;
      bottom: 6px;
      left: 18px;
      width: 22px;
      height: 22px;
      border-radius: 50%;
      background: #ffd166;
      box-shadow: 0 0 14px #ffd166;
    }
    .star {
      position: absolute;
      width: 2px;
      height: 2px;
      background: #fff;
      border-radius: 50%;
      animation: twinkle 3s ease-in-out infinite;
    }
    .s1 {
      top: 10px;
      left: 10px;
    }
    .s2 {
      top: 30px;
      left: 22px;
      animation-delay: 1s;
    }
    .s3 {
      top: 20px;
      left: 40px;
      animation-delay: 2s;
    }
    .screens {
      list-style: none;
      margin: 0;
      padding: 0;
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(64px, 1fr));
      gap: 0.4rem;
    }
    .screens li {
      position: relative;
      display: grid;
      gap: 0.15rem;
      padding: 0.3rem 0.35rem;
      border-radius: 6px;
      background: #04070f;
      border: 2px solid #232b44;
      min-width: 0;
    }
    .screens svg {
      width: 100%;
      height: 26px;
    }
    .screens path {
      fill: none;
      stroke-width: 2;
      stroke-linejoin: round;
      stroke: #7cb8ff;
    }
    .screens li[data-state='alert'] {
      border-color: rgba(255, 107, 122, 0.55);
      animation: flicker 2.4s steps(2) infinite;
    }
    .screens li[data-state='alert'] path {
      stroke: #ff6b7a;
    }
    .screens li[data-state='suspect'] {
      border-color: #ffb454;
      box-shadow: 0 0 12px rgba(255, 180, 84, 0.45);
    }
    .screens li[data-state='suspect'] path {
      stroke: #ffb454;
    }
    .screens li[data-state='ok'] {
      border-color: #7cf5c4;
      box-shadow: 0 0 14px rgba(124, 245, 196, 0.45);
    }
    .screens li[data-state='ok'] path {
      stroke: #7cf5c4;
    }
    .screens li:nth-child(2n)[data-state='alert'] {
      animation-delay: 0.7s;
    }
    .screens li:nth-child(3n)[data-state='alert'] {
      animation-delay: 1.3s;
    }
    .sys {
      font: 600 0.62rem var(--mono);
      color: #aab6dc;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .tick {
      position: absolute;
      top: 2px;
      right: 5px;
      color: #7cf5c4;
      font-weight: 800;
    }
    .clock {
      font: 800 1.3rem var(--mono);
      color: #ff6b7a;
      background: #04070f;
      border: 2px solid #232b44;
      border-radius: 6px;
      padding: 0.2rem 0.5rem;
      text-shadow: 0 0 8px rgba(255, 107, 122, 0.7);
    }
    .room[data-mood='won'] .clock,
    .room[data-mood='day'] .clock {
      color: #7cf5c4;
      text-shadow: 0 0 8px rgba(124, 245, 196, 0.6);
    }
    .door {
      position: absolute;
      right: 0.9rem;
      bottom: -0.2rem;
      display: grid;
      justify-items: center;
      font: 700 0.65rem var(--mono);
      color: #ffd0d6;
      background: linear-gradient(180deg, rgba(255, 200, 120, 0.25), rgba(255, 200, 120, 0.05));
      padding: 0.2rem 0.6rem 0;
      border-radius: 4px 4px 0 0;
      animation: arrive 0.8s ease-out both;
    }
    .door svg {
      width: 28px;
      height: 48px;
      fill: #05070c;
    }
    .siren {
      position: absolute;
      inset: 0;
      background: radial-gradient(circle at 50% 0%, rgba(255, 60, 80, 0.35), transparent 60%);
      animation: siren 1.1s ease-in-out infinite;
      pointer-events: none;
    }
    .desks {
      list-style: none;
      margin: 0;
      padding: 0.2rem 0.6rem 0.6rem;
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: 0.3rem 0.6rem;
    }
    .desk {
      position: relative;
      display: grid;
      justify-items: center;
      width: 84px;
    }
    .desk svg {
      width: 84px;
      height: 67px;
      overflow: visible;
    }
    .desk.me .who {
      color: var(--accent);
      font-weight: 700;
    }
    .who {
      font-size: 0.72rem;
      color: #c9d3f0;
      text-align: center;
      max-width: 100%;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .shared {
      position: absolute;
      top: 0;
      left: 0;
      font-size: 0.62rem;
      background: rgba(124, 184, 255, 0.18);
      border-radius: 6px;
      padding: 0 0.25rem;
    }
    .top {
      fill: #3a3226;
    }
    .laptop {
      fill: #2a3350;
    }
    .desk[data-state='typing'] .laptop {
      fill: #7cb8ff;
      filter: drop-shadow(0 0 4px rgba(124, 184, 255, 0.8));
    }
    .person {
      transition: transform 0.5s ease;
      transform-box: view-box;
    }
    .head,
    .arm {
      transition: transform 0.5s ease;
      transform-box: view-box;
    }
    .shut,
    .zz {
      display: none;
    }
    .zz {
      font: 700 9px var(--mono);
      fill: #cfd8ff;
    }
    .desk[data-state='asleep'] .head,
    .desk[data-state='slump'] .head {
      transform: translate(0, 18px) rotate(-14deg);
      transform-origin: 40px 30px;
    }
    .desk[data-state='asleep'] .eyes,
    .desk[data-state='slump'] .eyes {
      display: none;
    }
    .desk[data-state='asleep'] .shut,
    .desk[data-state='slump'] .shut {
      display: inline;
    }
    .desk[data-state='asleep'] .zz {
      display: inline;
      animation: zzz 2.4s ease-in-out infinite;
    }
    .desk[data-state='asleep'] .mug,
    .desk[data-state='slump'] .mug {
      opacity: 0.5;
    }
    .desk[data-state='typing'] .arm.l {
      animation: type 0.3s ease-in-out infinite alternate;
      transform-origin: 26px 40px;
    }
    .desk[data-state='typing'] .arm.r {
      animation: type 0.3s ease-in-out infinite alternate-reverse;
      transform-origin: 54px 40px;
    }
    .desk[data-state='cheer'] .arm.l {
      transform: rotate(130deg);
      transform-origin: 26px 40px;
    }
    .desk[data-state='cheer'] .arm.r {
      transform: rotate(-130deg);
      transform-origin: 54px 40px;
    }
    .desk[data-state='cheer'] .person {
      animation: bounce 0.7s ease-in-out infinite alternate;
    }
    .desk[data-state='slump'] .person {
      filter: saturate(0.4) brightness(0.8);
    }
    @keyframes twinkle {
      50% {
        opacity: 0.2;
      }
    }
    @keyframes flicker {
      50% {
        opacity: 0.75;
      }
    }
    @keyframes siren {
      50% {
        opacity: 0.2;
      }
    }
    @keyframes arrive {
      from {
        transform: translateX(40px);
        opacity: 0;
      }
    }
    @keyframes zzz {
      50% {
        transform: translateY(-3px);
        opacity: 0.4;
      }
    }
    @keyframes type {
      to {
        transform: rotate(-12deg);
      }
    }
    @keyframes bounce {
      to {
        transform: translateY(-4px);
      }
    }
    @media (max-width: 560px) {
      .wall {
        grid-template-columns: minmax(0, 1fr) auto;
        gap: 0.5rem;
        padding: 0.6rem;
      }
      .window {
        display: none;
      }
      .screens {
        grid-template-columns: repeat(3, minmax(0, 1fr));
      }
      .desk,
      .desk svg {
        width: 68px;
      }
      .desk svg {
        height: 54px;
      }
      .clock {
        font-size: 1rem;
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
export class IncidentRoomComponent {
  readonly view = input.required<IncidentView>();
  readonly meId = input<string | null>(null);
  /** Milliseconds since tonight's counter started (0 during the page). */
  readonly elapsed = input(0);

  protected readonly flat = 'M0 22 L60 22';
  protected readonly spiky = ['M0 24 L10 22 L16 8 L22 26 L30 18 L38 4 L46 24 L60 14', 'M0 20 L8 26 L18 12 L26 22 L34 6 L42 20 L52 10 L60 24', 'M0 16 L12 24 L20 6 L28 20 L36 14 L44 26 L52 4 L60 18'];

  /** The night as it ended, during the debrief. */
  private readonly last = computed(() => (this.view().phase === 'debrief' ? (this.view().nightsDone.at(-1) ?? null) : null));

  protected readonly daytime = computed(() => this.view().phase === 'postmortem' || this.view().phase === 'done');

  protected readonly mood = computed(() => {
    const v = this.view();
    const r = this.last();
    if (r) return r.result === 'fixed' ? 'won' : 'lost';
    if (v.phase === 'done') return v.outcome?.result === 'victory' ? 'won' : 'lost';
    if (this.daytime()) return 'day';
    return 'night';
  });

  protected readonly cto = computed(() => (this.last()?.result === 'cto' ? (this.view().week?.cto.name ?? 'The CTO') : null));

  protected readonly clock = computed(() => {
    const v = this.view();
    const r = this.last();
    let minutes = 0;
    if (v.phase === 'week') return '23:00';
    if (v.phase === 'postmortem') return '09:30';
    if (v.phase === 'done') return '10:00';
    if (r) minutes = r.minutes;
    else if (v.phase === 'night') minutes = Math.floor(this.elapsed() / 60_000);
    return `03:${String(Math.min(59, Math.floor(minutes))).padStart(2, '0')}`;
  });

  protected readonly screens = computed(() => {
    const v = this.view();
    const r = this.last();
    const systems = v.week?.systems ?? [];
    const leading = this.leadingSystem();
    return systems.map((s, i) => {
      let state: ScreenState = 'calm';
      if (r) state = r.result === 'cto' ? 'alert' : i === r.cause.system ? 'ok' : 'calm';
      else if (v.phase === 'page' || v.phase === 'night') state = i === leading ? 'suspect' : 'alert';
      const say = { alert: 'alarms', suspect: 'the fix on the table', ok: 'fixed', calm: 'quiet' }[state];
      return { name: s.name, state, say };
    });
  });

  /** The system of the proposal with the most backing, if any. */
  private readonly leadingSystem = computed(() => {
    const proposals = this.view().current?.proposals ?? [];
    const best = [...proposals].sort((a, b) => b.agrees.length - a.agrees.length)[0];
    return best?.system ?? -1;
  });

  protected readonly desks = computed(() => {
    const v = this.view();
    const r = this.last();
    const board = v.current?.board ?? [];
    return v.players.map((p) => {
      const h = hash(p.userId);
      const ready = v.ready.includes(p.userId);
      let state: DeskState = 'awake';
      if (v.phase === 'page') state = ready ? 'awake' : 'asleep';
      else if (v.phase === 'night') state = 'typing';
      else if (r) state = ready ? 'asleep' : r.result === 'fixed' ? 'cheer' : 'slump';
      else if (v.phase === 'done') state = v.outcome?.result === 'victory' ? 'cheer' : 'slump';
      return {
        userId: p.userId,
        name: p.displayName,
        me: p.userId === this.meId(),
        state,
        shared: v.phase === 'night' ? board.filter((b) => b.byName === p.displayName).length : 0,
        hoodie: HOODIES[h % HOODIES.length]!,
        skin: SKIN[(h >>> 4) % SKIN.length]!,
        hair: HAIR[(h >>> 8) % HAIR.length]!,
      };
    });
  });
}
