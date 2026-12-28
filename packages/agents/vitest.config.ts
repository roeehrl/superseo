import { defineConfig } from 'vitest/config';

// Every file makes a database of its own. On a busy machine that takes longer than the
// 5 and 10 seconds that vitest gives a test and a hook.
export default defineConfig({ test: { testTimeout: 30_000, hookTimeout: 120_000 } });
