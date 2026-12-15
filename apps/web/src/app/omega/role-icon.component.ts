import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import type { OmegaRoleId } from '@chaos-club/shared-contracts';

/** A small line icon per OMEGA role: strategist (target), hacker (code), scientist (flask), field agent (map pin). */
@Component({
  selector: 'cc-role-icon',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      @switch (role()) {
        @case ('strategist') {
          <circle cx="12" cy="12" r="9" />
          <circle cx="12" cy="12" r="5" />
          <circle cx="12" cy="12" r="1.2" fill="currentColor" />
        }
        @case ('hacker') {
          <rect x="3" y="4" width="18" height="16" rx="2" />
          <path d="M7 10l3 2-3 2M12 15h5" />
        }
        @case ('scientist') {
          <path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 1.7 3h10.6a2 2 0 0 0 1.7-3l-5-9V3" />
          <path d="M7.5 15h9" />
        }
        @default {
          <path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z" />
          <circle cx="12" cy="9.5" r="2.5" />
        }
      }
    </svg>
  `,
  styles: `
    :host {
      display: inline-block;
      width: 1.1em;
      height: 1.1em;
      vertical-align: -0.2em;
      margin-right: 0.3em;
    }
    svg {
      width: 100%;
      height: 100%;
    }
  `,
})
export class RoleIconComponent {
  readonly role = input.required<OmegaRoleId>();
}
