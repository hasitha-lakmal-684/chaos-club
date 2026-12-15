import { ChangeDetectionStrategy, Component, computed, effect, input, output, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { OMEGA_RULES, type OmegaOptionId, type OmegaView } from '@chaos-club/shared-contracts';

/** A team decision, with the step the player was looking at when they confirmed it. */
export type OmegaDecision =
  | { type: 'decide'; step: number; text: string }
  | { type: 'choose'; step: number; optionId: OmegaOptionId }
  | { type: 'confront'; step: number; candidateId: OmegaOptionId };

/**
 * Where the team commits. Anyone may submit, but only after a confirmation step, because the
 * decision counts for everyone. Free text when OMEGA's link is up, fixed options when it isn't,
 * and the core pick in the final confrontation.
 */
@Component({
  selector: 'cc-omega-decision',
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let v = view();
    @if (v.phase === 'deliberation' && v.pending; as p) {
      <div class="judging" role="status" data-testid="omega-judging">
        <p class="eyebrow">Plan submitted by {{ p.displayName }}</p>
        <blockquote>{{ p.text }}</blockquote>
        <p class="thinking">OMEGA is judging the plan<span class="dots"><i>.</i><i>.</i><i>.</i></span></p>
      </div>
    } @else if (v.phase === 'confrontation' && v.final; as f) {
      <p class="eyebrow danger">Final confrontation</p>
      <h3>Which one is OMEGA's core?</h3>
      <p class="muted">
        Use the weaknesses you found to rule out the decoys.
        {{ f.attemptsLeft === 1 ? 'This is your last try.' : 'A wrong pick costs ' + wrongPenalty + ' protocol and one of your two tries.' }}
      </p>
      <div class="choices" role="radiogroup" aria-label="Candidates">
        @for (c of f.candidates; track c.id) {
          <button
            type="button"
            role="radio"
            class="choice"
            data-testid="omega-candidate"
            [attr.aria-checked]="picked() === c.id"
            [class.selected]="picked() === c.id"
            [class.wrong]="f.wrongPicks.includes(c.id)"
            [disabled]="busy() || f.wrongPicks.includes(c.id)"
            (click)="pick(c.id)"
          >
            <strong>{{ c.name }}</strong>
            <span class="muted">{{ c.description }}</span>
            @if (f.wrongPicks.includes(c.id)) {
              <span class="chip bad">Not the core</span>
            }
          </button>
        }
      </div>
      @if (picked(); as id) {
        <div class="confirm" role="group" aria-label="Confirm">
          <p>Name <strong>{{ candidateName(id) }}</strong> as OMEGA's core, for the whole team?</p>
          <button class="primary danger-btn" (click)="send({ type: 'confront', step: v.step, candidateId: id })" [disabled]="busy()">Yes, shut it down</button>
          <button class="ghost" (click)="picked.set(null)" [disabled]="busy()">Not yet</button>
        </div>
      }
    } @else if (v.phase === 'investigation' && v.challenge; as c) {
      <p class="eyebrow">Team decision</p>
      @if (v.freeTextAllowed) {
        @if (!confirming()) {
          <form (ngSubmit)="confirming.set(true)">
            <label for="omega-plan">Talk it through on the call, then write the plan you agreed on.</label>
            <textarea
              id="omega-plan"
              name="plan"
              rows="3"
              [maxlength]="maxChars"
              [(ngModel)]="draft"
              placeholder="Who does what, and how it beats OMEGA this round"
            ></textarea>
            <div class="row">
              <span class="muted small">{{ draft.length }}/{{ maxChars }}</span>
              <button class="primary" type="submit" [disabled]="busy() || draft.trim().length < 3">Submit for the team</button>
            </div>
          </form>
        } @else {
          <div class="confirm" role="group" aria-label="Confirm">
            <p>Send this as the <strong>whole team's</strong> decision? OMEGA judges it once; there's no undo.</p>
            <blockquote>{{ draft.trim() }}</blockquote>
            <button class="primary" (click)="send({ type: 'decide', step: v.step, text: draft.trim() })" [disabled]="busy()">Yes, send it to OMEGA</button>
            <button class="ghost" (click)="confirming.set(false)" [disabled]="busy()">Keep editing</button>
          </div>
        }
      } @else {
        <p class="muted">OMEGA's link is down, so pick the plan closest to what the team agreed.</p>
        <div class="choices" role="radiogroup" aria-label="Options">
          @for (o of c.options; track o.id) {
            <button
              type="button"
              role="radio"
              class="choice"
              data-testid="omega-option"
              [attr.aria-checked]="picked() === o.id"
              [class.selected]="picked() === o.id"
              [disabled]="busy()"
              (click)="pick(o.id)"
            >
              <span class="letter">{{ o.id.toUpperCase() }}</span>
              <span>{{ o.text }}</span>
            </button>
          }
        </div>
        @if (picked(); as id) {
          <div class="confirm" role="group" aria-label="Confirm">
            <p>Lock in option <strong>{{ id.toUpperCase() }}</strong> for the whole team?</p>
            <button class="primary" (click)="send({ type: 'choose', step: v.step, optionId: id })" [disabled]="busy()">Yes, lock it in</button>
            <button class="ghost" (click)="picked.set(null)" [disabled]="busy()">Not yet</button>
          </div>
        }
      }
    }
  `,
  styles: `
    h3 {
      margin-top: 0.2rem;
    }
    .danger {
      color: var(--omega);
    }
    form {
      display: grid;
      gap: 0.5rem;
    }
    .row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 1rem;
    }
    .small {
      font-size: 0.8rem;
    }
    blockquote {
      margin: 0.5rem 0;
      padding: 0.6rem 0.9rem;
      border-left: 3px solid var(--accent);
      background: rgba(124, 245, 196, 0.05);
      border-radius: 0 8px 8px 0;
      white-space: pre-wrap;
    }
    .confirm {
      margin-top: 0.75rem;
      padding: 0.9rem 1rem;
      border-radius: 10px;
      border: 1px solid rgba(255, 180, 84, 0.45);
      background: rgba(255, 180, 84, 0.06);
    }
    .confirm p {
      margin: 0 0 0.5rem;
    }
    .confirm button {
      margin-right: 0.5rem;
    }
    .choices {
      display: grid;
      gap: 0.5rem;
      margin-top: 0.5rem;
    }
    .choice {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 0.2rem;
      text-align: left;
      padding: 0.75rem 1rem;
    }
    .choice:has(.letter) {
      flex-direction: row;
      align-items: baseline;
      gap: 0.75rem;
    }
    .letter {
      font-family: var(--mono);
      color: var(--accent);
      font-weight: 700;
    }
    .choice.selected {
      border-color: var(--accent);
      background: rgba(124, 245, 196, 0.08);
    }
    .choice.wrong {
      text-decoration: line-through;
    }
    .danger-btn {
      background: linear-gradient(135deg, #ff4d6d, #ff8a5c);
      color: #1a0408;
    }
    .judging blockquote {
      font-size: 1.05rem;
    }
    .thinking {
      font-family: var(--mono);
      color: var(--omega);
    }
    .dots i {
      font-style: normal;
      animation: blink 1.4s infinite;
    }
    .dots i:nth-child(2) {
      animation-delay: 0.2s;
    }
    .dots i:nth-child(3) {
      animation-delay: 0.4s;
    }
    @keyframes blink {
      0%,
      100% {
        opacity: 0.2;
      }
      50% {
        opacity: 1;
      }
    }
  `,
})
export class OmegaDecisionComponent {
  readonly view = input.required<OmegaView>();
  readonly busy = input(false);
  readonly decided = output<OmegaDecision>();

  protected readonly maxChars = OMEGA_RULES.decisionMaxChars;
  protected readonly wrongPenalty = OMEGA_RULES.wrongFinalPenalty;
  protected readonly picked = signal<OmegaOptionId | null>(null);
  protected readonly confirming = signal(false);
  protected draft = '';
  private readonly step = computed(() => this.view().step);
  private lastStep = -1;

  constructor() {
    // A new step means a decision landed (ours or someone else's): start fresh. If ours was
    // refused because a teammate got there first, the draft survives for the next round.
    effect(() => {
      const step = this.step();
      if (step === this.lastStep) return;
      this.lastStep = step;
      this.picked.set(null);
      this.confirming.set(false);
      const v = untracked(this.view);
      const landed = v.pending?.text ?? v.rounds.at(-1)?.decision;
      if (landed !== undefined && landed === this.draft.trim()) this.draft = '';
    });
  }

  protected pick(id: OmegaOptionId): void {
    this.picked.set(this.picked() === id ? null : id);
  }

  protected candidateName(id: OmegaOptionId): string {
    return this.view().final?.candidates.find((c) => c.id === id)?.name ?? id;
  }

  protected send(decision: OmegaDecision): void {
    this.decided.emit(decision);
  }
}
