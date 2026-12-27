import { defineConfig } from 'vitest/config';

// Each file starts browsers of its own, and a browser on a busy machine takes seconds to come up. What needs
// Docker has its own configuration, vitest.images.config.ts.
export default defineConfig({
  test: { include: ['test/*.test.ts'], testTimeout: 120_000, hookTimeout: 120_000, maxWorkers: 2 },
});
