import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, type OnDestroy } from '@angular/core';
import {
  SHIPIT_ROLE_TEXT,
  SHIPIT_RULES,
  type ShipItActionResponse,
  type ShipItAsk,
  type ShipItBoardCard,
  type ShipItCardInsight,
  type ShipItEffect,
  type ShipItMeter,
  type ShipItPrivateView,
  type ShipItRole,
  type ShipItStateResponse,
  type ShipItView,
} from '@chaos-club/shared-contracts';
import { ApiService } from '../core/api.service';
import { SocketService } from '../core/socket.service';
import { uuid } from '../core/uuid';
import { SuspectFaceComponent } from '../interrogation/suspect-face.component';
import { ShipItOfficeComponent } from './shipit-office.component';

const PHASE_LABELS: Record<ShipItView['phase'], string> = {
  startup: 'Founding the startup',
  news: 'The news',
  plan: 'Sprint planning',
  result: 'Shipped',
  done: 'Demo Day',
};
const METERS: { id: ShipItMeter; label: string; icon: string }[] = [
  { id: 'runway', label: 'Runway', icon: '💰' },
  { id: 'users', label: 'Users', icon: '📈' },
  { id: 'morale', label: 'Morale', icon: '🪴' },
  { id: 'debt', label: 'Tech debt', icon: '🧶' },
  { id: 'bugs', label: 'Bugs', icon: '🐞' },
];
const KIND_LABELS: Record<ShipItBoardCard['kind'], string> = {
  feature: 'Feature',
  fix: 'Fix',
  refactor: 'Refactor',
  team: 'Team',
  sales: 'Sales',
  marketing: 'Marketing',
};
const ASK_TEXT: Record<ShipItAsk, (n: number) => string> = {
  users: (n) => `at least ${n.toLocaleString('en-GB')} users`,
  bugs: (n) => `at most ${n} open bugs`,
  features: (n) => `at least ${n} features shipped`,
  debt: (n) => `tech debt at ${n} or less`,
};

/** Ship It: the news, the sprint board, Ship it, the sprint's result, Demo Day; and what your roles know. */
@Component({
  selector: 'cc-ship-it',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (view(); as v) {
      <section class="panel head" data-testid="shipit-head">
        <div class="row">
          <div>
            <p class="eyebrow">{{ phaseLabel(v) }}</p>
            @if (v.startup; as st) {
              <h2>{{ st.product }} <span class="muted for">by {{ st.company }}</span></h2>
            } @else {
              <h2>The startup is being founded</h2>
            }
          </div>
          <div class="chips">
            @if (v.phase !== 'startup' && v.phase !== 'done') {
              <span class="chip" data-testid="shipit-sprint">Sprint {{ v.sprint }} of {{ v.sprints }}</span>
            }
            @if (secondsLeft() !== null) {
              <span class="chip timer" [class.low]="secondsLeft()! <= 20" data-testid="shipit-timer">{{ clockText(secondsLeft()!) }}</span>
            }
          </div>
        </div>
        @if (v.startup; as st) {
          <p class="muted small">{{ st.pitch }}</p>
        }
        <ul class="meters" data-testid="shipit-meters">
          @for (m of meters; track m.id) {
            <li [attr.data-testid]="'shipit-meter-' + m.id" [class.warn]="warn(v, m.id)">
              <span class="icon" aria-hidden="true">{{ m.icon }}</span>
              <span class="label">{{ m.label }}</span>
              <span class="value">{{ meterText(v, m.id) }}</span>
            </li>
          }
        </ul>
      </section>

      <cc-shipit-office [view]="v" [meId]="meId()" />

      @if (launching(); as l) {
        <div class="launch" aria-live="polite" data-testid="shipit-launch">
          <span class="rocket" aria-hidden="true">🚀</span>
          <span class="word">Shipped!</span>
          <span class="cardsfly" aria-hidden="true">
            @for (t of l; track $index) {
              <span [style.animation-delay.ms]="$index * 120">{{ t }}</span>
            }
          </span>
        </div>
      }

      @if (error()) {
        <p class="error" role="alert">{{ error() }}</p>
      }

      <div class="cols">
        <div class="col">
          @switch (v.phase) {
            @case ('startup') {
              <section class="panel" data-testid="shipit-waiting">
                <p>{{ v.writing && v.aiSeat ? v.aiSeat + '’s AI is founding your startup: the product, the investors, the backlog and what goes wrong…' : 'The startup is on its way…' }}</p>
                <p class="muted small">It takes a minute or two. If it isn't ready in time, a built-in startup comes in instead.</p>
                @if (v.hostId === meId()) {
                  <button class="ghost" (click)="send({ type: 'skip', sprint: 1 })" [disabled]="busy()" data-testid="shipit-skip">Don't wait: play a built-in startup</button>
                }
              </section>
            }
            @case ('news') {
              @if (v.event; as e) {
                <section class="panel news" data-testid="shipit-news">
                  <p class="eyebrow">Sprint {{ v.sprint }} · {{ eventKind(e.kind) }}</p>
                  <h3>{{ e.title }}</h3>
                  <p>{{ e.text }}</p>
                  @if (e.kind === 'dilemma') {
                    <p class="small">If you say yes: {{ effectsText(e.effects) }}.</p>
                    <div class="votes">
                      <button [class.primary]="myVote() === 'yes'" (click)="send({ type: 'vote', sprint: v.sprint, choice: 'yes' })" [disabled]="busy()" data-testid="shipit-vote-yes">
                        {{ e.yes }} ({{ e.votes.yes.length }})
                      </button>
                      <button [class.primary]="myVote() === 'no'" (click)="send({ type: 'vote', sprint: v.sprint, choice: 'no' })" [disabled]="busy()" data-testid="shipit-vote-no">
                        {{ e.no }} ({{ e.votes.no.length }})
                      </button>
                    </div>
                    <p class="muted small">Most votes win; a tie is a no.</p>
                  } @else if (e.effects.length) {
                    <p class="small">{{ effectsText(e.effects) }}.</p>
                  } @else if (e.kind === 'opportunity') {
                    <p class="small">Its card is on this sprint's board.</p>
                  }
                  <ng-container *ngTemplateOutlet="readyRow; context: { $implicit: 'To the board' }" />
                </section>
              }
            }
            @case ('plan') {
              <section class="panel board" data-testid="shipit-board">
                <div class="row">
                  <p class="eyebrow">The board · sprint {{ v.sprint }}</p>
                  <span class="cap" [class.full]="v.used >= v.capacity" data-testid="shipit-capacity">{{ v.used }} of {{ v.capacity }} points</span>
                </div>
                <div class="capbar" aria-hidden="true"><span [style.width.%]="(v.used / v.capacity) * 100"></span></div>
                <ul class="cards">
                  @for (c of v.board; track c.id) {
                    <li class="card" [attr.data-kind]="c.kind" [class.in]="!!modeOf(v, c.id)" [class.rushed]="modeOf(v, c.id) === 'shortcut'" [attr.data-testid]="'shipit-card-' + c.id">
                      <div class="top">
                        <span class="kind">{{ kindName(c.kind) }}{{ c.extra ? ' · this sprint only' : '' }}</span>
                        <span class="cost">{{ c.cost }} pt{{ c.cost === 1 ? '' : 's' }}</span>
                      </div>
                      <strong>{{ c.title }}</strong>
                      <span class="small">{{ c.blurb }}</span>
                      <span class="effects">Says: {{ effectsText(c.effects) }}{{ c.defuses ? '; takes one sticky note off the wall' : '' }}</span>
                      @for (i of insightsFor(c.id); track $index) {
                        <span class="insight" [attr.data-testid]="'shipit-insight-' + c.id">🔒 {{ insightText(i) }}</span>
                      }
                      @if (c.shortcut; as sc) {
                        <span class="muted small">Shortcut ({{ sc.cost }} pt{{ sc.cost === 1 ? '' : 's' }}): {{ sc.skip }}</span>
                      }
                      <div class="actions">
                        @switch (modeOf(v, c.id)) {
                          @case ('proper') {
                            <span class="ok-text small">In the sprint</span>
                          }
                          @case ('shortcut') {
                            <span class="warn-text small">In, as a shortcut</span>
                          }
                        }
                        @if (modeOf(v, c.id) !== 'proper') {
                          <button class="small" (click)="plan(v, c.id, 'proper')" [disabled]="busy()" [attr.data-testid]="'shipit-add-' + c.id">Do it properly</button>
                        }
                        @if (c.shortcut && modeOf(v, c.id) !== 'shortcut') {
                          <button class="small ghost" (click)="plan(v, c.id, 'shortcut')" [disabled]="busy()" [attr.data-testid]="'shipit-shortcut-' + c.id">Shortcut</button>
                        }
                        @if (modeOf(v, c.id)) {
                          <button class="small ghost" (click)="plan(v, c.id, null)" [disabled]="busy()" [attr.data-testid]="'shipit-remove-' + c.id">Take out</button>
                        }
                      </div>
                    </li>
                  }
                </ul>
                <div class="ship-row">
                  <button class="primary big" [class.pressed]="iPressed(v)" (click)="send({ type: 'ship', sprint: v.sprint, on: !iPressed(v) })" [disabled]="busy()" data-testid="shipit-ship">
                    {{ iPressed(v) ? 'Waiting for the others…' : 'Ship it 🚀' }}
                  </button>
                  <span class="muted small">{{ v.ship.length }} of {{ needed(v) }} pressed{{ v.ship.length ? ': ' + v.ship.join(', ') : '' }}. Changing the plan releases everyone's press. When the timer ends, the board ships as it stands.</span>
                </div>
              </section>
            }
            @case ('result') {
              <ng-container *ngTemplateOutlet="result" />
              <section class="panel">
                <ng-container *ngTemplateOutlet="readyRow; context: { $implicit: 'Next sprint' }" />
              </section>
            }
            @case ('done') {
              @if (v.outcome; as o) {
                <section class="panel outcome" [class.won]="o.result === 'victory'" data-testid="shipit-outcome">
                  @if (o.reason === 'demo-day' && v.startup; as st) {
                    <div class="stage" data-testid="shipit-stage">
                      <span class="spot" aria-hidden="true"></span>
                      <div class="faces">
                        @for (inv of st.investors; track $index) {
                          <figure>
                            <cc-suspect-face [look]="inv.look" [name]="inv.name" [stress]="o.result === 'victory' ? 0 : 2" [talking]="o.result === 'victory'" [size]="70" />
                            <figcaption>{{ inv.name }}</figcaption>
                          </figure>
                        }
                      </div>
                      <p class="bignum" [class.hit]="o.result === 'victory'">{{ o.users.toLocaleString('en-GB') }} <span>users of {{ o.target.toLocaleString('en-GB') }}</span></p>
                    </div>
                  }
                  @if (v.epilogue; as ep) {
                    <article class="story" data-testid="shipit-story">
                      <h3>{{ ep.headline }}</h3>
                      <p>{{ ep.story }}</p>
                      <p class="eyebrow">Where are they now</p>
                      <ul>
                        @for (w of ep.whereNow; track $index) {
                          <li>{{ w }}</li>
                        }
                      </ul>
                    </article>
                  } @else {
                    <p class="muted small writing" data-testid="shipit-story-writing">📰 {{ v.aiSeat ?? 'The host' }}’s AI is writing the story of your startup…</p>
                  }
                  <p class="eyebrow">{{ outcomeTitle(v) }}</p>
                  <h2><span class="stars" [attr.aria-label]="o.stars + ' of 3 stars'">@for (n of [1, 2, 3]; track n) {<span [class.on]="n <= o.stars">★</span>}</span></h2>
                  <ul class="verdict">
                    <li [class.ok]="o.result === 'victory'">{{ o.result === 'victory' ? '✓' : '✗' }} {{ o.users.toLocaleString('en-GB') }} users of the {{ o.target.toLocaleString('en-GB') }} Demo Day needs</li>
                    <li [class.ok]="o.healthyTeam">{{ o.healthyTeam ? '✓' : '✗' }} A healthy team (morale {{ v.meters.morale }})</li>
                    <li [class.ok]="o.cleanCode">{{ o.cleanCode ? '✓' : '✗' }} A clean codebase (debt {{ v.meters.debt }}, {{ o.notesLeft.length }} sticky note{{ o.notesLeft.length === 1 ? '' : 's' }} left)</li>
                  </ul>
                  @if (o.notesLeft.length) {
                    <p class="eyebrow">Still on the wall</p>
                    <ul class="notes">
                      @for (n of o.notesLeft; track $index) {
                        <li class="note"><strong>{{ n.title }}</strong> {{ n.bite }}</li>
                      }
                    </ul>
                  }
                </section>
              }
              @if (v.last) {
                <ng-container *ngTemplateOutlet="result" />
              }
            }
          }

          @if (v.history.length > 1) {
            <section class="panel" data-testid="shipit-history">
              <p class="eyebrow">Users, sprint by sprint</p>
              <ol class="history">
                @for (h of v.history; track h.sprint) {
                  <li [style.height.%]="barHeight(v, h.meters.users)" [title]="'Sprint ' + h.sprint + ': ' + h.meters.users.toLocaleString('en-GB') + ' users'">
                    <span>{{ h.sprint || 'Start' }}</span>
                  </li>
                }
              </ol>
            </section>
          }
        </div>

        <div class="col">
          @if (me(); as m) {
            <section class="panel private" data-testid="shipit-private">
              <p class="eyebrow">Only you can see this · {{ roleNames(m.roles) }}</p>
              <ul class="roles">
                @for (r of m.roles; track r) {
                  <li><strong>{{ roleName(r) }}</strong><span class="muted small">{{ roleSees(r) }}</span></li>
                }
              </ul>
              @if (m.nextCheckin; as ci) {
                <div class="secret" data-testid="shipit-ceo">
                  <p class="small"><strong>{{ ci.investor }}</strong> visits after sprint {{ ci.sprint }} and wants {{ askText(ci.ask, ci.threshold) }}.</p>
                  <p class="muted small">“{{ ci.visit }}”</p>
                </div>
              }
              @if (m.forecast; as f) {
                <p class="small secret">Runway if nothing changes: {{ forecastText(f) }}.</p>
              }
              @if (m.notes; as notes) {
                <div class="secret" data-testid="shipit-cto">
                  @if (notes.length) {
                    <p class="small">Sticky notes going off:</p>
                    <ul class="small">
                      @for (n of notes; track $index) {
                        <li>{{ n.title }}: {{ n.inSprints <= 0 ? 'this sprint' : 'in ' + n.inSprints + ' sprint' + (n.inSprints === 1 ? '' : 's') }}</li>
                      }
                    </ul>
                  } @else {
                    <p class="small">No sticky notes on the wall. The code is (for now) fine.</p>
                  }
                </div>
              }
              @if (m.nextEvent; as ne) {
                <p class="small secret" data-testid="shipit-growth">Next sprint's news: <strong>{{ ne.title }}</strong> ({{ eventKind(ne.kind) }}).</p>
              }
              @if (m.trouble; as t) {
                <p class="small secret" data-testid="shipit-support">
                  {{ t.length ? 'Trouble coming when this sprint ships: ' + troubleText(t) + '.' : 'No trouble in the support queue for this sprint.' }}
                </p>
              }
              @if (v.phase === 'plan' && !m.cards.length) {
                <p class="muted small">Nothing on this board for your roles. Tell the others what you know anyway.</p>
              }
              @if (v.phase === 'plan' && m.cards.length) {
                <p class="muted small">Your 🔒 notes on the cards are only on your screen. Say them out loud.</p>
              }
            </section>
          }

          <section class="panel" data-testid="shipit-wall">
            <p class="eyebrow">The wall · {{ v.wall.length }} sticky note{{ v.wall.length === 1 ? '' : 's' }}</p>
            @if (v.wall.length) {
              <ul class="notes">
                @for (n of v.wall; track $index) {
                  <li class="note">{{ n.title }} <span class="muted small">(shortcut in sprint {{ n.planted }})</span></li>
                }
              </ul>
            } @else {
              <p class="muted small">Every shortcut puts a sticky note here. It goes off later.</p>
            }
          </section>

          @if (v.startup; as st) {
            <section class="panel small-text">
              <p class="eyebrow">The people</p>
              <ul class="people">
                @for (inv of st.investors; track $index) {
                  <li><strong>{{ inv.name }}</strong>, {{ inv.firm }}<span class="muted"> · investor, {{ inv.style }}</span></li>
                }
                <li><strong>{{ st.customer.name }}</strong><span class="muted"> · {{ st.customer.about }}</span></li>
                <li><strong>{{ st.rival.name }}</strong><span class="muted"> · the rival: {{ st.rival.product }}</span></li>
              </ul>
              @if (v.checkins.length) {
                <p class="eyebrow">Check-ins</p>
                <ul class="people">
                  @for (c of v.checkins; track c.sprint) {
                    <li [class.ok-text]="c.met">{{ c.met ? '✓' : '✗' }} {{ c.investor }} after sprint {{ c.sprint }}{{ c.met ? ': +' + c.reward + ' weeks' : '' }}</li>
                  }
                </ul>
              }
            </section>
          }
        </div>
      </div>

      <ng-template #readyRow let-label>
        <div class="ready-row">
          @if (iAmReady(v)) {
            <span class="ok-text">Ready. Waiting for {{ waitingFor(v) }}.</span>
          } @else {
            <button class="primary" (click)="send({ type: 'ready', sprint: v.sprint })" [disabled]="busy()" data-testid="shipit-ready">{{ label }}</button>
          }
        </div>
      </ng-template>

      <ng-template #result>
        @if (v.last; as r) {
          <section class="panel result" data-testid="shipit-result">
            <p class="eyebrow">Sprint {{ r.sprint }} shipped{{ r.shippedBy === 'timer' ? ' (the timer did it)' : '' }}</p>
            @if (r.shipped.length) {
              <p class="small">
                @for (s of r.shipped; track $index) {
                  <span class="chip tiny" [class.rushed]="s.mode === 'shortcut'">{{ s.title }}{{ s.mode === 'shortcut' ? ' (shortcut)' : '' }}</span>
                }
              </p>
            } @else {
              <p class="small muted">Nothing was in the sprint.</p>
            }
            <ul class="changes">
              @for (c of r.changes; track $index) {
                <li [class.good]="isGood(c.meter, c.delta)" [class.bad]="!isGood(c.meter, c.delta)" [style.animation-delay.ms]="300 + $index * 110" data-testid="shipit-change">
                  <span class="delta">{{ deltaText(c.meter, c.delta) }}</span>
                  <span>{{ c.reason }}</span>
                </li>
              }
            </ul>
            @for (n of r.notesOff; track $index) {
              <p class="note off">💥 <strong>{{ n.title }}</strong>: {{ n.bite }}</p>
            }
            @for (d of r.defused; track $index) {
              <p class="small ok-text">🧹 Refactoring took “{{ d.title }}” off the wall before it went off.</p>
            }
            @if (r.checkin; as ci) {
              <div class="checkin" [class.met]="ci.met" data-testid="shipit-checkin">
                <p class="small"><strong>{{ ci.investor }}</strong> wanted {{ askText(ci.ask, ci.threshold) }}. {{ ci.met ? 'Met: +' + ci.reward + ' weeks of runway.' : 'Missed.' }}</p>
                <p class="muted small">“{{ ci.line }}”</p>
              </div>
            }
          </section>
        }
      </ng-template>
    } @else {
      <section class="panel"><p class="muted">Opening the office…</p></section>
    }
  `,
  styles: `
    :host {
      display: grid;
      gap: 1rem;
    }
    :host > *,
    .col > * {
      min-width: 0;
    }
    .row {
      display: flex;
      justify-content: space-between;
      gap: 1rem;
      align-items: flex-start;
      flex-wrap: wrap;
    }
    h2,
    h3 {
      margin: 0.2rem 0;
    }
    .for {
      font-size: 0.9rem;
      font-weight: 400;
    }
    .chips {
      display: flex;
      gap: 0.35rem;
      flex-wrap: wrap;
    }
    .chip.timer {
      font: 700 0.85rem var(--mono);
    }
    .chip.timer.low {
      color: var(--danger);
      border-color: var(--danger);
    }
    .chip.tiny {
      font-size: 0.72rem;
      padding: 0.05rem 0.4rem;
      margin: 0 0.25rem 0.25rem 0;
      display: inline-block;
    }
    .small {
      font-size: 0.85rem;
    }
    .ok-text {
      color: var(--accent);
    }
    .warn-text {
      color: var(--accent-2);
    }
    .meters {
      list-style: none;
      margin: 0.6rem 0 0;
      padding: 0;
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(96px, 1fr));
      gap: 0.4rem;
    }
    .meters li {
      display: grid;
      grid-template-columns: auto 1fr;
      column-gap: 0.4rem;
      padding: 0.4rem 0.55rem;
      border-radius: 8px;
      background: rgba(255, 255, 255, 0.04);
      border: 1px solid var(--border);
    }
    .meters li.warn {
      border-color: var(--danger);
    }
    .meters .icon {
      grid-row: span 2;
      font-size: 1.3rem;
      align-self: center;
    }
    .meters .label {
      font-size: 0.72rem;
      color: var(--muted);
      text-transform: uppercase;
      letter-spacing: 0.05em;
    }
    .meters .value {
      font: 700 1rem var(--mono);
    }
    .cols {
      display: grid;
      grid-template-columns: minmax(0, 1.6fr) minmax(0, 1fr);
      gap: 1rem;
      align-items: start;
    }
    .col {
      display: grid;
      gap: 1rem;
      min-width: 0;
    }
    .votes,
    .actions,
    .ship-row {
      display: flex;
      gap: 0.4rem;
      flex-wrap: wrap;
      align-items: center;
    }
    .ready-row {
      margin-top: 0.6rem;
    }
    .cap {
      font: 700 0.85rem var(--mono);
    }
    .cap.full {
      color: var(--accent-2);
    }
    .capbar {
      height: 6px;
      border-radius: 3px;
      background: rgba(255, 255, 255, 0.08);
      overflow: hidden;
      margin: 0.3rem 0 0.7rem;
    }
    .capbar span {
      display: block;
      height: 100%;
      background: var(--accent);
      transition: width 0.3s ease;
    }
    .cards,
    .changes,
    .notes,
    .people,
    .verdict {
      list-style: none;
      padding: 0;
      margin: 0;
      display: grid;
      gap: 0.45rem;
    }
    .roles {
      list-style: none;
      padding: 0;
      margin: 0;
      display: grid;
      gap: 0.3rem;
    }
    .roles li {
      display: grid;
    }
    .note .muted {
      color: #6b5a1e;
    }
    .cards {
      grid-template-columns: repeat(auto-fill, minmax(210px, 1fr));
      gap: 0.6rem;
    }
    .card {
      display: grid;
      gap: 0.25rem;
      align-content: start;
      padding: 0.6rem 0.65rem;
      border-radius: 10px;
      border: 1px solid var(--border);
      background: rgba(255, 255, 255, 0.03);
    }
    .card.in {
      border-color: var(--accent);
      background: rgba(124, 245, 196, 0.07);
    }
    .card.rushed {
      border-style: dashed;
      border-color: var(--accent-2);
      background: rgba(255, 180, 84, 0.07);
    }
    .card .top {
      display: flex;
      justify-content: space-between;
      gap: 0.5rem;
    }
    .kind {
      font: 700 0.68rem var(--mono);
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--info);
    }
    .cost {
      font: 700 0.8rem var(--mono);
    }
    .effects {
      font-size: 0.82rem;
    }
    .insight {
      font-size: 0.82rem;
      color: var(--accent-2);
    }
    .actions {
      margin-top: 0.2rem;
    }
    .ship-row {
      margin-top: 0.8rem;
    }
    .big {
      font-size: 1.05rem;
      padding: 0.55rem 1.2rem;
    }
    .pressed {
      opacity: 0.7;
    }
    .secret {
      margin: 0.5rem 0 0;
      padding: 0.45rem 0.55rem;
      border-left: 3px solid var(--accent-2);
      background: rgba(255, 180, 84, 0.06);
      border-radius: 4px;
    }
    .secret p,
    .secret ul {
      margin: 0.15rem 0;
    }
    .note {
      background: #fff3a8;
      color: #2b2410;
      padding: 0.45rem 0.6rem;
      border-radius: 3px;
      font-size: 0.85rem;
    }
    .note.off {
      background: #ffd6d6;
      color: #3a1010;
    }
    .changes li {
      animation: pop 0.35s ease-out both;
      display: grid;
      grid-template-columns: 6.5rem 1fr;
      gap: 0.4rem;
      font-size: 0.88rem;
    }
    .delta {
      font: 700 0.85rem var(--mono);
    }
    .changes .good .delta {
      color: var(--accent);
    }
    .changes .bad .delta {
      color: var(--danger);
    }
    .checkin {
      margin-top: 0.6rem;
      padding: 0.5rem 0.65rem;
      border-radius: 8px;
      border: 1px solid var(--danger);
    }
    .checkin.met {
      border-color: var(--accent);
    }
    .checkin p {
      margin: 0.15rem 0;
    }
    .history {
      list-style: none;
      margin: 0;
      padding: 0;
      height: 90px;
      display: flex;
      align-items: flex-end;
      gap: 3px;
    }
    .history li {
      flex: 1;
      min-height: 4px;
      background: linear-gradient(180deg, var(--accent), rgba(124, 245, 196, 0.3));
      border-radius: 3px 3px 0 0;
      position: relative;
    }
    .history li span {
      position: absolute;
      bottom: -1.1rem;
      left: 0;
      right: 0;
      text-align: center;
      font-size: 0.62rem;
      color: var(--muted);
    }
    .history {
      margin-bottom: 1.1rem;
    }
    .stars {
      color: rgba(255, 255, 255, 0.18);
      letter-spacing: 0.1em;
    }
    .stars .on {
      color: #ffd166;
    }
    .verdict li {
      color: var(--danger);
    }
    .verdict li.ok {
      color: var(--accent);
    }
    .outcome.won {
      border-color: rgba(124, 245, 196, 0.45);
    }
    .small-text {
      font-size: 0.85rem;
    }
    .meters .value {
      white-space: nowrap;
    }
    .meters li[data-testid='shipit-meter-users'] {
      grid-column: span 2;
    }
    .story {
      margin: 0 0 0.8rem;
      padding: 0.8rem 1rem;
      border-radius: 8px;
      background: #f7f5f0;
      color: #1f2430;
      font-family: Georgia, 'Times New Roman', serif;
    }
    .story h3 {
      font-size: 1.25rem;
      margin: 0 0 0.4rem;
    }
    .story p {
      line-height: 1.5;
      margin: 0 0 0.5rem;
    }
    .story .eyebrow {
      color: #6b6f7d;
    }
    .story ul {
      margin: 0;
      padding-left: 1.1rem;
      font-size: 0.9rem;
    }
    .writing {
      animation: waiting 1.4s ease-in-out infinite;
    }
    @keyframes waiting {
      50% {
        opacity: 0.45;
      }
    }
    .launch {
      position: fixed;
      inset: 0;
      z-index: 50;
      display: grid;
      place-items: center;
      align-content: center;
      gap: 0.4rem;
      pointer-events: none;
      background: radial-gradient(circle at 50% 55%, rgba(124, 245, 196, 0.18), transparent 60%);
      animation: fade 1.8s ease-out forwards;
    }
    .launch .rocket {
      font-size: 4rem;
      animation: liftoff 1.4s cubic-bezier(0.5, 0, 0.8, 0.4) forwards;
    }
    .launch .word {
      font: 900 2.4rem var(--mono);
      color: var(--accent);
      text-shadow: 0 0 18px rgba(124, 245, 196, 0.7);
      animation: stamp 0.45s cubic-bezier(0.2, 1.6, 0.4, 1) both;
    }
    .cardsfly {
      display: flex;
      gap: 0.4rem;
      flex-wrap: wrap;
      justify-content: center;
      max-width: 90vw;
    }
    .cardsfly span {
      background: #fbfaf5;
      color: #1f2430;
      font-size: 0.75rem;
      padding: 0.25rem 0.45rem;
      border-radius: 4px;
      animation: fly 1.2s ease-in both;
    }
    .stage {
      position: relative;
      overflow: hidden;
      display: grid;
      justify-items: center;
      gap: 0.4rem;
      padding: 1rem 0.8rem 0.8rem;
      margin-bottom: 0.8rem;
      border-radius: 10px;
      background: linear-gradient(180deg, #1a1226, #2a1a33 70%, #4a2a1c 70%, #3a2116);
    }
    .stage .spot {
      position: absolute;
      inset: 0;
      background: radial-gradient(ellipse 40% 70% at 50% 0%, rgba(255, 240, 200, 0.35), transparent 70%);
      animation: sweep 3s ease-in-out infinite alternate;
    }
    .stage .faces {
      position: relative;
      display: flex;
      gap: 1.4rem;
    }
    .stage figure {
      margin: 0;
      display: grid;
      justify-items: center;
      font-size: 0.72rem;
      color: #e6dff0;
    }
    .bignum {
      position: relative;
      margin: 0;
      font: 800 2rem var(--mono);
      color: var(--danger);
    }
    .bignum.hit {
      color: var(--accent);
      text-shadow: 0 0 14px rgba(124, 245, 196, 0.6);
    }
    .bignum span {
      font-size: 0.85rem;
      font-weight: 400;
      color: #cfc7dc;
    }
    @keyframes pop {
      from {
        opacity: 0;
        transform: translateX(-8px);
      }
    }
    @keyframes fade {
      0%,
      70% {
        opacity: 1;
      }
      100% {
        opacity: 0;
      }
    }
    @keyframes liftoff {
      from {
        transform: translateY(40px);
      }
      to {
        transform: translateY(-60vh) rotate(-10deg);
      }
    }
    @keyframes stamp {
      from {
        transform: scale(2.2);
        opacity: 0;
      }
    }
    @keyframes fly {
      from {
        transform: translateY(30px);
        opacity: 0;
      }
      40% {
        opacity: 1;
      }
      to {
        transform: translateY(-70px);
        opacity: 0;
      }
    }
    @keyframes sweep {
      from {
        transform: translateX(-12%);
      }
      to {
        transform: translateX(12%);
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .changes li,
      .writing,
      .launch,
      .launch *,
      .stage .spot {
        animation: none !important;
      }
      .launch {
        display: none;
      }
    }
    @media (max-width: 820px) {
      .cols {
        grid-template-columns: 1fr;
      }
    }
    @media (max-width: 480px) {
      .meters {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
      .meters li[data-testid='shipit-meter-users'] {
        grid-column: 1 / -1;
      }
      .meters .value {
        font-size: 0.9rem;
      }
    }
  `,
  imports: [NgTemplateOutlet, ShipItOfficeComponent, SuspectFaceComponent],
})
export class ShipItComponent implements OnDestroy {
  private readonly api = inject(ApiService);
  private readonly sockets = inject(SocketService);
  readonly gameId = input.required<string>();
  readonly meId = input<string | null>(null);

  protected readonly view = signal<ShipItView | null>(null);
  protected readonly me = signal<ShipItPrivateView | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly meters = METERS;
  /** The Ship it moment: the titles of the cards that just shipped (null when not showing). */
  protected readonly launching = signal<string[] | null>(null);
  private launchTimer: ReturnType<typeof setTimeout> | undefined;

  private offset = 0;
  private readonly clock = signal(Date.now());
  private readonly ticker = setInterval(() => this.clock.set(Date.now()), 250);
  private meVersion = 0;
  /** The game `meVersion` belongs to. */
  private meGame = '';
  private readonly offs: (() => void)[] = [];

  protected readonly secondsLeft = computed(() => {
    const d = this.view()?.deadline;
    if (d == null) return null;
    return Math.max(0, Math.ceil((d - (this.clock() + this.offset)) / 1000));
  });

  protected readonly myVote = computed(() => {
    const v = this.view();
    const me = v?.players.find((p) => p.userId === this.meId())?.displayName;
    if (!v?.event || !me) return null;
    return v.event.votes.yes.includes(me) ? 'yes' : v.event.votes.no.includes(me) ? 'no' : null;
  });

  constructor() {
    this.offs.push(
      this.sockets.on('shipit:state', (v) => {
        if (v.gameId === this.gameId()) this.applyView(v);
      }),
      this.sockets.on('shipit:me', (u) => {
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
    clearTimeout(this.launchTimer);
    for (const off of this.offs) off();
  }

  protected phaseLabel(v: ShipItView): string {
    if (v.phase === 'news' || v.phase === 'plan' || v.phase === 'result') return `Sprint ${v.sprint} · ${PHASE_LABELS[v.phase]}`;
    return PHASE_LABELS[v.phase];
  }

  protected clockText(s: number): string {
    return s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : `${s} s`;
  }

  protected meterText(v: ShipItView, m: ShipItMeter): string {
    const n = v.meters[m];
    if (m === 'runway') return `${n} week${n === 1 ? '' : 's'}`;
    if (m === 'users') return `${n.toLocaleString('en-GB')} / ${v.target.toLocaleString('en-GB')}`;
    if (m === 'morale' || m === 'debt') return `${n} / ${SHIPIT_RULES.meterMax}`;
    return String(n);
  }

  /** Close to losing on this meter. */
  protected warn(v: ShipItView, m: ShipItMeter): boolean {
    const left = v.sprints - v.sprint + 1;
    if (m === 'runway') return v.meters.runway <= SHIPIT_RULES.burn * Math.min(2, left);
    if (m === 'morale') return v.meters.morale <= 2;
    if (m === 'debt') return v.meters.debt >= 7;
    if (m === 'bugs') return v.meters.bugs >= 6;
    return false;
  }

  protected eventKind(k: string): string {
    return { windfall: 'good news', setback: 'bad news', opportunity: 'an opportunity', dilemma: 'a decision' }[k] ?? k;
  }

  protected kindName(k: ShipItBoardCard['kind']): string {
    return KIND_LABELS[k];
  }

  protected roleName(r: ShipItRole): string {
    return SHIPIT_ROLE_TEXT[r].name;
  }

  protected roleNames(rs: ShipItRole[]): string {
    return rs.map((r) => SHIPIT_ROLE_TEXT[r].name).join(' and ');
  }

  protected roleSees(r: ShipItRole): string {
    return SHIPIT_ROLE_TEXT[r].sees;
  }

  protected deltaText(m: ShipItMeter, d: number): string {
    const sign = d > 0 ? '+' : '−';
    const n = Math.abs(d);
    const unit = m === 'runway' ? ` week${n === 1 ? '' : 's'}` : m === 'users' ? ' users' : m === 'bugs' ? ` bug${n === 1 ? '' : 's'}` : m === 'debt' ? ' debt' : ' morale';
    return `${sign}${n.toLocaleString('en-GB')}${unit}`;
  }

  protected effectsText(effects: ShipItEffect[]): string {
    return effects.map((e) => this.deltaText(e.meter, e.amount)).join(', ') || 'nothing';
  }

  /** More is better, except for bugs and debt. */
  protected isGood(m: ShipItMeter, d: number): boolean {
    return m === 'bugs' || m === 'debt' ? d < 0 : d > 0;
  }

  protected insightsFor(card: string): ShipItCardInsight[] {
    return (this.me()?.cards ?? []).filter((i) => i.card === card);
  }

  protected insightText(i: ShipItCardInsight): string {
    const who = SHIPIT_ROLE_TEXT[i.role].name;
    if (i.shortcut) return `${who}: a shortcut adds ${i.amount} debt`;
    if (i.amount === 0) return `${who}: no effect on ${i.meter}`;
    return `${who}: really ${this.deltaText(i.meter, i.amount)}`;
  }

  protected askText(ask: ShipItAsk, n: number): string {
    return ASK_TEXT[ask](n);
  }

  protected forecastText(f: number[]): string {
    return f.map((w, k) => `${w} after ${k === 0 ? 'this sprint' : `${k + 1} sprints`}`).join(', ');
  }

  protected troubleText(t: { meter: ShipItMeter; count: number }[]): string {
    return t.map((x) => `${x.meter} (${x.count})`).join(', ');
  }

  protected outcomeTitle(v: ShipItView): string {
    const o = v.outcome!;
    if (o.reason === 'out-of-money') return `Out of money in sprint ${v.sprint}`;
    if (o.reason === 'walked-out') return `The team walked out in sprint ${v.sprint}`;
    return o.result === 'victory' ? 'Demo Day: a hit' : 'Demo Day: not enough users';
  }

  protected barHeight(v: ShipItView, users: number): number {
    const top = Math.max(v.target, ...v.history.map((h) => h.meters.users));
    return Math.max(4, (users / top) * 100);
  }

  protected modeOf(v: ShipItView, card: string): 'proper' | 'shortcut' | null {
    return v.plan.find((p) => p.card === card)?.mode ?? null;
  }

  protected needed(v: ShipItView): number {
    return Math.max(1, Math.ceil(v.players.length * SHIPIT_RULES.agreeShare));
  }

  protected iPressed(v: ShipItView): boolean {
    const me = v.players.find((p) => p.userId === this.meId())?.displayName;
    return !!me && v.ship.includes(me);
  }

  protected iAmReady(v: ShipItView): boolean {
    return v.ready.includes(this.meId() ?? '');
  }

  protected waitingFor(v: ShipItView): string {
    const left = v.players.filter((p) => !v.ready.includes(p.userId)).map((p) => p.displayName);
    return left.length ? left.join(', ') : 'nobody';
  }

  protected plan(v: ShipItView, card: string, mode: 'proper' | 'shortcut' | null): void {
    void this.send({ type: 'plan', sprint: v.sprint, card, mode });
  }

  protected async send(body: Record<string, unknown>): Promise<boolean> {
    this.busy.set(true);
    this.error.set(null);
    try {
      const res = await this.api.post<ShipItActionResponse>(`/api/games/${this.gameId()}/actions`, { actionId: uuid(), ...body });
      this.applyView(res.view);
      this.applyMe(res.me, res.view.version);
      return true;
    } catch (err) {
      this.error.set((err as Error).message);
      return false;
    } finally {
      this.busy.set(false);
    }
  }

  private async load(gameId: string): Promise<void> {
    try {
      const res = await this.api.get<ShipItStateResponse>(`/api/games/${gameId}/state`);
      this.applyView(res.view, true);
      this.applyMe(res.me, res.view.version, true);
    } catch (err) {
      this.error.set((err as Error).message);
    }
  }

  private applyView(v: ShipItView, force = false): void {
    const current = this.view();
    if (current && v.version < current.version && !(force && current.gameId !== v.gameId)) return;
    this.offset = v.serverNow - Date.now();
    // The sprint just shipped: the rocket.
    if (current && current.gameId === v.gameId && current.phase === 'plan' && (v.phase === 'result' || v.phase === 'done') && v.last) {
      this.launching.set(v.last.shipped.map((x) => x.title));
      clearTimeout(this.launchTimer);
      this.launchTimer = setTimeout(() => this.launching.set(null), 1800);
    }
    this.view.set(v);
  }

  private applyMe(me: ShipItPrivateView, version: number, force = false): void {
    if (version < this.meVersion && !(force && this.meGame !== this.gameId())) return;
    this.meVersion = version;
    this.meGame = this.gameId();
    this.me.set(me);
  }
}
