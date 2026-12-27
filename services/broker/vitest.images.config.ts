import { defineConfig } from 'vitest/config';

/** `pnpm test:images`: builds the two images and runs them in Docker. It needs root and the network to build. */
export default defineConfig({
  test: { include: ['test/images/*.test.ts'], testTimeout: 400_000, hookTimeout: 1_200_000, maxWorkers: 1 },
});
