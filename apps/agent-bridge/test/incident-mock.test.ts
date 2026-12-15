import { IncidentWeek, validateTaskResult, weekProblems, type AgentTask } from '@chaos-club/shared-contracts';
import { describe, expect, it } from 'vitest';
import { MockProvider } from '../src/providers/mock-provider.js';

/** The simulated provider's 3 AM Incident answers pass the same checks as a real AI's. */

const task = (taskType: AgentTask['taskType'], context: Record<string, unknown>): AgentTask => ({
  taskId: '00000000-0000-4000-8000-000000000001',
  gameId: '00000000-0000-4000-8000-000000000002',
  playerId: 'p1',
  taskType,
  title: '3 AM Incident',
  instructions: 'Write it.',
  context,
  deadline: new Date(Date.now() + 60_000).toISOString(),
});

describe('mock 3 AM Incident content', () => {
  const mock = new MockProvider({ latencyMs: 0 });

  it('writes a week that passes the schema and every fairness rule', async () => {
    const out = await mock.executeTask(task('incident-week', { productIdea: 'a lunchbox that orders more snacks' }), new AbortController().signal);
    expect(validateTaskResult('incident-week', out)).toMatchObject({ ok: true });
    expect(weekProblems(IncidentWeek.parse(out))).toEqual([]);
  });

  it('answers in character: the admission when caught out, a shrug for another clue, the story otherwise', async () => {
    const run = (context: Record<string, unknown>) => mock.executeTask(task('incident-answer', context), new AbortController().signal) as Promise<{ answer: string }>;
    const you = { name: 'Effie Scone', story: 'I was asleep all night.' };
    const caught = await run({ you, shownClue: 'Badge log: ...', admission: 'Fine, I popped into the office.', crewQuestion: 'Why?' });
    expect(caught.answer).toContain('Fine, I popped into the office.');
    expect(validateTaskResult('incident-answer', caught)).toMatchObject({ ok: true });
    expect((await run({ you, shownClue: 'Graph: ...', crewQuestion: 'Seen this?' })).answer).toContain('never seen that');
    expect((await run({ you, shownClue: null, crewQuestion: 'What happened?' })).answer).toContain('I was asleep all night.');
  });
});
