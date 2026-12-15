import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { CreaturePart, CreaturePartView, CreatureReaction, CreatureStroke } from '@chaos-club/shared-contracts';
import { figureBox, FRAME, LAYOUT, PAINT_ORDER, placeTransform, strokeColour, strokePath, strokeWidth } from './creature-geometry';

export type CreatureMood = 'idle' | 'dance' | 'sulk';

const REACTION_ICONS: Record<CreatureReaction, string> = { warmer: '🔥', colder: '🧊', agony: '😩' };

/**
 * The stitched creature: every part's drawing placed on the skeleton, alive. Each part has its own
 * idle loop (the head looks around, the tail swishes, the legs wobble, the wings flap). In the
 * decode a lamp's cone of light falls on the part in the spotlight while the rest dims; the
 * suggested word floats next to it and the artist's reactions bubble up from it. It dances when
 * the team gets a part right and sulks when they miss. Reduced motion: no animation.
 */
@Component({
  selector: 'cc-creature-figure',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg class="figure" [attr.viewBox]="box()" role="img" [attr.aria-label]="label()" data-testid="creature-figure">
      <defs>
        <linearGradient [attr.id]="uid + '-cone'" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#ffe9a8" stop-opacity="0.55" />
          <stop offset="1" stop-color="#ffe9a8" stop-opacity="0.12" />
        </linearGradient>
      </defs>
      @if (cone(); as c) {
        <g class="lamp" aria-hidden="true">
          <polygon class="cone" [attr.points]="c.points" [attr.fill]="'url(#' + uid + '-cone)'" />
          <ellipse class="pool" [attr.cx]="c.cx" [attr.cy]="c.poolY" [attr.rx]="c.poolRx" [attr.ry]="c.poolRx * 0.18" />
          <path class="shade" [attr.d]="c.shade" />
        </g>
      }
      <g class="whole" [class.dance]="mood() === 'dance'" [class.sulk]="mood() === 'sulk'" [style.transform-origin]="origin()">
        @for (p of ordered(); track p.part; let i = $index) {
          <g
            class="part"
            [attr.data-part]="p.part"
            [class.dim]="spotlight() && spotlight() !== p.part"
            [class.lit]="spotlight() === p.part"
            [attr.transform]="place(p.part)"
          >
            <g class="wake" [class.on]="wake()" [style.animation-delay]="i * 0.22 + 's'">
              <g class="idle" [attr.data-anim]="p.part" [class.still]="still()" [style.animation-delay]="-i * 0.37 + 's'">
                @if (p.veiled) {
                  <!-- Hidden by the game's creator. -->
                  <g class="redacted" transform="rotate(-8 150 150)">
                    <rect x="30" y="110" width="240" height="80" rx="8" />
                    <text x="150" y="146" text-anchor="middle">REDACTED</text>
                    <text x="150" y="174" text-anchor="middle" class="small">by the Ethics Board</text>
                  </g>
                } @else if (!p.strokes?.length) {
                  <!-- Nobody drew it: a sad little stump. -->
                  <g class="stump"><ellipse cx="150" cy="150" rx="40" ry="26" /><text x="150" y="158" text-anchor="middle">?</text></g>
                }
                @for (s of p.strokes ?? []; track $index) {
                  <path [attr.d]="path(s)" [attr.stroke]="colour(s)" [attr.stroke-width]="width(s)" />
                }
              </g>
            </g>
          </g>
        }
      </g>
      <!-- Labels on top of everything: decoded words, the suggestion, reactions. -->
      @if (labels()) {
        @for (t of tags(); track t.part) {
          <text class="tag" [class.right]="t.right" [attr.x]="t.x" [attr.y]="t.y" text-anchor="middle">{{ t.text }}</text>
        }
      }
      @if (suggestionTag(); as s) {
        <text class="suggest" [attr.x]="s.x" [attr.y]="s.y" text-anchor="middle" data-testid="figure-suggestion">{{ s.text }}</text>
      }
      @if (bubbleAt(); as b) {
        @for (r of recentReactions(); track r.id; let j = $index) {
          <text class="bubble" [attr.x]="b.x + j * 46" [attr.y]="b.y">{{ icon(r.reaction) }}</text>
        }
      }
    </svg>
  `,
  styles: `
    :host {
      display: block;
    }
    .figure {
      width: 100%;
      max-height: 62vh;
      display: block;
      overflow: visible;
    }
    path {
      fill: none;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    .part {
      transition: opacity 0.35s ease;
    }
    .part.dim {
      opacity: 0.2;
    }
    .cone {
      mix-blend-mode: screen;
    }
    .pool {
      fill: rgba(255, 233, 168, 0.35);
    }
    .shade {
      fill: #3b3f4d;
      stroke: #1e2029;
      stroke-width: 3;
    }
    .stump ellipse {
      fill: #c9b9a0;
      stroke: #8a7a62;
      stroke-width: 4;
    }
    .redacted rect {
      fill: #f2c12e;
      stroke: #1f2430;
      stroke-width: 5;
    }
    .redacted text {
      font: 800 34px var(--mono);
      fill: #1f2430;
      letter-spacing: 3px;
    }
    .redacted text.small {
      font-size: 16px;
      letter-spacing: 1px;
    }
    .stump text {
      font: 700 28px var(--mono);
      fill: #5a4c38;
    }
    .tag,
    .suggest {
      font: 700 30px system-ui, sans-serif;
      paint-order: stroke;
      stroke: #fbf7ee;
      stroke-width: 8px;
      stroke-linejoin: round;
      fill: #b3261e;
    }
    .tag.right {
      fill: #1f7a3d;
    }
    .suggest {
      font-size: 36px;
      fill: #8a5a00;
      animation: pop 0.35s ease-out both;
    }
    .bubble {
      font-size: 44px;
      animation: float 1.8s ease-out both;
    }
    @keyframes pop {
      from {
        opacity: 0;
        transform: translateY(10px);
      }
    }
    @keyframes float {
      from {
        opacity: 0;
        transform: translateY(30px);
      }
      25% {
        opacity: 1;
      }
      to {
        opacity: 0.9;
        transform: translateY(-20px);
      }
    }

    /* Waking up: parts drop in one by one when the creature is first stitched. */
    .wake.on {
      animation: wake 0.6s cubic-bezier(0.3, 1.6, 0.5, 1) both;
      transform-box: view-box;
      transform-origin: 150px 150px;
    }
    @keyframes wake {
      from {
        opacity: 0;
        transform: translateY(-60px) scale(0.6) rotate(-8deg);
      }
    }

    /* Idle loops, per part (origins in the part's own 300-unit frame). */
    .idle {
      transform-box: view-box;
      animation-iteration-count: infinite;
      animation-timing-function: ease-in-out;
      animation-direction: alternate;
    }
    .idle[data-anim='head'] {
      transform-origin: 150px 270px;
      animation-name: tilt;
      animation-duration: 2.6s;
    }
    .idle[data-anim='body'] {
      transform-origin: 150px 290px;
      animation-name: breathe;
      animation-duration: 3.2s;
    }
    .idle[data-anim='legs'] {
      transform-origin: 150px 0px;
      animation-name: wobble;
      animation-duration: 0.9s;
    }
    .idle[data-anim='tail'] {
      transform-origin: 0px 150px;
      animation-name: swish;
      animation-duration: 1.6s;
    }
    .idle[data-anim='arms'] {
      transform-origin: 150px 40px;
      animation-name: shrug;
      animation-duration: 2.2s;
    }
    .idle[data-anim='wings'] {
      transform-origin: 150px 150px;
      animation-name: flap;
      animation-duration: 0.7s;
    }
    .idle[data-anim='crest'] {
      transform-origin: 150px 300px;
      animation-name: wiggle;
      animation-duration: 1.9s;
    }
    .idle[data-anim='feet'] {
      transform-origin: 150px 150px;
      animation-name: tap;
      animation-duration: 0.6s;
    }
    .idle.still {
      animation: none;
    }
    @keyframes tilt {
      from {
        transform: rotate(-5deg);
      }
      to {
        transform: rotate(5deg);
      }
    }
    @keyframes breathe {
      from {
        transform: scale(1, 1);
      }
      to {
        transform: scale(1.03, 0.96);
      }
    }
    @keyframes wobble {
      from {
        transform: skewX(-4deg);
      }
      to {
        transform: skewX(4deg);
      }
    }
    @keyframes swish {
      from {
        transform: rotate(-12deg);
      }
      to {
        transform: rotate(10deg);
      }
    }
    @keyframes shrug {
      from {
        transform: translateY(0) scaleY(1);
      }
      to {
        transform: translateY(-6px) scaleY(1.04);
      }
    }
    @keyframes flap {
      from {
        transform: scaleX(1);
      }
      to {
        transform: scaleX(0.86);
      }
    }
    @keyframes wiggle {
      from {
        transform: rotate(-7deg);
      }
      to {
        transform: rotate(7deg);
      }
    }
    @keyframes tap {
      from {
        transform: translateY(0);
      }
      to {
        transform: translateY(-6px);
      }
    }

    /* The whole creature: a happy dance, or a sulk. */
    .whole {
      transform-box: view-box;
      transition: filter 0.4s ease;
    }
    .whole.dance {
      animation: dance 0.5s ease-in-out 4 alternate;
    }
    .whole.sulk {
      animation: sulk 0.9s ease-out both;
      filter: saturate(0.4) brightness(0.92);
    }
    @keyframes dance {
      0% {
        transform: translateY(0) rotate(0);
      }
      50% {
        transform: translateY(-40px) rotate(-6deg);
      }
      100% {
        transform: translateY(0) rotate(6deg);
      }
    }
    @keyframes sulk {
      to {
        transform: translateY(18px) rotate(-3deg) scaleY(0.95);
      }
    }

    @media (prefers-reduced-motion: reduce) {
      .idle,
      .wake.on,
      .whole.dance,
      .whole.sulk,
      .bubble,
      .suggest {
        animation: none !important;
      }
    }
  `,
})
export class CreatureFigureComponent {
  readonly parts = input.required<CreaturePartView[]>();
  readonly spotlight = input<CreaturePart | null>(null);
  /** The word the team is suggesting for the spotlight part. */
  readonly suggestion = input<string | null>(null);
  readonly reactions = input<{ id: number; reaction: CreatureReaction }[]>([]);
  readonly mood = input<CreatureMood>('idle');
  /** Play the waking-up animation (parts drop in one by one). */
  readonly wake = input(false);
  /** Show decoded words next to their parts. */
  readonly labels = input(true);
  /** No idle loops (small thumbnails). */
  readonly still = input(false);

  /** Gradient ids must be unique per figure on the page. */
  protected readonly uid = `cf${Math.random().toString(36).slice(2, 8)}`;
  protected readonly frame = FRAME;
  protected readonly box = computed(() => figureBox(this.parts().map((p) => p.part)));
  private readonly boxNums = computed(() => this.box().split(' ').map(Number) as [number, number, number, number]);
  protected readonly origin = computed(() => {
    const [x, y, w, h] = this.boxNums();
    return `${x + w / 2}px ${y + h}px`;
  });
  protected readonly ordered = computed(() => PAINT_ORDER.map((p) => this.parts().find((x) => x.part === p)).filter((p): p is CreaturePartView => !!p));
  protected readonly label = computed(() => `A creature made of ${this.parts().length} hand-drawn parts`);

  /** The lamp above the figure and its cone of light onto the spotlight part. */
  protected readonly cone = computed(() => {
    const part = this.spotlight();
    if (!part) return null;
    const r = rectOf(part);
    const [bx, by, bw] = this.boxNums();
    const cx = Math.min(Math.max(r.cx, bx + 60), bx + bw - 60);
    const top = by + 10;
    const half = r.w * 0.6;
    return {
      cx,
      points: `${cx - 14},${top + 26} ${cx + 14},${top + 26} ${r.cx + half},${r.y + r.h} ${r.cx - half},${r.y + r.h}`,
      poolY: r.y + r.h - 6,
      poolRx: half,
      shade: `M${cx - 34} ${top + 30} Q${cx} ${top - 22} ${cx + 34} ${top + 30} Z`,
    };
  });

  protected readonly tags = computed(() =>
    this.parts()
      .filter((p) => p.result)
      .map((p) => {
        const r = rectOf(p.part);
        return { part: p.part, right: p.result!.correct, text: `${p.result!.correct ? '✓' : '✗'} ${p.result!.actual}`, x: r.cx, y: r.y + r.h - 12 };
      }),
  );

  protected readonly suggestionTag = computed(() => {
    const part = this.spotlight();
    const word = this.suggestion();
    if (!part || !word) return null;
    const r = rectOf(part);
    return { text: `“${word}”?`, x: r.cx, y: Math.max(this.boxNums()[1] + 40, r.y + 34) };
  });

  protected readonly bubbleAt = computed(() => {
    const part = this.spotlight();
    if (!part) return null;
    const r = rectOf(part);
    return { x: r.x + r.w - 40, y: r.y + 60 };
  });
  protected readonly recentReactions = computed(() => this.reactions().slice(-3));

  protected readonly place = placeTransform;
  protected readonly path = (s: CreatureStroke) => strokePath(s.p);
  protected readonly colour = strokeColour;
  protected readonly width = strokeWidth;
  protected icon(r: CreatureReaction): string {
    return REACTION_ICONS[r];
  }
}

function rectOf(part: CreaturePart): { x: number; y: number; w: number; h: number; cx: number } {
  const l = LAYOUT[part];
  const w = FRAME * l.scale;
  return { x: l.x, y: l.y, w, h: w, cx: l.x + w / 2 };
}
