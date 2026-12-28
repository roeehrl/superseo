/**
 * The end-to-end test: a browser before the whole platform. Chapter 26 section 11.
 *
 *   import { expect, people, test } from './support/index.ts';
 *
 *   test('a member confirms a fact', async ({ open, platform }) => {
 *     const page = await open(people.lin, { at: '/p/mrfix/profile' });
 *     ...
 *     await endsWell(platform, { operations: ['fact.confirm'], events: ['fact.confirmed'], tasks: [], secrets: [] });
 *   });
 *
 * Every test has its own platform with the sample organizations, on Tuesday 12 January 2027 at 09:00 UTC. It fails
 * when a page breaks its content security policy, throws or writes an error to the console. Nothing sleeps:
 * `platform.advance` moves the time of the servers and of the pages, and an `expect` of Playwright waits for the page.
 */
import { type Browser, test as base, expect, type Page } from '@playwright/test';
import { browserOptions } from './browser.ts';
import { createVisitors, type VisitOptions } from './people.ts';
import { type Platform, type PlatformOptions, type Someone, startPlatform } from './platform.ts';
import { createProblems, type Problems } from './problems.ts';

interface Fixtures {
  /** What the test wants of its platform: `test.use({ platformOptions: { fake: ['guardrails'] } })`. */
  platformOptions: PlatformOptions;
  platform: Platform;
  problems: Problems;
  /** A browser of this person's own, signed in. Null: of somebody who is not. */
  open(someone: Someone | null, options?: VisitOptions): Promise<Page>;
}
interface Inside {
  watched: ReturnType<typeof createProblems>;
  chromium: Browser;
  visitors: ReturnType<typeof createVisitors>;
}

export const test = base.extend<Fixtures & Inside>({
  platformOptions: [{}, { option: true }],
  platform: async ({ platformOptions }, use, testInfo) => {
    const platform = await startPlatform(platformOptions);
    await use(platform);
    if (testInfo.status !== testInfo.expectedStatus) {
      await testInfo.attach('log of the servers and the worker', {
        body: platform.log.join(''),
        contentType: 'text/plain',
      });
    }
    await platform.close();
  },
  // It is looked at last, when the pages have been closed.
  watched: async ({ platform: _ }, use) => {
    const problems = createProblems();
    await use(problems);
    expect(problems.heard, 'what the pages did wrong').toEqual([]);
  },
  problems: async ({ watched }, use) => use(watched),
  chromium: async ({ playwright, platform, channel, watched: _ }, use) => {
    const browser = await playwright.chromium.launch({
      ...browserOptions(platform.edge),
      ...(channel === undefined ? {} : { channel }),
    });
    await use(browser);
    await browser.close();
  },
  visitors: async ({ chromium, platform, watched }, use) =>
    use(createVisitors({ browser: chromium, platform, problems: watched })),
  open: async ({ visitors }, use) => use(visitors.open),
  // `page` and `context` are those of somebody who is not signed in.
  context: async ({ visitors }, use) => use(await visitors.context()),
  page: async ({ context }, use) => use(await context.newPage()),
});
