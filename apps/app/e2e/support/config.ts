/** The configuration of Playwright, the same for both apps. */
import { fileURLToPath } from 'node:url';
import { defineConfig, type PlaywrightTestConfig } from '@playwright/test';

export function endToEnd(configUrl: string): PlaywrightTestConfig {
  const at = (path: string) => fileURLToPath(new URL(path, configUrl));
  return defineConfig({
    testDir: at('./e2e'),
    testMatch: '**/*.spec.ts',
    outputDir: at('./dist/e2e'),
    globalSetup: fileURLToPath(new URL('./setup.ts', import.meta.url)),
    // Each test has a platform and a browser of its own. The machine is shared, so there is one at a time.
    workers: 1,
    // Generous, because the machine is: a wait that ends sooner costs nothing.
    timeout: 180_000,
    expect: { timeout: 30_000 },
    // A test that fails and then passes is a fault (chapter 26 section 16).
    retries: 0,
    forbidOnly: true,
    reporter: 'list',
    use: { trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  });
}
