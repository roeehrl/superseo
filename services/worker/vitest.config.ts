import { defineConfig } from 'vitest/config';

// Most files make a database, an app and a worker of their own. On a busy machine that takes longer than the
// 5 and 10 seconds that vitest gives a test and a hook.
export default defineConfig({ test: { testTimeout: 30_000, hookTimeout: 120_000 } });
