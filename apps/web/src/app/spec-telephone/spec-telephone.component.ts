import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked, viewChild, type OnDestroy } from '@angular/core';
import {
  SPEC_COLORS,
  SPEC_ICONS,
  SPEC_KINDS,
  SPEC_RETRO_TEXT,
  SPEC_RULES,
  type SpecActionResponse,
  type SpecCheck,
  type SpecFix,
  type SpecJob,
  type SpecPrivateView,
  type SpecRetro,
  type SpecReveal,
  type SpecStateResponse,
  type SpecStroke,
  type SpecView,
  type SpecWidget,
} from '@chaos-club/shared-contracts';
import { ApiService } from '../core/api.service';
import { SocketService } from '../core/socket.service';
import { uuid } from '../core/uuid';
import { SpecBuilderComponent } from './spec-builder.component';
import { SpecClientFaceComponent } from './spec-client-face.component';
import { SpecOfficeComponent } from './spec-office.component';
import { SpecPhoneComponent } from './spec-phone.component';
import { SpecSketchComponent, SpecSketchViewComponent } from './spec-sketch.component';
import { applyFixesLocal, fixText, ICON_EMOJI, KIND_NAMES, STEP_TITLES } from './spec-ui';

const PHASE_LABELS: Record<SpecView['phase'], string> = {
  client: 'Meeting the client',
  kickoff: 'Sprint kickoff',
  spec: 'Step 1 of 4: the PMs write specs',
  design: 'Step 2 of 4: the Designers sketch',
  build: 'Step 3 of 4: the Developers build',
  qa: 'Step 4 of 4: QA fixes',
  demo: 'The demo',
  retro: 'The retro',
  done: 'Project over',
};

const MOOD_FACE: Record<SpecReveal['mood'], string> = { delighted: '😍', fine: '🤨', upset: '😡' };
const ATTR_NAMES: Record<SpecCheck['matched'][number]['attr'], string> = { kind: 'kind', color: 'colour', icon: 'icon', label: 'label', where: 'place' };

type FixType = SpecFix['type'];

/** Unsent work for one job, kept in this tab only (sessionStorage), keyed by game and job. */
interface SpecDraft {
  text?: string;
  strokes?: SpecStroke[];
  widgets?: SpecWidget[];
  fixes?: SpecFix[];
}

const DRAFT_PREFIX = 'cc-spec-draft:';

function writeDraft(gameId: string, key: string, draft: SpecDraft): void {
  try {
    sessionStorage.setItem(`${DRAFT_PREFIX}${gameId}:${key}`, JSON.stringify(draft));
  } catch {
    // Storage full or blocked: the draft just won't survive a reload.
  }
}

/** The saved draft, loosely checked: the host validates whatever is finally handed in. */
function readDraft(gameId: string, key: string): SpecDraft {
  try {
    const raw = sessionStorage.getItem(`${DRAFT_PREFIX}${gameId}:${key}`);
    const d = raw ? (JSON.parse(raw) as unknown) : null;
    if (!d || typeof d !== 'object') return {};
    const o = d as Record<string, unknown>;
    return {
      text: typeof o['text'] === 'string' ? o['text'] : undefined,
      strokes: Array.isArray(o['strokes']) ? (o['strokes'] as SpecStroke[]) : undefined,
      widgets: Array.isArray(o['widgets']) ? (o['widgets'] as SpecWidget[]) : undefined,
      fixes: Array.isArray(o['fixes']) ? (o['fixes'] as SpecFix[]) : undefined,
    };
  } catch {
    return {};
  }
}

/** Drops this game's drafts except the current job's. */
function dropDrafts(gameId: string, keep: string): void {
  try {
    const prefix = `${DRAFT_PREFIX}${gameId}:`;
    for (let i = sessionStorage.length - 1; i >= 0; i--) {
      const k = sessionStorage.key(i);
      if (k?.startsWith(prefix) && k !== prefix + keep) sessionStorage.removeItem(k);
    }
  } catch {
    // Nothing to clean.
  }
}

/** Spec Telephone: the kickoff, your job in each step, the demo, the retro and the results. */
@Component({
  selector: 'cc-spec-telephone',
  imports: [SpecBuilderComponent, SpecClientFaceComponent, SpecOfficeComponent, SpecPhoneComponent, SpecSketchComponent, SpecSketchViewComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (view(); as v) {
      <section class="panel head" data-testid="spec-head">
        <div class="row">
          <div>
            <p class="eyebrow">{{ phaseLabel(v) }}</p>
            @if (v.client; as c) {
              <h2>{{ c.app }} <span class="muted for">for {{ c.company }}</span></h2>
            } @else {
              <h2>The client is on the way</h2>
            }
          </div>
          <div class="chips">
            @if (v.phase !== 'client' && v.phase !== 'done') {
              <span class="chip" data-testid="spec-sprint">Sprint {{ v.sprint }} of {{ v.sprints }}</span>
            }
            @if (v.boost && v.phase !== 'done') {
              <span class="chip ok" data-testid="spec-boost">{{ retroTitle(v.boost) }}</span>
            }
            @for (m of v.moods; track $index) {
              <span class="chip" [class.ok]="m >= 0.75" [class.warn]="m < 0.75 && m >= 0.55" [class.bad]="m < 0.55">Sprint {{ $index + 1 }}: {{ pct(m) }}</span>
            }
            @if (secondsLeft() !== null) {
              <span class="chip timer" [class.low]="secondsLeft()! <= 10" data-testid="spec-timer">{{ secondsLeft() }} s</span>
            }
          </div>
        </div>
        @if (v.client; as c) {
          <p class="muted small">{{ c.contact }} · {{ c.pitch }}</p>
        }
      </section>

      <cc-spec-office [view]="v" [meId]="meId()" />

      @if (error()) {
        <p class="error" role="alert">{{ error() }}</p>
      }

      @switch (v.phase) {
        @case ('client') {
          <section class="panel waiting" data-testid="spec-waiting-client">
            <p>
              @if (v.writing && v.aiSeat) {
                <strong>{{ v.aiSeat }}’s AI</strong> is inventing your client: their business, their app and what they want on every screen.
              } @else {
                The client is on the way…
              }
            </p>
            <p class="muted small">It takes up to {{ clientWait }} seconds. If it isn't ready by then, one of the built-in clients walks in instead.</p>
            @if (isHost(v)) {
              <button class="ghost" (click)="send({ type: 'skip', sprint: 1 })" [disabled]="busy()" data-testid="spec-skip">Don't wait: use a built-in client</button>
            }
          </section>
        }
        @case ('kickoff') {
          <section class="panel email" data-testid="spec-kickoff">
            <p class="eyebrow">{{ v.sprint === 1 ? 'A new client' : 'The client, after the demo' }}</p>
            @if (v.sprint === 1 && v.source === 'ai' && v.aiSeat) {
              <p class="muted small" data-testid="spec-ai-credit">This client was invented by {{ v.aiSeat }}’s AI for this game.</p>
            } @else if (v.aiLines && v.aiSeat) {
              <p class="muted small" data-testid="spec-ai-credit">{{ v.aiSeat }}’s AI wrote the client’s notes for this sprint.</p>
            }
            <div class="mail">
              <p class="from"><strong>From:</strong> {{ v.client?.contact }}</p>
              <p class="from"><strong>Subject:</strong> {{ v.sprint === 1 ? v.client?.app + ': the brief' : 'Re: the demo' }}</p>
              <p class="body" data-testid="spec-email">{{ v.email }}</p>
            </div>
            @if (v.sprint === 1) {
              <p class="muted small">
                Every screen of the app goes down a chain: <strong>PM → Designer → Developer → QA</strong>. Each of you does one job in each step, on a
                different screen, and sees only what the step before handed over. At the demo the whole chain goes on screen and the client says what
                they think. Keep your screen to yourself until then!
              </p>
            }
            <div class="ready-row">
              @if (iAmReady(v)) {
                <span class="ok-text">Ready. Waiting for {{ waitingFor(v, v.ready) }}.</span>
              } @else {
                <button class="primary" (click)="send({ type: 'ready', sprint: v.sprint })" [disabled]="busy()" data-testid="spec-ready">Read it: let's go</button>
              }
            </div>
          </section>
        }
        @case ('demo') {
          @if (currentReveal(v); as r) {
            <section class="panel demo" data-testid="spec-demo">
              <div class="row">
                <div>
                  <p class="eyebrow">Screen {{ r.screen + 1 }} of {{ v.demo?.of }}</p>
                  <h3>{{ r.title }}</h3>
                </div>
                <div class="chips">
                  <span class="chip late" [style.animation-delay.s]="verdictAt(r)" [class.ok]="r.mood === 'delighted'" [class.warn]="r.mood === 'fine'" [class.bad]="r.mood === 'upset'" data-testid="spec-score">
                    {{ pct(r.score) }} of what they asked for
                  </span>
                </div>
              </div>
              <p class="who">📨 {{ v.client?.contact }} asked</p>
              <p class="quote ask">{{ r.request }}</p>
              <ol class="chain">
                <li class="link">
                  <p class="who">{{ stepIcon('spec') }} {{ nameAt(r, 0) }} wrote the spec</p>
                  <p class="note" data-testid="spec-demo-spec">{{ r.spec || '(nothing)' }}</p>
                </li>
                <li class="link">
                  <p class="who">{{ stepIcon('design') }} {{ nameAt(r, 1) }} sketched it</p>
                  @if (r.veiled) {
                    <p class="veiled">Redacted by HR</p>
                  } @else {
                    <cc-spec-sketch-view [strokes]="r.sketch ?? []" [before]="r.before" [compact]="true" />
                  }
                  @if (isHost(v) && !r.veiled) {
                    <button class="ghost small" (click)="veil(v, r)">Veil this sketch</button>
                  }
                </li>
                <li class="link">
                  <p class="who">{{ stepIcon('build') }} {{ nameAt(r, 2) }} built it</p>
                  <cc-spec-phone [widgets]="r.built" [app]="v.client?.app ?? ''" [compact]="true" />
                </li>
                <li class="link">
                  <p class="who">{{ stepIcon('qa') }} {{ nameAt(r, 3) }} {{ r.fixes.length ? 'fixed ' + r.fixes.length : 'changed nothing' }}</p>
                  <cc-spec-phone [widgets]="r.final" [app]="v.client?.app ?? ''" [compact]="true" [marks]="marks(r)" [numbered]="true" />
                  @for (f of r.fixes; track $index) {
                    <p class="small muted">{{ fixLabel(f) }}</p>
                  }
                </li>
              </ol>
              <div class="verdict">
                <ul class="checks" data-testid="spec-checks">
                  @for (c of r.checks; track $index) {
                    <li [class.met]="c.met" [style.animation-delay.s]="checkAt($index)">
                      <span class="tick">{{ c.met ? '✓' : '✗' }}</span>
                      <span>
                        {{ c.text }}
                        @if (r.sprint > 1 && c.status !== 'carried') {
                          <span class="chip tiny">{{ c.status }}</span>
                        }
                        @if (!c.met) {
                          <span class="muted small">({{ missed(c) }})</span>
                        }
                      </span>
                    </li>
                  }
                  @if (r.creep) {
                    <li class="creep" [style.animation-delay.s]="checkAt(r.checks.length)"><span class="tick">＋</span> {{ r.creep }} widget{{ r.creep > 1 ? 's' : '' }} nobody asked for</li>
                  }
                </ul>
                <blockquote class="reaction" [class]="'reaction ' + r.mood" [style.animation-delay.s]="verdictAt(r)" data-testid="spec-reaction">
                  <cc-spec-client-face [company]="v.client?.company ?? ''" [mood]="r.mood" />
                  <span>“{{ r.reaction }}”</span>
                </blockquote>
              </div>
              <div class="next-row">
                @if (r.score > r.scoreBeforeQa) {
                  <span class="ok-text small">QA won back {{ pct(r.score - r.scoreBeforeQa) }}.</span>
                }
                <span class="spacer"></span>
                <button class="primary" (click)="send({ type: 'next', sprint: v.sprint, screen: r.screen })" [disabled]="busy()" data-testid="spec-next">
                  {{ r.screen + 1 < (v.demo?.of ?? 0) ? 'Next screen' : v.sprint < v.sprints ? 'To the retro' : 'The verdict' }}
                </button>
              </div>
            </section>
          }
        }
        @case ('retro') {
          @if (v.retro; as retro) {
            <section class="panel retro" data-testid="spec-retro">
              <p class="eyebrow">Retro: what should the team change for sprint {{ v.sprint + 1 }}?</p>
              <p>The client's mood after this demo: <strong>{{ pct(v.moods.at(-1) ?? 0) }}</strong>. Pick one change; most votes win.</p>
              <div class="options">
                @for (o of retro.options; track o) {
                  <button class="option" [class.mine]="me()?.vote === o" (click)="send({ type: 'vote', sprint: v.sprint, option: o })" [disabled]="busy()" [attr.data-testid]="'spec-vote-' + o">
                    <strong>{{ retroTitle(o) }}</strong>
                    <span class="muted small">{{ retroEffect(o) }}</span>
                    <span class="chip">{{ retro.votes[o] }} vote{{ retro.votes[o] === 1 ? '' : 's' }}</span>
                  </button>
                }
              </div>
              <p class="muted small">Still to vote: {{ waitingFor(v, retro.voted) }}</p>
            </section>
          }
        }
        @case ('done') {
          @if (v.outcome; as o) {
            <section class="panel outcome" [class.won]="o.result === 'victory'" data-testid="spec-outcome">
              <div class="verdict-head">
                <div>
                  <p class="eyebrow">{{ o.result === 'victory' ? 'Contract renewed' : 'Fired' }}</p>
                  <h2><span class="stars" role="img" [attr.aria-label]="o.stars + ' of 3 stars'">@for (n of [1, 2, 3]; track n) {<span [class.on]="n <= o.stars">★</span>}</span> the client's mood: {{ pct(o.mood) }}</h2>
                </div>
                @if (o.result !== 'victory') {
                  <span class="stamp" aria-hidden="true">FIRED</span>
                }
              </div>
              <div class="letter">
                <cc-spec-client-face [company]="v.client?.company ?? ''" [mood]="o.result === 'victory' ? 'delighted' : 'upset'" />
                <p>{{ o.letter }}</p>
              </div>
              @if (o.awards.length) {
                <ul class="awards" data-testid="spec-awards">
                  @for (a of o.awards; track a.title) {
                    <li [style.animation-delay.s]="0.4 + $index * 0.35">
                      <span class="trophy" aria-hidden="true">{{ awardIcon(a.title) }}</span>
                      <strong>{{ a.title }}</strong>
                      @if (a.names.length) {
                        <span class="names">{{ a.names.join(', ') }}</span>
                      }
                      <span class="muted small">{{ a.text }}</span>
                    </li>
                  }
                </ul>
              }
            </section>
            @if (v.history.at(-1); as last) {
              <section class="panel">
                <p class="eyebrow">The app, as shipped</p>
                <div class="gallery">
                  @for (r of last.reveals; track r.screen) {
                    <figure>
                      <cc-spec-phone [widgets]="r.final" [app]="r.title" [compact]="true" />
                      <figcaption class="small">{{ r.title }} · {{ pct(r.score) }}</figcaption>
                    </figure>
                  }
                </div>
              </section>
            }
          }
        }
        @default {
          <!-- The four steps -->
          @if (me()?.job; as job) {
            <section class="panel job" data-testid="spec-job">
              <p class="eyebrow">{{ stepIcon(job.step) }} You're the {{ roleName(job.step) }} for “{{ job.title }}”</p>
              @if (job.submitted) {
                <p class="ok-text" data-testid="spec-handed-in">Handed in. Waiting for {{ stepWaiting(v) }}…</p>
              } @else {
                @switch (job.step) {
                  @case ('spec') {
                    <div class="split">
                      <div>
                        <p class="label">The client's request</p>
                        <p class="quote" data-testid="spec-request">{{ job.request }}</p>
                        @if (job.before.length) {
                          <p class="label">The screen so far</p>
                          <cc-spec-phone [widgets]="job.before" [app]="v.client?.app ?? ''" [compact]="true" />
                        }
                      </div>
                      <div class="write">
                        <label for="spec-text">Your spec for the Designer (only this reaches them)</label>
                        <textarea
                          id="spec-text"
                          rows="6"
                          [maxLength]="job.specMaxChars"
                          [value]="specText()"
                          (input)="specText.set($any($event.target).value)"
                          placeholder="What must be on this screen? Be short: you have {{ job.specMaxChars }} characters."
                          data-testid="spec-text"
                        ></textarea>
                        <p class="muted small">{{ specText().length }} / {{ job.specMaxChars }}</p>
                        <button class="primary" (click)="handIn(v, job)" [disabled]="busy()" data-testid="spec-hand-in">Hand in the spec</button>
                      </div>
                    </div>
                  }
                  @case ('design') {
                    <div class="split">
                      <div>
                        <p class="label">The PM's spec</p>
                        <p class="sticky" data-testid="spec-for-designer">{{ job.spec || 'The PM wrote nothing. Good luck.' }}</p>
                        <p class="muted small">
                          Sketch the screen for the Developer: they will see only your sketch. Colours count; scribble labels in.
                          @if (job.before.length) {
                            The screen as built so far shows faintly under your sketch.
                          }
                        </p>
                      </div>
                      <div>
                        <cc-spec-sketch [before]="job.before" [disabled]="busy()" (changed)="strokes.set($event)" />
                        <button class="primary hand-in" (click)="handIn(v, job)" [disabled]="busy()" data-testid="spec-hand-in">
                          {{ strokes().length ? 'Hand in the sketch' : 'Hand in a blank sketch' }}
                        </button>
                      </div>
                    </div>
                  }
                  @case ('build') {
                    <div class="build">
                      <div>
                        <p class="label">The Designer's sketch</p>
                        <cc-spec-sketch-view [strokes]="job.sketch ?? []" [before]="job.before" />
                      </div>
                      <div>
                        <p class="label">Your build {{ job.before.length ? '(starting from the screen so far)' : '' }}</p>
                        <cc-spec-builder [disabled]="busy()" (changed)="widgets.set($event)" />
                      </div>
                      <div>
                        <p class="label">Preview</p>
                        <cc-spec-phone [widgets]="widgets()" [app]="v.client?.app ?? ''" [numbered]="true" />
                        <button class="primary hand-in" (click)="handIn(v, job)" [disabled]="busy()" data-testid="spec-hand-in">Ship it to QA</button>
                      </div>
                    </div>
                  }
                  @case ('qa') {
                    <div class="split">
                      <div>
                        <p class="label">The client's original request</p>
                        <p class="quote" data-testid="spec-request">{{ job.request }}</p>
                        <p class="label">Your fixes ({{ fixes().length }} of {{ job.fixes }})</p>
                        <ul class="fixes">
                          @for (f of fixes(); track $index) {
                            <li>
                              {{ fixLabel(f) }}
                              <button class="ghost small" (click)="dropFix($index)" [disabled]="busy()">Undo</button>
                            </li>
                          } @empty {
                            <li class="muted small">No fixes yet.</li>
                          }
                        </ul>
                        @if (fixes().length < job.fixes && qaPreview(job).length) {
                          <div class="fix-form" data-testid="spec-fix-form">
                            <select aria-label="Widget" [value]="fixWidget()" (change)="fixWidget.set(+$any($event.target).value)">
                              @for (w of qaPreview(job); track $index) {
                                <option [value]="$index" [selected]="fixWidget() === $index">#{{ $index + 1 }} {{ kindName(w.kind) }}</option>
                              }
                            </select>
                            <select aria-label="What to fix" [value]="fixType()" (change)="setFixType($any($event.target).value)" data-testid="spec-fix-type">
                              <option value="color">Colour</option>
                              <option value="icon">Icon</option>
                              <option value="label">Label</option>
                              <option value="kind">Kind</option>
                              <option value="move">Move</option>
                              <option value="remove">Remove it</option>
                            </select>
                            @switch (fixType()) {
                              @case ('color') {
                                <select aria-label="New colour" [value]="fixValue()" (change)="fixValue.set($any($event.target).value)">
                                  @for (c of colours; track c) {
                                    <option [value]="c" [selected]="fixValue() === c">{{ c }}</option>
                                  }
                                </select>
                              }
                              @case ('icon') {
                                <select aria-label="New icon" [value]="fixValue()" (change)="fixValue.set($any($event.target).value)">
                                  <option value="">No icon</option>
                                  @for (ic of icons; track ic) {
                                    <option [value]="ic" [selected]="fixValue() === ic">{{ emoji(ic) }} {{ ic }}</option>
                                  }
                                </select>
                              }
                              @case ('kind') {
                                <select aria-label="New kind" [value]="fixValue()" (change)="fixValue.set($any($event.target).value)">
                                  @for (k of kinds; track k) {
                                    <option [value]="k" [selected]="fixValue() === k">{{ kindName(k) }}</option>
                                  }
                                </select>
                              }
                              @case ('move') {
                                <select aria-label="Move to" [value]="fixValue()" (change)="fixValue.set($any($event.target).value)">
                                  <option value="top" [selected]="fixValue() === 'top'">to the top</option>
                                  <option value="bottom" [selected]="fixValue() === 'bottom'">to the bottom</option>
                                </select>
                              }
                              @case ('label') {
                                <input type="text" aria-label="New label" [maxLength]="maxLabel" [value]="fixValue()" (input)="fixValue.set($any($event.target).value)" data-testid="spec-fix-label" />
                              }
                            }
                            <button class="small" (click)="addFix(job)" [disabled]="busy()" data-testid="spec-add-fix">Add fix</button>
                          </div>
                        }
                        <button class="primary hand-in" (click)="handIn(v, job)" [disabled]="busy()" data-testid="spec-hand-in">Sign it off</button>
                      </div>
                      <div>
                        <p class="label">The build{{ fixes().length ? ', with your fixes' : '' }}</p>
                        <cc-spec-phone [widgets]="qaPreview(job)" [app]="v.client?.app ?? ''" [numbered]="true" [flash]="fixedIndexes()" />
                      </div>
                    </div>
                  }
                }
              }
            </section>
          } @else {
            <section class="panel"><p class="muted">Nothing for you in this step. Watch the board.</p></section>
          }
        }
      }

      @if (v.history.length && v.phase !== 'done') {
        <section class="panel history">
          <p class="eyebrow">Earlier sprints</p>
          @for (h of v.history; track h.sprint) {
            <details>
              <summary>Sprint {{ h.sprint }}: client mood {{ pct(h.mood) }}</summary>
              <div class="gallery">
                @for (r of h.reveals; track r.screen) {
                  <figure>
                    <cc-spec-phone [widgets]="r.final" [app]="r.title" [compact]="true" [marks]="marks(r)" />
                    <figcaption class="small">{{ r.title }} · {{ pct(r.score) }} · {{ face(r) }}</figcaption>
                  </figure>
                }
              </div>
            </details>
          }
        </section>
      }
    } @else {
      <section class="panel"><p class="muted">Loading the project…</p></section>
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
      justify-content: flex-end;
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
    .label {
      font-size: 0.8rem;
      color: var(--muted);
      text-transform: uppercase;
      letter-spacing: 0.06em;
      margin: 0.6rem 0 0.3rem;
    }
    .ok-text {
      color: var(--accent);
    }
    .mail {
      background: #f7f5f0;
      color: #1f2430;
      border-radius: 10px;
      padding: 0.8rem 1rem;
      max-width: 60ch;
    }
    .mail .from {
      margin: 0;
      font-size: 0.85rem;
    }
    .mail .body {
      margin: 0.6rem 0 0;
      line-height: 1.5;
    }
    .ready-row {
      margin-top: 0.8rem;
    }
    .split {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 1.2rem;
      align-items: start;
    }
    .build {
      display: grid;
      grid-template-columns: minmax(150px, 0.8fr) 1.4fr minmax(170px, 0.8fr);
      gap: 1rem;
      align-items: start;
    }
    .quote {
      background: rgba(255, 255, 255, 0.05);
      border-left: 3px solid var(--info);
      padding: 0.6rem 0.8rem;
      border-radius: 6px;
      line-height: 1.5;
      white-space: pre-wrap;
    }
    .sticky {
      background: #fff3a8;
      color: #2b2410;
      padding: 0.9rem;
      border-radius: 4px;
      transform: rotate(-1deg);
      font-size: 1.05rem;
      line-height: 1.45;
      box-shadow: 0 6px 16px rgba(0, 0, 0, 0.3);
      white-space: pre-wrap;
    }
    .write {
      display: grid;
      gap: 0.4rem;
    }
    .hand-in {
      margin-top: 0.8rem;
      width: 100%;
    }
    .fixes {
      list-style: none;
      padding: 0;
      margin: 0;
      display: grid;
      gap: 0.3rem;
    }
    .fix-form {
      display: flex;
      gap: 0.35rem;
      flex-wrap: wrap;
      margin-top: 0.6rem;
    }
    .fix-form select,
    .fix-form input {
      width: auto;
      padding: 0.3rem 0.45rem;
    }
    .chain {
      list-style: none;
      padding: 0;
      margin: 0.8rem 0;
      display: grid;
      grid-template-columns: 1.2fr 1fr 1fr 1fr;
      gap: 0.8rem;
      align-items: start;
    }
    .link {
      position: relative;
      display: grid;
      gap: 0.4rem;
      align-content: start;
      animation: arrive 0.5s ease both;
    }
    .link:nth-child(2) {
      animation-delay: 0.6s;
    }
    .link:nth-child(3) {
      animation-delay: 1.2s;
    }
    .link:nth-child(4) {
      animation-delay: 1.8s;
    }
    .link:nth-child(5) {
      animation-delay: 2.4s;
    }
    .link + .link::before {
      content: '→';
      position: absolute;
      left: -0.75rem;
      top: 3.5rem;
      color: var(--muted);
      font-weight: 800;
    }
    @keyframes arrive {
      from {
        opacity: 0;
        transform: translateY(8px);
      }
    }
    .who {
      margin: 0;
      font-weight: 650;
      font-size: 0.85rem;
    }
    .note {
      background: #fff3a8;
      color: #2b2410;
      padding: 0.6rem;
      border-radius: 4px;
      margin: 0;
      white-space: pre-wrap;
      font-size: 0.9rem;
    }
    .quote.ask {
      margin: 0.3rem 0 0;
      font-size: 0.95rem;
    }
    .veiled {
      border: 3px solid #b3261e;
      color: #b3261e;
      font: 800 0.9rem var(--mono);
      padding: 2rem 0.5rem;
      text-align: center;
      transform: rotate(-4deg);
    }
    .verdict {
      display: grid;
      grid-template-columns: 1.4fr 1fr;
      gap: 1rem;
      align-items: start;
    }
    .checks li,
    .reaction,
    .late {
      animation: arrive 0.45s ease both;
    }
    .checks {
      list-style: none;
      padding: 0;
      margin: 0;
      display: grid;
      gap: 0.3rem;
    }
    .checks li {
      display: flex;
      gap: 0.5rem;
    }
    .checks .tick {
      font-weight: 800;
      color: var(--danger);
    }
    .checks li.met .tick {
      color: var(--accent);
    }
    .checks .creep .tick {
      color: var(--accent-2);
    }
    .reaction {
      margin: 0;
      display: flex;
      gap: 0.6rem;
      align-items: center;
      background: rgba(255, 255, 255, 0.06);
      border-radius: 14px;
      padding: 0.8rem 1rem;
      font-style: italic;
    }
    .reaction cc-spec-client-face {
      flex: none;
      width: 64px;
    }
    .reaction.delighted {
      border: 1px solid rgba(124, 245, 196, 0.4);
    }
    .reaction.upset {
      border: 1px solid rgba(255, 107, 122, 0.4);
    }
    .next-row {
      display: flex;
      align-items: center;
      gap: 0.6rem;
      margin-top: 1rem;
    }
    .spacer {
      flex: 1;
    }
    .options {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
      gap: 0.6rem;
    }
    .option {
      display: grid;
      gap: 0.3rem;
      text-align: left;
      padding: 0.8rem;
    }
    .option .chip {
      justify-self: start;
    }
    .option.mine {
      border-color: var(--accent);
      box-shadow: 0 0 0 1px var(--accent);
    }
    .outcome.won {
      border-color: rgba(124, 245, 196, 0.45);
    }
    .verdict-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 1rem;
    }
    .stars {
      color: rgba(255, 255, 255, 0.18);
      letter-spacing: 0.1em;
      margin-right: 0.4rem;
    }
    .stars .on {
      color: #ffd166;
    }
    .stamp {
      font: 900 1.6rem var(--mono);
      color: #e5484d;
      border: 4px solid #e5484d;
      border-radius: 6px;
      padding: 0.1rem 0.6rem;
      transform: rotate(-8deg);
      animation: stamp 0.4s cubic-bezier(0.2, 2, 0.4, 1) 0.3s both;
    }
    @keyframes stamp {
      from {
        opacity: 0;
        transform: rotate(-8deg) scale(2.2);
      }
    }
    .letter {
      display: flex;
      gap: 1rem;
      align-items: flex-start;
      background: #f7f5f0;
      color: #1f2430;
      border-radius: 10px;
      padding: 0.9rem 1.1rem;
      line-height: 1.5;
      max-width: 70ch;
    }
    .letter p {
      margin: 0;
    }
    .letter cc-spec-client-face {
      flex: none;
      width: 72px;
    }
    .awards {
      list-style: none;
      padding: 0;
      margin: 1rem 0 0;
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
      gap: 0.6rem;
    }
    .awards li {
      display: grid;
      gap: 0.2rem;
      justify-items: center;
      text-align: center;
      padding: 0.8rem;
      border-radius: 12px;
      background: linear-gradient(180deg, rgba(255, 209, 102, 0.14), rgba(255, 209, 102, 0.03));
      border: 1px solid rgba(255, 209, 102, 0.35);
      animation: arrive 0.45s ease both;
    }
    .trophy {
      font-size: 1.8rem;
    }
    .names {
      font-weight: 700;
      color: #ffd166;
    }
    .gallery {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(170px, 1fr));
      gap: 0.8rem;
      margin-top: 0.6rem;
    }
    figure {
      margin: 0;
    }
    figcaption {
      text-align: center;
      margin-top: 0.3rem;
    }
    @media (max-width: 900px) {
      .chain {
        grid-template-columns: 1fr 1fr;
      }
      .build,
      .split,
      .verdict {
        grid-template-columns: 1fr;
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .link,
      .checks li,
      .reaction,
      .late,
      .awards li,
      .stamp {
        animation: none;
      }
    }
  `,
})
export class SpecTelephoneComponent implements OnDestroy {
  private readonly api = inject(ApiService);
  private readonly sockets = inject(SocketService);
  readonly gameId = input.required<string>();
  readonly meId = input<string | null>(null);

  protected readonly view = signal<SpecView | null>(null);
  protected readonly me = signal<SpecPrivateView | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  // Drafts for the current job.
  protected readonly specText = signal('');
  protected readonly strokes = signal<SpecStroke[]>([]);
  protected readonly widgets = signal<SpecWidget[]>([]);
  protected readonly fixes = signal<SpecFix[]>([]);
  protected readonly fixWidget = signal(0);
  protected readonly fixType = signal<FixType>('color');
  protected readonly fixValue = signal<string>('red');

  protected readonly colours = SPEC_COLORS;
  protected readonly icons = SPEC_ICONS;
  protected readonly kinds = SPEC_KINDS;
  protected readonly maxLabel = SPEC_RULES.labelMaxChars;
  protected readonly clientWait = SPEC_RULES.clientWaitMs / 1000;

  private readonly builder = viewChild(SpecBuilderComponent);
  private readonly sketch = viewChild(SpecSketchComponent);
  private offset = 0;
  private readonly clock = signal(Date.now());
  private readonly ticker = setInterval(() => this.clock.set(Date.now()), 250);
  private meVersion = 0;
  /** The game `meVersion` belongs to. */
  private meGame = '';
  private jobKey = '';
  private builderKey = '';
  private sketchKey = '';
  /** A reloaded Developer's draft, loaded into the kit in place of the screen so far. */
  private draftWidgets: SpecWidget[] | null = null;
  private autoHandedIn = '';
  private readonly offs: (() => void)[] = [];

  protected readonly secondsLeft = computed(() => {
    const d = this.view()?.deadline;
    if (d == null) return null;
    return Math.max(0, Math.ceil((d - (this.clock() + this.offset)) / 1000));
  });
  protected readonly fixedIndexes = computed(() => [...new Set(this.fixes().filter((f) => f.type !== 'remove').map((f) => f.widget))]);

  constructor() {
    this.offs.push(
      this.sockets.on('spec:state', (v) => {
        if (v.gameId === this.gameId()) this.applyView(v);
      }),
      this.sockets.on('spec:me', (u) => {
        if (u.gameId === this.gameId()) this.applyMe(u.me, u.version);
      }),
    );
    effect(() => {
      const gameId = this.gameId();
      if (this.sockets.connected()) void this.load(gameId);
    });
    // The Developer starts from the screen as it stands, or from their draft after a reload.
    effect(() => {
      const b = this.builder();
      const job = this.me()?.job;
      if (!b || job?.step !== 'build') return;
      const key = this.keyOf(job);
      if (this.builderKey === key) return;
      this.builderKey = key;
      const start = this.draftWidgets ?? job.before;
      b.load(start);
      this.widgets.set(start.map((w) => ({ ...w })));
    });
    // The Designer's draft goes back on the board after a reload.
    effect(() => {
      const s = this.sketch();
      const job = this.me()?.job;
      if (!s || job?.step !== 'design') return;
      const key = this.keyOf(job);
      if (this.sketchKey === key) return;
      this.sketchKey = key;
      const strokes = untracked(() => this.strokes());
      if (strokes.length) s.load(strokes);
    });
    // Keep the draft in this tab, so a reload or a dropped connection doesn't lose the work.
    effect(() => {
      const job = this.me()?.job;
      const text = this.specText();
      const strokes = this.strokes();
      const widgets = this.widgets();
      const fixes = this.fixes();
      if (!job || job.submitted) return;
      const key = this.keyOf(job);
      if (job.step === 'spec') writeDraft(this.gameId(), key, { text });
      else if (job.step === 'design') writeDraft(this.gameId(), key, { strokes });
      else if (job.step === 'build' && this.builderKey === key) writeDraft(this.gameId(), key, { widgets });
      else if (job.step === 'qa') writeDraft(this.gameId(), key, { fixes });
    });
    // Time is nearly up: hand in what you have rather than lose it.
    effect(() => {
      const v = this.view();
      const job = this.me()?.job;
      const left = this.secondsLeft();
      if (!v || !job || job.submitted || left === null || left > 2) return;
      const key = this.keyOf(job);
      if (this.autoHandedIn === key) return;
      this.autoHandedIn = key;
      void this.handIn(v, job);
    });
  }

  ngOnDestroy(): void {
    clearInterval(this.ticker);
    for (const off of this.offs) off();
  }

  protected phaseLabel(v: SpecView): string {
    return PHASE_LABELS[v.phase];
  }

  protected pct(x: number): string {
    return `${Math.round(x * 100)}%`;
  }


  protected retroTitle(o: SpecRetro): string {
    return SPEC_RETRO_TEXT[o].title;
  }

  protected retroEffect(o: SpecRetro): string {
    return SPEC_RETRO_TEXT[o].effect;
  }

  protected stepIcon(step: SpecJob['step']): string {
    return STEP_TITLES[step].icon;
  }

  protected roleName(step: SpecJob['step']): string {
    return STEP_TITLES[step].role;
  }

  protected kindName(k: SpecWidget['kind']): string {
    return KIND_NAMES[k];
  }

  protected emoji(ic: SpecWidget['icon']): string {
    return ic ? ICON_EMOJI[ic] : '';
  }

  /** The demo's reveal: the chain arrives (to 2.4 s), then the checks one by one, then the verdict. */
  protected checkAt(i: number): number {
    return 2.9 + i * 0.45;
  }

  protected verdictAt(r: SpecReveal): number {
    return this.checkAt(r.checks.length + (r.creep ? 1 : 0)) + 0.3;
  }

  protected awardIcon(title: string): string {
    return title.startsWith('QA') ? '🔍' : title.startsWith('Clearest') ? '📞' : title.startsWith('Most creative') ? '🎨' : '🏆';
  }

  protected face(r: SpecReveal): string {
    return MOOD_FACE[r.mood];
  }

  protected fixLabel(f: SpecFix): string {
    return fixText(f);
  }

  protected nameAt(r: SpecReveal, i: number): string {
    return r.chain[i]?.name ?? 'Someone';
  }

  protected isHost(v: SpecView): boolean {
    return !!v.hostId && v.hostId === this.meId();
  }

  protected iAmReady(v: SpecView): boolean {
    return v.ready.includes(this.meId() ?? '');
  }

  protected waitingFor(v: SpecView, done: string[]): string {
    const left = v.players.filter((p) => !done.includes(p.userId)).map((p) => p.displayName);
    return left.length ? left.join(', ') : 'nobody';
  }

  protected stepWaiting(v: SpecView): string {
    const step = v.phase as SpecJob['step'];
    const left = v.screens.filter((s) => !s.done).map((s) => s.chain.find((c) => c.step === step)?.name ?? '?');
    return left.length ? [...new Set(left)].join(', ') : 'the next step';
  }


  protected currentReveal(v: SpecView): SpecReveal | null {
    return v.demo ? (v.reveals[v.demo.index] ?? null) : null;
  }

  /** ✓ for widgets that met their requirement, ✗ for ones paired but not right, + for scope creep. */
  protected marks(r: SpecReveal): Record<number, 'ok' | 'bad' | 'creep'> {
    const out: Record<number, 'ok' | 'bad' | 'creep'> = {};
    r.final.forEach((_, i) => (out[i] = 'creep'));
    for (const c of r.checks) if (c.widget !== null) out[c.widget] = c.met ? 'ok' : 'bad';
    return out;
  }

  protected missed(c: SpecCheck): string {
    if (c.widget === null) return 'not on the screen';
    return `wrong ${c.matched
      .filter((m) => !m.ok)
      .map((m) => ATTR_NAMES[m.attr])
      .join(' and ')}`;
  }

  protected qaPreview(job: SpecJob): SpecWidget[] {
    return applyFixesLocal(job.built ?? [], this.fixes());
  }

  protected setFixType(t: FixType): void {
    this.fixType.set(t);
    this.fixValue.set(t === 'color' ? 'red' : t === 'icon' ? '' : t === 'kind' ? 'button' : t === 'move' ? 'top' : '');
  }

  protected addFix(job: SpecJob): void {
    const widget = Math.min(this.fixWidget(), Math.max(0, this.qaPreview(job).length - 1));
    const t = this.fixType();
    const value = this.fixValue();
    let fix: SpecFix;
    if (t === 'remove') fix = { type: 'remove', widget };
    else if (t === 'color') fix = { type: 'color', widget, value: (SPEC_COLORS as readonly string[]).includes(value) ? (value as SpecWidget['color']) : 'red' };
    else if (t === 'icon') fix = { type: 'icon', widget, value: (SPEC_ICONS as readonly string[]).includes(value) ? (value as NonNullable<SpecWidget['icon']>) : null };
    else if (t === 'kind') fix = { type: 'kind', widget, value: (SPEC_KINDS as readonly string[]).includes(value) ? (value as SpecWidget['kind']) : 'button' };
    else if (t === 'move') fix = { type: 'move', widget, value: value === 'bottom' ? 'bottom' : 'top' };
    else fix = { type: 'label', widget, value: value.trim().slice(0, SPEC_RULES.labelMaxChars) };
    if (this.fixes().length >= job.fixes) return;
    this.fixes.update((f) => [...f, fix]);
    this.fixWidget.set(0);
  }

  protected dropFix(i: number): void {
    // Later fixes point at widgets as they were after this one: undo from the end only.
    this.fixes.update((f) => f.slice(0, i));
  }

  protected veil(v: SpecView, r: SpecReveal): void {
    if (confirm('Veil this sketch? It is hidden for everyone.')) void this.send({ type: 'veil', sprint: r.sprint, screen: r.screen });
  }

  protected async handIn(v: SpecView, job: SpecJob): Promise<void> {
    const base = { sprint: v.sprint, screen: job.screen };
    if (job.step === 'spec') await this.send({ type: 'spec', ...base, text: this.specText().trim().slice(0, job.specMaxChars) });
    else if (job.step === 'design') await this.send({ type: 'sketch', ...base, strokes: this.sketch()?.current() ?? this.strokes() });
    else if (job.step === 'build') await this.send({ type: 'build', ...base, widgets: this.builder()?.current() ?? this.widgets() });
    else await this.send({ type: 'fix', ...base, fixes: this.fixes() });
  }

  protected async send(body: Record<string, unknown>): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      const res = await this.api.post<SpecActionResponse>(`/api/games/${this.gameId()}/actions`, { actionId: uuid(), ...body });
      this.applyView(res.view);
      this.applyMe(res.me, res.view.version);
    } catch (err) {
      this.error.set((err as Error).message);
    } finally {
      this.busy.set(false);
    }
  }

  private keyOf(job: SpecJob): string {
    return `${this.view()?.sprint ?? 0}:${job.step}:${job.screen}`;
  }

  private async load(gameId: string): Promise<void> {
    try {
      const res = await this.api.get<SpecStateResponse>(`/api/games/${gameId}/state`);
      this.applyView(res.view, true);
      this.applyMe(res.me, res.view.version, true);
    } catch (err) {
      this.error.set((err as Error).message);
    }
  }

  private applyView(v: SpecView, force = false): void {
    const current = this.view();
    if (current && v.version < current.version && !(force && current.gameId !== v.gameId)) return;
    this.offset = v.serverNow - Date.now();
    this.view.set(v);
  }

  private applyMe(me: SpecPrivateView, version: number, force = false): void {
    if (version < this.meVersion && !(force && this.meGame !== this.gameId())) return;
    this.meVersion = version;
    this.meGame = this.gameId();
    // A new job: fresh drafts.
    const key = me.job ? `${this.view()?.sprint ?? 0}:${me.job.step}:${me.job.screen}` : '';
    if (key !== this.jobKey) {
      this.jobKey = key;
      const draft = me.job && !me.job.submitted ? readDraft(this.gameId(), key) : {};
      this.specText.set(draft.text ?? '');
      this.strokes.set(draft.strokes ?? []);
      this.widgets.set([]);
      this.draftWidgets = draft.widgets ?? null;
      this.fixes.set(draft.fixes ?? []);
      this.fixWidget.set(0);
      this.setFixType('color');
      dropDrafts(this.gameId(), key);
    }
    if (me.job?.submitted) dropDrafts(this.gameId(), '');
    this.me.set(me);
  }
}
