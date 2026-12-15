import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, type OnDestroy } from '@angular/core';
import {
  INCIDENT_ACTION_TEXT,
  INCIDENT_ACTIONS,
  INCIDENT_MOTIVE_TEXT,
  INCIDENT_MOTIVES,
  INCIDENT_ROLE_TEXT,
  INCIDENT_RULES,
  usersAffected,
  type IncidentActionResponse,
  type IncidentFixAction,
  type IncidentMotive,
  type IncidentPrivateView,
  type IncidentRole,
  type IncidentStateResponse,
  type IncidentView,
} from '@chaos-club/shared-contracts';
import { ApiService } from '../core/api.service';
import { SocketService } from '../core/socket.service';
import { uuid } from '../core/uuid';
import { SuspectFaceComponent } from '../interrogation/suspect-face.component';
import { IncidentCorkboardComponent } from './incident-corkboard.component';
import { IncidentGraphComponent } from './incident-graph.component';
import { IncidentRoomComponent } from './incident-room.component';

const DAYS = ['Monday', 'Wednesday', 'Friday'];
const PHASE_LABELS: Record<IncidentView['phase'], string> = {
  week: 'Planning the week',
  page: 'The pager goes off',
  night: 'Production is down',
  debrief: 'The debrief',
  postmortem: 'Friday morning: the post-mortem',
  done: 'The week is over',
};

/** 3 AM Incident: the page, your dashboards, the board, paging the staff, the fix, the debrief, the post-mortem. */
@Component({
  selector: 'cc-incident',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (view(); as v) {
      <section class="panel head" data-testid="incident-head">
        <div class="row">
          <div>
            <p class="eyebrow">{{ phaseLabel(v) }}</p>
            @if (v.current; as c) {
              <h2>{{ c.title }}</h2>
            } @else if (v.week; as w) {
              <h2>{{ w.product }} <span class="muted for">at {{ w.company }}</span></h2>
            } @else {
              <h2>The rota is being written</h2>
            }
          </div>
          <div class="chips">
            @if (v.phase !== 'week' && v.phase !== 'done' && v.phase !== 'postmortem') {
              <span class="chip" data-testid="incident-night">Night {{ v.night }} of {{ v.nights }}</span>
            }
            @if (v.current && v.current.wrongFixes) {
              <span class="chip bad">{{ v.current.wrongFixes }} wrong fix{{ v.current.wrongFixes > 1 ? 'es' : '' }}</span>
            }
            @if (secondsLeft() !== null) {
              <span class="chip timer" [class.low]="secondsLeft()! <= 30" data-testid="incident-timer">{{ clockText(secondsLeft()!) }}</span>
            }
          </div>
        </div>
        @if (v.week; as w) {
          <p class="muted small">{{ w.pitch }}</p>
        }
        @if (v.current; as c) {
          <div class="counter" [class.live]="v.phase === 'night'" data-testid="incident-counter">
            <span class="num">{{ affected().toLocaleString('en-GB') }}</span>
            <span class="muted small">users affected tonight{{ c.resolved ? '' : v.phase === 'night' ? ', and climbing' : '' }}</span>
          </div>
        }
        @if (v.phase === 'night' && v.current?.startedAt != null) {
          <cc-incident-graph [elapsed]="elapsed()" [penalty]="v.current?.penalty ?? 0" [budgetLeft]="budgetLeft()" />
        }
        @if (weekAffected() > 0) {
          <div class="sla" [class.over]="weekAffected() > budget()" data-testid="incident-sla">
            <div class="bar" role="meter" aria-label="The week's SLA" [attr.aria-valuenow]="weekAffected()" aria-valuemin="0" [attr.aria-valuemax]="budget()">
              <span [style.width.%]="slaShare()"></span>
            </div>
            <p class="muted small">This week so far: {{ weekAffected().toLocaleString('en-GB') }} of the {{ budget().toLocaleString('en-GB') }} users the SLA allows.</p>
          </div>
        }
      </section>

      <cc-incident-room [view]="v" [meId]="meId()" [elapsed]="elapsed()" />

      @if (error()) {
        <p class="error" role="alert">{{ error() }}</p>
      }

      @switch (v.phase) {
        @case ('week') {
          <section class="panel" data-testid="incident-waiting-week">
            <p>{{ v.writing && v.aiSeat ? v.aiSeat + '’s AI is writing this week’s rota: the company, the staff and three nights of trouble…' : 'The rota is on its way…' }}</p>
            <p class="muted small">It takes a minute or two. If it isn't ready in time, a built-in week comes in instead.</p>
            @if (v.hostId === meId()) {
              <button class="ghost" (click)="send({ type: 'skip', night: 1 })" [disabled]="busy()" data-testid="incident-skip">Don't wait: play a built-in week</button>
            }
          </section>
        }
        @case ('page') {
          @if (v.current; as c) {
            <section class="panel pager" data-testid="incident-page">
              <div class="device" aria-hidden="true">
                <span class="led"></span>
                <span class="lcd">SEV-1 · {{ day(v.night).slice(0, 3).toUpperCase() }} 03:00</span>
              </div>
              <p class="eyebrow">{{ day(v.night) }}, 03:00 · PAGE</p>
              <p class="symptom">{{ c.symptom }}</p>
              <p class="muted small">
                Read your dashboards below. When everyone is ready the counter starts: page the staff, share what you find, and agree on a fix.
                @if (v.night === 1) {
                  Somebody at {{ v.week?.company }} is behind more than one night this week. Keep an eye out.
                }
              </p>
              <div class="ready-row">
                @if (iAmReady(v)) {
                  <span class="ok-text">Ready. Waiting for {{ waitingFor(v) }}.</span>
                } @else {
                  <button class="primary" (click)="send({ type: 'ready', night: v.night })" [disabled]="busy()" data-testid="incident-ready">I'm awake: let's go</button>
                }
              </div>
            </section>
            <ng-container *ngTemplateOutlet="dashboards" />
            <ng-container *ngTemplateOutlet="changelog" />
          }
        }
        @case ('night') {
          @if (v.current; as c) {
            <div class="war">
              <div class="col">
                <ng-container *ngTemplateOutlet="dashboards" />
                <section class="panel" data-testid="incident-board">
                  <p class="eyebrow">The war-room board</p>
                  <ul class="clues">
                    @for (b of c.board; track b.id) {
                      <li>
                        <span class="role">{{ roleName(b.role) }}</span>
                        <span>{{ b.text }}</span>
                        <span class="muted small">shared by {{ b.byName }}</span>
                      </li>
                    } @empty {
                      <li class="muted small">Nothing shared yet. Your clues only help if the others hear them.</li>
                    }
                  </ul>
                </section>
                <ng-container *ngTemplateOutlet="changelog" />
              </div>
              <div class="col">
                <section class="panel fix" data-testid="incident-fix">
                  <p class="eyebrow">The fix · {{ needed(v) }} of you must agree</p>
                  <ul class="proposals">
                    @for (p of c.proposals; track p.id) {
                      <li [class.mine]="me()?.agree === p.id">
                        <span
                          ><strong>{{ actionName(p.action) }}</strong> {{ systemName(v, p.system) }}{{ p.change ? ' · blames ' + changeText(v, p.change) : '' }}</span
                        >
                        <span class="muted small">{{ p.byName }} · {{ p.agrees.length }} of {{ needed(v) }}</span>
                        @if (me()?.agree !== p.id) {
                          <button class="small" (click)="send({ type: 'agree', night: v.night, proposal: p.id })" [disabled]="busy()" [attr.data-testid]="'incident-back-' + p.id">Back it</button>
                        } @else {
                          <span class="ok-text small">You back this</span>
                        }
                      </li>
                    } @empty {
                      <li class="muted small">No fix on the table yet.</li>
                    }
                  </ul>
                  <div class="form">
                    <select aria-label="System" [value]="fixSystem()" (change)="fixSystem.set(+$any($event.target).value)" data-testid="incident-fix-system">
                      @for (s of v.week?.systems ?? []; track $index) {
                        <option [value]="$index" [selected]="fixSystem() === $index">{{ s.name }}</option>
                      }
                    </select>
                    <select aria-label="Action" [value]="fixAction()" (change)="fixAction.set($any($event.target).value)" data-testid="incident-fix-action">
                      @for (a of actions; track a) {
                        <option [value]="a" [selected]="fixAction() === a">{{ actionName(a) }}</option>
                      }
                    </select>
                    <select class="wide" aria-label="The change that caused it" [value]="fixChange()" (change)="fixChange.set($any($event.target).value)" data-testid="incident-fix-change">
                      <option value="">Not sure which change</option>
                      @for (ch of c.changes; track ch.id) {
                        <option [value]="ch.id" [selected]="fixChange() === ch.id">{{ ch.time }} {{ ch.what }}</option>
                      }
                    </select>
                    <button class="primary" (click)="propose(v)" [disabled]="busy()" data-testid="incident-propose">Propose this fix</button>
                  </div>
                  <p class="muted small">A wrong fix makes it worse (6,000 more users). Three wrong fixes and the CTO takes over. Naming the change that caused it saves a fifth of tonight's users.</p>
                </section>
                <section class="panel staff" data-testid="incident-staff">
                  <p class="eyebrow">Page the staff · {{ c.questionsLeft }} page{{ c.questionsLeft === 1 ? '' : 's' }} left tonight</p>
                  <ul class="people">
                    @for (st of v.week?.staff ?? []; track $index) {
                      <li>
                        <button class="person" [class.picked]="askStaff() === $index" (click)="askStaff.set($index)" [attr.aria-pressed]="askStaff() === $index" [attr.data-testid]="'incident-person-' + $index">
                          <cc-suspect-face [look]="st.look" [name]="st.name" [sleepy]="true" [talking]="talkingStaff() === $index || v.pending?.staff === $index" [size]="58" />
                          <strong>{{ st.name }}</strong>
                          <span class="muted tiny">{{ st.job }}</span>
                        </button>
                      </li>
                    }
                  </ul>
                  @if (v.week?.staff?.[askStaff()]; as st) {
                    <p class="muted small">{{ st.name }}: {{ st.personality }}</p>
                  }
                  @if (v.pending; as pd) {
                    <p class="waking" aria-live="polite" data-testid="incident-pending">📟 {{ v.week?.staff?.[pd.staff]?.name }} is waking up to {{ pd.askedBy }}'s page…</p>
                  }
                  <div class="form">
                    <select aria-label="Who to page" [value]="askStaff()" (change)="askStaff.set(+$any($event.target).value)" data-testid="incident-ask-staff">
                      @for (st of v.week?.staff ?? []; track $index) {
                        <option [value]="$index" [selected]="askStaff() === $index">{{ st.name }}</option>
                      }
                    </select>
                    @if (v.aiAnswers) {
                      <input
                        class="wide"
                        type="text"
                        maxlength="200"
                        aria-label="Your question"
                        [placeholder]="'Ask ' + (v.week?.staff?.[askStaff()]?.name ?? 'them') + ' anything (or leave it empty)'"
                        [value]="question()"
                        (input)="question.set($any($event.target).value)"
                        (keydown.enter)="ask(v)"
                        data-testid="incident-question"
                      />
                    }
                    <select class="wide" aria-label="What to ask" [value]="askClue()" (change)="askClue.set($any($event.target).value)" data-testid="incident-ask-topic">
                      <option value="">{{ v.aiAnswers ? 'Show them nothing' : 'What happened tonight?' }}</option>
                      @for (cl of showable(v); track cl.id) {
                        <option [value]="cl.id" [selected]="askClue() === cl.id">Show: {{ clip(cl.text) }}</option>
                      }
                    </select>
                    <button (click)="ask(v)" [disabled]="busy() || c.questionsLeft <= 0 || (!!v.pending && !!question().trim())" data-testid="incident-ask">Page them</button>
                  </div>
                </section>
                <ng-container *ngTemplateOutlet="transcript" />
              </div>
            </div>
          }
        }
        @case ('debrief') {
          @if (v.nightsDone.at(-1); as r) {
            <section class="panel debrief" [class.won]="r.result === 'fixed'" data-testid="incident-debrief">
              <p class="stamp" [class.cto]="r.result === 'cto'" data-testid="incident-stamp">{{ r.result === 'fixed' ? 'Resolved 03:' + two(r.minutes) : 'CTO takeover' }}</p>
              <p class="eyebrow">{{ r.result === 'fixed' ? 'Fixed' : 'The CTO fixed it herself' }} · {{ r.minutes }} min · {{ r.affected.toLocaleString('en-GB') }} users</p>
              <h3>What really happened</h3>
              <p>{{ r.cause.explanation }}</p>
              <p class="small">
                The fix: <strong>{{ actionName(r.cause.action) }} {{ systemName(v, r.cause.system) }}</strong>. The change: <strong>{{ r.cause.changeText }}</strong>.
                @if (r.rightChange) {
                  <span class="ok-text">You named it: a fifth of tonight's users saved.</span>
                }
              </p>
              <p class="odd" data-testid="incident-odd">📌 Pinned to the week board: {{ r.oddDetail }}</p>
              <div class="ready-row">
                @if (iAmReady(v)) {
                  <span class="ok-text">Ready. Waiting for {{ waitingFor(v) }}.</span>
                } @else {
                  <button class="primary" (click)="send({ type: 'ready', night: v.night })" [disabled]="busy()" data-testid="incident-ready">
                    {{ v.night < v.nights ? 'Back to bed' : 'On to the post-mortem' }}
                  </button>
                }
              </div>
            </section>
          }
        }
        @case ('postmortem') {
          <section class="panel postmortem" data-testid="incident-postmortem">
            <p class="eyebrow">The post-mortem · {{ needed(v) }} of you must agree</p>
            <p>Three nights, one person behind them all. Who was it, why, and what proves it? Pick two pieces of evidence from the week board.</p>
            <cc-incident-corkboard [items]="v.weekBoard" [selected]="evidence()" [suspect]="v.week?.staff?.[findCulprit()] ?? null" (toggle)="toggleEvidence($event)" />
            <div class="form">
              <select aria-label="Who did it" [value]="findCulprit()" (change)="findCulprit.set(+$any($event.target).value)" data-testid="incident-find-culprit">
                @for (st of v.week?.staff ?? []; track $index) {
                  <option [value]="$index" [selected]="findCulprit() === $index">{{ st.name }}, {{ st.job }}</option>
                }
              </select>
              <select aria-label="Why" [value]="findMotive()" (change)="findMotive.set($any($event.target).value)" data-testid="incident-find-motive">
                @for (m of motives; track m) {
                  <option [value]="m" [selected]="findMotive() === m">{{ motiveName(m) }}</option>
                }
              </select>
              <button class="primary" (click)="find(v)" [disabled]="busy() || evidence().length !== 2" data-testid="incident-find">Propose this finding</button>
            </div>
            <ul class="proposals">
              @for (f of v.findings; track f.id) {
                <li [class.mine]="me()?.agree === f.id">
                  <span
                    ><strong>{{ v.week?.staff?.[f.culprit]?.name }}</strong>: {{ motiveName(f.motive) }}</span
                  >
                  <span class="muted small">{{ f.byName }} · {{ f.agrees.length }} of {{ needed(v) }}</span>
                  @if (me()?.agree !== f.id) {
                    <button class="small" (click)="send({ type: 'agree', night: v.night, proposal: f.id })" [disabled]="busy()" [attr.data-testid]="'incident-back-' + f.id">Back it</button>
                  } @else {
                    <span class="ok-text small">You back this</span>
                  }
                </li>
              }
            </ul>
          </section>
          <ng-container *ngTemplateOutlet="transcript" />
        }
        @case ('done') {
          @if (v.outcome; as o) {
            <section class="panel outcome" [class.won]="o.result === 'victory'" data-testid="incident-outcome">
              <p class="eyebrow">{{ o.result === 'victory' ? 'Culprit found' : 'The culprit got away' }}</p>
              <h2><span class="stars" [attr.aria-label]="o.stars + ' of 3 stars'">@for (n of [1, 2, 3]; track n) {<span [class.on]="n <= o.stars">★</span>}</span></h2>
              <ul class="verdict">
                <li [class.ok]="o.culpritRight">{{ o.culpritRight ? '✓' : '✗' }} It was <strong>{{ o.culprit }}</strong></li>
                <li [class.ok]="o.motiveRight && o.evidenceRight">{{ o.motiveRight && o.evidenceRight ? '✓' : '✗' }} Why: {{ motiveName(o.motive) }}{{ o.motiveRight && !o.evidenceRight ? ' (right, but the evidence pointed elsewhere)' : '' }}</li>
                <li [class.ok]="o.slaHeld">{{ o.slaHeld ? '✓' : '✗' }} SLA: {{ o.affected.toLocaleString('en-GB') }} of {{ o.budget.toLocaleString('en-GB') }} users</li>
              </ul>
              <div class="confess">
                @if (culpritLook(v); as look) {
                  <cc-suspect-face [look]="look" [name]="o.culprit" [stress]="2" [size]="88" />
                }
                <blockquote class="confession">“{{ o.confession }}” <span class="muted small">{{ o.culprit }}</span></blockquote>
              </div>
            </section>
          }
        }
      }

      @if (v.nightsDone.length && v.phase !== 'debrief') {
        <section class="panel" data-testid="incident-week">
          <p class="eyebrow">The week so far</p>
          <ol class="nights">
            @for (r of v.nightsDone; track r.night) {
              <li [class.cto]="r.result === 'cto'">
                <span class="day">{{ day(r.night) }}</span>
                <strong>{{ r.title }}</strong>
                <span class="small">{{ r.result === 'fixed' ? 'Fixed' : 'The CTO fixed it' }} in {{ r.minutes }} min · {{ r.affected.toLocaleString('en-GB') }} users</span>
                <span class="note">📌 {{ r.oddDetail }}</span>
              </li>
            }
          </ol>
        </section>
      }

      <ng-template #dashboards>
        @if (me(); as m) {
          <section class="panel dashboards" data-testid="incident-dashboards">
            <p class="eyebrow">Your dashboards: {{ roleNames(m.roles) }}</p>
            <ul class="clues">
              @for (cl of m.clues; track cl.id) {
                <li [attr.data-testid]="'incident-clue-' + cl.id">
                  <span class="role">{{ roleName(cl.role) }}</span>
                  <span>{{ cl.text }}</span>
                  @if (cl.shared) {
                    <span class="ok-text small">On the board</span>
                  } @else {
                    <button class="ghost small" (click)="send({ type: 'share', night: v.night, clue: cl.id })" [disabled]="busy()" [attr.data-testid]="'incident-share-' + cl.id">Share</button>
                  }
                </li>
              } @empty {
                <li class="muted small">Nothing on your dashboards tonight.</li>
              }
            </ul>
          </section>
        }
      </ng-template>

      <ng-template #changelog>
        @if (v.current; as c) {
          <section class="panel" data-testid="incident-changes">
            <p class="eyebrow">Tonight's change log</p>
            <table class="log">
              <tbody>
                @for (ch of c.changes; track ch.id) {
                  <tr>
                    <td class="mono">{{ ch.time }}</td>
                    <td>{{ ch.what }}</td>
                    <td class="muted small">{{ ch.author }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </section>
        }
      </ng-template>

      <ng-template #transcript>
        @if (v.transcript.length) {
          <section class="panel" data-testid="incident-transcript">
            <p class="eyebrow">Pages</p>
            <ol class="pages">
              @for (x of transcriptLatest(v); track $index) {
                <li [class.admitted]="x.admitted">
                  <p class="q">
                    <strong>{{ x.askedBy }}</strong> → {{ v.week?.staff?.[x.staff]?.name }}:
                    @if (x.question) {
                      {{ x.question }}{{ x.clueText ? ' (shows “' + x.clueText + '”)' : '' }}
                    } @else {
                      {{ x.topic === 'tonight' ? 'What happened tonight?' : 'Can you explain this? “' + x.clueText + '”' }}
                    }
                    <span class="muted small">{{ day(x.night) }}</span>
                  </p>
                  <p class="a">“{{ x.answer }}”</p>
                </li>
              }
            </ol>
          </section>
        }
      </ng-template>
    } @else {
      <section class="panel"><p class="muted">Loading the rota…</p></section>
    }
  `,
  styles: `
    :host {
      display: grid;
      gap: 1rem;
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
      font-size: 0.65rem;
      padding: 0 0.35rem;
    }
    .small {
      font-size: 0.85rem;
    }
    .ok-text {
      color: var(--accent);
    }
    .counter {
      display: flex;
      align-items: baseline;
      gap: 0.6rem;
      margin-top: 0.5rem;
    }
    .counter .num {
      font: 800 2rem var(--mono);
      color: var(--accent-2);
    }
    .counter.live .num {
      color: var(--danger);
    }
    .pager .symptom {
      font-size: 1.2rem;
      line-height: 1.45;
      font-weight: 600;
    }
    .ready-row {
      margin-top: 0.6rem;
    }
    .war {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 1rem;
      align-items: start;
    }
    .col {
      display: grid;
      gap: 1rem;
      min-width: 0;
    }
    /* Grid items don't shrink below their content: a long change in a dropdown would push the panel out. */
    :host > *,
    .col > * {
      min-width: 0;
    }
    .people {
      grid-template-columns: repeat(auto-fill, minmax(92px, 1fr));
    }
    .person {
      display: grid;
      justify-items: center;
      gap: 0.1rem;
      width: 100%;
      padding: 0.35rem 0.25rem;
      border-radius: 10px;
      background: rgba(255, 255, 255, 0.03);
      border: 1px solid var(--border);
      color: inherit;
      font-size: 0.78rem;
      line-height: 1.2;
      text-align: center;
    }
    .person.picked {
      border-color: var(--accent-2);
      background: rgba(255, 180, 84, 0.1);
    }
    .tiny {
      font-size: 0.68rem;
    }
    .sla {
      margin-top: 0.5rem;
    }
    .sla .bar {
      height: 8px;
      border-radius: 4px;
      background: rgba(255, 255, 255, 0.08);
      overflow: hidden;
    }
    .sla .bar span {
      display: block;
      height: 100%;
      background: linear-gradient(90deg, var(--accent), var(--accent-2));
      transition: width 0.4s ease;
    }
    .sla.over .bar span {
      background: var(--danger);
    }
    .sla p {
      margin: 0.3rem 0 0;
    }
    cc-incident-graph {
      margin-top: 0.6rem;
    }
    .device {
      display: inline-flex;
      align-items: center;
      gap: 0.6rem;
      padding: 0.5rem 0.8rem;
      border-radius: 12px;
      background: #1b1f2a;
      border: 2px solid #343b4f;
      box-shadow: inset 0 -3px 0 rgba(0, 0, 0, 0.4);
      animation: buzz 0.12s linear 8 alternate;
    }
    .led {
      width: 10px;
      height: 10px;
      border-radius: 50%;
      background: #ff3b4f;
      box-shadow: 0 0 10px #ff3b4f;
      animation: blinkled 0.8s steps(2) infinite;
    }
    .lcd {
      font: 700 0.9rem var(--mono);
      color: #b7f7a3;
      background: #0f2412;
      padding: 0.2rem 0.5rem;
      border-radius: 4px;
      letter-spacing: 0.06em;
    }
    .stamp {
      float: right;
      margin: 0 0 0.5rem 0.8rem;
      padding: 0.3rem 0.7rem;
      border: 3px solid var(--accent);
      color: var(--accent);
      font: 900 1.1rem var(--mono);
      text-transform: uppercase;
      letter-spacing: 0.08em;
      transform: rotate(-6deg);
      animation: stamp 0.45s cubic-bezier(0.2, 1.6, 0.4, 1) both;
    }
    .stamp.cto {
      border-color: var(--danger);
      color: var(--danger);
    }
    .confess {
      display: flex;
      gap: 0.9rem;
      align-items: flex-start;
      margin-top: 0.8rem;
    }
    .confess .confession {
      margin: 0;
      flex: 1;
    }
    .nights {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
    .nights li {
      display: grid;
      gap: 0.25rem;
      align-content: start;
      padding: 0.55rem 0.6rem;
      border-radius: 8px;
      border-top: 3px solid var(--accent);
      background: rgba(255, 255, 255, 0.04);
    }
    .nights li.cto {
      border-top-color: var(--danger);
    }
    .nights .day {
      font: 700 0.7rem var(--mono);
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: var(--muted);
    }
    .nights .note {
      background: #fff3a8;
      color: #2b2410;
      font-size: 0.78rem;
      padding: 0.35rem 0.45rem;
      border-radius: 3px;
      transform: rotate(-0.6deg);
    }
    @keyframes buzz {
      from {
        transform: translateX(-2px) rotate(-1deg);
      }
      to {
        transform: translateX(2px) rotate(1deg);
      }
    }
    @keyframes blinkled {
      50% {
        opacity: 0.25;
      }
    }
    @keyframes stamp {
      from {
        transform: rotate(-6deg) scale(2.4);
        opacity: 0;
      }
    }
    .clues,
    .proposals,
    .people,
    .nights,
    .pages,
    .verdict {
      list-style: none;
      padding: 0;
      margin: 0;
      display: grid;
      gap: 0.45rem;
    }
    .clues li {
      display: grid;
      gap: 0.15rem;
      padding: 0.45rem 0.55rem;
      border-radius: 8px;
      background: rgba(255, 255, 255, 0.04);
    }
    .clues li button {
      justify-self: start;
    }
    .role {
      font: 700 0.7rem var(--mono);
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--info);
    }
    .log {
      width: 100%;
      border-collapse: collapse;
      font-size: 0.88rem;
    }
    .log td {
      padding: 0.25rem 0.35rem;
      border-bottom: 1px solid var(--border);
      vertical-align: top;
    }
    .mono {
      font-family: var(--mono);
    }
    .proposals li {
      display: grid;
      gap: 0.2rem;
      padding: 0.45rem 0.55rem;
      border: 1px solid var(--border);
      border-radius: 8px;
    }
    .proposals li.mine {
      border-color: var(--accent);
    }
    .proposals button {
      justify-self: start;
    }
    .form {
      display: flex;
      gap: 0.35rem;
      flex-wrap: wrap;
      margin-top: 0.6rem;
    }
    .form select {
      flex: 1 1 9rem;
      width: auto;
      min-width: 0;
      max-width: 100%;
      padding: 0.3rem 0.45rem;
      text-overflow: ellipsis;
    }
    .form select.wide {
      flex-basis: 100%;
    }
    .pages li {
      padding: 0.45rem 0.55rem;
      border-radius: 8px;
      background: rgba(255, 255, 255, 0.04);
    }
    .form input.wide {
      flex-basis: 100%;
    }
    .waking {
      margin: 0.4rem 0 0;
      color: var(--accent-2);
      animation: waking 1.4s ease-in-out infinite;
    }
    @keyframes waking {
      50% {
        opacity: 0.45;
      }
    }
    .pages li.admitted {
      border-left: 3px solid var(--accent-2);
    }
    .q,
    .a {
      margin: 0;
    }
    .a {
      font-style: italic;
      margin-top: 0.2rem;
    }
    .odd {
      background: #fff3a8;
      color: #2b2410;
      padding: 0.6rem 0.8rem;
      border-radius: 4px;
      transform: rotate(-0.5deg);
    }
    .debrief.won,
    .outcome.won {
      border-color: rgba(124, 245, 196, 0.45);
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
    .confession {
      margin: 0.8rem 0 0;
      background: #f7f5f0;
      color: #1f2430;
      border-radius: 10px;
      padding: 0.8rem 1rem;
      line-height: 1.5;
    }
    @media (max-width: 760px) {
      .war,
      .nights {
        grid-template-columns: 1fr;
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .device,
      .led,
      .stamp,
      .waking {
        animation: none;
      }
    }
  `,
  imports: [NgTemplateOutlet, IncidentRoomComponent, IncidentGraphComponent, IncidentCorkboardComponent, SuspectFaceComponent],
})
export class IncidentComponent implements OnDestroy {
  private readonly api = inject(ApiService);
  private readonly sockets = inject(SocketService);
  readonly gameId = input.required<string>();
  readonly meId = input<string | null>(null);

  protected readonly view = signal<IncidentView | null>(null);
  protected readonly me = signal<IncidentPrivateView | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  // Forms.
  protected readonly fixSystem = signal(0);
  protected readonly fixAction = signal<IncidentFixAction>('rollback');
  protected readonly fixChange = signal('');
  protected readonly askStaff = signal(0);
  protected readonly askClue = signal('');
  /** A typed question (with the host's AI). */
  protected readonly question = signal('');
  protected readonly findCulprit = signal(0);
  protected readonly findMotive = signal<IncidentMotive>('side-project');
  protected readonly evidence = signal<string[]>([]);

  protected readonly actions = INCIDENT_ACTIONS;
  protected readonly motives = INCIDENT_MOTIVES;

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

  /** Tonight's users affected, counted on in the browser from when the night started. */
  protected readonly affected = computed(() => {
    const c = this.view()?.current;
    if (!c) return 0;
    if (c.resolved || c.startedAt === null) return c.affected;
    return usersAffected(this.clock() + this.offset - c.startedAt) + c.penalty;
  });

  protected readonly weekAffected = computed(() => {
    const v = this.view();
    if (!v) return 0;
    const done = v.nightsDone.reduce((n, r) => n + r.affected, 0);
    const tonight = v.current && !v.current.resolved && v.current.startedAt !== null ? this.affected() : 0;
    return done + tonight;
  });

  protected readonly budget = computed(() => this.view()?.outcome?.budget ?? INCIDENT_RULES.slaBudget);

  /** Milliseconds since tonight's counter started (0 during the page or once resolved). */
  protected readonly elapsed = computed(() => {
    const c = this.view()?.current;
    if (!c || c.resolved || c.startedAt === null) return 0;
    return Math.max(0, this.clock() + this.offset - c.startedAt);
  });

  /** What the SLA still allows tonight, after the nights already done. */
  protected readonly budgetLeft = computed(() => Math.max(0, this.budget() - (this.view()?.nightsDone.reduce((n, r) => n + r.affected, 0) ?? 0)));

  protected readonly slaShare = computed(() => Math.min(100, (this.weekAffected() / this.budget()) * 100));

  /** The member of staff answering a page just now (their mouth moves for a moment). */
  protected readonly talkingStaff = signal<number | null>(null);
  private talkTimer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    this.offs.push(
      this.sockets.on('incident:state', (v) => {
        if (v.gameId === this.gameId()) this.applyView(v);
      }),
      this.sockets.on('incident:me', (u) => {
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
    clearTimeout(this.talkTimer);
    for (const off of this.offs) off();
  }

  protected phaseLabel(v: IncidentView): string {
    if (v.phase === 'page' || v.phase === 'night') return `${this.day(v.night)}, 03:00 · ${PHASE_LABELS[v.phase]}`;
    return PHASE_LABELS[v.phase];
  }

  protected day(night: number): string {
    return DAYS[night - 1] ?? `Night ${night}`;
  }

  protected two(n: number): string {
    return String(Math.min(59, Math.floor(n))).padStart(2, '0');
  }

  protected culpritLook(v: IncidentView) {
    return v.week?.staff.find((st) => st.name === v.outcome?.culprit)?.look ?? null;
  }

  protected clockText(s: number): string {
    return s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : `${s} s`;
  }

  protected roleName(r: IncidentRole): string {
    return `${INCIDENT_ROLE_TEXT[r].name} · ${INCIDENT_ROLE_TEXT[r].dashboard}`;
  }

  protected roleNames(rs: IncidentRole[]): string {
    return rs.map((r) => INCIDENT_ROLE_TEXT[r].name).join(' and ');
  }

  protected actionName(a: IncidentFixAction): string {
    return INCIDENT_ACTION_TEXT[a];
  }

  protected motiveName(m: IncidentMotive): string {
    return INCIDENT_MOTIVE_TEXT[m];
  }

  protected systemName(v: IncidentView, i: number): string {
    return v.week?.systems[i]?.name ?? 'a system';
  }

  protected changeText(v: IncidentView, id: string): string {
    const ch = v.current?.changes.find((c) => c.id === id);
    return ch ? `${ch.time} ${ch.what}` : id;
  }

  protected clip(text: string): string {
    return text.length > 60 ? `${text.slice(0, 57)}…` : text;
  }

  protected needed(v: IncidentView): number {
    return Math.max(1, Math.ceil(v.players.length * INCIDENT_RULES.agreeShare));
  }

  protected iAmReady(v: IncidentView): boolean {
    return v.ready.includes(this.meId() ?? '');
  }

  protected waitingFor(v: IncidentView): string {
    const left = v.players.filter((p) => !v.ready.includes(p.userId)).map((p) => p.displayName);
    return left.length ? left.join(', ') : 'nobody';
  }

  /** What you can show the staff: your own clues and the board's. */
  protected showable(v: IncidentView): { id: string; text: string }[] {
    const mine = (this.me()?.clues ?? []).map((c) => ({ id: c.id, text: c.text }));
    const board = (v.current?.board ?? []).filter((b) => !mine.some((m) => m.id === b.id)).map((b) => ({ id: b.id, text: b.text }));
    return [...mine, ...board];
  }

  protected transcriptLatest(v: IncidentView) {
    return [...v.transcript].reverse();
  }

  protected toggleEvidence(id: string): void {
    this.evidence.update((e) => (e.includes(id) ? e.filter((x) => x !== id) : [...e, id].slice(-2)));
  }

  protected propose(v: IncidentView): void {
    void this.send({ type: 'propose', night: v.night, system: this.fixSystem(), action: this.fixAction(), change: this.fixChange() || null });
  }

  protected async ask(v: IncidentView): Promise<void> {
    const clue = this.askClue();
    const typed = v.aiAnswers ? this.question().trim() : '';
    if (typed && v.pending) return;
    const base = clue ? { type: 'ask', night: v.night, staff: this.askStaff(), topic: 'clue', clue } : { type: 'ask', night: v.night, staff: this.askStaff(), topic: 'tonight' };
    if (await this.send(typed ? { ...base, question: typed } : base)) this.question.set('');
  }

  protected find(v: IncidentView): void {
    void this.send({ type: 'find', night: v.night, culprit: this.findCulprit(), motive: this.findMotive(), evidence: this.evidence() });
  }

  protected async send(body: Record<string, unknown>): Promise<boolean> {
    this.busy.set(true);
    this.error.set(null);
    try {
      const res = await this.api.post<IncidentActionResponse>(`/api/games/${this.gameId()}/actions`, { actionId: uuid(), ...body });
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
      const res = await this.api.get<IncidentStateResponse>(`/api/games/${gameId}/state`);
      this.applyView(res.view, true);
      this.applyMe(res.me, res.view.version, true);
    } catch (err) {
      this.error.set((err as Error).message);
    }
  }

  private applyView(v: IncidentView, force = false): void {
    const current = this.view();
    if (current && v.version < current.version && !(force && current.gameId !== v.gameId)) return;
    this.offset = v.serverNow - Date.now();
    // A new night: fresh forms.
    if (current && (current.night !== v.night || current.phase !== v.phase)) {
      this.askClue.set('');
      this.fixChange.set('');
    }
    // A new answer: the member of staff talks for a moment.
    if (current && current.gameId === v.gameId && v.transcript.length > current.transcript.length) {
      this.talkingStaff.set(v.transcript.at(-1)!.staff);
      clearTimeout(this.talkTimer);
      this.talkTimer = setTimeout(() => this.talkingStaff.set(null), 2600);
    }
    this.view.set(v);
  }

  private applyMe(me: IncidentPrivateView, version: number, force = false): void {
    if (version < this.meVersion && !(force && this.meGame !== this.gameId())) return;
    this.meVersion = version;
    this.meGame = this.gameId();
    this.me.set(me);
  }
}

