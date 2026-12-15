import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, type OnDestroy } from '@angular/core';
import type {
  EngineControlView,
  LaunchActionResponse,
  LaunchPrivateView,
  LaunchStandupId,
  LaunchStateResponse,
  LaunchView,
} from '@chaos-club/shared-contracts';
import { ApiService } from '../core/api.service';
import { SocketService } from '../core/socket.service';
import { uuid } from '../core/uuid';
import { EngineControlComponent } from '../engine-room/engine-control.component';
import { LaunchSceneComponent } from './launch-scene.component';

/** A duration from the server plus the local moment it arrived: counts down on this laptop's clock. */
interface Timed {
  remainingMs: number;
  at: number;
}

/** Launch Night: your order, your panel, the team, the stand-ups. */
@Component({
  selector: 'cc-launch-night',
  imports: [EngineControlComponent, LaunchSceneComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.act-on]': "view()?.phase === 'running' && !view()?.paused" },
  template: `
    @if (view(); as v) {
      <section class="panel status" data-testid="launch-status">
        <div class="row">
          <div>
            <p class="eyebrow">Act {{ v.act }} of {{ v.actsTotal }} · {{ v.product ? v.product.name : 'Code freeze' }}</p>
            <h2>{{ v.actTitle }}</h2>
          </div>
          @if (v.phase === 'running' || v.phase === 'countdown') {
            @if (v.paused) {
              <button class="primary" (click)="send({ type: 'resume' })" [disabled]="busy()">Resume</button>
            } @else {
              <button class="ghost" (click)="send({ type: 'pause' })" [disabled]="busy()">Pause</button>
            }
          }
        </div>
        @if (v.act === 1 && !v.outcome) {
          <p class="design" [attr.data-status]="v.design.status" data-testid="launch-design">
            @switch (v.design.status) {
              @case ('designing') {
                <span class="spinner" aria-hidden="true"></span> {{ v.design.byName }}'s agent is writing tonight's product while you hold the code
                freeze.
              }
              @case ('ai') {
                Tonight's product is ready ({{ v.design.byName }}'s agent wrote it). It's revealed at the first stand-up.
              }
              @case ('library') {
                Tonight's product comes from the company's back catalogue.
              }
              @default {
                No agent on the host's computer to write a product yet; a built-in one is ready.
              }
            }
          </p>
        }
        <cc-launch-scene [view]="v" [meId]="meId()" [timers]="timers()" />
        @if (!v.outcome && (v.boosts.intern || v.boosts.pushbackMs > 0)) {
          <div class="boosts" data-testid="launch-boosts">
            @if (v.boosts.intern) {
              <span class="chip ok">The intern is standing by</span>
            }
            @if (v.boosts.pushbackMs > 0) {
              <span class="chip ok">Pushed back: +{{ v.boosts.pushbackMs / 1000 }} s per order</span>
            }
          </div>
        }
        <div class="gauges">
          <div class="gauge" [class.danger]="v.uptime <= v.uptimeMax * 0.35" data-testid="launch-uptime">
            <span class="label">Uptime</span>
            <div class="bar"><div class="fill uptime" [style.width.%]="(v.uptime / v.uptimeMax) * 100"></div></div>
            <span class="num mono">{{ uptimePercent() }}%</span>
          </div>
          <div class="gauge" data-testid="launch-progress">
            <span class="label">Act</span>
            <div class="bar"><div class="fill go" [style.width.%]="v.target ? (Math.min(v.progress, v.target) / v.target) * 100 : 0"></div></div>
            <span class="num mono">{{ Math.min(v.progress, v.target || v.progress) }}/{{ v.target || '?' }}</span>
          </div>
        </div>
      </section>

      @if (v.paused) {
        <section class="panel notice" data-testid="launch-paused">
          <h3>Paused</h3>
          <p class="muted">{{ pausedText(v) }}</p>
        </section>
      }

      @if (v.outcome; as o) {
        <section class="panel outcome" [attr.data-result]="o.result" data-testid="launch-outcome">
          <p class="eyebrow">{{ o.result === 'victory' ? 'Still up in the morning' : 'Outage' }}</p>
          <h2>{{ o.result === 'victory' ? 'Launched!' : 'The site went down' }}</h2>
          <p>{{ o.reason }}</p>
          @if (v.postmortem; as pm) {
            <article class="postmortem" [attr.data-source]="pm.source" data-testid="launch-postmortem">
              <p class="eyebrow">
                Post-mortem ·
                @if (pm.writing) {
                  <span class="spinner" aria-hidden="true"></span> {{ pm.byName }}'s agent is writing the full report…
                } @else if (pm.source === 'ai') {
                  written by {{ pm.byName }}'s agent
                } @else {
                  the short version
                }
              </p>
              <h3>{{ pm.title }}</h3>
              <p>{{ pm.summary }}</p>
              <div class="pm-cols">
                <div>
                  <p class="eyebrow ok-text">What went well</p>
                  <ul>
                    @for (x of pm.wentWell; track $index) {
                      <li>{{ x }}</li>
                    }
                  </ul>
                </div>
                <div>
                  <p class="eyebrow warn-text">What went wrong</p>
                  <ul>
                    @for (x of pm.wentWrong; track $index) {
                      <li>{{ x }}</li>
                    }
                  </ul>
                </div>
              </div>
              <p><strong>Root cause:</strong> {{ pm.rootCause }}</p>
              <blockquote>“{{ pm.quote }}” <span class="muted small">{{ v.speaker.name }}</span></blockquote>
            </article>
          }
          @if (awards().length > 0) {
            <ul class="awards" data-testid="launch-awards">
              @for (a of awards(); track a.title) {
                <li><span class="award">{{ a.title }}</span> {{ a.who }} <span class="muted">({{ a.why }})</span></li>
              }
            </ul>
          }
          <table class="stats">
            <thead>
              <tr><th>On call</th><th>Done on their panel</th><th>Their orders done</th><th>Timed out</th><th>Stray clicks</th></tr>
            </thead>
            <tbody>
              @for (c of v.crew; track c.userId) {
                <tr>
                  <td>{{ c.displayName }} <span class="muted small">{{ c.role }}</span></td>
                  <td class="mono">{{ c.stats.done }}</td>
                  <td class="mono">{{ c.stats.relayed }}</td>
                  <td class="mono">{{ c.stats.missed }}</td>
                  <td class="mono">{{ c.stats.strays }}</td>
                </tr>
              }
            </tbody>
          </table>
        </section>
      } @else if (v.phase === 'between') {
        <section class="panel between" data-testid="launch-between">
          @if (v.standup; as st) {
            @if (v.act === 2 && v.product; as p) {
              <div class="reveal" data-testid="launch-reveal">
                <p class="eyebrow">Tonight's launch</p>
                <h3>{{ p.name }} <span class="muted small">by {{ p.company }}</span></h3>
                <p>{{ p.pitch }}</p>
                <p class="muted small">{{ v.speaker.name }} is your CTO tonight.</p>
              </div>
            }
            <h3>Stand-up before act {{ v.act }}</h3>
            <p>{{ st.situation }}</p>
            <p class="muted small">Talk it over and vote for <strong>one</strong>; the most votes win.</p>
            <div class="options" data-testid="launch-standup">
              @for (o of st.options; track o.id) {
                <button
                  type="button"
                  class="option"
                  [class.mine]="myVote() === o.id"
                  [attr.aria-pressed]="myVote() === o.id"
                  (click)="vote(o.id)"
                  [disabled]="busy()"
                  data-testid="launch-option"
                >
                  <strong>{{ o.title }}</strong>
                  <span class="muted small">{{ o.effect }}</span>
                  <span class="voters">
                    @for (id of o.votes; track id) {
                      <span class="chip">{{ nameOf(id) }}</span>
                    }
                  </span>
                </button>
              }
            </div>
            <p class="muted small">Your new panel is below. Voting means you're ready; the act starts when everyone has voted.</p>
          } @else {
            <h3>Before the code freeze</h3>
            <p>
              You look after <strong>{{ me()?.role }}</strong>. Your panel is below. When the act starts, orders appear at the top. Most of
              them are for a control on <strong>someone else's</strong> panel: read yours out loud, and listen for your control names.
            </p>
            <p class="muted small">Tonight's product is revealed at the first stand-up, after the code freeze.</p>
          }
          <div class="ready-row">
            @if (meReady()) {
              <span class="chip ok">You're ready</span>
            } @else if (!v.standup) {
              <button class="primary" (click)="send({ type: 'ready' })" [disabled]="busy()">Ready</button>
            }
            <span class="muted" data-testid="launch-ready">{{ v.ready.length }}/{{ onlineCount() }} ready</span>
          </div>
        </section>
      } @else if (v.phase === 'countdown') {
        <section class="panel countdown" data-testid="launch-countdown">
          <span class="big mono">{{ countdown() }}</span>
          <span class="muted">Get ready to shout</span>
        </section>
      }

      @if (v.storm; as st) {
        <section class="panel storm" role="alert" data-testid="launch-storm">
          <p class="eyebrow">Pager storm · everyone, your own panel!</p>
          <p class="alarm-text">{{ st.text }}</p>
          <div class="bar"><div class="fill alarm-fill" [style.width.%]="stormFraction() * 100"></div></div>
          <p class="small">
            {{ st.fixed }}/{{ st.total }} fixed ·
            @if (me()?.stormLeft; as left) {
              <strong>you have {{ left }} to fix</strong>
            } @else {
              <strong>your panel is done</strong>
            }
          </p>
        </section>
      }

      @if (v.incident; as inc) {
        @if (inc.status === 'active' || (v.phase === 'between' && v.act === 4) || v.outcome) {
          <section class="panel incident" [attr.data-status]="inc.status" [attr.role]="inc.status === 'active' ? 'alert' : null" data-testid="launch-incident">
            <div class="row">
              <p class="eyebrow">{{ inc.status === 'active' ? 'Incident · uptime draining' : 'Incident resolved' }}</p>
              <span class="mono small">{{ incidentClock() }}</span>
            </div>
            <h3>{{ inc.title }}</h3>
            <p>{{ inc.symptom }}</p>
            @if (inc.status === 'active') {
              <p class="muted small">
                Something changed during the code freeze. Which flag below fits the symptom? Whoever has it on their panel: flip it back
                <strong>OFF</strong>. The act can't finish until you do.
              </p>
            }
            @if (inc.hint && inc.status === 'active') {
              <p class="hint" data-testid="launch-hint">{{ inc.hint }}</p>
            }
            @if (inc.cause; as cause) {
              <p class="cause">
                Root cause: <strong>{{ cause.flag }}</strong>, flipped back by {{ cause.by }} after {{ incidentSeconds() }} s{{
                  inc.hints > 0 ? ' (' + inc.hints + (inc.hints === 1 ? ' hint)' : ' hints)') : ''
                }}.
              </p>
            }
            <p class="eyebrow">Code freeze change log</p>
            <ol class="changes" data-testid="launch-changelog">
              @for (e of inc.changeLog; track $index) {
                <li [class.culprit]="inc.cause?.flag === e.flag && e.value === 'ON'">
                  <span class="mono">{{ e.flag + ' → ' + e.value }}</span>
                  <span class="muted small">{{ ' by ' + e.who }}</span>
                </li>
              }
            </ol>
          </section>
        }
      }

      @if (v.phase === 'running' && !v.paused) {
        <section class="panel order" [class.none]="!me()?.order" [class.hurry]="!!me()?.order && orderFraction() < 0.3" data-testid="launch-order">
          @for (o of myOrder(); track o.id) {
            <div class="ticket" [attr.data-kind]="o.kind">
              <p class="eyebrow">{{ orderLabel[o.kind] }}</p>
              <p class="order-text">{{ o.text }}</p>
              <div class="bar"><div class="fill order-fill" [style.width.%]="orderFraction() * 100"></div></div>
            </div>
          } @empty {
            @if (v.incident?.status === 'active' && v.target > 0 && v.progress >= v.target) {
              <p class="muted">Orders are done for this act. Everyone on the incident!</p>
            } @else {
              <p class="muted">Next order incoming…</p>
            }
          }
        </section>
      }

      @if (me(); as m) {
        <section class="panel mine" data-testid="launch-panel">
          <p class="eyebrow">Your panel · {{ m.role }}</p>
          <div class="grid">
            @for (c of m.panel; track c.id) {
              <cc-engine-control [control]="c" [disabled]="!canTouch()" (set)="setControl(c, $event)" />
            }
          </div>
        </section>
      }

      @if (v.log.length > 0) {
        <section class="panel">
          <p class="eyebrow">#launch-night</p>
          <ol class="log" aria-live="polite">
            @for (e of recentLog(); track e.id) {
              <li [attr.data-kind]="e.kind">{{ e.text }}</li>
            }
          </ol>
        </section>
      }

      @if (error()) {
        <p class="error" role="alert">{{ error() }}</p>
      }
    } @else if (error()) {
      <p class="error" role="alert">{{ error() }}</p>
    } @else {
      <p class="muted">Logging in to the on-call rota…</p>
    }
  `,
  styles: `
    :host {
      display: grid;
      gap: 1rem;
    }
    h2 {
      margin: 0.2rem 0 0;
    }
    .row {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 1rem;
    }
    cc-launch-scene {
      display: block;
      margin-top: 0.8rem;
    }
    .design {
      margin: 0.5rem 0 0;
      font-size: 0.85rem;
      color: var(--muted);
      display: flex;
      align-items: center;
      gap: 0.45rem;
    }
    .design[data-status='ai'] {
      color: var(--accent);
    }
    .spinner {
      display: inline-block;
      width: 0.8rem;
      height: 0.8rem;
      border-radius: 50%;
      border: 2px solid rgba(124, 184, 255, 0.25);
      border-top-color: var(--accent-2);
      animation: spin 0.9s linear infinite;
      flex: none;
      vertical-align: middle;
    }
    @keyframes spin {
      to {
        transform: rotate(360deg);
      }
    }
    .postmortem {
      margin: 0.8rem 0;
      padding: 0.9rem 1rem;
      border-radius: 12px;
      background: #f4f1e8;
      color: #1d1d1d;
      font-size: 0.92rem;
    }
    .postmortem .eyebrow {
      color: #5b4bb7;
      display: flex;
      align-items: center;
      gap: 0.35rem;
    }
    .postmortem h3 {
      margin: 0.2rem 0 0.4rem;
    }
    .postmortem .ok-text {
      color: #1c7c54;
    }
    .postmortem .warn-text {
      color: #a3541a;
    }
    .postmortem ul {
      margin: 0.2rem 0 0.6rem;
      padding-left: 1.1rem;
    }
    .postmortem blockquote {
      margin: 0.5rem 0 0;
      font-style: italic;
    }
    .pm-cols {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
      gap: 0.6rem;
    }
    .gauges {
      display: grid;
      gap: 0.4rem;
      margin-top: 0.8rem;
    }
    .gauge {
      display: grid;
      grid-template-columns: 3.5rem 1fr 3.5rem;
      align-items: center;
      gap: 0.6rem;
      font-size: 0.85rem;
    }
    .label {
      color: var(--muted);
    }
    .num {
      text-align: right;
    }
    .bar {
      display: block;
      height: 10px;
      border-radius: 5px;
      background: rgba(255, 255, 255, 0.08);
      overflow: hidden;
    }
    .bar.small {
      height: 5px;
    }
    .fill {
      display: block;
      height: 100%;
      transition: width 0.3s ease;
    }
    .uptime {
      background: linear-gradient(90deg, #7cf5c4, #7cb8ff);
    }
    .danger .uptime {
      background: var(--danger);
    }
    .danger .num {
      color: var(--danger);
    }
    .go {
      background: var(--accent);
    }
    .order {
      text-align: center;
      background: #10141c;
      border: 2px solid #3a4a66;
      font-family: var(--mono), monospace;
      overflow: hidden;
    }
    .order .eyebrow {
      color: #7cb8ff;
    }
    .ticket {
      animation: slide-in 0.3s cubic-bezier(0.3, 1.4, 0.5, 1);
    }
    .order-text {
      font-size: clamp(1.3rem, 3.6vw, 2.1rem);
      font-weight: 900;
      margin: 0.3rem 0 0.8rem;
      line-height: 1.15;
      color: #e8f1ff;
    }
    .order-text::before {
      content: '$ ';
      color: var(--accent);
    }
    .order-fill {
      background: #7cb8ff;
      transition: width 0.1s linear;
    }
    .hurry {
      border-color: var(--danger);
    }
    .hurry .order-fill {
      background: var(--danger);
    }
    .hurry .ticket {
      animation: jitter 0.2s linear infinite;
    }
    .order.none {
      background: rgba(16, 20, 28, 0.5);
    }
    .ticket[data-kind='merge'] .order-text {
      font-size: clamp(1.05rem, 2.7vw, 1.55rem);
    }
    .ticket[data-kind='merge'] .eyebrow {
      color: #ffb454;
    }
    .ticket[data-kind='ceo'] .eyebrow {
      color: #d9a7ff;
    }
    .ticket[data-kind='ceo'] .order-text {
      font-style: italic;
      font-size: clamp(1.05rem, 2.7vw, 1.55rem);
    }
    .incident {
      border: 2px solid var(--danger);
      background: linear-gradient(160deg, rgba(255, 107, 122, 0.12), rgba(16, 20, 28, 0.6));
    }
    .incident[data-status='resolved'] {
      border-color: rgba(124, 245, 196, 0.6);
      background: rgba(124, 245, 196, 0.06);
    }
    .incident h3 {
      margin: 0.2rem 0;
    }
    .incident .eyebrow {
      color: #ffb3bc;
    }
    .incident[data-status='resolved'] .eyebrow {
      color: var(--accent);
    }
    .hint {
      font-weight: 700;
      color: #ffb454;
    }
    .cause {
      font-weight: 600;
    }
    .changes {
      list-style: none;
      padding: 0;
      margin: 0.3rem 0 0;
      display: grid;
      gap: 0.2rem;
      font-size: 0.88rem;
    }
    .changes li {
      padding: 0.2rem 0.45rem;
      border-radius: 6px;
      background: rgba(255, 255, 255, 0.04);
    }
    .changes li.culprit {
      background: rgba(124, 245, 196, 0.15);
      outline: 1px solid var(--accent);
    }
    @keyframes slide-in {
      from {
        transform: translateY(-12px);
        opacity: 0;
      }
    }
    @keyframes jitter {
      0%,
      100% {
        transform: translateX(0);
      }
      25% {
        transform: translateX(-2px);
      }
      75% {
        transform: translateX(2px);
      }
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
      gap: 0.75rem;
    }
    @media (max-width: 520px) {
      .grid {
        grid-template-columns: 1fr 1fr;
      }
    }
    .reveal {
      margin: 0 0 0.9rem;
      padding: 0.8rem 1rem;
      border-radius: 12px;
      background: linear-gradient(135deg, rgba(124, 184, 255, 0.14), rgba(124, 245, 196, 0.08));
      border: 1px solid rgba(124, 184, 255, 0.35);
      animation: slide-in 0.4s ease-out;
    }
    .reveal h3 {
      margin: 0.1rem 0 0.3rem;
      font-size: 1.4rem;
    }
    .boosts {
      display: flex;
      flex-wrap: wrap;
      gap: 0.4rem;
      margin-top: 0.6rem;
    }
    .storm {
      text-align: center;
      background: #3a0d14;
      border: 2px solid var(--danger);
      animation: siren 0.8s ease-in-out infinite alternate;
    }
    .storm .eyebrow {
      color: #ffb3bc;
    }
    .alarm-text {
      font: 900 clamp(1.5rem, 4.5vw, 2.4rem) var(--mono), monospace;
      margin: 0.2rem 0 0.7rem;
      color: #fff;
      text-transform: uppercase;
    }
    .alarm-fill {
      background: var(--danger);
      transition: width 0.1s linear;
    }
    @keyframes siren {
      from {
        box-shadow: 0 0 0 rgba(255, 107, 122, 0);
      }
      to {
        box-shadow: 0 0 28px rgba(255, 107, 122, 0.7);
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .ticket,
      .hurry .ticket,
      .reveal,
      .storm {
        animation: none;
      }
    }
    .options {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
      gap: 0.6rem;
      margin: 0.6rem 0;
    }
    .option {
      display: grid;
      gap: 0.3rem;
      justify-items: center;
      text-align: center;
      padding: 0.8rem 0.6rem;
      border-radius: 12px;
      background: linear-gradient(160deg, #24304a, #182033);
      border: 2px solid rgba(255, 255, 255, 0.08);
    }
    .option.mine {
      border-color: var(--accent);
      box-shadow: 0 0 14px rgba(124, 245, 196, 0.35);
    }
    .voters {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: 0.25rem;
      min-height: 1.4rem;
    }
    /* On a phone, during an act, what you act on comes first: the storm, your order, your panel. */
    @media (max-width: 640px) {
      :host(.act-on) .storm {
        order: -3;
      }
      :host(.act-on) .incident {
        order: -3;
      }
      :host(.act-on) .order {
        order: -2;
      }
      :host(.act-on) .mine {
        order: -1;
      }
    }
    .small {
      font-size: 0.82rem;
    }
    .awards {
      list-style: none;
      padding: 0;
      margin: 0.6rem 0;
      display: grid;
      gap: 0.3rem;
    }
    .award {
      display: inline-block;
      font-weight: 800;
      color: var(--accent-2);
      margin-right: 0.3rem;
    }
    .log {
      list-style: none;
      padding: 0;
      margin: 0.4rem 0 0;
      font-size: 0.85rem;
      display: grid;
      gap: 0.2rem;
      font-family: var(--mono), monospace;
    }
    .log [data-kind='done'] {
      color: var(--accent);
    }
    .log [data-kind='missed'] {
      color: var(--danger);
    }
    .log [data-kind='info'] {
      color: var(--muted);
    }
    .countdown {
      display: grid;
      justify-items: center;
      gap: 0.3rem;
    }
    .big {
      font-size: 4rem;
      font-weight: 800;
      line-height: 1;
    }
    .ready-row {
      display: flex;
      gap: 0.8rem;
      align-items: center;
    }
    .notice {
      border-color: rgba(255, 180, 84, 0.5);
    }
    .outcome[data-result='victory'] {
      border-color: rgba(124, 245, 196, 0.6);
    }
    .outcome[data-result='defeat'] {
      border-color: rgba(255, 107, 122, 0.6);
    }
    .stats {
      width: 100%;
      border-collapse: collapse;
      font-size: 0.85rem;
      margin-top: 0.6rem;
    }
    .stats th,
    .stats td {
      text-align: left;
      padding: 0.3rem 0.4rem;
      border-bottom: 1px solid var(--border);
    }
  `,
})
export class LaunchNightComponent implements OnDestroy {
  private readonly api = inject(ApiService);
  private readonly sockets = inject(SocketService);
  readonly gameId = input.required<string>();
  readonly meId = input<string | null>(null);

  protected readonly view = signal<LaunchView | null>(null);
  protected readonly me = signal<LaunchPrivateView | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  /** Local clock, ticking while timers run. */
  protected readonly clock = signal(Date.now());
  private meVersion = 0;
  /** The game `meVersion` belongs to. */
  private meGame = '';
  private viewAt = Date.now();
  private meAt = Date.now();
  private readonly offs: (() => void)[] = [];
  private readonly ticker = setInterval(() => this.clock.set(Date.now()), 100);

  protected readonly onlineCount = computed(() => this.view()?.crew.filter((c) => c.online).length ?? 0);
  protected readonly meReady = computed(() => !!this.meId() && (this.view()?.ready.includes(this.meId()!) ?? false));
  protected readonly canTouch = computed(() => this.view()?.phase === 'running' && !this.view()?.paused);
  protected readonly recentLog = computed(() => [...(this.view()?.log ?? [])].reverse().slice(0, 6));
  protected readonly uptimePercent = computed(() => {
    const v = this.view();
    return v ? Math.round((100 * v.uptime) / v.uptimeMax) : 0;
  });

  protected readonly Math = Math;

  protected readonly orderLabel = {
    normal: 'Your order · read it out!',
    merge: 'Merge conflict · both at once!',
    ceo: 'CEO speak · what do they mean?',
  } as const;

  /** How long the incident has been open, counting on this laptop's clock while it is. */
  protected readonly incidentSeconds = computed(() => {
    const inc = this.view()?.incident;
    if (!inc) return 0;
    const extra = inc.status === 'active' && !this.view()?.paused ? this.clock() - this.viewAt : 0;
    return Math.floor((inc.openMs + extra) / 1000);
  });
  protected readonly incidentClock = computed(() => {
    const s = this.incidentSeconds();
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  });

  protected readonly myVote = computed(() => {
    const id = this.meId();
    return this.view()?.standup?.options.find((o) => id && o.votes.includes(id))?.id ?? null;
  });

  protected readonly stormFraction = computed(() => {
    const st = this.view()?.storm;
    return st ? this.fraction({ remainingMs: st.remainingMs, at: this.viewAt }, st.totalMs) : 0;
  });

  /** End-of-night awards, for something to laugh about on the call. */
  protected readonly awards = computed(() => {
    const crew = this.view()?.crew ?? [];
    const top = (score: (c: (typeof crew)[number]) => number) =>
      crew.reduce<(typeof crew)[number] | null>((best, c) => (score(c) > (best ? score(best) : 0) ? c : best), null);
    const out: { title: string; who: string; why: string }[] = [];
    const hands = top((c) => c.stats.done);
    if (hands) out.push({ title: '10x engineer', who: hands.displayName, why: `${hands.stats.done} orders done on their panel` });
    const voice = top((c) => c.stats.relayed);
    if (voice) out.push({ title: 'Loudest on the call', who: voice.displayName, why: `${voice.stats.relayed} of their orders got done` });
    const fingers = top((c) => c.stats.strays);
    if (fingers) out.push({ title: 'Deploys on Fridays', who: fingers.displayName, why: `${fingers.stats.strays} stray clicks` });
    return out;
  });

  /** Order time left per person (0–1), for the timers over their heads in the scene. */
  protected readonly timers = computed(() => {
    const out: Record<string, number> = {};
    for (const c of this.view()?.crew ?? []) if (c.order) out[c.userId] = this.crewFraction(c.userId);
    return out;
  });

  protected readonly myOrder = computed(() => {
    const o = this.me()?.order;
    return o ? [o] : [];
  });

  protected readonly orderFraction = computed(() => {
    const o = this.me()?.order;
    if (!o) return 0;
    return this.fraction({ remainingMs: o.remainingMs, at: this.meAt }, o.totalMs);
  });

  protected readonly countdown = computed(() => {
    const ms = this.view()?.countdownMs;
    if (ms == null) return '';
    return String(Math.max(1, Math.ceil(this.left({ remainingMs: ms, at: this.viewAt }) / 1000)));
  });

  constructor() {
    this.offs.push(
      this.sockets.on('launch:state', (v) => {
        if (v.gameId === this.gameId()) this.applyView(v);
      }),
      this.sockets.on('launch:me', (u) => {
        if (u.gameId === this.gameId()) this.applyMe(u.me, u.version);
      }),
    );
    effect(() => {
      const gameId = this.gameId();
      if (this.sockets.connected()) void this.load(gameId);
    });
  }

  ngOnDestroy(): void {
    clearInterval(this.ticker);
    for (const off of this.offs) off();
  }

  protected crewFraction(userId: string): number {
    const c = this.view()?.crew.find((x) => x.userId === userId);
    if (!c?.order) return 0;
    return this.fraction({ remainingMs: c.order.remainingMs, at: this.viewAt }, c.order.totalMs);
  }

  protected nameOf(userId: string): string {
    return this.view()?.crew.find((c) => c.userId === userId)?.displayName ?? 'Someone';
  }

  protected vote(option: LaunchStandupId): void {
    void this.send({ type: 'vote', option });
  }

  protected pausedText(v: LaunchView): string {
    switch (v.paused?.reason) {
      case 'crew':
        return 'Fewer than two people are on call. Anyone can resume when enough are back.';
      case 'restart':
        return 'The host computer restarted. Timers stood still; resume when everyone is back.';
      default:
        return `${v.paused?.byName ?? 'Someone'} paused the act. Timers stand still; anyone can resume.`;
    }
  }

  protected setControl(c: EngineControlView, value: number): void {
    // Show it at once; the host's answer confirms or corrects it.
    const m = this.me();
    if (m && c.kind !== 'button') this.me.set({ ...m, panel: m.panel.map((x) => (x.id === c.id ? { ...x, value } : x)) });
    void this.send({ type: 'set', controlId: c.id, value }, false);
  }

  protected async send(body: Record<string, unknown>, block = true): Promise<void> {
    if (block) this.busy.set(true);
    this.error.set(null);
    try {
      const res = await this.api.post<LaunchActionResponse>(`/api/games/${this.gameId()}/actions`, { actionId: uuid(), ...body });
      this.applyView(res.view);
      this.applyMe(res.me, res.view.version);
    } catch (err) {
      this.error.set((err as Error).message);
    } finally {
      if (block) this.busy.set(false);
    }
  }

  private async load(gameId: string): Promise<void> {
    try {
      const res = await this.api.get<LaunchStateResponse>(`/api/games/${gameId}/state`);
      this.applyView(res.view, true);
      this.applyMe(res.me, res.view.version, true);
    } catch (err) {
      this.error.set((err as Error).message);
    }
  }

  private applyView(v: LaunchView, force = false): void {
    const current = this.view();
    if (current && v.version < current.version && !(force && current.gameId !== v.gameId)) return;
    this.view.set(v);
    this.viewAt = Date.now();
  }

  private applyMe(me: LaunchPrivateView, version: number, force = false): void {
    if (version < this.meVersion && !(force && this.meGame !== this.gameId())) return;
    this.meVersion = version;
    this.meGame = this.gameId();
    this.me.set(me);
    this.meAt = Date.now();
  }

  private left(t: Timed): number {
    if (this.view()?.paused) return t.remainingMs; // timers stand still while paused
    return Math.max(0, t.remainingMs - (this.clock() - t.at));
  }

  private fraction(t: Timed, total: number): number {
    return total > 0 ? Math.min(1, this.left(t) / total) : 0;
  }
}
