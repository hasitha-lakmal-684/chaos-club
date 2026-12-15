import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import type { OmegaTheme } from '@chaos-club/shared-contracts';

/**
 * A slow, animated background for the setting OMEGA picked (snow, neon grid, spores, bubbles,
 * blowing sand or stars). CSS gradients only: no images, nothing to download. Sits behind the
 * page and never takes clicks. Still under prefers-reduced-motion.
 */
@Component({
  selector: 'cc-omega-backdrop',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[attr.data-theme]': 'theme()', 'aria-hidden': 'true' },
  template: `<div class="sky"></div><div class="far"></div><div class="near"></div>`,
  styles: `
    :host {
      position: fixed;
      inset: 0;
      z-index: -1;
      pointer-events: none;
      overflow: hidden;
    }
    div {
      position: absolute;
      inset: -20%;
    }
    .far,
    .near {
      background-repeat: repeat;
      opacity: 0.55;
    }
    .near {
      opacity: 0.35;
    }

    /* ice: falling snow over a cold blue night */
    :host([data-theme='ice']) .sky {
      background: radial-gradient(ellipse at 50% -10%, rgba(140, 200, 255, 0.28), transparent 60%), linear-gradient(#081426, #050a14);
    }
    :host([data-theme='ice']) .far,
    :host([data-theme='ice']) .near {
      background-image: radial-gradient(1.5px 1.5px at 20px 30px, #fff, transparent), radial-gradient(1px 1px at 90px 120px, #dff, transparent),
        radial-gradient(2px 2px at 150px 60px, #fff, transparent);
      background-size: 180px 180px;
      animation: fall 40s linear infinite;
    }
    :host([data-theme='ice']) .near {
      background-size: 260px 260px;
      animation-duration: 22s;
    }

    /* neon: a moving perspective grid under a magenta haze */
    :host([data-theme='neon']) .sky {
      background: radial-gradient(ellipse at 50% 110%, rgba(255, 60, 200, 0.25), transparent 55%), linear-gradient(#0a0618, #070b16);
    }
    :host([data-theme='neon']) .far {
      top: 45%;
      background-image: linear-gradient(rgba(0, 240, 255, 0.35) 1px, transparent 1px), linear-gradient(90deg, rgba(255, 60, 200, 0.3) 1px, transparent 1px);
      background-size: 60px 60px;
      transform: perspective(400px) rotateX(65deg);
      transform-origin: 50% 0;
      animation: grid 6s linear infinite;
    }

    /* jungle: drifting spores in a deep green canopy */
    :host([data-theme='jungle']) .sky {
      background: radial-gradient(ellipse at 20% 0%, rgba(80, 200, 120, 0.25), transparent 60%), linear-gradient(#05140c, #04100a);
    }
    :host([data-theme='jungle']) .far,
    :host([data-theme='jungle']) .near {
      background-image: radial-gradient(2px 2px at 30px 40px, rgba(190, 255, 140, 0.9), transparent), radial-gradient(1.5px 1.5px at 120px 150px, rgba(140, 255, 200, 0.8), transparent);
      background-size: 200px 200px;
      animation: rise 50s linear infinite;
    }
    :host([data-theme='jungle']) .near {
      animation-duration: 30s;
      background-size: 300px 300px;
    }

    /* deep sea: rising bubbles and light shafts */
    :host([data-theme='deep-sea']) .sky {
      background: linear-gradient(100deg, transparent 40%, rgba(120, 220, 255, 0.08) 45%, transparent 50%), linear-gradient(#04202a, #020b12);
    }
    :host([data-theme='deep-sea']) .far,
    :host([data-theme='deep-sea']) .near {
      background-image: radial-gradient(circle at 40px 40px, transparent 3px, rgba(170, 240, 255, 0.6) 4px, transparent 5px),
        radial-gradient(circle at 150px 110px, transparent 1.5px, rgba(170, 240, 255, 0.5) 2.5px, transparent 3.5px);
      background-size: 220px 220px;
      animation: rise 26s linear infinite;
    }
    :host([data-theme='deep-sea']) .near {
      animation-duration: 15s;
      background-size: 320px 320px;
    }

    /* desert: heat haze and blowing sand */
    :host([data-theme='desert']) .sky {
      background: radial-gradient(ellipse at 70% 0%, rgba(255, 170, 80, 0.25), transparent 60%), linear-gradient(#1a0f06, #0b0705);
    }
    :host([data-theme='desert']) .far,
    :host([data-theme='desert']) .near {
      background-image: radial-gradient(1.5px 1px at 10px 20px, rgba(255, 210, 150, 0.8), transparent), radial-gradient(1px 1px at 110px 90px, rgba(255, 190, 120, 0.7), transparent);
      background-size: 160px 120px;
      animation: blow 18s linear infinite;
    }
    :host([data-theme='desert']) .near {
      animation-duration: 9s;
    }

    /* orbital: twinkling stars drifting past */
    :host([data-theme='orbital']) .sky {
      background: radial-gradient(ellipse at 80% 20%, rgba(120, 140, 255, 0.22), transparent 55%), linear-gradient(#05060f, #03040a);
    }
    :host([data-theme='orbital']) .far,
    :host([data-theme='orbital']) .near {
      background-image: radial-gradient(1px 1px at 25px 35px, #fff, transparent), radial-gradient(1.5px 1.5px at 140px 80px, #cfd8ff, transparent),
        radial-gradient(1px 1px at 90px 160px, #fff, transparent);
      background-size: 200px 200px;
      animation: drift 120s linear infinite, twinkle 5s ease-in-out infinite;
    }
    :host([data-theme='orbital']) .near {
      background-size: 340px 340px;
      animation-duration: 70s, 3s;
    }

    @keyframes fall {
      to { transform: translateY(20%); }
    }
    @keyframes rise {
      to { transform: translateY(-20%); }
    }
    @keyframes blow {
      to { transform: translateX(-20%); }
    }
    @keyframes drift {
      to { transform: translate(-10%, 5%); }
    }
    @keyframes grid {
      to { background-position: 0 60px; }
    }
    @keyframes twinkle {
      50% { opacity: 0.25; }
    }
    @media (prefers-reduced-motion: reduce) {
      div {
        animation: none !important;
      }
    }
  `,
})
export class OmegaBackdropComponent {
  readonly theme = input.required<OmegaTheme>();
}

/** Each theme's accent, used to tint OMEGA's eye and highlights. */
export const THEME_ACCENT: Record<OmegaTheme, string> = {
  ice: '#8fd3ff',
  neon: '#ff3cc8',
  jungle: '#7cf58a',
  'deep-sea': '#4fe0e8',
  desert: '#ffb454',
  orbital: '#9aa8ff',
};
