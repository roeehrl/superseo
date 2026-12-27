import { defineConfig } from 'vitest/config';

// The files that go through the host make a database of their own, some inside a test. While other packages are
// tested that takes longer than the 5 and 10 seconds that vitest gives a test and a hook: a database is 2,800 files,
// and macOS makes the files of all of them one after another.
export default defineConfig({ test: { testTimeout: 30_000, hookTimeout: 120_000 } });
