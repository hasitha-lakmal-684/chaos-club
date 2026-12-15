import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { caseProblems, validateTaskResult, type AgentResult, type AgentTask, type InterrogationCase, type TaskType } from '@chaos-club/shared-contracts';
import { describe, expect, it } from 'vitest';
import type { Options, SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import { ClaudeCodeProvider, OMEGA_REFUSAL, type ClaudeCodeProviderOptions } from '../src/providers/claude-code-provider.js';
import { MOCK_OMEGA_SCENARIO } from '../src/providers/mock-omega.js';
import { MockProvider } from '../src/providers/mock-provider.js';
import { TaskExecutor } from '../src/task-executor/executor.js';

function omegaTask(taskType: TaskType, context: Record<string, unknown> = {}): AgentTask {
  return {
    taskId: randomUUID(),
    gameId: randomUUID(),
    playerId: 'host',
    taskType,
    title: 'OMEGA',
    instructions: 'Be OMEGA.',
    context,
    deadline: new Date(Date.now() + 120_000).toISOString(),
  };
}

describe('OMEGA on the bridge', () => {
  it('the mock provider writes a scenario that passes the strict schema', async () => {
    const out = await new MockProvider({ latencyMs: 0 }).executeTask(omegaTask('omega-genesis'), new AbortController().signal);
    expect(validateTaskResult('omega-genesis', out).ok).toBe(true);
  });

  it('the mock provider writes an Engine Room voyage that passes the strict schema', async () => {
    const out = await new MockProvider({ latencyMs: 0 }).executeTask(omegaTask('engine-voyage'), new AbortController().signal);
    expect(validateTaskResult('engine-voyage', out)).toMatchObject({ ok: true });
  });

  it('the mock provider writes an Interrogation case that passes the schema and the case rules', async () => {
    const out = await new MockProvider({ latencyMs: 0 }).executeTask(omegaTask('interrogation-case'), new AbortController().signal);
    const v = validateTaskResult('interrogation-case', out);
    expect(v.ok).toBe(true);
    expect(caseProblems(out as InterrogationCase)).toEqual([]);
  });

  it('the mock suspect answers from its own facts, cracks when told to, and never echoes the question', async () => {
    const mock = new MockProvider({ latencyMs: 0 });
    const you = { name: 'Dot', isCulprit: false, knows: [{ id: 'f1', text: 'The cupboard was locked at nine.' }] };
    const plain = await mock.executeTask(omegaTask('interrogation-answer', { you, conversationSoFar: [], detectiveQuestion: '<script>' }), new AbortController().signal);
    expect(validateTaskResult('interrogation-answer', plain).ok).toBe(true);
    expect(plain).toMatchObject({ revealedFactIds: ['f1'] });
    expect(JSON.stringify(plain)).not.toContain('script');
    const crack = await mock.executeTask(omegaTask('interrogation-answer', { you, cardBreaksYourStory: true, crackLine: 'Fine, I was asleep!' }), new AbortController().signal);
    expect(crack).toMatchObject({ answer: 'Fine, I was asleep!', stress: 3 });
  });

  it('the mock judge marks the criteria whose key word the plan mentions', async () => {
    const challenge = MOCK_OMEGA_SCENARIO.challenges[0]![0]!;
    const context = {
      currentChallenge: { criteria: challenge.criteria.map((text, index) => ({ index, text })) },
      teamDecision: { text: 'Talk about the WEATHER, then unplug the kettle.' },
    };
    const out = await new MockProvider({ latencyMs: 0 }).executeTask(omegaTask('omega-turn', context), new AbortController().signal);
    const v = validateTaskResult('omega-turn', out);
    expect(v.ok).toBe(true);
    expect((out as { criteriaMet: number[] }).criteriaMet).toEqual([0, 2]);
  });

  it('OMEGA results get their own size limit: a scenario may exceed the 8 KB report limit, a report may not', () => {
    const file = new URL('../../../games/omega/scenarios/blackout.json', import.meta.url);
    const big = (JSON.parse(readFileSync(file, 'utf8')) as { scenario: Record<string, unknown> }).scenario;
    expect(JSON.stringify(big).length).toBeGreaterThan(8 * 1024);
    expect(validateTaskResult('omega-genesis', big).ok).toBe(true);
    expect(validateTaskResult('site-survey', { pad: 'x'.repeat(9 * 1024) })).toMatchObject({ ok: false, reason: expect.stringContaining('limit is 8192') });
    expect(validateTaskResult('omega-genesis', { pad: 'x'.repeat(25 * 1024) })).toMatchObject({ ok: false, reason: expect.stringContaining('limit is 24576') });
  });

  const claudeWith = (queryFn: NonNullable<ClaudeCodeProviderOptions['queryFn']>, env: NodeJS.ProcessEnv = {}) =>
    new ClaudeCodeProvider({
      workDir: mkdtempSync(join(tmpdir(), 'cc-omega-')),
      findClaude: () => 'C:/fake/claude.exe',
      runAuthStatus: async () => ({ loggedIn: true, authMethod: 'claude.ai', apiProvider: 'firstParty', subscriptionType: 'pro' }),
      queryFn,
      env,
    });

  it("the Claude provider runs OMEGA tasks on the host's Claude Code, isolated and held to OMEGA's schema", async () => {
    const seen: Options[] = [];
    const provider = claudeWith(({ options }) => {
      seen.push(options);
      return (async function* () {
        yield { type: 'result', subtype: 'success', result: '', structured_output: MOCK_OMEGA_SCENARIO } as unknown as SDKMessage;
      })();
    });
    const out = await provider.executeTask(omegaTask('omega-genesis', { teamSize: 4 }), new AbortController().signal);
    expect(validateTaskResult('omega-genesis', out).ok).toBe(true);
    const o = seen[0]!;
    expect(o).toMatchObject({ tools: [], strictMcpConfig: true, settingSources: [], persistSession: false });
    expect(o.systemPrompt).toContain('Be OMEGA.');
    const schema = (o.outputFormat as unknown as { schema: { properties: Record<string, unknown> } }).schema;
    expect(Object.keys(schema.properties)).toEqual(expect.arrayContaining(['codename', 'core', 'decoys', 'challenges']));
  });

  it('the bridge owner can still opt out of OMEGA (CHAOS_BRIDGE_OMEGA=false), without calling Claude', async () => {
    let calls = 0;
    const provider = claudeWith(() => {
      calls++;
      throw new Error('must not be called');
    }, { CHAOS_BRIDGE_OMEGA: 'false' });
    for (const type of ['omega-genesis', 'omega-turn'] as const) {
      await expect(provider.executeTask(omegaTask(type), new AbortController().signal)).rejects.toThrow(OMEGA_REFUSAL);
    }
    expect(calls).toBe(0);

    // Through the executor the host simply sees a failed task, and falls back.
    const sent: AgentResult[] = [];
    const executor = new TaskExecutor(provider, async (r) => void sent.push(r));
    executor.submit(omegaTask('omega-genesis'));
    await executor.idle();
    expect(sent).toEqual([expect.objectContaining({ status: 'failed', error: expect.stringContaining('does not run OMEGA') })]);
  });
});
