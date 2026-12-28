import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const here = fileURLToPath(new URL('.', import.meta.url));

/** The client of the last release against this API. See run.sh. */
export default defineConfig({
  root: here,
  server: { fs: { strict: false } },
  test: { include: ['old-client.test.js'], hookTimeout: 180_000, testTimeout: 60_000 },
});
