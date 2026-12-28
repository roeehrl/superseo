/** How Chromium is started: every name of the test leads to the edge, and no other name leads anywhere. */
import type { LaunchOptions } from '@playwright/test';
import type { Edge } from './edge.ts';

export const browserOptions = (edge: Edge): LaunchOptions => ({
  // The same letters and colours on every machine.
  args: [...edge.browserArguments, '--font-render-hinting=none', '--force-color-profile=srgb'],
  proxy: edge.browserProxy,
});
