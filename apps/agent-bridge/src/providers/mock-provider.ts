import type { AgentStatus, AgentTask } from '@chaos-club/shared-contracts';
import { MOCK_ENGINE_VOYAGE } from './mock-engine.js';
import { MOCK_INTERROGATION_CASE, mockSuspectAnswer } from './mock-interrogation.js';
import { MOCK_CREATURE_COMMISSION, mockCreatureGuide, mockCreatureVerdict } from './mock-creature.js';
import { MOCK_OMEGA_SCENARIO, mockOmegaTurn } from './mock-omega.js';
import { mockLaunchPostmortem, mockLaunchProduct } from './mock-launch.js';
import { mockSpecClient, mockSpecSprint } from './mock-spec.js';
import { mockIncidentAnswer, mockIncidentWeek } from './mock-incident.js';
import { mockShipItEpilogue, mockShipItStartup } from './mock-shipit.js';
import type { AgentProvider } from './types.js';

export interface MockProviderOptions {
  /** Simulated thinking time. */
  latencyMs?: number;
  /** Probability (0..1) that a task throws, to exercise retries and fallbacks. */
  failRate?: number;
  random?: () => number;
}

const MOODS = ['Eerie', 'Promising', 'Alarming', 'Baffling', 'Delightful'] as const;

/**
 * Offline, deterministic stand-in for an AI runtime. Used by automated tests and for playing
 * without any approved AI provider. Output is built from the task's own context.
 */
export class MockProvider implements AgentProvider {
  readonly id = 'mock';
  private readonly latencyMs: number;
  private readonly failRate: number;
  private readonly random: () => number;

  constructor(opts: MockProviderOptions = {}) {
    this.latencyMs = opts.latencyMs ?? 1500;
    this.failRate = opts.failRate ?? 0;
    this.random = opts.random ?? Math.random;
  }

  async checkAvailability(): Promise<AgentStatus> {
    return { providerId: this.id, available: true, detail: 'Simulated scanner (no AI)' };
  }

  async executeTask(task: AgentTask, signal: AbortSignal): Promise<unknown> {
    await delay(this.latencyMs, signal);
    if (this.random() < this.failRate) throw new Error('Simulated scanner glitch');
    const mood = MOODS[hash(task.taskId) % MOODS.length]!;

    if (task.taskType === 'omega-genesis') return structuredClone(MOCK_OMEGA_SCENARIO);
    if (task.taskType === 'omega-turn') return mockOmegaTurn(task.context);
    if (task.taskType === 'engine-voyage') return structuredClone(MOCK_ENGINE_VOYAGE);
    if (task.taskType === 'interrogation-case') return structuredClone(MOCK_INTERROGATION_CASE);
    if (task.taskType === 'interrogation-answer') return mockSuspectAnswer(task.context);
    if (task.taskType === 'creature-commission') return structuredClone(MOCK_CREATURE_COMMISSION);
    if (task.taskType === 'creature-guide') return mockCreatureGuide(task.context);
    if (task.taskType === 'creature-verdict') return mockCreatureVerdict(task.context);
    if (task.taskType === 'launch-product') return mockLaunchProduct(task.context);
    if (task.taskType === 'launch-postmortem') return mockLaunchPostmortem(task.context);
    if (task.taskType === 'spec-client') return mockSpecClient(task.context);
    if (task.taskType === 'spec-sprint') return mockSpecSprint(task.context);
    if (task.taskType === 'incident-week') return mockIncidentWeek(task.context);
    if (task.taskType === 'incident-answer') return mockIncidentAnswer(task.context);
    if (task.taskType === 'shipit-startup') return mockShipItStartup(task.context);
    if (task.taskType === 'shipit-epilogue') return mockShipItEpilogue(task.context);

    if (task.taskType === 'narrate-event') {
      const what = String(task.context['whatHappened'] ?? 'Something happened in the night.');
      return { narrative: `${mood} night. ${what}`.slice(0, 600) };
    }

    if (task.taskType === 'role-briefing') {
      // Alien Survival sends `myClues`, OMEGA sends `myIntel`.
      const notes = task.context['myClues'] ?? task.context['myIntel'];
      const clues = Array.isArray(notes) ? (notes as unknown[]).map(String) : [];
      const role = String(task.context['role'] ?? 'survivor');
      return {
        summary: `As the ${role}, your notes matter for ${String(task.context['challengeTitle'] ?? 'this challenge')}. (Simulated agent: no AI.)`.slice(0, 600),
        findings: [
          ...clues.slice(0, 3).map((c) => `Your clue: ${c}`.slice(0, 200)),
          'Ask the team what the other roles know before deciding.',
        ].slice(0, 5),
        confidence: 'low',
      };
    }

    const name = String(task.context['targetName'] ?? 'the area');
    const hint = String(task.context['targetHint'] ?? '');
    return {
      summary: `${mood} readings from ${name}. ${hint}`.slice(0, 600),
      findings: [
        `Trace minerals detected near ${name}`.slice(0, 200),
        'Atmosphere breathable for short periods only',
        hash(task.taskId) % 2 === 0 ? 'Faint rhythmic signal underground' : 'Fresh tracks, roughly boot-sized, not ours',
      ],
      confidence: (['low', 'medium', 'high'] as const)[hash(task.taskId) % 3],
    };
  }

  async dispose(): Promise<void> {}
}

function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
}

function delay(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}
