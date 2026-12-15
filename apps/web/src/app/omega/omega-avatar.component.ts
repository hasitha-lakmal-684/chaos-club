import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { OmegaView } from '@chaos-club/shared-contracts';

/** How OMEGA feels right now. Drives colour and motion only. */
export type OmegaMood = 'thinking' | 'calm' | 'smug' | 'rattled' | 'triumphant' | 'defeated';

/** Reads OMEGA's mood off the shared game state. */
export function omegaMood(v: OmegaView | null): OmegaMood {
  if (!v) return 'thinking';
  if (v.outcome) return v.outcome.result === 'victory' ? 'defeated' : 'triumphant';
  if (v.phase === 'genesis' || v.omegaThinking) return 'thinking';
  const last = v.rounds.at(-1);
  if (v.phase === 'confrontation' || v.weaknessesFound >= 2) return 'rattled';
  if (last?.tier === 'success') return 'rattled';
  if (last?.tier === 'failure' || v.protocol >= 7) return 'smug';
  return 'calm';
}

const MOOD_LABEL: Record<OmegaMood, string> = {
  thinking: 'OMEGA is thinking',
  calm: 'OMEGA is calm',
  smug: 'OMEGA is pleased with itself',
  rattled: 'OMEGA is rattled',
  triumphant: 'OMEGA is triumphant',
  defeated: 'OMEGA is shutting down',
};

/**
 * OMEGA's face: an animated machine eye. The ring of ten ticks is the Protocol meter; the iris
 * colour and motion follow OMEGA's mood. Pure SVG + CSS, no images, no AI.
 */
@Component({
  selector: 'cc-omega-avatar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[attr.data-mood]': 'mood()',
    '[style.--size.px]': 'size()',
    role: 'img',
    '[attr.aria-label]': 'label()',
  },
  template: `
    <svg viewBox="-100 -100 200 200" aria-hidden="true">
      <defs>
        <radialGradient [attr.id]="'iris-' + uid" cx="0.5" cy="0.5" r="0.5" fx="0.38" fy="0.35">
          <stop offset="0%" style="stop-color: var(--eye-hot)" />
          <stop offset="55%" style="stop-color: var(--eye)" />
          <stop offset="100%" style="stop-color: var(--eye-dark)" />
        </radialGradient>
      </defs>
      <circle class="halo" r="92" />
      <g class="spin slow"><circle class="dash" r="86" /></g>
      <g class="ticks">
        @for (t of ticks(); track t.i) {
          <line [class.on]="t.on" x1="0" y1="-78" x2="0" y2="-66" [attr.transform]="'rotate(' + t.deg + ')'" [style.--i]="t.i" />
        }
      </g>
      <g class="spin fast"><circle class="dash thin" r="58" /></g>
      <g class="look">
        <circle class="iris" r="40" [attr.fill]="'url(#iris-' + uid + ')'" />
        <circle class="pupil" r="14" />
        <circle class="glint" cx="-12" cy="-14" r="5" />
      </g>
      <rect class="lid" x="-100" y="-100" width="200" height="200" />
    </svg>
  `,
  styles: `
    :host {
      --size: 96px;
      --eye: var(--theme-accent, #ff4d6d);
      --eye-hot: #ffffff;
      --eye-dark: #200610;
      --ring: var(--theme-accent, #ff4d6d);
      display: inline-block;
      width: var(--size);
      height: var(--size);
      flex: none;
    }
    :host([data-mood='smug']),
    :host([data-mood='triumphant']) {
      --eye: #ff4d6d;
      --ring: #ff4d6d;
    }
    :host([data-mood='rattled']) {
      --eye: #ffb454;
      --ring: #ffb454;
    }
    :host([data-mood='defeated']) {
      --eye: #5b6684;
      --ring: #5b6684;
      --eye-hot: #9aa3bd;
    }
    svg {
      width: 100%;
      height: 100%;
      overflow: visible;
      filter: drop-shadow(0 0 calc(var(--size) / 10) color-mix(in srgb, var(--ring) 55%, transparent));
    }
    .halo {
      fill: color-mix(in srgb, var(--ring) 10%, transparent);
      stroke: color-mix(in srgb, var(--ring) 35%, transparent);
      stroke-width: 1;
    }
    .dash {
      fill: none;
      stroke: var(--ring);
      stroke-width: 2;
      stroke-dasharray: 3 9;
      opacity: 0.7;
    }
    .dash.thin {
      stroke-width: 1.5;
      stroke-dasharray: 18 6 2 6;
      opacity: 0.5;
    }
    .ticks line {
      stroke: color-mix(in srgb, var(--ring) 25%, transparent);
      stroke-width: 6;
      stroke-linecap: round;
      transition: stroke 0.5s ease;
    }
    .ticks line.on {
      stroke: var(--ring);
      animation: tick-on 0.6s ease-out both;
      animation-delay: calc(var(--i) * 60ms);
    }
    .iris {
      transition: fill 0.6s ease;
    }
    .pupil {
      fill: #05060c;
    }
    .glint {
      fill: rgba(255, 255, 255, 0.75);
    }
    .lid {
      fill: var(--bg, #070b16);
      transform-origin: 0 0;
      transform: scaleY(0);
    }
    .spin {
      transform-origin: 0 0;
      animation: spin 24s linear infinite;
    }
    .spin.fast {
      animation-duration: 9s;
      animation-direction: reverse;
    }
    .look {
      animation: look 7s ease-in-out infinite;
    }
    .pupil {
      transform-origin: 0 0;
      animation: breathe 4s ease-in-out infinite;
    }
    .lid {
      animation: blink 6s ease-in-out infinite;
    }
    :host([data-mood='thinking']) .spin {
      animation-duration: 3s;
    }
    :host([data-mood='thinking']) .look {
      animation: scan 1.6s ease-in-out infinite;
    }
    :host([data-mood='smug']) .pupil,
    :host([data-mood='triumphant']) .pupil {
      animation: narrow 3s ease-in-out infinite;
    }
    :host([data-mood='rattled']) svg {
      animation: glitch 2.4s steps(1) infinite;
    }
    :host([data-mood='defeated']) .spin,
    :host([data-mood='defeated']) .look,
    :host([data-mood='defeated']) .pupil {
      animation: none;
    }
    :host([data-mood='defeated']) .lid {
      animation: shut 2.5s ease-in forwards;
    }
    @keyframes spin {
      to {
        transform: rotate(360deg);
      }
    }
    @keyframes look {
      0%, 100% { transform: translate(0, 0); }
      20% { transform: translate(9px, -3px); }
      45% { transform: translate(-8px, 4px); }
      70% { transform: translate(3px, 7px); }
    }
    @keyframes scan {
      0%, 100% { transform: translate(-14px, 0); }
      50% { transform: translate(14px, 0); }
    }
    @keyframes breathe {
      0%, 100% { transform: scale(1); }
      50% { transform: scale(1.18); }
    }
    @keyframes narrow {
      0%, 100% { transform: scale(0.55, 1.1); }
      50% { transform: scale(0.4, 1.15); }
    }
    @keyframes blink {
      0%, 92%, 100% { transform: scaleY(0); }
      95% { transform: scaleY(1); }
    }
    @keyframes shut {
      to { transform: scaleY(1); }
    }
    @keyframes glitch {
      0%, 100% { transform: none; }
      10% { transform: translate(3px, -2px) skewX(6deg); }
      12% { transform: none; }
      55% { transform: translate(-4px, 1px); }
      57% { transform: none; }
    }
    @keyframes tick-on {
      from { stroke-width: 12; opacity: 0; }
    }
    @media (prefers-reduced-motion: reduce) {
      *, svg {
        animation: none !important;
      }
      :host([data-mood='defeated']) .lid {
        transform: scaleY(1);
      }
    }
  `,
})
export class OmegaAvatarComponent {
  private static next = 0;
  protected readonly uid = ++OmegaAvatarComponent.next;
  readonly mood = input<OmegaMood>('calm');
  readonly protocol = input(0);
  readonly max = input(10);
  readonly size = input(96);

  protected readonly label = computed(() => MOOD_LABEL[this.mood()]);
  protected readonly ticks = computed(() =>
    Array.from({ length: this.max() }, (_, i) => ({ i, deg: (360 / this.max()) * i, on: i < this.protocol() })),
  );
}
