import { ChangeDetectionStrategy, Component, effect, input, signal, untracked, type OnDestroy } from '@angular/core';

const CHARS_PER_SECOND = 55;

const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Types a transmission out like an incoming signal. The full text is always in the page for
 * screen readers and copy/paste; only the visible copy is typed. Click to show it all at once.
 * `instant` shows it without typing (e.g. text that was already there when the page opened).
 */
@Component({
  selector: 'cc-typewriter',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(click)': 'finish()', '[class.typing]': 'typing()' },
  template: `<span class="sr-only">{{ text() }}</span><span aria-hidden="true">{{ shown() }}</span><span class="caret" aria-hidden="true"></span>`,
  styles: `
    :host {
      white-space: pre-wrap;
    }
    :host(.typing) {
      cursor: pointer;
    }
    .sr-only {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
      white-space: nowrap;
    }
    .caret {
      display: inline-block;
      width: 0.55em;
      height: 1em;
      margin-left: 2px;
      vertical-align: -0.12em;
      background: currentColor;
      opacity: 0;
    }
    :host(.typing) .caret {
      animation: caret 0.8s steps(1) infinite;
    }
    @keyframes caret {
      50% {
        opacity: 0.8;
      }
    }
  `,
})
export class TypewriterComponent implements OnDestroy {
  readonly text = input.required<string>();
  /** Show the text at once, without typing. */
  readonly instant = input(false);

  protected readonly shown = signal('');
  protected readonly typing = signal(false);
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor() {
    effect(() => {
      const text = this.text();
      const instant = this.instant();
      untracked(() => this.start(text, instant));
    });
  }

  ngOnDestroy(): void {
    this.stop();
  }

  finish(): void {
    this.stop();
    this.shown.set(this.text());
  }

  private start(text: string, instant: boolean): void {
    this.stop();
    if (instant || reducedMotion()) {
      this.shown.set(text);
      return;
    }
    let n = 0;
    this.shown.set('');
    this.typing.set(true);
    const step = Math.max(1, Math.round(CHARS_PER_SECOND / 30));
    this.timer = setInterval(() => {
      n = Math.min(text.length, n + step);
      this.shown.set(text.slice(0, n));
      if (n >= text.length) this.stop();
    }, 1000 / 30);
  }

  private stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.typing.set(false);
  }
}
