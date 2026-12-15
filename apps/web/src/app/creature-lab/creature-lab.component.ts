import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, viewChild, type OnDestroy } from '@angular/core';
import {
  CREATURE_RULES,
  type CreatureActionResponse,
  type CreaturePart,
  type CreaturePartView,
  type CreaturePrivateView,
  type CreatureReaction,
  type CreatureStateResponse,
  type CreatureStroke,
  type CreatureFieldGuide,
  type CreatureGalleryItem,
  type CreatureView,
} from '@chaos-club/shared-contracts';
import { NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ApiService } from '../core/api.service';
import { SocketService } from '../core/socket.service';
import { uuid } from '../core/uuid';
import { CreatureCanvasComponent } from './creature-canvas.component';
import { CreatureFigureComponent } from './creature-figure.component';
import { PART_HINTS, PART_NAMES } from './creature-geometry';

const REACTIONS: { id: CreatureReaction; icon: string; label: string }[] = [
  { id: 'warmer', icon: '🔥', label: 'Warmer' },
  { id: 'colder', icon: '🧊', label: 'Colder' },
  { id: 'agony', icon: '😩', label: 'Agony' },
];

/** Creature Lab: the commission, drawing your part, decoding the creature, the results. */
@Component({
  selector: 'cc-creature-lab',
  imports: [FormsModule, NgTemplateOutlet, CreatureCanvasComponent, CreatureFigureComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (view(); as v) {
      @if (v.commission; as c) {
        <section class="panel brief" data-testid="creature-brief">
          <div class="row">
            <div>
              <p class="eyebrow">{{ phaseLabel(v) }}</p>
              <h2>{{ c.title }}</h2>
            </div>
            <div class="chips">
              @if (v.phase === 'drawing' || v.phase === 'decode') {
                <span class="chip">Creature {{ v.creature }} of {{ v.creaturesTotal }}</span>
                @if (v.hybrid) {
                  <span class="chip warn" data-testid="creature-hybrid">Hybrid round: {{ v.hybrid }}</span>
                }
              }
              @if (v.score.total) {
                <span class="chip ok" data-testid="creature-score">{{ v.score.decoded }} of {{ v.score.total }} decoded</span>
              }
              @if (secondsLeft() !== null) {
                <span class="chip timer" [class.low]="secondsLeft()! <= 10" data-testid="creature-timer">{{ secondsLeft() }} s</span>
              }
            </div>
          </div>
          <p><strong>{{ c.client }}</strong>: {{ c.brief }}</p>
          <p class="credits small" data-testid="creature-credits">
            {{ v.source === 'ai' ? 'Commission written by ' + v.aiSeat + '’s AI' : 'A built-in commission' }}
          </p>
        </section>
      } @else {
        <section class="panel writing" data-testid="creature-writing">
          <p class="eyebrow">The commission</p>
          <p>
            <span class="quill" aria-hidden="true">✎</span>
            {{ v.aiSeat ? v.aiSeat + '’s AI is writing tonight’s commission: the client, the secret words and the job.' : 'The commission is on its way…' }}
          </p>
          @if (secondsLeft() !== null) {
            <p class="muted small">At most {{ secondsLeft() }} s more, then a built-in commission is used.</p>
          }
          @if (v.writing) {
            <button class="ghost small" (click)="skip(v)" [disabled]="busy()" data-testid="creature-skip">Don't wait: use a built-in commission</button>
          }
        </section>
      }

      @switch (v.phase) {
        @case ('drawing') {
          <section class="panel drawing" data-testid="creature-drawing">
            @if (me(); as m) {
              @if (m.part && m.word) {
                <div class="secret" data-testid="creature-secret">
                  <p class="eyebrow">Your secret word</p>
                  <p class="word">{{ m.word }}</p>
                  @if (v.hybrid) {
                    <p class="twist">Hybrid round: everything in this creature is the <strong>{{ v.hybrid }}</strong> version.</p>
                  }
                  <p>
                    Draw the <strong>{{ partName(m.part) }}</strong> of it{{ v.hybrid ? ', ' + v.hybrid + ' style' : '' }}. No letters or numbers. Nobody sees it until the creature is
                    stitched together. Then the team has to guess your word from your drawing, so make it guessable!
                  </p>
                  <p class="muted small" data-testid="creature-draw-tip">
                    Make the {{ partName(m.part) }} <em>out of</em> your word: a head that is a teapot, legs made of candles, a tail shaped like a
                    sausage. Exaggerate the twist (grumpy, melting, tangled).
                  </p>
                  <p class="muted small">{{ hint(m.part) }}</p>
                </div>
                <div class="draw-area">
                  <cc-creature-canvas [part]="m.part" [crew]="crewParts()" [disabled]="m.submitted || busy()" (changed)="strokes.set($event)" />
                  <div class="hand-in">
                    @if (m.submitted) {
                      <p class="ok-text" data-testid="creature-handed-in">Handed in. Waiting for the others…</p>
                    } @else {
                      <button class="primary" (click)="handIn(v)" [disabled]="busy()" data-testid="creature-hand-in">
                        {{ strokes().length ? 'Hand it in' : 'Hand in an empty stump' }}
                      </button>
                    }
                    <ul class="artists">
                      @for (p of v.parts; track p.part) {
                        <li [class.done]="p.submitted">{{ p.submitted ? '✓' : '✎' }} {{ p.artist }}</li>
                      }
                    </ul>
                  </div>
                </div>
              } @else {
                <p class="muted">Everyone else is drawing. Watch this space.</p>
              }
            }
          </section>
        }
        @case ('decode') {
          <section class="decode">
            <div class="panel stage lab-scene">
              <div class="shelf left" aria-hidden="true"><span></span><span></span><span></span></div>
              <div class="shelf right" aria-hidden="true"><span></span><span></span></div>
              @if (wake()) {
                <p class="alive" aria-live="polite">It's alive!</p>
              }
              <cc-creature-figure
                [parts]="v.parts"
                [spotlight]="v.spotlight?.part ?? null"
                [suggestion]="v.spotlight?.stage === 'guessing' ? (v.spotlight?.pinned?.text ?? null) : null"
                [reactions]="v.spotlight?.reactions ?? []"
                [mood]="mood(v)"
                [wake]="wake()"
              />
              <div class="table" aria-hidden="true"></div>
            </div>
            @if (v.spotlight; as s) {
              <div class="panel spot" data-testid="creature-spotlight">
                <p class="eyebrow">Part {{ s.index }} of {{ s.of }}</p>
                @if (s.stage === 'revealed') {
                  <h3>
                    The <strong>{{ partName(s.part) }}</strong>, drawn by {{ artistOf(v, s.part)?.artist }}
                  </h3>
                  @if (resultOf(v, s.part); as r) {
                    <p class="reveal" [class.right]="r.correct" data-testid="creature-reveal">
                      @if (r.correct) {
                        ✓ Yes! It was <strong>“{{ r.actual }}”</strong>.
                      } @else {
                        ✗ It was <strong>“{{ r.actual }}”</strong>{{ r.guessed ? '. You said “' + r.guessed + '”.' : '. Nobody suggested anything in time.' }}
                      }
                    </p>
                  }
                  <p class="muted small">Next part in a moment…</p>
                } @else if (isArtist(v)) {
                  <h3>Your <strong>{{ partName(s.part) }}</strong> is in the spotlight</h3>
                  @if (me()?.word) {
                    <p>Your word was <strong class="mine">“{{ me()?.word }}”</strong>.</p>
                  }
                  <p><strong>Don't talk!</strong> The others are trying to guess it. All you can do is react to what they suggest:</p>
                  <div class="reactions">
                    @for (r of reactions; track r.id) {
                      <button class="react" (click)="react(v, r.id)" [disabled]="reactCooldown()" [attr.data-testid]="'react-' + r.id">
                        <span aria-hidden="true">{{ r.icon }}</span> {{ r.label }}
                      </button>
                    }
                  </div>
                  <p class="current" data-testid="artist-sees">
                    @if (s.pinned; as p) {
                      They suggest <strong>“{{ p.text }}”</strong> ({{ s.agreed.length }} of {{ s.needed }} agree).
                    } @else {
                      No suggestion yet.
                    }
                  </p>
                  <div class="words readonly" aria-label="The word list">
                    @for (o of v.options; track o.id) {
                      <span class="word-chip" [class.on]="s.pinned?.optionId === o.id" [class.used]="o.used">{{ o.text }}</span>
                    }
                  </div>
                } @else {
                  <h3 data-testid="creature-question">Which word is the <strong>{{ v.hybrid ? v.hybrid + ' ' : '' }}{{ partName(s.part) }}</strong>?</h3>
                  <p class="muted">
                    {{ artistOf(v, s.part)?.artist }} drew it and can't talk. Look at the lit part, talk it over on the call, then tap the
                    word you think it is.
                  </p>
                  @if (v.creature === 1 && s.index === 1) {
                    <ol class="how" data-testid="creature-how">
                      <li>Tap a word to <strong>suggest</strong> it. Everyone sees it on the creature.</li>
                      <li>Agree with a suggestion, or tap a different word to suggest that instead.</li>
                      <li>
                        @if (s.needed === 1) {
                          Your pick locks it in.
                        } @else {
                          When {{ s.needed }} of you agree, it locks. Time up: the current suggestion counts.
                        }
                      </li>
                    </ol>
                  }
                  @if (s.pinned; as p) {
                    <div class="suggestion" data-testid="creature-pinned">
                      <p>
                        <strong>{{ p.byName }}</strong> suggests <strong class="w">“{{ p.text }}”</strong>
                        <span class="votes">· {{ s.agreed.length }} of {{ s.needed }} agree: {{ agreedNames(v) }}</span>
                      </p>
                      @if (!s.agreed.includes(meId() ?? '')) {
                        <button class="primary" (click)="pin(v, p.optionId)" [disabled]="busy()" data-testid="creature-agree">Agree: it's “{{ p.text }}”</button>
                        <span class="muted small">or tap another word below</span>
                      } @else {
                        <p class="muted small">You agree. Waiting for {{ s.needed - s.agreed.length }} more, or tap another word to change it.</p>
                      }
                    </div>
                  }
                  <div class="words" data-testid="creature-words">
                    @for (o of v.options; track o.id) {
                      <button
                        class="word-chip"
                        [class.on]="s.pinned?.optionId === o.id"
                        [class.used]="o.used"
                        [disabled]="o.used || busy()"
                        [attr.title]="o.used ? 'Already used for another part' : 'Suggest this word'"
                        (click)="pin(v, o.id)"
                      >
                        {{ o.text }}
                      </button>
                    }
                  </div>
                  <p class="muted small">Crossed-out words already went to other parts. Some words on the list belong to no part at all.</p>
                }
                @if (isHost(v) && s.stage === 'guessing') {
                  <button class="ghost small veil" (click)="veil(v, v.creature, s.part)" [disabled]="busy()" data-testid="creature-veil">
                    Veil this part (inappropriate)
                  </button>
                }
              </div>
            }
          </section>
        }
        @case ('review') {
          @if (v.history.at(-1); as h) {
            <section class="panel results" data-testid="creature-review">
              <p class="eyebrow">Creature {{ h.creature }} decoded</p>
              <h3>{{ h.decoded }} of {{ h.total }} parts right</h3>
              <div class="split">
                <cc-creature-figure [parts]="h.parts" [mood]="h.decoded === h.total ? 'dance' : 'idle'" />
                <div>
                  @if (h.guide; as g) {
                    <ng-container *ngTemplateOutlet="guideCard; context: { $implicit: g }" />
                  }
                  <ul class="answers">
                    @for (p of h.parts; track p.part) {
                      <li [class.right]="p.result?.correct" [class.veiled]="p.veiled">
                        {{ answerLine(p) }}
                        @if (isHost(v) && !p.veiled) {
                          <button class="link" (click)="veil(v, h.creature, p.part)" [disabled]="busy()">veil</button>
                        }
                      </li>
                    }
                  </ul>
                </div>
              </div>
              <button class="primary" (click)="next(v)" [disabled]="busy()" data-testid="creature-next">On to creature {{ h.creature + 1 }}</button>
            </section>
          }
        }
        @case ('interview') {
          @if (v.interview; as iv) {
            <section class="panel interview" data-testid="creature-interview">
              <p class="eyebrow">The finale · Job interview</p>
              @switch (iv.stage) {
                @case ('apply') {
                  <h3>The client wants one of your creatures to apply for the job of <strong>{{ iv.job }}</strong>. Which one?</h3>
                  <p class="muted">
                    It gets the job if you decoded at least {{ hirePercent }}% of <em>its</em> parts. Talk it over, then send one. The first click
                    counts. If nobody picks, the better decoded one goes.
                  </p>
                  <div class="applicants">
                    @for (h of v.history; track h.creature) {
                      <figure class="applicant">
                        <cc-creature-figure [parts]="h.parts" [labels]="false" />
                        <figcaption>
                          <strong>{{ h.guide?.name ?? 'Creature ' + h.creature }}</strong>
                          <span class="muted small">{{ h.decoded }}/{{ h.total }} decoded</span>
                          <button class="primary" (click)="apply(v, h.creature)" [disabled]="busy()" [attr.data-testid]="'creature-apply-' + h.creature">
                            Send this one
                          </button>
                        </figcaption>
                      </figure>
                    }
                  </div>
                }
                @case ('answer') {
                  @if (applicant(v); as h) {
                    <div class="split">
                      <cc-creature-figure [parts]="h.parts" [labels]="false" />
                      <div>
                        <h3>{{ h.guide?.name }} is interviewing for <strong>{{ iv.job }}</strong></h3>
                        <p class="muted">Answer your question in the creature's voice. Short and in character beats long and sensible.</p>
                        @if (me()?.question; as q) {
                          <p class="question" data-testid="creature-my-question">“{{ q }}”</p>
                          @if (me()?.answer; as a) {
                            <p class="answered">You answered: “{{ a }}”</p>
                          } @else {
                            <textarea
                              rows="3"
                              [maxLength]="maxAnswer"
                              [(ngModel)]="draft"
                              placeholder="As the creature, you say…"
                              aria-label="Your answer"
                              data-testid="creature-answer-input"
                            ></textarea>
                            <button class="primary" (click)="answer(v)" [disabled]="busy() || !draft.trim()" data-testid="creature-answer">Give your answer</button>
                          }
                        }
                        <p class="muted small">Answered: {{ iv.answered.length }} of {{ v.players.length }} · {{ waitingFor(v, iv.answered) }}</p>
                      </div>
                    </div>
                  }
                }
                @case ('vote') {
                  <h3>Which answer gets <strong>{{ applicant(v)?.guide?.name }}</strong> the job?</h3>
                  <p class="muted">Read them out on the call, then vote for the best one{{ v.players.length >= 3 ? ' (not your own)' : '' }}.</p>
                  <div class="answers-grid">
                    @for (a of iv.answers; track a.userId) {
                      <article class="answer-card" [class.mine-vote]="me()?.votedFor === a.userId">
                        <p class="muted small">{{ a.name }} was asked: “{{ a.question }}”</p>
                        <p class="said">“{{ a.text }}”</p>
                        <div class="row">
                          <span class="chip">{{ a.votes }} vote{{ a.votes === 1 ? '' : 's' }}</span>
                          @if (a.userId !== meId() || v.players.length < 3) {
                            <button class="small" [class.primary]="me()?.votedFor === a.userId" (click)="vote(v, a.userId)" [disabled]="busy()" data-testid="creature-vote">
                              {{ me()?.votedFor === a.userId ? 'Your vote' : 'Best answer' }}
                            </button>
                          }
                        </div>
                      </article>
                    }
                  </div>
                  <p class="muted small">Voted: {{ iv.voted.length }} of {{ v.players.length }} · {{ waitingFor(v, iv.voted) }}</p>
                }
              }
            </section>
          }
        }
        @case ('done') {
          @if (v.outcome; as o) {
            <section class="panel results" data-testid="creature-outcome">
              <p class="eyebrow">{{ o.stars >= 1 ? 'The client pays up' : 'The client refuses to pay' }}</p>
              <h2 class="stars">{{ stars(o.stars) }}</h2>
              <p>{{ o.decoded }} of {{ o.total }} parts decoded.</p>
              @if (o.verdict; as vd) {
                <article class="letter" [class.hired]="vd.hired" data-testid="creature-verdict">
                  <span class="stamp">{{ vd.hired ? 'HIRED' : 'REJECTED' }}</span>
                  <p class="muted small">{{ vd.applicantName }} · {{ vd.job }}</p>
                  <p class="letter-text">{{ vd.letter }}</p>
                  @if (vd.source === 'ai' && v.aiSeat) {
                    <p class="muted small">Letter written by {{ v.aiSeat }}’s AI.</p>
                  }
                  @if (vd.best; as b) {
                    <p class="muted small">Best answer by {{ b.name }} ({{ b.votes }} vote{{ b.votes === 1 ? '' : 's' }}).</p>
                  }
                </article>
              }
              <div class="gallery">
                @for (h of v.history; track h.creature) {
                  <figure>
                    <cc-creature-figure [parts]="h.parts" />
                    <figcaption>
                      @if (h.guide; as g) {
                        <ng-container *ngTemplateOutlet="guideCard; context: { $implicit: g }" />
                      }
                      <ul class="answers">
                        @for (p of h.parts; track p.part) {
                          <li [class.right]="p.result?.correct" [class.veiled]="p.veiled">
                            {{ answerLine(p) }}
                            @if (isHost(v) && !p.veiled) {
                              <button class="link" (click)="veil(v, h.creature, p.part)" [disabled]="busy()">veil</button>
                            }
                          </li>
                        }
                      </ul>
                    </figcaption>
                  </figure>
                }
              </div>
            </section>
            @if (pastCreatures().length) {
              <section class="panel" data-testid="creature-gallery">
                <p class="eyebrow">The lab's gallery</p>
                <p class="muted small">Creatures from your earlier Creature Lab games.</p>
                <div class="thumbs">
                  @for (g of pastCreatures(); track g.gameId + g.creature) {
                    <figure class="thumb">
                      <cc-creature-figure [parts]="g.parts" [labels]="false" [still]="true" />
                      <figcaption>
                        <strong>{{ g.name ?? 'Creature ' + g.creature }}</strong>
                        <span class="muted small">{{ g.gameName }} · {{ g.decoded }}/{{ g.total }}</span>
                      </figcaption>
                    </figure>
                  }
                </div>
              </section>
            }
          }
        }
      }
      <ng-template #guideCard let-g>
        <div class="guide" data-testid="creature-guide">
          <p class="eyebrow">Field guide{{ g.source === 'ai' && view()?.aiSeat ? ' · written by ' + view()?.aiSeat + '’s AI' : '' }}</p>
          <h4>{{ g.name }}</h4>
          <p class="latin">{{ g.latin }}</p>
          <p><strong>Habitat.</strong> {{ g.habitat }}</p>
          <p><strong>Diet.</strong> {{ g.diet }}</p>
          <p><strong>Weakness.</strong> {{ g.weakness }}</p>
          <p class="entry">{{ g.entry }}</p>
        </div>
      </ng-template>
      @if (error()) {
        <p class="error" role="alert">{{ error() }}</p>
      }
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
      flex-wrap: wrap;
      align-items: flex-start;
    }
    .chips {
      display: flex;
      gap: 0.4rem;
      flex-wrap: wrap;
    }
    .timer.low {
      color: var(--danger);
      border-color: var(--danger);
    }
    .brief p:last-child {
      margin-bottom: 0;
    }
    .drawing {
      display: grid;
      gap: 1rem;
    }
    .secret {
      border-left: 3px solid var(--accent-2);
      padding-left: 0.9rem;
    }
    .secret .word {
      font-size: 1.6rem;
      font-weight: 700;
      margin: 0.1rem 0 0.4rem;
      color: var(--accent-2);
    }
    .secret p {
      margin: 0.2rem 0;
    }
    .draw-area {
      display: grid;
      grid-template-columns: minmax(0, 420px) minmax(0, 1fr);
      gap: 1.25rem;
      align-items: start;
    }
    .hand-in {
      display: grid;
      gap: 0.75rem;
      align-content: start;
    }
    .artists {
      list-style: none;
      padding: 0;
      margin: 0;
      display: grid;
      gap: 0.25rem;
      color: var(--muted);
    }
    .artists .done {
      color: var(--accent);
    }
    .ok-text {
      color: var(--accent);
      margin: 0;
    }
    .decode {
      display: grid;
      grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr);
      gap: 1rem;
      align-items: start;
    }
    .stage {
      position: relative;
      overflow: hidden;
    }
    /* The lab: a dim wall, shelves of glowing jars, the stitching table. */
    .lab-scene {
      background:
        radial-gradient(ellipse at 50% 30%, rgba(251, 247, 238, 0.97) 0%, rgba(236, 227, 207, 0.92) 45%, rgba(120, 104, 84, 0.96) 100%),
        repeating-linear-gradient(90deg, #5b4a3a 0 38px, #544435 38px 40px);
    }
    .shelf {
      position: absolute;
      top: 14%;
      width: 22%;
      height: 10px;
      background: #4a3a2b;
      border-radius: 3px;
      box-shadow: 0 4px 0 #2e241b;
      display: flex;
      justify-content: space-around;
      align-items: flex-end;
    }
    .shelf.left {
      left: 3%;
    }
    .shelf.right {
      right: 3%;
      top: 24%;
    }
    .shelf span {
      width: 18px;
      height: 28px;
      margin-bottom: 10px;
      border-radius: 5px 5px 3px 3px;
      background: radial-gradient(circle at 50% 60%, rgba(124, 245, 196, 0.9), rgba(60, 140, 110, 0.6));
      box-shadow: 0 0 12px rgba(124, 245, 196, 0.5);
      animation: glow 3s ease-in-out infinite alternate;
    }
    .shelf span:nth-child(2) {
      height: 20px;
      background: radial-gradient(circle at 50% 60%, rgba(255, 180, 84, 0.9), rgba(160, 90, 30, 0.6));
      box-shadow: 0 0 12px rgba(255, 180, 84, 0.5);
      animation-delay: -1.2s;
    }
    .shelf span:nth-child(3) {
      height: 34px;
      background: radial-gradient(circle at 50% 60%, rgba(124, 184, 255, 0.9), rgba(50, 90, 160, 0.6));
      box-shadow: 0 0 12px rgba(124, 184, 255, 0.5);
      animation-delay: -2s;
    }
    @keyframes glow {
      to {
        filter: brightness(1.35);
      }
    }
    .table {
      position: absolute;
      left: 6%;
      right: 6%;
      bottom: 0;
      height: 18px;
      background: linear-gradient(#6b5440, #3e3024);
      border-radius: 6px 6px 0 0;
    }
    .alive {
      position: absolute;
      top: 0.6rem;
      left: 0;
      right: 0;
      text-align: center;
      font: 800 1.6rem system-ui, sans-serif;
      color: #6b2fa0;
      text-shadow: 0 2px 0 #fbf7ee;
      animation: alive 2.6s ease-out both;
      margin: 0;
      z-index: 1;
    }
    @keyframes alive {
      0% {
        transform: scale(0.4);
        opacity: 0;
      }
      20% {
        transform: scale(1.15);
        opacity: 1;
      }
      80% {
        opacity: 1;
      }
      100% {
        opacity: 0;
      }
    }
    .suggestion {
      margin: 0 0 0.9rem;
      padding: 0.65rem 0.8rem;
      border: 1px dashed var(--accent-2);
      border-radius: 10px;
      display: grid;
      gap: 0.45rem;
      justify-items: start;
    }
    .suggestion p {
      margin: 0;
    }
    .suggestion .w {
      color: var(--accent-2);
    }
    .votes {
      color: var(--muted);
      font-size: 0.9rem;
    }
    .how {
      margin: 0 0 0.9rem;
      padding-left: 1.2rem;
      color: var(--muted);
      font-size: 0.9rem;
      display: grid;
      gap: 0.2rem;
    }
    .mine {
      color: var(--accent-2);
    }
    .current {
      margin: 0.4rem 0;
    }
    .words.readonly .word-chip {
      display: inline-block;
      border: 1px solid var(--border);
      color: var(--muted);
      font-size: 0.85rem;
    }
    .words.readonly .word-chip.on {
      color: var(--accent-2);
      border-color: var(--accent-2);
    }
    .word-chip.used {
      text-decoration: line-through;
      opacity: 0.5;
    }
    .spot h3 {
      margin-bottom: 0.75rem;
    }
    .words {
      display: flex;
      flex-wrap: wrap;
      gap: 0.4rem;
    }
    .word-chip {
      border-radius: 999px;
      padding: 0.35rem 0.8rem;
    }
    .word-chip.on {
      border-color: var(--accent-2);
      color: var(--accent-2);
    }
    .pinned {
      display: flex;
      gap: 0.6rem;
      align-items: center;
      flex-wrap: wrap;
      margin: 0 0 0.75rem;
      padding: 0.5rem 0.7rem;
      border: 1px dashed var(--accent-2);
      border-radius: 10px;
    }
    .reactions {
      display: flex;
      gap: 0.5rem;
      flex-wrap: wrap;
      margin-bottom: 0.5rem;
    }
    .react {
      font-size: 1rem;
    }
    .reveal {
      font-size: 1.15rem;
      color: var(--danger);
    }
    .reveal.right {
      color: var(--accent);
    }
    .split {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      gap: 1rem;
      align-items: center;
      margin-bottom: 1rem;
    }
    .split cc-creature-figure,
    .gallery cc-creature-figure {
      background: #f3ecdc;
      border-radius: 12px;
    }
    .answers {
      list-style: none;
      padding: 0;
      margin: 0.4rem 0 0;
      display: grid;
      gap: 0.3rem;
      color: var(--danger);
    }
    .answers .right {
      color: var(--accent);
    }
    .stars {
      color: var(--accent-2);
      letter-spacing: 0.2em;
    }
    .credits {
      color: var(--muted);
      margin-top: 0.4rem;
    }
    .writing .quill {
      display: inline-block;
      animation: scribble 0.9s ease-in-out infinite alternate;
    }
    @keyframes scribble {
      from {
        transform: rotate(-12deg) translateX(-2px);
      }
      to {
        transform: rotate(8deg) translateX(3px);
      }
    }
    .twist {
      color: var(--accent-2);
    }
    .veil {
      margin-top: 0.9rem;
      color: var(--muted);
    }
    .link {
      background: none;
      border: none;
      padding: 0 0.3rem;
      color: var(--muted);
      text-decoration: underline;
      font-size: 0.8rem;
    }
    .answers .veiled {
      color: var(--muted);
      text-decoration: line-through;
    }
    .guide {
      background: #f3ecdc;
      color: #2d2418;
      border-radius: 10px;
      padding: 0.8rem 1rem;
      margin-bottom: 0.8rem;
      font-family: Georgia, 'Times New Roman', serif;
    }
    .guide .eyebrow {
      color: #7a5a2a;
    }
    .guide h4 {
      margin: 0.1rem 0 0;
      font-size: 1.15rem;
    }
    .guide p {
      margin: 0.25rem 0;
      font-size: 0.92rem;
    }
    .guide .latin {
      font-style: italic;
      color: #6b5a40;
    }
    .guide .entry {
      margin-top: 0.5rem;
      font-style: italic;
    }
    .interview h3 {
      margin-bottom: 0.4rem;
    }
    .applicants {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
      gap: 1rem;
      margin-top: 0.8rem;
    }
    .applicant cc-creature-figure,
    .interview .split cc-creature-figure,
    .thumb cc-creature-figure {
      background: #f3ecdc;
      border-radius: 12px;
    }
    .applicant figcaption {
      display: grid;
      gap: 0.35rem;
      justify-items: start;
    }
    .question {
      font-size: 1.15rem;
      font-weight: 600;
      color: var(--accent-2);
    }
    .interview textarea {
      margin-bottom: 0.6rem;
    }
    .answered {
      color: var(--accent);
    }
    .answers-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
      gap: 0.8rem;
      margin: 0.8rem 0;
    }
    .answer-card {
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 0.8rem;
      display: grid;
      gap: 0.4rem;
    }
    .answer-card.mine-vote {
      border-color: var(--accent);
    }
    .answer-card p {
      margin: 0;
    }
    .said {
      font-size: 1.05rem;
    }
    .letter {
      position: relative;
      background: #fbf7ee;
      color: #2d2418;
      border-radius: 10px;
      padding: 1.1rem 1.2rem;
      margin: 0.8rem 0 1.2rem;
      font-family: Georgia, 'Times New Roman', serif;
      max-width: 640px;
    }
    .letter-text {
      white-space: pre-line;
      margin: 0.4rem 0;
    }
    .stamp {
      position: absolute;
      top: 0.8rem;
      right: 1rem;
      transform: rotate(-12deg);
      border: 3px solid #b3261e;
      color: #b3261e;
      font: 800 1.1rem var(--mono);
      padding: 0.15rem 0.5rem;
      letter-spacing: 0.15em;
      opacity: 0.85;
    }
    .letter.hired .stamp {
      border-color: #1f7a3d;
      color: #1f7a3d;
    }
    .thumbs {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
      gap: 0.8rem;
    }
    .thumb figcaption {
      display: grid;
      font-size: 0.85rem;
      margin-top: 0.3rem;
    }
    .gallery {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
      gap: 1rem;
    }
    figure {
      margin: 0;
    }
    figcaption {
      margin-top: 0.5rem;
    }
    .small {
      font-size: 0.85rem;
    }
    @media (max-width: 760px) {
      .draw-area,
      .decode,
      .split {
        grid-template-columns: 1fr;
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .shelf span,
      .alive {
        animation: none;
      }
    }
  `,
})
export class CreatureLabComponent implements OnDestroy {
  private readonly api = inject(ApiService);
  private readonly sockets = inject(SocketService);
  readonly gameId = input.required<string>();
  readonly meId = input<string | null>(null);

  protected readonly view = signal<CreatureView | null>(null);
  protected readonly me = signal<CreaturePrivateView | null>(null);
  protected readonly busy = signal(false);
  protected readonly hirePercent = Math.round(CREATURE_RULES.hireShare * 100);
  protected readonly error = signal<string | null>(null);
  protected readonly strokes = signal<CreatureStroke[]>([]);
  protected readonly reactCooldown = signal(false);
  protected readonly reactions = REACTIONS;
  protected readonly maxAnswer = CREATURE_RULES.answerMaxChars;
  protected draft = '';
  private readonly gallery = signal<CreatureGalleryItem[]>([]);
  private galleryLoaded = false;
  /** Creatures from other Creature Lab games (this one's are shown above). */
  protected readonly pastCreatures = computed(() => this.gallery().filter((g) => g.gameId !== this.gameId()).slice(0, 12));
  /** True for a few seconds after the creature is first stitched together. */
  protected readonly wake = signal(false);
  private wakeTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly canvas = viewChild(CreatureCanvasComponent);
  /** Server clock minus ours, from the latest view. */
  private offset = 0;
  private readonly clock = signal(Date.now());
  private readonly ticker = setInterval(() => this.clock.set(Date.now()), 250);
  private meVersion = 0;
  /** The game `meVersion` belongs to. */
  private meGame = '';
  private autoHandedIn = 0;
  private readonly offs: (() => void)[] = [];

  protected readonly secondsLeft = computed(() => {
    const d = this.view()?.deadline;
    if (d == null) return null;
    return Math.max(0, Math.ceil((d - (this.clock() + this.offset)) / 1000));
  });
  protected readonly crewParts = computed<CreaturePart[]>(() => this.view()?.parts.map((p) => p.part) ?? []);

  constructor() {
    this.offs.push(
      this.sockets.on('creature:state', (v) => {
        if (v.gameId === this.gameId()) this.applyView(v);
      }),
      this.sockets.on('creature:me', (u) => {
        if (u.gameId === this.gameId()) this.applyMe(u.me, u.version);
      }),
    );
    effect(() => {
      const gameId = this.gameId();
      if (this.sockets.connected()) void this.load(gameId);
    });
    // Time is nearly up and you drew something: hand it in for you rather than lose it.
    effect(() => {
      const v = this.view();
      const left = this.secondsLeft();
      const m = this.me();
      if (!v || v.phase !== 'drawing' || !m?.part || m.submitted || left === null || left > 2) return;
      if (this.autoHandedIn === v.creature || !this.strokes().length) return;
      this.autoHandedIn = v.creature;
      void this.handIn(v);
    });
  }

  ngOnDestroy(): void {
    clearInterval(this.ticker);
    if (this.wakeTimer) clearTimeout(this.wakeTimer);
    for (const off of this.offs) off();
  }

  protected phaseLabel(v: CreatureView): string {
    return { commission: 'The commission', drawing: 'Draw your part', decode: 'Decode the creature', review: 'Creature decoded', interview: 'The finale', done: 'Lab closed' }[v.phase];
  }

  protected partName(p: CreaturePart): string {
    return PART_NAMES[p];
  }

  protected hint(p: CreaturePart): string {
    return PART_HINTS[p];
  }

  protected icon(r: CreatureReaction): string {
    return REACTIONS.find((x) => x.id === r)?.icon ?? '';
  }

  protected stars(n: number): string {
    return '★'.repeat(n) + '☆'.repeat(3 - n);
  }

  protected artistOf(v: CreatureView, part: CreaturePart): CreaturePartView | undefined {
    return v.parts.find((p) => p.part === part);
  }

  protected resultOf(v: CreatureView, part: CreaturePart) {
    return this.artistOf(v, part)?.result ?? null;
  }

  /** Dance when a part is decoded right, sulk when it isn't. */
  protected mood(v: CreatureView): 'idle' | 'dance' | 'sulk' {
    const s = v.spotlight;
    if (!s || s.stage !== 'revealed') return 'idle';
    const r = this.resultOf(v, s.part);
    return r ? (r.correct ? 'dance' : 'sulk') : 'idle';
  }

  protected agreedNames(v: CreatureView): string {
    const names = new Map(v.players.map((p) => [p.userId, p.displayName]));
    return (v.spotlight?.agreed ?? []).map((id) => names.get(id) ?? '?').join(', ');
  }

    protected isHost(v: CreatureView): boolean {
    return !!v.hostId && v.hostId === this.meId();
  }

  protected applicant(v: CreatureView) {
    return v.history.find((h) => h.creature === v.interview?.applicant) ?? null;
  }

  protected waitingFor(v: CreatureView, done: string[]): string {
    const left = v.players.filter((p) => !done.includes(p.userId)).map((p) => p.displayName);
    return left.length ? `waiting for ${left.join(', ')}` : 'everyone is in';
  }

  protected veil(v: CreatureView, creature: number, part: CreaturePart): void {
    if (confirm(`Veil the ${PART_NAMES[part]}? It is hidden for everyone and drops out of the score.`)) void this.send({ type: 'veil', creature, part });
  }

  protected skip(v: CreatureView): Promise<void> {
    return this.send({ type: 'skip', creature: v.creature });
  }

  protected apply(v: CreatureView, pick: number): Promise<void> {
    return this.send({ type: 'apply', creature: v.creature, pick });
  }

  protected async answer(v: CreatureView): Promise<void> {
    await this.send({ type: 'answer', creature: v.creature, text: this.draft.trim() });
    if (!this.error()) this.draft = '';
  }

  protected vote(v: CreatureView, userId: string): Promise<void> {
    return this.send({ type: 'vote', creature: v.creature, userId });
  }

  protected isArtist(v: CreatureView): boolean {
    const s = v.spotlight;
    return !!s && this.artistOf(v, s.part)?.artistId === this.meId();
  }

  protected answerLine(p: CreaturePartView): string {
    if (p.veiled) return `${p.part} by ${p.artist}: veiled by the Ethics Board`;
    const r = p.result;
    if (!r) return `${PART_NAMES[p.part]} (${p.artist}): not decoded`;
    const tag = r.correct ? '✓' : '✗';
    return `${tag} ${p.part} by ${p.artist}: ${r.actual}${!r.correct && r.guessed ? ` (you said ${r.guessed})` : ''}`;
  }

  protected async handIn(v: CreatureView): Promise<void> {
    const strokes = this.canvas()?.current() ?? this.strokes();
    await this.send({ type: 'draw', creature: v.creature, strokes });
  }

  protected pin(v: CreatureView, optionId: string): Promise<void> {
    return this.send({ type: 'pin', creature: v.creature, part: v.spotlight!.part, optionId });
  }

  protected async react(v: CreatureView, reaction: CreatureReaction): Promise<void> {
    this.reactCooldown.set(true);
    setTimeout(() => this.reactCooldown.set(false), CREATURE_RULES.reactionGapMs + 100);
    await this.send({ type: 'react', creature: v.creature, part: v.spotlight!.part, reaction });
  }

  protected next(v: CreatureView): Promise<void> {
    return this.send({ type: 'next', creature: v.creature });
  }

  private async send(body: Record<string, unknown>): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      const res = await this.api.post<CreatureActionResponse>(`/api/games/${this.gameId()}/actions`, { actionId: uuid(), ...body });
      this.applyView(res.view);
      this.applyMe(res.me, res.view.version);
    } catch (err) {
      this.error.set((err as Error).message);
    } finally {
      this.busy.set(false);
    }
  }

  private async load(gameId: string): Promise<void> {
    try {
      const res = await this.api.get<CreatureStateResponse>(`/api/games/${gameId}/state`);
      this.applyView(res.view, true);
      this.applyMe(res.me, res.view.version, true);
    } catch (err) {
      this.error.set((err as Error).message);
    }
  }

  private applyView(v: CreatureView, force = false): void {
    const current = this.view();
    if (current && v.version < current.version && !(force && current.gameId !== v.gameId)) return;
    this.offset = v.serverNow - Date.now();
    if (current && current.creature !== v.creature) this.strokes.set([]);
    // The creature was just stitched together: wake it up.
    if (current && current.phase === 'drawing' && v.phase === 'decode') {
      this.wake.set(true);
      if (this.wakeTimer) clearTimeout(this.wakeTimer);
      this.wakeTimer = setTimeout(() => this.wake.set(false), 3000);
    }
    this.view.set(v);
    if (v.phase === 'done' && !this.galleryLoaded) {
      this.galleryLoaded = true;
      void this.api
        .get<CreatureGalleryItem[]>('/api/creature-lab/gallery')
        .then((g) => this.gallery.set(g))
        .catch(() => undefined);
    }
  }

  private applyMe(me: CreaturePrivateView, version: number, force = false): void {
    if (version < this.meVersion && !(force && this.meGame !== this.gameId())) return;
    this.meVersion = version;
    this.meGame = this.gameId();
    this.me.set(me);
    // After a reload, show what you already handed in.
    if (me.drawing && !this.strokes().length) {
      this.strokes.set(me.drawing);
      queueMicrotask(() => this.canvas()?.load(me.drawing!));
    }
  }
}
