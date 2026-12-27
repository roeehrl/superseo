/** How a person comes to an app: with a session that they have already, or through Google's page. */
import { type Browser, type BrowserContext, expect, type Page } from '@playwright/test';
import { sessionCookie } from '../../../../services/api/src/server/security.ts';
import { type AppName, apiOf, origins } from './addresses.ts';
import type { Platform, Someone } from './platform.ts';
import type { createProblems } from './problems.ts';

/** The widths that the design draws (chapter 18a section 5, chapter 18b section 6). */
export const sizes = {
  desktop: { width: 1440, height: 900 },
  tablet: { width: 1024, height: 768 },
  phone: { width: 390, height: 844 },
} as const;

export interface VisitOptions {
  readonly app?: AppName;
  /** The address to open. Left out: `/`. */
  readonly at?: string;
  readonly size?: keyof typeof sizes | { readonly width: number; readonly height: number };
  /**
   * The session of the phone app: 390 by 844, with a finger, and the person's session sent as the phone sends it, so
   * that the server takes the caller for a phone. What is drawn is the web build.
   */
  readonly phone?: boolean;
  /** Which organization is open. Left out: the person's own. */
  readonly orgId?: string;
  readonly theme?: 'day' | 'night';
  readonly locale?: string;
}

export interface Visitors {
  /** A browser of this person's own, signed in, on a page of the app. Null: of somebody who is not signed in. */
  open(someone: Someone | null, options?: VisitOptions): Promise<Page>;
}

export function createVisitors(options: {
  readonly browser: Browser;
  readonly platform: Platform;
  readonly problems: ReturnType<typeof createProblems>;
}): Visitors & { context(more?: VisitOptions): Promise<BrowserContext> } {
  const { browser, platform, problems } = options;

  async function context({
    app = 'app',
    size = 'desktop',
    phone = false,
    theme = 'day',
    locale,
  }: VisitOptions = {}) {
    const viewport = phone ? sizes.phone : typeof size === 'string' ? sizes[size] : size;
    const made = await browser.newContext({
      baseURL: origins[app],
      viewport: { ...viewport },
      hasTouch: phone,
      colorScheme: theme === 'night' ? 'dark' : 'light',
      locale: locale ?? 'en-GB',
      timezoneId: 'UTC',
    });
    await problems.watch(made);
    // The date stands still, as on the servers, and the page's own waits go on.
    await made.clock.setFixedTime(platform.app.clock.now());
    const stop = platform.onTime((now) => made.clock.setFixedTime(now));
    made.once('close', stop);
    return made;
  }

  return {
    context,
    async open(someone, more = {}) {
      const { app = 'app', at = '/', phone = false, orgId } = more;
      if (phone && app === 'admin') throw new Error('The admin app has no phone app');
      const made = await context(more);
      if (someone !== null) {
        const value = await platform.session(someone, {
          app,
          phone,
          ...(orgId === undefined ? {} : { orgId }),
        });
        if (phone) await asPhone(made, value);
        else {
          const name = sessionCookie(app === 'app' ? 'main' : 'admin');
          await made.addCookies([
            { name, value, url: apiOf[app], httpOnly: true, secure: true, sameSite: 'Lax' },
          ]);
        }
      }
      const page = await made.newPage();
      await page.goto(at);
      return page;
    },
  };
}

async function asPhone(context: BrowserContext, session: string): Promise<void> {
  await context.route(`${apiOf.app}/**`, (route) =>
    route.continue({ headers: { ...route.request().headers(), authorization: `Bearer ${session}` } }),
  );
}

/** On Google's page. It ends on the page that the sign-in leads to. */
export async function pickAccount(page: Page, someone: Someone, app: AppName = 'app'): Promise<void> {
  await expect(page.getByRole('heading', { name: 'Choose an account' })).toBeVisible();
  await page.getByRole('link', { name: someone.email }).click();
  await page.waitForURL((url) => url.origin === origins[app]);
}

/** The sign-in with Google from start to end, begun as the button of the sign-in page begins it. */
export async function signInWithGoogle(
  page: Page,
  someone: Someone,
  { app = 'app', next = '/' }: { app?: AppName; next?: string } = {},
): Promise<void> {
  if (new URL(page.url(), 'about:blank').origin !== origins[app]) await page.goto(`${origins[app]}/sign-in`);
  const address = await page.evaluate(
    async ([api, open]) => {
      const response = await fetch(`${api}/auth/google/start`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json', 'x-superseo-app': '1' },
        body: JSON.stringify({ next: open }),
      });
      return ((await response.json()) as { data: { url: string } }).data.url;
    },
    [apiOf[app], next] as const,
  );
  await page.goto(address);
  await pickAccount(page, someone, app);
}
