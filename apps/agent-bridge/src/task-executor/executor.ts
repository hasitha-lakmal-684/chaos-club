import {
  AGENT_LIMITS,
  addUsage,
  AgentTask,
  taskLimits,
  validateTaskResult,
  type AgentResult,
  type AgentUsage,
} from '@chaos-club/shared-contracts';
import type { AgentProvider } from '../providers/types.js';

export interface ExecutorOptions {
  maxExecutionMs?: number;
  maxRetries?: number;
  now?: () => number;
  log?: (msg: string) => void;
}

class TaskTimeout extends Error {}
class TaskCancelled extends Error {}

const FINISHED_CACHE_SIZE = 200;

/**
 * Runs tasks from the host through the local provider.
 *
 * - Only well-formed tasks of known types are accepted.
 * - Each task gets one shared time budget (min of the limit and the host's deadline).
 * - Provider errors and invalid output are retried once within that budget.
 * - Output is validated against the task type's schema and size limit before it leaves the laptop.
 * - Tasks are deduplicated by id: a re-delivered task that already finished gets its cached
 *   result re-sent instead of running again (the host may have missed the first send).
 */
export class TaskExecutor {
  private readonly running = new Map<string, AbortController>();
  private readonly finished = new Map<string, AgentResult>();
  /** Optional tighter time budget than each task type's limit. */
  private readonly maxExecutionMs: number | undefined;
  private readonly maxRetries: number;
  private readonly now: () => number;
  private readonly log: (msg: string) => void;
  private readonly inFlight = new Set<Promise<void>>();

  constructor(
    private readonly provider: AgentProvider,
    private readonly send: (result: AgentResult) => Promise<void>,
    opts: ExecutorOptions = {},
  ) {
    this.maxExecutionMs = opts.maxExecutionMs;
    this.maxRetries = Math.min(opts.maxRetries ?? AGENT_LIMITS.maxRetries, AGENT_LIMITS.maxRetries);
    this.now = opts.now ?? Date.now;
    this.log = opts.log ?? (() => undefined);
  }

  /** Accepts an untrusted task message from the host. */
  submit(raw: unknown): void {
    const parsed = AgentTask.safeParse(raw);
    if (!parsed.success) {
      this.log('Ignored a malformed task from the host');
      return;
    }
    const task = parsed.data;
    const done = this.finished.get(task.taskId);
    if (done) {
      this.track(this.send(done));
      return;
    }
    if (this.running.has(task.taskId)) return;
    this.track(this.run(task));
  }

  cancel(taskId: string, reason: string): void {
    const controller = this.running.get(taskId);
    if (controller) {
      this.log(`Task ${short(taskId)} cancelled by host: ${reason}`);
      controller.abort(new TaskCancelled(reason));
    }
  }

  get activeCount(): number {
    return this.running.size;
  }

  /** Resolves when all current work (including sends) has finished. */
  async idle(): Promise<void> {
    while (this.inFlight.size > 0) await Promise.allSettled([...this.inFlight]);
  }

  async dispose(): Promise<void> {
    for (const c of this.running.values()) c.abort(new TaskCancelled('bridge shutting down'));
    await this.idle();
  }

  private track(p: Promise<void>): void {
    const tracked = p.catch((err: unknown) => this.log(`Task handling error: ${(err as Error).message}`)).finally(() => this.inFlight.delete(tracked));
    this.inFlight.add(tracked);
  }

  private async run(task: AgentTask): Promise<void> {
    const limit = taskLimits(task.taskType).maxExecutionMs;
    const budgetMs = Math.min(this.maxExecutionMs ?? limit, limit);
    const deadlineAt = Math.min(this.now() + budgetMs, Date.parse(task.deadline));
    const controller = new AbortController();
    this.running.set(task.taskId, controller);
    this.log(`Task ${short(task.taskId)} started: ${task.title}`);
    // What the runtime reports it used, over every attempt (failed ones cost tokens too).
    let usage: AgentUsage | null = null;
    const onUsage = (u: AgentUsage) => {
      usage = addUsage(usage, u);
    };
    let result: AgentResult;
    try {
      result = await this.attempts(task, controller, deadlineAt, budgetMs, onUsage);
    } finally {
      this.running.delete(task.taskId);
    }
    if (usage) result = { ...result, usage };
    this.remember(task.taskId, result);
    this.log(`Task ${short(task.taskId)} ${result.status}${result.status === 'completed' ? '' : `: ${result.error}`}`);
    await this.send(result);
  }

  private async attempts(
    task: AgentTask,
    controller: AbortController,
    deadlineAt: number,
    budgetMs: number,
    onUsage: (u: AgentUsage) => void,
  ): Promise<AgentResult> {
    let lastError = 'unknown error';
    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      const remaining = deadlineAt - this.now();
      if (remaining <= 0) return { taskId: task.taskId, status: 'failed', error: 'Ran out of time' };
      const timer = setTimeout(() => controller.abort(new TaskTimeout('timed out')), remaining);
      try {
        const raw = await raceAbort(this.provider.executeTask(task, controller.signal, onUsage), controller.signal);
        const validation = validateTaskResult(task.taskType, raw);
        if (validation.ok) return { taskId: task.taskId, status: 'completed', result: validation.value };
        lastError = `Invalid output (${validation.reason})`;
      } catch (err) {
        if (controller.signal.aborted) {
          const reason: unknown = controller.signal.reason;
          if (reason instanceof TaskCancelled) return { taskId: task.taskId, status: 'cancelled', error: reason.message.slice(0, 200) };
          return { taskId: task.taskId, status: 'failed', error: `Timed out after ${Math.round(budgetMs / 1000)}s` };
        }
        lastError = `Provider error: ${String((err as Error)?.message ?? err).slice(0, 200)}`;
      } finally {
        clearTimeout(timer);
      }
      if (attempt < this.maxRetries) this.log(`Task ${short(task.taskId)} attempt ${attempt + 1} failed (${lastError}); retrying`);
    }
    return { taskId: task.taskId, status: 'failed', error: lastError.slice(0, 500) };
  }

  private remember(taskId: string, result: AgentResult): void {
    this.finished.set(taskId, result);
    if (this.finished.size > FINISHED_CACHE_SIZE) {
      const oldest = this.finished.keys().next().value;
      if (oldest !== undefined) this.finished.delete(oldest);
    }
  }
}

/** Rejects as soon as the signal aborts, even if the provider ignores it. */
function raceAbort<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason);
    signal.addEventListener('abort', onAbort, { once: true });
    work.then(
      (v) => {
        signal.removeEventListener('abort', onAbort);
        resolve(v);
      },
      (e: unknown) => {
        signal.removeEventListener('abort', onAbort);
        reject(e);
      },
    );
  });
}

function short(id: string): string {
  return id.slice(0, 8);
}
