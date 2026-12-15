import { ChangeDetectionStrategy, Component, computed, effect, input, output, signal, type OnDestroy } from '@angular/core';
import type { InterrogationExchange, InterrogationSuspectView } from '@chaos-club/shared-contracts';
import { SuspectFaceComponent } from './suspect-face.component';

/** What anyone says when pointed at: the same few lines for every suspect, so it gives nothing away. */
const PROTESTS = ['Me?! That is outrageous!', 'You have got the wrong person!', 'I want to speak to my lawyer.', 'Prove it!'];
const protest = (id: string) => PROTESTS[[...id].reduce((n, ch) => n + ch.charCodeAt(0), 0) % PROTESTS.length];

const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * The interview room: a lamp over a table and the suspect being questioned, large. Their answer
 * types out in a speech bubble while they talk; a crack slams the table and swings the lamp.
 * While the team accuses someone, they sit under a red light with the accuser's finger pointing at
 * them. After the accusation the culprit sits under the spotlight with their confession. Purely
 * visual, apart from the "It was you!" button, which only tells the page who you pointed at.
 */
@Component({
  selector: 'cc-interview-room',
  imports: [SuspectFaceComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="room" [class.slam]="slamming()" [class.reveal]="!!confession()" [class.accused]="accusing()" data-testid="interview-room">
      <svg class="bg" viewBox="0 0 800 300" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <defs>
          <radialGradient id="ir-light" cx="50%" cy="20%" r="60%">
            <stop offset="0" stop-color="rgba(255,226,150,0.35)" />
            <stop offset="1" stop-color="rgba(255,226,150,0)" />
          </radialGradient>
        </defs>
        <rect width="800" height="300" fill="#141823" />
        @for (x of [0, 1, 2, 3, 4, 5, 6, 7]; track x) {
          <line [attr.x1]="x * 100 + 50" y1="0" [attr.x2]="x * 100 + 50" y2="230" stroke="#10131c" stroke-width="3" />
        }
        <!-- the one-way mirror -->
        <rect x="560" y="40" width="200" height="120" rx="4" fill="#0b0e15" stroke="#2c3344" stroke-width="5" />
        <line x1="580" y1="60" x2="640" y2="140" stroke="rgba(255,255,255,0.06)" stroke-width="10" />
        <line x1="620" y1="50" x2="700" y2="150" stroke="rgba(255,255,255,0.04)" stroke-width="6" />
        <rect y="230" width="800" height="70" fill="#0d1017" />
        <rect width="800" height="300" fill="url(#ir-light)" />
      </svg>

      <!-- the lamp -->
      <div class="lamp" [class.swing]="slamming()">
        <span class="cord"></span>
        <span class="shade"></span>
        <span class="cone"></span>
      </div>

      @if (suspect(); as s) {
        @if (accusing()) {
          <p class="pointing" data-testid="room-accused"><span class="finger" aria-hidden="true">👉</span> {{ accusedBy() }}: “It was you, {{ s.name }}!”</p>
        }
        <div class="seat" [class.jump]="slamming()">
          <cc-suspect-face
            [look]="s.look"
            [name]="s.name"
            [stress]="accusing() ? 3 : s.stress"
            [lying]="lying()"
            [talking]="talking()"
            [cracked]="s.cracked && !confession()"
            [size]="150"
          />
        </div>
        @if (bubble(); as text) {
          <p class="bubble" [class.thinking]="thinking()" aria-live="polite" data-testid="room-bubble">
            @if (heading(); as h) {
              <span class="who">{{ h }}</span>
            }
            {{ text }}
          </p>
        }
        @if (canAccuse() && !accusing()) {
          <button type="button" class="accuse" (click)="accuse.emit(s.id)" data-testid="room-accuse">👉 It was you!</button>
        }
      } @else {
        <p class="empty">Pick a suspect to bring into the room.</p>
      }

      <!-- the table -->
      <div class="table">
        <span class="folder"></span><span class="cup"></span>
        @if (suspect(); as s) {
          <span class="nameplate">{{ s.name }}</span>
        }
      </div>
    </div>
  `,
  styles: `
    .room {
      position: relative;
      height: 300px;
      border-radius: 14px;
      overflow: hidden;
      border: 1px solid rgba(255, 255, 255, 0.08);
    }
    .bg {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
    }
    .lamp {
      position: absolute;
      left: 50%;
      top: 0;
      width: 0;
      transform-origin: 0 0;
      animation: sway 5s ease-in-out infinite;
    }
    .lamp.swing {
      animation: swing 1.6s ease-out;
    }
    .cord {
      position: absolute;
      left: -1px;
      top: 0;
      width: 2px;
      height: 46px;
      background: #555c6b;
    }
    .shade {
      position: absolute;
      left: -28px;
      top: 44px;
      width: 56px;
      height: 22px;
      border-radius: 28px 28px 4px 4px;
      background: linear-gradient(180deg, #3c4456, #262c3a);
    }
    .cone {
      position: absolute;
      left: -150px;
      top: 64px;
      width: 300px;
      height: 240px;
      background: radial-gradient(ellipse at 50% 0%, rgba(255, 228, 150, 0.32), rgba(255, 228, 150, 0) 70%);
      clip-path: polygon(40% 0, 60% 0, 100% 100%, 0 100%);
      pointer-events: none;
    }
    .seat {
      position: absolute;
      left: 50%;
      bottom: 44px;
      transform: translateX(-50%);
      text-align: center;
    }
    .seat.jump {
      animation: slam 0.5s ease-out;
    }
    .nameplate {
      position: absolute;
      left: 50%;
      top: 12px;
      transform: translateX(-50%);
      padding: 0.15rem 0.6rem;
      border-radius: 4px;
      background: linear-gradient(180deg, #e9cf86, #b8913a);
      color: #2a1c08;
      font-weight: 800;
      font-size: 0.78rem;
      white-space: nowrap;
      box-shadow: 0 2px 0 rgba(0, 0, 0, 0.4);
    }
    .table {
      position: absolute;
      left: 22%;
      right: 22%;
      bottom: 0;
      height: 54px;
      border-radius: 10px 10px 0 0;
      background: linear-gradient(180deg, #5a3f2a, #3a281a);
      box-shadow: 0 -4px 12px rgba(0, 0, 0, 0.5);
    }
    .folder {
      position: absolute;
      left: 18%;
      top: 10px;
      width: 70px;
      height: 26px;
      border-radius: 3px;
      background: #d9b56a;
      transform: rotate(-6deg);
    }
    .cup {
      position: absolute;
      right: 18%;
      top: 6px;
      width: 22px;
      height: 26px;
      border-radius: 3px 3px 8px 8px;
      background: #e8e8ec;
    }
    .slam .folder {
      animation: papers 0.6s ease-out;
    }
    .bubble {
      position: absolute;
      left: calc(50% + 95px);
      top: 30px;
      max-width: min(40%, 320px);
      margin: 0;
      padding: 0.6rem 0.8rem;
      border-radius: 14px;
      background: #fff6e2;
      color: #2a1c08;
      font-size: 0.92rem;
      line-height: 1.35;
      box-shadow: 0 6px 18px rgba(0, 0, 0, 0.45);
      display: grid;
      gap: 0.15rem;
    }
    .bubble::after {
      content: '';
      position: absolute;
      left: -9px;
      top: 22px;
      border: 9px solid transparent;
      border-left: 0;
      border-right-color: #fff6e2;
    }
    .bubble.thinking {
      font-style: italic;
      color: #7a6a4a;
    }
    .who {
      font-size: 0.7rem;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: #9a5a17;
    }
    .reveal .bubble {
      background: #ffe1e1;
    }
    .reveal .bubble::after {
      border-right-color: #ffe1e1;
    }
    .accused .cone {
      background: radial-gradient(ellipse at 50% 0%, rgba(255, 90, 90, 0.42), rgba(255, 90, 90, 0) 70%);
    }
    .accused .bubble {
      background: #ffe9d6;
    }
    .accused .bubble::after {
      border-right-color: #ffe9d6;
    }
    .pointing {
      position: absolute;
      left: 12px;
      top: 12px;
      margin: 0;
      max-width: 40%;
      padding: 0.4rem 0.7rem;
      border-radius: 10px;
      background: rgba(217, 71, 79, 0.92);
      color: #fff;
      font-weight: 800;
      font-size: 0.9rem;
      box-shadow: 0 4px 14px rgba(0, 0, 0, 0.45);
    }
    .finger {
      display: inline-block;
      animation: jab 0.9s ease-in-out infinite;
    }
    .accuse {
      position: absolute;
      right: 12px;
      bottom: 64px;
      padding: 0.45rem 0.8rem;
      border: 0;
      border-radius: 999px;
      background: #d9474f;
      color: #fff;
      font-weight: 800;
      cursor: pointer;
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.45);
    }
    .accuse:hover {
      background: #e85a62;
    }
    .empty {
      position: absolute;
      inset: 0;
      display: grid;
      place-items: center;
      margin: 0;
      color: var(--muted);
    }
    @media (max-width: 640px) {
      .room {
        height: 360px;
      }
      .seat {
        left: 26%;
      }
      .bubble {
        left: auto;
        right: 10px;
        top: 14px;
        max-width: 55%;
        font-size: 0.82rem;
      }
      .bubble::after {
        display: none;
      }
      .pointing {
        top: 8px;
        left: 8px;
        right: 8px;
        max-width: none;
        font-size: 0.8rem;
      }
      .accused .bubble {
        top: 62px;
      }
      .accuse {
        bottom: 62px;
        right: 8px;
      }
    }
    @keyframes jab {
      0%,
      100% {
        transform: translateX(0);
      }
      50% {
        transform: translateX(6px);
      }
    }
    @keyframes sway {
      0%,
      100% {
        transform: rotate(-2deg);
      }
      50% {
        transform: rotate(2deg);
      }
    }
    @keyframes swing {
      0% {
        transform: rotate(0);
      }
      20% {
        transform: rotate(18deg);
      }
      45% {
        transform: rotate(-12deg);
      }
      70% {
        transform: rotate(6deg);
      }
      100% {
        transform: rotate(0);
      }
    }
    @keyframes slam {
      0% {
        transform: translateX(-50%) translateY(0);
      }
      30% {
        transform: translateX(-50%) translateY(10px);
      }
      60% {
        transform: translateX(-52%) translateY(-4px);
      }
      100% {
        transform: translateX(-50%) translateY(0);
      }
    }
    @keyframes papers {
      30% {
        transform: rotate(-18deg) translateY(-14px);
      }
      100% {
        transform: rotate(-6deg);
      }
    }
    @media (prefers-reduced-motion: reduce) {
      :host * {
        animation: none !important;
      }
    }
  `,
})
export class InterviewRoomComponent implements OnDestroy {
  readonly suspect = input<InterrogationSuspectView | null>(null);
  /** The latest exchange with this suspect (null: nothing asked yet). */
  readonly exchange = input<InterrogationExchange | null>(null);
  /** After the accusation: what the culprit says. */
  readonly confession = input<string | null>(null);
  /** Someone accused this suspect (their name): the room turns on them. */
  readonly accusedBy = input<string | null>(null);
  /** Show the "It was you!" button. */
  readonly canAccuse = input(false);
  /** You pointed at the suspect in the room. */
  readonly accuse = output<string>();

  protected readonly typed = signal(0);
  protected readonly slamming = signal(false);
  private timer: ReturnType<typeof setInterval> | null = null;
  private slamTimer: ReturnType<typeof setTimeout> | null = null;
  private shownId: string | null = null;
  private started = false;

  protected readonly accusing = computed(() => !this.confession() && !!this.accusedBy());
  /** The full text the bubble is typing out. */
  private readonly fullText = computed(() => this.confession() ?? (this.accusing() ? protest(this.suspect()?.id ?? '') : (this.exchange()?.answer ?? null)));
  protected readonly thinking = computed(() => !this.confession() && !this.accusing() && !!this.exchange() && this.exchange()!.answer === null);
  protected readonly talking = computed(() => !!this.fullText() && this.typed() < this.fullText()!.length);
  protected readonly lying = computed(() => !this.confession() && (this.accusing() || !!this.exchange()?.lying) && !this.talking());
  protected readonly heading = computed(() => {
    if (this.confession()) return 'Confession';
    if (this.accusing()) return null;
    const x = this.exchange();
    return x ? `${x.askerName} asked: ${x.question}` : null;
  });
  protected readonly bubble = computed(() => {
    if (this.thinking()) return '…';
    const text = this.fullText();
    return text ? text.slice(0, this.typed()) || ' ' : null;
  });

  constructor() {
    effect(() => {
      // A new answer (or the confession) types out; a crack slams the table.
      const text = this.fullText();
      const id = this.confession() ? 'confession' : this.accusing() ? `accused:${this.suspect()?.id}` : this.exchange() ? `x${this.exchange()!.id}:${text === null ? 'wait' : 'done'}` : null;
      if (this.started && id === this.shownId) return;
      const first = !this.started;
      this.started = true;
      this.shownId = id;
      this.stopTyping();
      if (!text) {
        this.typed.set(0);
        return;
      }
      // Old answers (already on screen when the page opened) and reduced motion: no typing.
      if (first || reducedMotion()) {
        this.typed.set(text.length);
        return;
      }
      this.typed.set(0);
      this.timer = setInterval(() => {
        this.typed.update((n) => Math.min(text.length, n + 2));
        if (this.typed() >= text.length) this.stopTyping();
      }, 30);
      if ((this.exchange()?.cracked && !this.confession()) || this.accusing()) this.slam();
    });
  }

  ngOnDestroy(): void {
    this.stopTyping();
    if (this.slamTimer) clearTimeout(this.slamTimer);
  }

  private slam(): void {
    this.slamming.set(true);
    if (this.slamTimer) clearTimeout(this.slamTimer);
    this.slamTimer = setTimeout(() => this.slamming.set(false), 1600);
  }

  private stopTyping(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}
