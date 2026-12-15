import { randomUUID } from 'node:crypto';
import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import { AgentResult, type AgentStatus, type AgentTask, type AgentUsage } from '@chaos-club/shared-contracts';
import { describe, expect, it } from 'vitest';
import { usageFromResult } from '../src/providers/claude-code-provider.js';
import type { AgentProvider } from '../src/providers/types.js';
import { TaskExecutor } from '../src/task-executor/executor.js';

type ResultMessage = Extract<SDKMessage, { type: 'result' }>;

const modelUsage = (over: Record<string, unknown> = {}) => ({
  inputTokens: 1200,
  outputTokens: 800,
  cacheReadInputTokens: 5000,
  cacheCreationInputTokens: 400,
  webSearchRequests: 0,
  costUSD: 0.12,
  contextWindow: 200_000,
  maxOutputTokens: 32_000,
  ...over,
});

describe("usage from Claude Code's result message", () => {
  it('sums every model the call used, names the main one, and keeps the price basis', () => {
    const msg = {
      type: 'result',
      subtype: 'success',
      total_cost_usd: 0.13,
      modelUsage: {
        'claude-opus-5-5': modelUsage({ canonicalModel: 'claude-opus-5-5', costBasis: 'managed' }),
        'claude-haiku-5-5': modelUsage({ inputTokens: 100, outputTokens: 20, cacheReadInputTokens: 0, cacheCreationInputTokens: 0, costUSD: 0.01, costBasis: 'managed' }),
      },
    } as unknown as ResultMessage;
    expect(usageFromResult(msg)).toEqual({
      model: 'claude-opus-5-5',
      inputTokens: 1300,
      outputTokens: 820,
      cacheReadTokens: 5000,
      cacheWriteTokens: 400,
      costUsd: 0.13,
      costBasis: 'managed',
    });
  });

  it('marks mixed or missing price tables, and reports nothing without per-model figures', () => {
    const mixed = { type: 'result', subtype: 'error_max_turns', total_cost_usd: 0, modelUsage: { a: modelUsage(), b: modelUsage({ costBasis: 'unknown' }) } } as unknown as ResultMessage;
    expect(usageFromResult(mixed)?.costBasis).toBe('unknown');
    expect(usageFromResult({ type: 'result', subtype: 'success', total_cost_usd: 0, modelUsage: {} } as unknown as ResultMessage)).toBeNull();
  });
});

describe('the executor sends usage with the result', () => {
  const task = (): AgentTask => ({
    taskId: randomUUID(),
    gameId: randomUUID(),
    playerId: 'p',
    taskType: 'role-briefing',
    title: 'Briefing',
    instructions: 'Help.',
    context: {},
    deadline: new Date(Date.now() + 60_000).toISOString(),
  });
  const u = (costUsd: number): AgentUsage => ({ model: 'm', inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0, costUsd, costBasis: 'list' });

  it('adds up a failed attempt and its retry (both used tokens)', async () => {
    let calls = 0;
    const provider: AgentProvider = {
      id: 'scripted',
      checkAvailability: async (): Promise<AgentStatus> => ({ providerId: 'scripted', available: true, detail: null }),
      executeTask: async (_t, _s, onUsage) => {
        calls++;
        onUsage?.(u(calls === 1 ? 0.01 : 0.02));
        return calls === 1 ? { nonsense: true } : { summary: 'ok', findings: ['ok'], confidence: 'low' };
      },
      dispose: async () => undefined,
    };
    const sent: AgentResult[] = [];
    const exec = new TaskExecutor(provider, async (r) => void sent.push(r));
    exec.submit(task());
    await exec.idle();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ status: 'completed', usage: { inputTokens: 20, outputTokens: 10, model: 'm' } });
    expect(sent[0]!.usage!.costUsd).toBeCloseTo(0.03);
    expect(AgentResult.safeParse(sent[0]).success).toBe(true);
  });

  it('sends no usage when the provider reports none (simulated)', async () => {
    const provider: AgentProvider = {
      id: 'mock',
      checkAvailability: async () => ({ providerId: 'mock', available: true, detail: null }),
      executeTask: async () => ({ summary: 'ok', findings: ['ok'], confidence: 'low' }),
      dispose: async () => undefined,
    };
    const sent: AgentResult[] = [];
    const exec = new TaskExecutor(provider, async (r) => void sent.push(r));
    exec.submit(task());
    await exec.idle();
    expect(sent[0]).not.toHaveProperty('usage');
  });
});
