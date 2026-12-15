import type { AgentStatus, AgentTask, AgentUsage } from '@chaos-club/shared-contracts';

/**
 * An AI runtime the bridge can use to complete game tasks.
 *
 * Implementations run entirely on the player's laptop with the player's own, officially
 * supported credentials. They must never send credentials to the game host, and they get no
 * shell or filesystem capabilities from the bridge.
 *
 * `executeTask` returns the provider's raw output; the executor validates it. Implementations
 * must stop work promptly when `signal` aborts (timeout or cancellation).
 *
 * A provider that calls a real AI reports what the runtime says the call used through
 * `onUsage` (also when the answer turns out to be unusable). Simulated providers report nothing.
 */
export interface AgentProvider {
  readonly id: string;
  checkAvailability(): Promise<AgentStatus>;
  executeTask(task: AgentTask, signal: AbortSignal, onUsage?: (usage: AgentUsage) => void): Promise<unknown>;
  dispose(): Promise<void>;
}
