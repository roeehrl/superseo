import { defineConfig } from 'vitest/config';

// Every package is a project of its own. A package that needs more than this adds a vitest.config.ts.
export default defineConfig({
  test: {
    projects: ['apps/*', 'packages/*', 'services/*'],
    passWithNoTests: true,
  },
});
