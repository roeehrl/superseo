import { defineConfig } from 'vitest/config';

// Each file starts browsers of its own, and a browser on a busy machine takes seconds to come up. What needs
// Docker has its own configuration, vitest.images.config.ts.
// Which tests those are, world.ts says. They are skipped, and whoever runs the suite has to know it.
if (process.platform !== 'linux') {
  console.warn(
    'Skipped here: the tests that start a browser in its jail, which only Linux has. In a container: bash scripts/broker-tests.sh',
  );
}

export default defineConfig({
  test: { include: ['test/*.test.ts'], testTimeout: 120_000, hookTimeout: 120_000, maxWorkers: 2 },
});
