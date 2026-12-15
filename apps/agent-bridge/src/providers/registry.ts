import { ClaudeCodeProvider, type ClaudeCodeProviderOptions } from './claude-code-provider.js';
import { MockProvider, type MockProviderOptions } from './mock-provider.js';
import type { AgentProvider } from './types.js';

export interface ProviderOptions {
  mock?: MockProviderOptions;
  claude?: ClaudeCodeProviderOptions;
}

export const AVAILABLE_PROVIDERS = ['claude', 'mock'] as const;

/** Creates the provider selected with `--provider`. */
export function createProvider(id: string, opts: ProviderOptions = {}): AgentProvider {
  switch (id) {
    case 'claude':
      return new ClaudeCodeProvider(opts.claude);
    case 'mock':
      return new MockProvider(opts.mock);
    default:
      throw new Error(`Unknown provider "${id}". Available: ${AVAILABLE_PROVIDERS.join(', ')}`);
  }
}
