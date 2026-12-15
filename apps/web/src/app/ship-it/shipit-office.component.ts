import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { SHIPIT_ROLE_TEXT, type ShipItView } from '@chaos-club/shared-contracts';

const HOODIES = ['#5a6fd1', '#3e9e66', '#d9474f', '#e0803a', '#8657c9', '#2f8f9d', '#c2549a', '#7d8596'];
const SKIN = ['#f5d3b3', '#dba774', '#a86b3c', '#6b4226', '#f1c27d', '#c68642'];
const HAIR = ['#1d1d24', '#5a3b22', '#e8c66a', '#c0502b', '#9aa0ab', '#3b2a1d'];

/** What a desk is doing. */
type DeskState = 'reading' | 'typing' | 'ready' | 'cheer' | 'slump';

function hash(text: string): number {
  let h = 2166136261;
  for (const ch of text) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}

/** Bug positions on the monitors (percent of the monitor wall). */
const BUG_SPOTS = [
  [8, 20],
  [30, 55],
  [55, 25],
  [78, 60],
  [18, 70],
  [65, 75],
  [42, 15],
  [88, 30],
  [5, 50],
];

/**
 * The startup's loft. The meters as things in the room: the cash jar (runway), the office plant
 * (morale), the TV with the users counter, cables piling up under the desks (tech debt), bugs
 * crawling over the monitors, the sticky notes on the whiteboard, and a desk per founder. The sky
 * goes from morning to night over the ten sprints. Reads the public view only.
 */
@Component({
  selector: 'cc-shipit-office',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="loft" [attr.data-phase]="view().phase" [attr.data-mood]="mood()" data-testid="shipit-office">
      <div class="wall">
        <div class="window" [style.background]="sky()" aria-hidden="true">
          <span class="sun" [style.top.%]="sunTop()"></span>
          <span class="bars"></span>
        </div>

        <figure class="jar" [attr.aria-label]="'Runway: ' + view().meters.runway + ' weeks'" data-testid="shipit-jar">
          <svg viewBox="0 0 60 80" aria-hidden="true">
            <path d="M14 10 H46 V18 C54 22 56 30 56 40 V70 C56 76 52 78 46 78 H14 C8 78 4 76 4 70 V40 C4 30 6 22 14 18 Z" class="glass" />
            <clipPath id="shipit-jar-clip"><path d="M14 10 H46 V18 C54 22 56 30 56 40 V70 C56 76 52 78 46 78 H14 C8 78 4 76 4 70 V40 C4 30 6 22 14 18 Z" /></clipPath>
            <g clip-path="url(#shipit-jar-clip)">
              <rect x="0" [attr.y]="78 - 60 * jarFill()" width="60" [attr.height]="60 * jarFill()" class="cash" />
              @for (c of coins(); track $index) {
                <circle [attr.cx]="c.x" [attr.cy]="c.y" r="4" class="coin" />
              }
            </g>
            <rect x="12" y="4" width="36" height="8" rx="2" class="lid" />
          </svg>
          <figcaption>{{ view().meters.runway }} wk</figcaption>
        </figure>

        <figure class="tv" [attr.aria-label]="'Users: ' + view().meters.users + ' of ' + view().target" data-testid="shipit-tv">
          <div class="screen">
            <span class="num">{{ view().meters.users.toLocaleString('en-GB') }}</span>
            <span class="of">users · Demo Day needs {{ view().target.toLocaleString('en-GB') }}</span>
            <span class="track"><span [style.width.%]="usersShare()"></span></span>
          </div>
          <span class="stand" aria-hidden="true"></span>
        </figure>

        <div class="board" aria-label="The whiteboard" data-testid="shipit-whiteboard">
          <span class="title">Sprint {{ view().sprint }}/{{ view().sprints }}</span>
          <ul class="stickies">
            @for (n of stickies(); track $index) {
              <li [style.--tilt]="n.tilt">{{ n.title }}</li>
            }
            @for (n of falling(); track $index) {
              <li class="falling" [style.--tilt]="'8deg'">{{ n.title }}</li>
            }
          </ul>
          @if (!stickies().length && !falling().length) {
            <span class="empty">No sticky notes. Yet.</span>
          }
        </div>

        <figure class="plant" [attr.aria-label]="'Morale: ' + view().meters.morale + ' of 10'" data-testid="shipit-plant">
          <svg viewBox="0 0 60 90" aria-hidden="true">
            <g class="leaves" [style.transform]="'rotate(' + droop() + 'deg)'">
              @for (l of leaves(); track $index) {
                <path [attr.d]="l" [attr.fill]="leafColour()" />
              }
            </g>
            <path d="M30 60 L30 35" stroke="#5b4426" stroke-width="3" />
            <path d="M14 60 H46 L42 86 H18 Z" fill="#c0683a" />
            <rect x="12" y="56" width="36" height="7" rx="2" fill="#d77a48" />
          </svg>
          <figcaption>morale {{ view().meters.morale }}</figcaption>
        </figure>
      </div>

      <div class="floor">
        <div class="monitors" [attr.aria-label]="view().meters.bugs + ' open bugs'" data-testid="shipit-bugs">
          @for (b of bugs(); track $index) {
            <span class="bug" [style.left.%]="b[0]" [style.top.%]="b[1]" [style.animation-delay.s]="$index * 0.4" aria-hidden="true">🐞</span>
          }
          @if (view().meters.bugs > bugs().length) {
            <span class="more">+{{ view().meters.bugs - bugs().length }}</span>
          }
        </div>
        <ul class="desks">
          @for (d of desks(); track d.userId) {
            <li class="desk" [attr.data-state]="d.state" [class.me]="d.me">
              <svg viewBox="0 0 80 64" aria-hidden="true">
                <g class="person">
                  <path d="M22 54 C22 36 30 30 40 30 C50 30 58 36 58 54 Z" [attr.fill]="d.hoodie" />
                  <path d="M30 31 C30 24 50 24 50 31" [attr.fill]="d.hoodie" opacity="0.7" />
                  <g class="head">
                    <circle cx="40" cy="20" r="11" [attr.fill]="d.skin" />
                    <path d="M29 18 C29 8 51 8 51 18 C46 13 34 13 29 18 Z" [attr.fill]="d.hair" />
                    <circle cx="36" cy="21" r="1.4" fill="#1d1d24" />
                    <circle cx="44" cy="21" r="1.4" fill="#1d1d24" />
                    <path class="mouth" d="M36 26 Q40 29 44 26" fill="none" stroke="#1d1d24" stroke-width="1.3" />
                  </g>
                  <g [attr.stroke]="d.hoodie" stroke-width="5" stroke-linecap="round">
                    <line class="arm l" x1="26" y1="40" x2="20" y2="50" />
                    <line class="arm r" x1="54" y1="40" x2="60" y2="50" />
                  </g>
                </g>
                <rect class="laptop" x="27" y="42" width="26" height="12" rx="1.5" />
                <rect x="6" y="54" width="68" height="5" rx="1.5" fill="#6b5a44" />
              </svg>
              <span class="who">{{ d.name }}{{ d.me ? ' (you)' : '' }}</span>
              <span class="badge">{{ d.roles }}</span>
            </li>
          }
        </ul>
        <svg class="cables" viewBox="0 0 400 40" preserveAspectRatio="none" aria-label="Tech debt" data-testid="shipit-cables">
          @for (c of cables(); track $index) {
            <path [attr.d]="c.d" [attr.stroke]="c.colour" />
          }
        </svg>
      </div>
    </div>
  `,
  styles: `
    :host {
      display: block;
    }
    .loft {
      border-radius: var(--radius);
      overflow: hidden;
      border: 1px solid rgba(124, 184, 255, 0.18);
      background: linear-gradient(180deg, #2a2234 0%, #251e2e 58%, #3a2f27 58%, #2e2520 100%);
    }
    .loft[data-mood='up'] {
      background: linear-gradient(180deg, #23322e 0%, #1f2b28 58%, #3a2f27 58%, #2e2520 100%);
    }
    .loft[data-mood='down'] {
      background: linear-gradient(180deg, #34222a 0%, #2b1d23 58%, #3a2f27 58%, #2e2520 100%);
    }
    .wall {
      display: grid;
      grid-template-columns: auto auto minmax(0, 1.4fr) minmax(0, 1.6fr) auto;
      gap: 0.8rem;
      align-items: end;
      padding: 0.9rem 0.9rem 0.4rem;
    }
    figure {
      margin: 0;
      display: grid;
      justify-items: center;
      gap: 0.15rem;
    }
    figcaption {
      font: 700 0.68rem var(--mono);
      color: #d8cfe8;
    }
    .window {
      position: relative;
      width: 70px;
      height: 92px;
      border: 4px solid #4a3d55;
      border-radius: 4px;
      overflow: hidden;
      transition: background 1s ease;
    }
    .sun {
      position: absolute;
      left: 22px;
      width: 22px;
      height: 22px;
      border-radius: 50%;
      background: #ffd166;
      box-shadow: 0 0 12px #ffd166;
      transition: top 1s ease;
    }
    .bars {
      position: absolute;
      inset: 0;
      background:
        linear-gradient(90deg, transparent 47%, #4a3d55 47% 53%, transparent 53%),
        linear-gradient(180deg, transparent 47%, #4a3d55 47% 53%, transparent 53%);
    }
    .jar svg {
      width: 52px;
      height: 70px;
    }
    .glass {
      fill: rgba(200, 230, 255, 0.12);
      stroke: rgba(220, 240, 255, 0.6);
      stroke-width: 2;
    }
    .cash {
      fill: #7cc36b;
      transition:
        y 0.8s ease,
        height 0.8s ease;
    }
    .coin {
      fill: #ffd166;
      stroke: #c79a2c;
    }
    .lid {
      fill: #8a7a9a;
    }
    .tv .screen {
      display: grid;
      gap: 0.15rem;
      padding: 0.5rem 0.7rem;
      background: #050913;
      border: 5px solid #1b1724;
      border-radius: 6px;
      min-width: 150px;
      box-shadow: 0 0 18px rgba(124, 245, 196, 0.15);
    }
    .tv .num {
      font: 800 1.6rem var(--mono);
      color: #7cf5c4;
      text-shadow: 0 0 8px rgba(124, 245, 196, 0.6);
    }
    .tv .of {
      font-size: 0.68rem;
      color: #9fb3c8;
    }
    .tv .track {
      height: 5px;
      border-radius: 3px;
      background: rgba(255, 255, 255, 0.1);
      overflow: hidden;
    }
    .tv .track span {
      display: block;
      height: 100%;
      background: #7cf5c4;
      transition: width 0.8s ease;
    }
    .tv .stand {
      width: 40px;
      height: 8px;
      background: #1b1724;
      border-radius: 0 0 4px 4px;
    }
    .board {
      position: relative;
      align-self: stretch;
      min-height: 100px;
      background: #f2f2ee;
      border: 5px solid #b8b8c2;
      border-radius: 4px;
      padding: 0.35rem 0.45rem;
      overflow: hidden;
    }
    .board .title {
      font: 700 0.66rem var(--mono);
      color: #46465a;
      text-transform: uppercase;
    }
    .stickies {
      list-style: none;
      margin: 0.25rem 0 0;
      padding: 0;
      display: flex;
      flex-wrap: wrap;
      gap: 0.3rem;
    }
    .stickies li {
      width: 64px;
      min-height: 44px;
      padding: 0.2rem;
      background: #fff3a8;
      color: #2b2410;
      font-size: 0.58rem;
      line-height: 1.15;
      box-shadow: 0 2px 3px rgba(0, 0, 0, 0.25);
      transform: rotate(var(--tilt, 0deg));
      overflow: hidden;
    }
    .stickies li.falling {
      background: #ff9a9a;
      animation: fall 1.6s ease-in 0.6s forwards;
    }
    .empty {
      position: absolute;
      inset: 0;
      display: grid;
      place-items: center;
      font-size: 0.72rem;
      color: #8a8a99;
    }
    .plant svg {
      width: 54px;
      height: 82px;
      overflow: visible;
    }
    .leaves {
      transform-origin: 30px 40px;
      transition: transform 0.8s ease;
    }
    .floor {
      position: relative;
      padding: 0 0.9rem 0.6rem;
    }
    .monitors {
      position: relative;
      height: 34px;
      margin: 0 0 0.2rem;
      border-radius: 4px;
      background: repeating-linear-gradient(90deg, #0b1020 0 22%, transparent 22% 25%);
    }
    .bug {
      position: absolute;
      font-size: 0.9rem;
      animation: crawl 3s ease-in-out infinite alternate;
    }
    .more {
      position: absolute;
      right: 4px;
      top: 6px;
      font: 700 0.7rem var(--mono);
      color: #ff9a9a;
    }
    .desks {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: 0.2rem 0.6rem;
    }
    .desk {
      display: grid;
      justify-items: center;
      width: 84px;
    }
    .desk svg {
      width: 84px;
      height: 67px;
      overflow: visible;
    }
    .who {
      font-size: 0.72rem;
      color: #e6e0f0;
      max-width: 100%;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .desk.me .who {
      color: var(--accent);
      font-weight: 700;
    }
    .badge {
      font: 700 0.58rem var(--mono);
      color: #c9b8e8;
      text-transform: uppercase;
      text-align: center;
    }
    .laptop {
      fill: #8a8f9e;
    }
    .desk[data-state='typing'] .laptop {
      fill: #7cb8ff;
      filter: drop-shadow(0 0 4px rgba(124, 184, 255, 0.8));
    }
    .arm,
    .person,
    .head {
      transition: transform 0.4s ease;
      transform-box: view-box;
    }
    .desk[data-state='typing'] .arm.l {
      animation: type 0.3s ease-in-out infinite alternate;
      transform-origin: 26px 40px;
    }
    .desk[data-state='typing'] .arm.r {
      animation: type 0.3s ease-in-out infinite alternate-reverse;
      transform-origin: 54px 40px;
    }
    .desk[data-state='ready'] .arm.r {
      transform: rotate(-150deg);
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
    .desk[data-state='slump'] .head {
      transform: translate(0, 10px) rotate(-10deg);
      transform-origin: 40px 30px;
    }
    .desk[data-state='slump'] .mouth {
      transform: scaleY(-1);
      transform-origin: 40px 27px;
    }
    .cables {
      display: block;
      width: 100%;
      height: 30px;
      margin-top: 4px;
    }
    .cables path {
      fill: none;
      stroke-width: 3;
      stroke-linecap: round;
      opacity: 0.85;
    }
    @keyframes fall {
      to {
        transform: translateY(160px) rotate(40deg);
        opacity: 0;
      }
    }
    @keyframes crawl {
      to {
        transform: translate(10px, -6px) rotate(25deg);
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
    @media (max-width: 640px) {
      .wall {
        grid-template-columns: auto auto minmax(0, 1fr) auto;
      }
      .window {
        display: none;
      }
      .tv .screen {
        min-width: 0;
      }
      .tv .num {
        font-size: 1.15rem;
      }
      .desk,
      .desk svg {
        width: 68px;
      }
      .desk svg {
        height: 54px;
      }
    }
    @media (max-width: 460px) {
      .wall {
        grid-template-columns: auto minmax(0, 1fr) auto;
      }
      .board {
        grid-column: 1 / -1;
        grid-row: 2;
      }
    }
    @media (prefers-reduced-motion: reduce) {
      :host * {
        animation: none !important;
        transition: none !important;
      }
      .stickies li.falling {
        opacity: 0.5;
      }
    }
  `,
})
export class ShipItOfficeComponent {
  readonly view = input.required<ShipItView>();
  readonly meId = input<string | null>(null);

  /** The sprint's result: users up (green room) or a sticky note went off (red room). */
  protected readonly mood = computed(() => {
    const v = this.view();
    if (v.phase === 'done') return v.outcome?.result === 'victory' ? 'up' : 'down';
    if (v.phase !== 'result' || !v.last) return 'calm';
    if (v.last.notesOff.length) return 'down';
    const users = v.last.changes.filter((c) => c.meter === 'users').reduce((n, c) => n + c.delta, 0);
    return users > 0 ? 'up' : 'down';
  });

  /** Morning at sprint 1, night by Demo Day. */
  protected readonly sky = computed(() => {
    const t = Math.min(1, (this.view().sprint - 1) / Math.max(1, this.view().sprints - 1));
    const top = [Math.round(126 - 100 * t), Math.round(184 - 150 * t), Math.round(255 - 180 * t)];
    const bottom = [Math.round(255 - 160 * t), Math.round(215 - 150 * t), Math.round(160 - 90 * t)];
    return `linear-gradient(180deg, rgb(${top.join(',')}), rgb(${bottom.join(',')}))`;
  });

  protected readonly sunTop = computed(() => 10 + 80 * Math.min(1, (this.view().sprint - 1) / Math.max(1, this.view().sprints - 1)));

  protected readonly jarFill = computed(() => Math.max(0, Math.min(1, this.view().meters.runway / 24)));

  protected readonly coins = computed(() => {
    const n = Math.min(8, Math.round(this.jarFill() * 8));
    return Array.from({ length: n }, (_, i) => ({ x: 12 + ((i * 13) % 36), y: 72 - Math.floor(i / 3) * 7 }));
  });

  protected readonly usersShare = computed(() => Math.min(100, (this.view().meters.users / this.view().target) * 100));

  /** More leaves the happier the team; they droop and brown as morale drops. */
  protected readonly leaves = computed(() => {
    const n = Math.max(1, Math.round(this.view().meters.morale * 0.8) + 1);
    const out: string[] = [];
    for (let i = 0; i < n; i++) {
      const a = -70 + (140 / Math.max(1, n - 1)) * i;
      const r = (a * Math.PI) / 180;
      const x = 30 + Math.sin(r) * 24;
      const y = 38 - Math.cos(r) * 26;
      out.push(`M30 38 Q${(30 + x) / 2 - 6} ${(38 + y) / 2 - 6} ${x.toFixed(1)} ${y.toFixed(1)} Q${(30 + x) / 2 + 6} ${(38 + y) / 2 + 6} 30 38 Z`);
    }
    return out;
  });

  protected readonly droop = computed(() => (this.view().meters.morale <= 3 ? 18 : 0));

  protected readonly leafColour = computed(() => {
    const m = this.view().meters.morale;
    return m >= 6 ? '#4caf5f' : m >= 3 ? '#9aa83e' : '#a27a3c';
  });

  protected readonly bugs = computed(() => BUG_SPOTS.slice(0, Math.min(BUG_SPOTS.length, this.view().meters.bugs)));

  /** One tangled cable per point of tech debt. */
  protected readonly cables = computed(() => {
    const colours = ['#e0803a', '#5a6fd1', '#d9474f', '#3e9e66', '#e6b93b'];
    return Array.from({ length: this.view().meters.debt }, (_, i) => {
      const y = 30 - (i % 4) * 5;
      const x0 = 20 + ((i * 47) % 300);
      return { d: `M${x0} ${y} C${x0 + 20} ${y - 22} ${x0 + 40} ${y + 10} ${x0 + 60} ${y - 8} S${x0 + 90} ${y - 18} ${x0 + 100} ${y}`, colour: colours[i % colours.length]! };
    });
  });

  protected readonly stickies = computed(() =>
    this.view()
      .wall.slice(0, 9)
      .map((n, i) => ({ title: n.title, tilt: `${((i * 37) % 7) - 3}deg` })),
  );

  /** In the result, the notes that just went off fall off the board. */
  protected readonly falling = computed(() => (this.view().phase === 'result' ? (this.view().last?.notesOff ?? []) : []));

  protected readonly desks = computed(() => {
    const v = this.view();
    const mood = this.mood();
    return v.players.map((p) => {
      const h = hash(p.userId);
      let state: DeskState = 'reading';
      if (v.phase === 'plan') state = v.ship.includes(p.displayName) ? 'ready' : 'typing';
      else if (v.phase === 'news' || v.phase === 'result') state = v.ready.includes(p.userId) ? 'ready' : v.phase === 'result' ? (mood === 'up' ? 'cheer' : 'slump') : 'reading';
      else if (v.phase === 'done') state = mood === 'up' ? 'cheer' : 'slump';
      return {
        userId: p.userId,
        name: p.displayName,
        me: p.userId === this.meId(),
        roles: p.roles.map((r) => SHIPIT_ROLE_TEXT[r].name).join(' · '),
        state,
        hoodie: HOODIES[h % HOODIES.length]!,
        skin: SKIN[(h >>> 4) % SKIN.length]!,
        hair: HAIR[(h >>> 8) % HAIR.length]!,
      };
    });
  });
}
