import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// Tests run against workspace package sources, so no build is needed first.
const contracts = fileURLToPath(new URL('./packages/shared-contracts/src/index.ts', import.meta.url));

export default defineConfig({
  resolve: { alias: { '@chaos-club/shared-contracts': contracts } },
  test: {
    projects: [
      {
        extends: true,
        test: { name: 'contracts', include: ['packages/shared-contracts/test/**/*.test.ts'] },
      },
      {
        extends: true,
        test: {
          name: 'game-server',
          include: ['apps/game-server/test/**/*.test.ts'],
          testTimeout: 20_000,
        },
      },
      {
        extends: true,
        test: {
          name: 'agent-bridge',
          include: ['apps/agent-bridge/test/**/*.test.ts'],
          testTimeout: 20_000,
        },
      },
      {
        extends: true,
        test: {
          name: 'integration',
          include: ['tests/integration/**/*.test.ts'],
          testTimeout: 30_000,
        },
      },
    ],
  },
});
