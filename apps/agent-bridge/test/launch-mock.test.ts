import { validateTaskResult, type AgentTask } from '@chaos-club/shared-contracts';
import { describe, expect, it } from 'vitest';
import { MockProvider } from '../src/providers/mock-provider.js';

/** The simulated provider's Launch Night answers pass the same checks as a real AI's. */

const task = (taskType: AgentTask['taskType'], context: Record<string, unknown>): AgentTask => ({
  taskId: '00000000-0000-4000-8000-000000000001',
  gameId: '00000000-0000-4000-8000-000000000002',
  playerId: 'p1',
  taskType,
  title: 'Launch Night',
  instructions: 'Write it.',
  context,
  deadline: new Date(Date.now() + 60_000).toISOString(),
});

describe('mock Launch Night content', () => {
  const mock = new MockProvider({ latencyMs: 0 });

  it('writes a valid product that echoes the planted flag’s symptom', async () => {
    const out = await mock.executeTask(
      task('launch-product', { plantedFlag: { name: 'Legacy Cron', whatItDidInTheBuiltInVersion: 'Every job runs twice and apologises.' } }),
      new AbortController().signal,
    );
    expect(validateTaskResult('launch-product', out)).toMatchObject({ ok: true });
    expect((out as { incident: { symptom: string } }).incident.symptom).toBe('Every job runs twice and apologises.');
  });

  it('writes a valid post-mortem', async () => {
    const out = await mock.executeTask(task('launch-postmortem', { result: 'outage in act 2', incident: { flag: 'Dark Mode' } }), new AbortController().signal);
    expect(validateTaskResult('launch-postmortem', out)).toMatchObject({ ok: true });
  });
});
