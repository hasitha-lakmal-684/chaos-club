import { randomUUID } from 'node:crypto';
import type { AgentResult, AgentStatus, AgentTask } from '@chaos-club/shared-contracts';
import { describe, expect, it } from 'vitest';
import { MockProvider } from '../src/providers/mock-provider.js';
import { createProvider } from '../src/providers/registry.js';
import type { AgentProvider } from '../src/providers/types.js';
import { TaskExecutor } from '../src/task-executor/executor.js';

const GOOD = { summary: 'All quiet.', findings: ['Moss is edible'], confidence: 'high' };

function task(overrides: Partial<AgentTask> = {}): AgentTask {
  return {
    taskId: randomUUID(),
    gameId: randomUUID(),
    playerId: 'p1',
    taskType: 'site-survey',
    title: 'Survey: The frozen stream bed',
    instructions: 'Survey it.',
    context: { targetName: 'The frozen stream bed', targetHint: 'Warm ice' },
    deadline: new Date(Date.now() + 45_000).toISOString(),
    ...overrides,
  };
}

/** Provider whose behaviour is scripted per call. */
class ScriptedProvider implements AgentProvider {
  readonly id = 'scripted';
  calls = 0;
  constructor(private readonly script: ((signal: AbortSignal) => Promise<unknown>)[]) {}
  async checkAvailability(): Promise<AgentStatus> {
    return { providerId: this.id, available: true, detail: null };
  }
  executeTask(_task: AgentTask, signal: AbortSignal): Promise<unknown> {
    const step = this.script[Math.min(this.calls, this.script.length - 1)]!;
    this.calls++;
    return step(signal);
  }
  async dispose(): Promise<void> {}
}

function harness(provider: AgentProvider, opts: { maxExecutionMs?: number } = {}) {
  const sent: AgentResult[] = [];
  const exec = new TaskExecutor(provider, async (r) => void sent.push(r), opts);
  return { exec, sent };
}

const never = () => new Promise<unknown>(() => undefined);

describe('TaskExecutor', () => {
  it('runs a task and sends the validated result', async () => {
    const { exec, sent } = harness(new ScriptedProvider([async () => GOOD]));
    const t = task();
    exec.submit(t);
    await exec.idle();
    expect(sent).toEqual([{ taskId: t.taskId, status: 'completed', result: GOOD }]);
  });

  it('retries once after invalid output, then succeeds', async () => {
    const p = new ScriptedProvider([async () => ({ summary: 'x', findings: [], confidence: 'meh' }), async () => GOOD]);
    const { exec, sent } = harness(p);
    exec.submit(task());
    await exec.idle();
    expect(p.calls).toBe(2);
    expect(sent[0]?.status).toBe('completed');
  });

  it('reports failure after the retry is used up', async () => {
    const p = new ScriptedProvider([async () => Promise.reject(new Error('boom'))]);
    const { exec, sent } = harness(p);
    exec.submit(task());
    await exec.idle();
    expect(p.calls).toBe(2);
    expect(sent[0]).toMatchObject({ status: 'failed', error: 'Provider error: boom' });
  });

  it('rejects results with unexpected fields', async () => {
    const p = new ScriptedProvider([async () => ({ ...GOOD, shellCommand: 'rm -rf /' })]);
    const { exec, sent } = harness(p);
    exec.submit(task());
    await exec.idle();
    expect(sent[0]).toMatchObject({ status: 'failed' });
    expect((sent[0] as { error: string }).error).toMatch(/Invalid output/);
  });

  it('rejects oversized results', async () => {
    const huge = { summary: 'a'.repeat(600), findings: Array(5).fill('b'.repeat(200)), confidence: 'low', pad: 'x'.repeat(9000) };
    const { exec, sent } = harness(new ScriptedProvider([async () => huge]));
    exec.submit(task());
    await exec.idle();
    expect((sent[0] as { error: string }).error).toMatch(/limit is 8192/);
  });

  it('times out a provider that ignores cancellation', async () => {
    const { exec, sent } = harness(new ScriptedProvider([never]), { maxExecutionMs: 100 });
    exec.submit(task());
    await exec.idle();
    expect(sent[0]).toMatchObject({ status: 'failed' });
    expect((sent[0] as { error: string }).error).toMatch(/Timed out/);
  });

  it('respects the host deadline when it is sooner than the limit', async () => {
    const { exec, sent } = harness(new ScriptedProvider([never]));
    const started = Date.now();
    exec.submit(task({ deadline: new Date(Date.now() + 150).toISOString() }));
    await exec.idle();
    expect(Date.now() - started).toBeLessThan(2000);
    expect(sent[0]?.status).toBe('failed');
  });

  it('cancels a running task on request', async () => {
    const { exec, sent } = harness(new ScriptedProvider([never]));
    const t = task();
    exec.submit(t);
    exec.cancel(t.taskId, 'answered manually');
    await exec.idle();
    expect(sent[0]).toMatchObject({ status: 'cancelled', error: 'answered manually' });
  });

  it('does not run a task twice: duplicates while running are ignored, later ones re-send the cached result', async () => {
    const p = new ScriptedProvider([async () => GOOD]);
    const { exec, sent } = harness(p);
    const t = task();
    exec.submit(t);
    exec.submit(t);
    await exec.idle();
    exec.submit(t);
    await exec.idle();
    expect(p.calls).toBe(1);
    expect(sent).toHaveLength(2);
    expect(sent[1]).toEqual(sent[0]);
  });

  it('ignores malformed and unknown task types', async () => {
    const p = new ScriptedProvider([async () => GOOD]);
    const { exec, sent } = harness(p);
    exec.submit({ taskId: 'nope' });
    exec.submit({ ...task(), taskType: 'run-shell' });
    exec.submit({ ...task(), extra: true });
    await exec.idle();
    expect(p.calls).toBe(0);
    expect(sent).toHaveLength(0);
  });
});

describe('providers', () => {
  it('mock provider produces schema-valid output', async () => {
    const { exec, sent } = harness(new MockProvider({ latencyMs: 5 }));
    exec.submit(task());
    await exec.idle();
    expect(sent[0]?.status).toBe('completed');
  });

  it('creates the known providers and rejects unknown ones', () => {
    expect(createProvider('claude').id).toBe('claude');
    expect(createProvider('mock').id).toBe('mock');
    expect(() => createProvider('unknown')).toThrow(/Unknown provider/);
  });
});
