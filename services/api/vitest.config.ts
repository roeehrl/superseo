import { defineConfig } from 'vitest/config';

// Most files load every route and make a database of their own. On a busy machine that takes longer than the
// 5 and 10 seconds that vitest gives a test and a hook.
export default defineConfig({ test: { maxWorkers: 4, testTimeout: 30_000, hookTimeout: 120_000 } });
