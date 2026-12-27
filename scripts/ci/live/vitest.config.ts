/** The live checks: what asks a real provider. Never on a change (chapter 26 section 1). See run.sh. */
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vitest/config';

const ours = fileURLToPath(new URL('./suite.ts', import.meta.url));

/** An adapter's test file asks for the suite on recordings and gets the live one, which alone gets the real one. */
const live: Plugin = {
  name: 'live-suite',
  enforce: 'pre',
  resolveId: (source, importer) => (source.endsWith('/core/suite.ts') && importer !== ours ? ours : null),
};

export default defineConfig({
  root: fileURLToPath(new URL('../../..', import.meta.url)),
  plugins: [live],
  test: {
    include:
      process.env.LIVE_PART === 'models'
        ? ['scripts/ci/live/models.test.ts']
        : ['packages/connectors/test/*.test.ts'],
    testNamePattern: /live: /,
    testTimeout: 120_000,
    // One provider after the other: these are test accounts with small allowances.
    maxWorkers: 2,
    passWithNoTests: true,
  },
});
