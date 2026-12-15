import { ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ApiService } from '../core/api.service';

/** Pilot feedback after a game ends (any game type). */
@Component({
  selector: 'cc-feedback',
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h3>How was it?</h3>
    @if (sent()) {
      <p class="chip ok">Thanks, your feedback was saved.</p>
    } @else {
      <form class="feedback" (ngSubmit)="send()">
        @for (q of questions; track q.key) {
          <label [for]="'fb-' + q.key">{{ q.label }}</label>
          <select [id]="'fb-' + q.key" [name]="q.key" [(ngModel)]="answers[q.key]">
            @for (n of [1, 2, 3, 4, 5]; track n) {
              <option [ngValue]="n">{{ n }} · {{ q.scale[n - 1] }}</option>
            }
          </select>
        }
        <label for="fb-comment">Anything else? (optional)</label>
        <textarea id="fb-comment" name="comment" rows="2" maxlength="1000" [(ngModel)]="comment"></textarea>
        <button class="primary" type="submit" [disabled]="busy()">Send feedback</button>
      </form>
    }
    @if (error()) {
      <p class="error" role="alert">{{ error() }}</p>
    }
  `,
  styles: `
    .feedback {
      display: grid;
      gap: 0.4rem;
      max-width: 420px;
    }
    .feedback button {
      justify-self: start;
      margin-top: 0.4rem;
    }
  `,
})
export class FeedbackComponent {
  private readonly api = inject(ApiService);
  readonly gameId = input.required<string>();

  protected readonly busy = signal(false);
  protected readonly sent = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly questions = [
    { key: 'fun', label: 'How fun was it?', scale: ['Dull', 'Meh', 'Okay', 'Fun', 'Loved it'] },
    { key: 'difficulty', label: 'How hard was it?', scale: ['Trivial', 'Easy', 'Just right', 'Hard', 'Brutal'] },
    { key: 'collaboration', label: 'Did you really need each other?', scale: ['Not at all', 'A little', 'Somewhat', 'Mostly', 'Completely'] },
  ] as const;
  protected answers: Record<string, number> = { fun: 4, difficulty: 3, collaboration: 4 };
  protected comment = '';

  async send(): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      const comment = this.comment.trim();
      await this.api.post(`/api/games/${this.gameId()}/feedback`, { ...this.answers, ...(comment ? { comment } : {}) });
      this.sent.set(true);
    } catch (err) {
      this.error.set((err as Error).message);
    } finally {
      this.busy.set(false);
    }
  }
}
