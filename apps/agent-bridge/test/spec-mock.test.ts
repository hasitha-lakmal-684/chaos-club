import { clientProblems, describeRequirement, lineProblems, SpecClient, validateTaskResult, type AgentTask, type SpecRequirementShape } from '@chaos-club/shared-contracts';
import { describe, expect, it } from 'vitest';
import { MockProvider } from '../src/providers/mock-provider.js';

/** The simulated provider's Spec Telephone answers pass the same checks as a real AI's. */

const task = (taskType: AgentTask['taskType'], context: Record<string, unknown>): AgentTask => ({
  taskId: '00000000-0000-4000-8000-000000000001',
  gameId: '00000000-0000-4000-8000-000000000002',
  playerId: 'p1',
  taskType,
  title: 'Spec Telephone',
  instructions: 'Write it.',
  context,
  deadline: new Date(Date.now() + 60_000).toISOString(),
});

describe('mock Spec Telephone content', () => {
  const mock = new MockProvider({ latencyMs: 0 });

  it.each([1, 4, 8])('writes a valid client with %i screens that keeps the line rules', async (screens) => {
    const out = await mock.executeTask(task('spec-client', { screens }), new AbortController().signal);
    expect(validateTaskResult('spec-client', out)).toMatchObject({ ok: true });
    const client = SpecClient.parse(out);
    expect(client.screens).toHaveLength(screens);
    expect(clientProblems(client)).toEqual([]);
  });

  it('words every item of the next sprint so that each line names its attributes', async () => {
    const req: SpecRequirementShape = { kind: 'toggle', color: 'green', label: 'Night mode' };
    const out = await mock.executeTask(
      task('spec-sprint', { screens: [{ screen: 2, items: [{ req: 7, what: 'new', requirement: describeRequirement(req) }] }] }),
      new AbortController().signal,
    );
    expect(validateTaskResult('spec-sprint', out)).toMatchObject({ ok: true });
    const lines = (out as { lines: { screen: number; req: number; line: string }[] }).lines;
    expect(lines).toEqual([{ screen: 2, req: 7, line: expect.any(String) }]);
    expect(lineProblems(req, lines[0]!.line)).toEqual([]);
  });
});
