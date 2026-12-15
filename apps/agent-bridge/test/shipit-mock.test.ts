import { ShipItStartup, startupProblems, validateTaskResult, type AgentTask } from '@chaos-club/shared-contracts';
import { describe, expect, it } from 'vitest';
import { MockProvider } from '../src/providers/mock-provider.js';

/** The simulated provider's Ship It answers pass the same checks as a real AI's. */

const task = (taskType: AgentTask['taskType'], context: Record<string, unknown>): AgentTask => ({
  taskId: '00000000-0000-4000-8000-000000000001',
  gameId: '00000000-0000-4000-8000-000000000002',
  playerId: 'p1',
  taskType,
  title: 'Ship It',
  instructions: 'Write it.',
  context,
  deadline: new Date(Date.now() + 60_000).toISOString(),
});

describe('mock Ship It content', () => {
  const mock = new MockProvider({ latencyMs: 0 });

  it('founds a startup that passes the schema and every rule', async () => {
    const out = await mock.executeTask(task('shipit-startup', { productIdea: 'a bin that tells the council it is full' }), new AbortController().signal);
    expect(validateTaskResult('shipit-startup', out)).toMatchObject({ ok: true });
    expect(startupProblems(ShipItStartup.parse(out))).toEqual([]);
  });

  it('tells a Demo Day story from the facts', async () => {
    const out = await mock.executeTask(task('shipit-epilogue', { company: 'Waggle Ltd', outcome: { result: 'victory', users: 12000 } }), new AbortController().signal);
    expect(validateTaskResult('shipit-epilogue', out)).toMatchObject({ ok: true });
    expect((out as { headline: string }).headline).toContain('wins Demo Day');
  });
});
