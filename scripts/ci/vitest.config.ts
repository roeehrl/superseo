import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

/** The tests of the scripts of the workflows: pnpm exec vitest run --config scripts/ci/vitest.config.ts */
export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  test: { include: ['test/*.test.ts'] },
});
