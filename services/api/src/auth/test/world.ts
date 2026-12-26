/** Both servers with the sign-in, a fake of Google and a fake of the mail service. */
import { createTestApp, type TestApp, type TestAppOptions } from '@superseo/api/testing';
import { createTestClock } from '@superseo/testing';
import { createFakePlatformMail, fakeMailReportSecret } from '@superseo/testing/fakes/platform-mail';
import { createFakeGoogle, type FakeGooglePerson } from '@superseo/testing/fakes/sign-in-provider';
import mailPlugin from '../mail/plugin.ts';
import { createAuthPlugin } from '../plugin.ts';
import { type Browser, createBrowser, type Reply } from './browser.ts';

export async function createAuthWorld(
  options: TestAppOptions = {},
  beside: NonNullable<TestAppOptions['plugins']> = [],
) {
  // The app makes its clock, and the fakes are made before it.
  let clock: { now(): Date } = createTestClock();
  const now = { now: () => clock.now() };
  const google = createFakeGoogle({ clock: now });
  const mail = createFakePlatformMail({ clock: now });
  const app: TestApp = await createTestApp({
    plugins: [createAuthPlugin({ mailer: mail.mailer }), mailPlugin, ...beside],
    fetch: google.fetch,
    secrets: { MAIL_REPORT_SECRET_FILE: fakeMailReportSecret },
    ...options,
  });
  clock = app.clock;

  async function withGoogle(browser: Browser, person: FakeGooglePerson, next?: string): Promise<Reply> {
    const start = await browser.post('/auth/google/start', next === undefined ? {} : { next });
    return browser.open(google.approve(start.body.data.url, person));
  }

  /** Asks for a link, and answers the token that the mail carries. */
  async function askLink(browser: Browser, email: string, next?: string): Promise<string> {
    const before = mail.sent.length;
    const asked = await browser.post('/auth/link', { email, ...(next === undefined ? {} : { next }) });
    if (asked.status !== 200) throw new Error(JSON.stringify(asked.body));
    const sent = mail.sent.slice(before).find(({ to }) => to === email.toLowerCase());
    return new URL(mail.linkIn(sent)).searchParams.get('token') ?? '';
  }

  async function withLink(browser: Browser, email: string): Promise<Reply> {
    return browser.post('/auth/link/complete', { token: await askLink(browser, email) });
  }

  return {
    app,
    google,
    mail,
    withGoogle,
    askLink,
    withLink,
    main: (userAgent?: string) => createBrowser(app.main, userAgent),
    admin: (userAgent?: string) => createBrowser(app.admin, userAgent),
  };
}
export type AuthWorld = Awaited<ReturnType<typeof createAuthWorld>>;

export const mainCookie = '__Host-superseo_session';
export const adminCookie = '__Host-superseo_admin_session';
