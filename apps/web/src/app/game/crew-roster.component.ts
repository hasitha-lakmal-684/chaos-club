import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import type { LobbyPlayer } from '@chaos-club/shared-contracts';

@Component({
  selector: 'cc-crew-roster',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ul class="crew" aria-label="Crew">
      @for (p of players(); track p.userId) {
        <li class="member" [class.me]="p.userId === meId()" [attr.data-testid]="'crew-' + p.displayName">
          <span class="avatar" [style.--hue]="hue(p.userId)" aria-hidden="true">{{ p.displayName.charAt(0).toUpperCase() }}</span>
          <div class="who">
            <strong>{{ p.displayName }}</strong>
            @if (p.isHost) {
              <span class="chip warn" title="Host">Host</span>
            }
            @if (p.userId === meId()) {
              <span class="muted you">(you)</span>
            }
            <div class="status">
              <span class="presence" [attr.data-presence]="p.presence">
                <span class="dot" [class.on]="p.presence === 'online'"></span>
                {{ p.presence === 'online' ? 'Online' : 'Offline' }}
              </span>
              @if (p.agent.available) {
                <span class="chip ok" [title]="p.agent.detail ?? ''">Agent ready · {{ p.agent.providerId }}</span>
              } @else if (p.agent.bridgeConnected) {
                <span class="chip bad" [title]="p.agent.detail ?? ''">Agent unavailable</span>
              } @else {
                <span class="chip">No agent</span>
              }
            </div>
          </div>
        </li>
      }
      @if (openSeats() > 0) {
        <li class="member empty">
          <span class="avatar ghost" aria-hidden="true">+{{ openSeats() }}</span>
          <span class="muted">{{ openSeats() }} open {{ openSeats() === 1 ? 'seat' : 'seats' }}</span>
        </li>
      }
    </ul>
  `,
  styles: `
    .crew {
      list-style: none;
      padding: 0;
      margin: 0;
      display: grid;
      gap: 0.5rem;
    }
    .member {
      display: flex;
      gap: 0.75rem;
      align-items: center;
      padding: 0.6rem 0.7rem;
      border-radius: 12px;
      border: 1px solid transparent;
      background: rgba(255, 255, 255, 0.02);
    }
    .member.me {
      border-color: var(--border);
    }
    .member.empty {
      opacity: 0.5;
    }
    .avatar {
      width: 40px;
      height: 40px;
      flex: none;
      border-radius: 50%;
      display: grid;
      place-items: center;
      font-weight: 700;
      color: #08101f;
      background: hsl(var(--hue, 160) 80% 70%);
    }
    .avatar.ghost {
      background: transparent;
      border: 1px dashed var(--border);
      color: var(--muted);
    }
    .who {
      display: flex;
      flex-wrap: wrap;
      gap: 0.35rem 0.5rem;
      align-items: center;
    }
    .status {
      flex-basis: 100%;
      display: flex;
      gap: 0.6rem;
      align-items: center;
      font-size: 0.85rem;
      color: var(--muted);
    }
    .presence {
      display: inline-flex;
      align-items: center;
      gap: 0.35rem;
    }
    .you {
      font-size: 0.85rem;
    }
  `,
})
export class CrewRosterComponent {
  readonly players = input.required<LobbyPlayer[]>();
  readonly maxPlayers = input.required<number>();
  readonly meId = input<string | null>(null);

  protected openSeats(): number {
    return Math.max(0, this.maxPlayers() - this.players().length);
  }

  protected hue(id: string): number {
    let h = 0;
    for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) % 360;
    return h;
  }
}
