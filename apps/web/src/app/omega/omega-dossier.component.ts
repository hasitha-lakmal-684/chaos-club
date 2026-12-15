import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import type { OmegaView } from '@chaos-club/shared-contracts';
import { AiUsageComponent } from '../game/ai-usage.component';
import { FeedbackComponent } from '../game/feedback.component';

/** Victory or defeat, then OMEGA's file: everything it kept secret, now declassified. */
@Component({
  selector: 'cc-omega-dossier',
  imports: [FeedbackComponent, AiUsageComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let v = view();
    @if (v.outcome; as o) {
      <section class="panel end" [attr.data-result]="o.result" data-testid="omega-outcome">
        <p class="eyebrow">{{ o.result === 'victory' ? 'Protocol aborted' : 'Protocol executed' }} · {{ v.rounds.length }} rounds</p>
        <h2>{{ o.result === 'victory' ? 'You shut OMEGA down' : 'OMEGA won' }}</h2>
        <p class="reason">{{ o.reason }}</p>
      </section>
    }
    @if (v.dossier; as d) {
      <section class="panel file" data-testid="omega-dossier">
        <p class="eyebrow danger">Declassified · OMEGA's file</p>
        <h2>{{ d.codename }}</h2>
        <p class="muted">{{ d.archetype }}{{ d.source === 'library' ? ' · built-in scenario' : '' }}</p>
        <dl>
          <dt>What it was really after</dt>
          <dd>{{ d.objective }}</dd>
          <dt>Its plan</dt>
          <dd>{{ d.strategy }}</dd>
          <dt>The core</dt>
          <dd>
            <strong>{{ d.core.name }}</strong>: {{ d.core.description }}
          </dd>
          <dt>The decoys</dt>
          <dd>
            @for (x of d.decoys; track x.name) {
              <div><strong>{{ x.name }}</strong>: {{ x.description }}</div>
            }
          </dd>
          <dt>Its weaknesses</dt>
          <dd>
            <ul class="weak">
              @for (w of d.weaknesses; track w.name) {
                <li>
                  <span class="chip" [class.ok]="w.found" [class.bad]="!w.found">{{ w.found ? 'Found' : 'Missed' }}</span>
                  <strong>{{ w.name }}</strong>: {{ w.reveal }}
                </li>
              }
            </ul>
          </dd>
        </dl>
      </section>
      <section class="panel">
        <cc-ai-usage [gameId]="v.gameId" [compact]="true" />
      <cc-feedback [gameId]="v.gameId" />
      </section>
    }
  `,
  styles: `
    :host {
      display: grid;
      gap: 1rem;
    }
    .end[data-result='victory'] {
      border-color: rgba(124, 245, 196, 0.6);
    }
    .end[data-result='defeat'] {
      border-color: rgba(255, 77, 109, 0.6);
    }
    .reason {
      font-size: 1.1rem;
    }
    .danger {
      color: var(--omega);
    }
    .file {
      border-color: rgba(255, 77, 109, 0.35);
    }
    dt {
      font-family: var(--mono);
      font-size: 0.75rem;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      color: var(--muted);
      margin-top: 0.9rem;
    }
    dd {
      margin: 0.2rem 0 0;
    }
    .weak {
      list-style: none;
      padding: 0;
      margin: 0;
      display: grid;
      gap: 0.4rem;
    }
    .weak .chip {
      margin-right: 0.4rem;
    }
  `,
})
export class OmegaDossierComponent {
  readonly view = input.required<OmegaView>();
}
