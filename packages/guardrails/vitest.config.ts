import { defineConfig } from 'vitest/config';

// Some files make a database of their own. While other packages are tested that takes longer than the 10 seconds that
// vitest gives a hook: a database is 2,800 files, and macOS makes the files of all of them one after another.
export default defineConfig({ test: { testTimeout: 30_000, hookTimeout: 120_000 } });
