import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { specMood, type SpecStep, type SpecView } from '@chaos-club/shared-contracts';
import { SpecClientFaceComponent, type ClientMood } from './spec-client-face.component';
import { STEP_TITLES } from './spec-ui';

const SHIRTS = ['#7cb8ff', '#7cf5c4', '#ffb454', '#ff6b7a', '#ff9bd2', '#c6a3ff', '#ffe066', '#9be07c'];
const SKIN = ['#f1c27d', '#8d5524', '#e0ac69', '#c68642', '#ffdbac', '#a26a42', '#f5cfa0', '#6b4226'];
const HAIR = ['#2b1d14', '#0f0f0f', '#7a4b22', '#c9a15b', '#3b2a1d', '#5c3317', '#1d1d2b', '#8e3b2b'];

/** What a desk is doing: heads down, handed in, reading the email, watching the demo… */
type DeskState = 'working' | 'done' | 'reading' | 'watching' | 'thinking' | 'cheer' | 'slump';

interface Desk {
  userId: string;
  name: string;
  shirt: string;
  skin: string;
  hair: string;
  state: DeskState;
  /** The role this step, and the screen they are on. */
  role: string | null;
  icon: string;
  screen: string | null;
  me: boolean;
}

const STEPS: SpecStep[] = ['spec', 'design', 'build', 'qa'];

/** The client's small talk while the team works: fixed lines, never anything a player wrote. */
const CLIENT_LINES: Partial<Record<SpecView['phase'], string>> = {
  client: 'Sorry I’m late. Let me tell you about my vision.',
  spec: 'Did everyone read the brief? Every word matters.',
  design: 'I’m picturing something… you know. Like that.',
  build: 'How hard can it be? It’s just a few buttons.',
  qa: 'You are testing it, aren’t you?',
  retro: 'Take your time. Actually, don’t.',
};
const KICKOFF_LINES: Record<ClientMood, string> = {
  waiting: 'It’s all in the email. Simple, really.',
  delighted: 'Honestly? I’m impressed. Let’s keep going.',
  fine: 'It’s… a start. Read my notes.',
  upset: 'We need to talk. It’s all in the email.',
};

/**
 * The office: the client in the glass meeting room, the sprint board on the wall and a desk per
 * player. Purely visual; it reads the public view only. Desks show who is on which screen and who
 * has handed in, so nobody has to ask "who are we waiting for?".
 */
@Component({
  selector: 'cc-spec-office',
  imports: [SpecClientFaceComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="office" [attr.data-phase]="view().phase" data-testid="spec-office">
      <div class="room">
        <div class="glass">
          <cc-spec-client-face [company]="view().client?.company ?? ''" [mood]="mood()" />
          <p class="name">{{ view().client?.contact ?? 'The client' }}</p>
        </div>
        @if (line(); as l) {
          <p class="bubble" [attr.data-mood]="mood()" aria-live="polite" data-testid="spec-client-line">{{ l }}</p>
        }
      </div>
      <div class="floor">
        <ol class="wall" aria-label="The sprint board">
          @for (s of steps; track s) {
            <li [class.now]="view().phase === s" [class.past]="isPast(s)">
              <span aria-hidden="true">{{ icon(s) }}</span> {{ role(s) }}
              @if (view().phase === s) {
                <span class="count">{{ doneCount() }}/{{ view().screens.length }}</span>
              }
            </li>
          }
          <li [class.now]="view().phase === 'demo'" [class.past]="view().phase === 'retro' || view().phase === 'done'">🎬 Demo</li>
        </ol>
        <ul class="desks">
          @for (d of desks(); track d.userId) {
            <li class="desk" [attr.data-state]="d.state" [class.me]="d.me" [attr.data-testid]="'spec-desk-' + $index">
              <svg viewBox="0 0 100 78" aria-hidden="true">
                <!-- chair -->
                <rect x="34" y="34" width="32" height="30" rx="6" class="chair" />
                <!-- person -->
                <g class="person">
                  <path d="M36 62 Q36 40 50 40 Q64 40 64 62 Z" [attr.fill]="d.shirt" />
                  <circle cx="50" cy="30" r="10" [attr.fill]="d.skin" />
                  <path d="M40 28 Q41 18 50 18 Q59 18 60 28 Q55 23 50 23 Q45 23 40 28 Z" [attr.fill]="d.hair" />
                  @if (d.state === 'cheer') {
                    <path d="M37 46 L26 30" class="arm" [attr.stroke]="d.shirt" />
                    <path d="M63 46 L74 30" class="arm" [attr.stroke]="d.shirt" />
                  }
                </g>
                <!-- desk and monitor -->
                <rect x="6" y="58" width="88" height="8" rx="2" class="top" />
                <rect x="12" y="66" width="5" height="12" class="leg" />
                <rect x="83" y="66" width="5" height="12" class="leg" />
                <g class="monitor">
                  <rect x="62" y="38" width="30" height="20" rx="2" class="screen" />
                  <text x="77" y="52" text-anchor="middle">{{ d.icon }}</text>
                </g>
                @if (d.state === 'done') {
                  <g class="mug"><rect x="14" y="49" width="8" height="9" rx="1" /><path d="M22 51 q4 2 0 5" /></g>
                }
              </svg>
              @if (d.state === 'done') {
                <span class="badge" aria-hidden="true">✓</span>
              } @else if (d.state === 'working') {
                <span class="dots" aria-hidden="true"><i></i><i></i><i></i></span>
              }
              <p class="who">
                <strong>{{ d.name }}{{ d.me ? ' (you)' : '' }}</strong>
                <span class="what">{{ caption(d) }}</span>
              </p>
            </li>
          }
        </ul>
      </div>
    </div>
  `,
  styles: `
    .office {
      display: grid;
      grid-template-columns: minmax(170px, 0.32fr) 1fr;
      gap: 0.8rem;
      padding: 0.8rem;
      border-radius: 14px;
      background:
        linear-gradient(180deg, rgba(124, 184, 255, 0.07), transparent 45%),
        repeating-linear-gradient(90deg, rgba(255, 255, 255, 0.025) 0 1px, transparent 1px 60px),
        #121a2c;
      border: 1px solid var(--border);
    }
    .room {
      display: grid;
      gap: 0.5rem;
      align-content: start;
      justify-items: center;
    }
    .glass {
      width: 100%;
      display: grid;
      justify-items: center;
      padding: 0.6rem 0.4rem 0.4rem;
      border-radius: 10px;
      background: linear-gradient(135deg, rgba(180, 220, 255, 0.16), rgba(180, 220, 255, 0.04) 60%, rgba(180, 220, 255, 0.12));
      border: 1px solid rgba(180, 220, 255, 0.25);
    }
    .glass cc-spec-client-face {
      width: 88px;
    }
    .name {
      margin: 0.2rem 0 0;
      font-size: 0.75rem;
      color: var(--muted);
      text-align: center;
    }
    .bubble {
      position: relative;
      margin: 0.3rem 0 0;
      background: #f7f5f0;
      color: #1f2430;
      border-radius: 12px;
      padding: 0.45rem 0.65rem;
      font-size: 0.82rem;
      line-height: 1.35;
      font-style: italic;
      animation: pop 0.35s ease both;
    }
    .bubble::before {
      content: '';
      position: absolute;
      top: -7px;
      left: 50%;
      border: 7px solid transparent;
      border-top: 0;
      border-bottom-color: #f7f5f0;
      transform: translateX(-50%);
    }
    .bubble[data-mood='upset'] {
      background: #ffe3e0;
    }
    .bubble[data-mood='upset']::before {
      border-bottom-color: #ffe3e0;
    }
    .bubble[data-mood='delighted'] {
      background: #e4fbef;
    }
    .bubble[data-mood='delighted']::before {
      border-bottom-color: #e4fbef;
    }
    .floor {
      display: grid;
      gap: 0.6rem;
      align-content: start;
    }
    .wall {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      gap: 0.3rem;
      flex-wrap: wrap;
    }
    .wall li {
      flex: 1 1 0;
      min-width: 5.2rem;
      font-size: 0.74rem;
      padding: 0.3rem 0.5rem;
      border-radius: 6px;
      background: rgba(255, 243, 168, 0.08);
      border: 1px dashed rgba(255, 243, 168, 0.25);
      color: var(--muted);
      white-space: nowrap;
    }
    .wall li.past {
      opacity: 0.55;
      text-decoration: line-through;
    }
    .wall li.now {
      background: #fff3a8;
      color: #2b2410;
      border-style: solid;
      font-weight: 700;
      transform: rotate(-1.5deg);
    }
    .count {
      float: right;
      font-family: var(--mono);
    }
    .desks {
      list-style: none;
      margin: 0;
      padding: 0;
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(112px, 1fr));
      gap: 0.5rem;
    }
    .desk {
      position: relative;
      display: grid;
      justify-items: center;
      padding: 0.3rem 0.3rem 0.4rem;
      border-radius: 10px;
      background: rgba(255, 255, 255, 0.03);
      border: 1px solid transparent;
    }
    .desk.me {
      border-color: var(--accent);
      background: rgba(124, 245, 196, 0.06);
    }
    svg {
      width: 100%;
      max-width: 120px;
    }
    .chair {
      fill: #2a3148;
    }
    .top {
      fill: #8a6a4a;
    }
    .leg {
      fill: #5e4834;
    }
    .screen {
      fill: #1b2030;
      stroke: #3a4460;
      stroke-width: 1.5;
    }
    .monitor text {
      font-size: 11px;
    }
    .arm {
      stroke-width: 6;
      stroke-linecap: round;
    }
    .mug rect {
      fill: #f7f5f0;
    }
    .mug path {
      fill: none;
      stroke: #f7f5f0;
      stroke-width: 1.5;
    }
    [data-state='working'] .screen {
      fill: #23345a;
      animation: glow 1.6s ease-in-out infinite alternate;
    }
    [data-state='working'] .person {
      animation: type 0.5s ease-in-out infinite alternate;
    }
    [data-state='done'] .person {
      transform: rotate(-6deg);
      transform-origin: 50px 62px;
    }
    [data-state='slump'] .person {
      transform: translateY(5px);
    }
    [data-state='cheer'] .person {
      animation: hop 0.6s ease-in-out infinite alternate;
    }
    [data-state='thinking'] .person {
      animation: sway 2s ease-in-out infinite alternate;
      transform-origin: 50px 62px;
    }
    .badge {
      position: absolute;
      top: 0.2rem;
      right: 0.35rem;
      width: 1.3rem;
      height: 1.3rem;
      display: grid;
      place-items: center;
      border-radius: 50%;
      background: var(--accent);
      color: #0b1020;
      font-weight: 800;
      font-size: 0.8rem;
      animation: pop 0.3s ease both;
    }
    .dots {
      position: absolute;
      top: 0.45rem;
      right: 0.45rem;
      display: flex;
      gap: 2px;
    }
    .dots i {
      width: 4px;
      height: 4px;
      border-radius: 50%;
      background: var(--muted);
      animation: dot 1s ease-in-out infinite;
    }
    .dots i:nth-child(2) {
      animation-delay: 0.15s;
    }
    .dots i:nth-child(3) {
      animation-delay: 0.3s;
    }
    .who {
      margin: 0.1rem 0 0;
      display: grid;
      text-align: center;
      font-size: 0.78rem;
      line-height: 1.25;
    }
    .what {
      color: var(--muted);
      font-size: 0.72rem;
    }
    @keyframes glow {
      to {
        fill: #2e4a80;
      }
    }
    @keyframes type {
      to {
        transform: translateY(1.5px);
      }
    }
    @keyframes hop {
      to {
        transform: translateY(-4px);
      }
    }
    @keyframes sway {
      from {
        transform: rotate(-3deg);
      }
      to {
        transform: rotate(3deg);
      }
    }
    @keyframes dot {
      50% {
        transform: translateY(-3px);
        background: var(--accent);
      }
    }
    @keyframes pop {
      from {
        opacity: 0;
        transform: scale(0.8);
      }
    }
    @media (max-width: 700px) {
      .office {
        grid-template-columns: 1fr;
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .office *,
      .office *::before {
        animation: none !important;
      }
    }
  `,
})
export class SpecOfficeComponent {
  readonly view = input.required<SpecView>();
  readonly meId = input<string | null>(null);

  protected readonly steps = STEPS;

  /** Demo: the screen on show; kickoff after a demo and the end: the sprint's mood. */
  protected readonly mood = computed<ClientMood>(() => {
    const v = this.view();
    if (v.phase === 'demo' && v.demo) return v.reveals[v.demo.index]?.mood ?? 'waiting';
    if (v.phase === 'done' && v.outcome) return v.outcome.result === 'victory' ? 'delighted' : 'upset';
    if ((v.phase === 'kickoff' || v.phase === 'retro') && v.moods.length) return specMood(v.moods.at(-1)!);
    return 'waiting';
  });

  protected readonly line = computed<string | null>(() => {
    const v = this.view();
    if (v.phase === 'demo' && v.demo) return v.reveals[v.demo.index]?.reaction ?? null;
    if (v.phase === 'done' && v.outcome) return v.outcome.result === 'victory' ? 'Same time next quarter?' : 'I’m taking my business elsewhere.';
    if (v.phase === 'kickoff') return v.sprint === 1 ? KICKOFF_LINES.waiting : KICKOFF_LINES[this.mood()];
    return CLIENT_LINES[v.phase] ?? null;
  });

  protected readonly doneCount = computed(() => this.view().screens.filter((s) => s.done).length);

  protected readonly desks = computed<Desk[]>(() => {
    const v = this.view();
    const step = (STEPS as string[]).includes(v.phase) ? (v.phase as SpecStep) : null;
    return v.players.map((p, i) => {
      let role: string | null = null;
      let screen: string | null = null;
      let icon = '💤';
      let state: DeskState = 'watching';
      if (step) {
        const s = v.screens.find((sc) => sc.chain.some((c) => c.step === step && c.userId === p.userId));
        if (s) {
          role = STEP_TITLES[step].role;
          icon = STEP_TITLES[step].icon;
          screen = s.title;
          state = s.done ? 'done' : 'working';
        }
      } else if (v.phase === 'kickoff' || v.phase === 'client') {
        icon = '📧';
        state = v.ready.includes(p.userId) ? 'done' : 'reading';
      } else if (v.phase === 'retro') {
        icon = '🗳️';
        state = v.retro?.voted.includes(p.userId) ? 'done' : 'thinking';
      } else if (v.phase === 'demo') {
        icon = '🎬';
      } else if (v.phase === 'done') {
        icon = v.outcome?.result === 'victory' ? '🎉' : '📦';
        state = v.outcome?.result === 'victory' ? 'cheer' : 'slump';
      }
      return {
        userId: p.userId,
        name: p.displayName,
        shirt: SHIRTS[i % SHIRTS.length]!,
        skin: SKIN[i % SKIN.length]!,
        hair: HAIR[i % HAIR.length]!,
        state,
        role,
        icon,
        screen,
        me: p.userId === this.meId(),
      };
    });
  });

  protected icon(s: SpecStep): string {
    return STEP_TITLES[s].icon;
  }

  protected role(s: SpecStep): string {
    return STEP_TITLES[s].role;
  }

  protected isPast(s: SpecStep): boolean {
    const phase = this.view().phase;
    if (phase === 'demo' || phase === 'retro' || phase === 'done') return true;
    const at = STEPS.indexOf(phase as SpecStep);
    return at > STEPS.indexOf(s);
  }

  protected caption(d: Desk): string {
    switch (d.state) {
      case 'working':
        return `${d.role} · ${d.screen}`;
      case 'done':
        return d.role ? `${d.role} · handed in` : this.view().phase === 'retro' ? 'voted' : 'ready';
      case 'reading':
        return 'reading the email';
      case 'thinking':
        return 'thinking it over';
      case 'cheer':
        return 'renewed!';
      case 'slump':
        return 'packing up';
      default:
        return 'watching the demo';
    }
  }
}
