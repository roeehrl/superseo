/** The pages of the apps that a sign-in opens, and where a person may be sent after it. */
import type { Config } from '../config.ts';

/** Bare pages of both apps (chapter 18a section 7.1). */
export const signInPath = '/sign-in';
/** Opened from the mail. It has one button, which posts the token to /auth/link/complete. */
export const linkPath = '/sign-in/link';
/** Opened from the mail. It accepts with member.invite_accept, after a sign-in. */
export const invitationPath = '/sign-in/invitation';
/** Where the phone app takes over from the system browser. */
export const phoneReturn = 'superseo://sign-in';

function page(appOrigin: string, path: string, query: Readonly<Record<string, string | undefined>>): string {
  const url = new URL(path, appOrigin);
  for (const [name, value] of Object.entries(query)) {
    if (value !== undefined) url.searchParams.set(name, value);
  }
  return url.href;
}

export const signInPage = (
  appOrigin: string,
  query: { next?: string | undefined; error?: string; detail?: string; retry_at?: string },
) => page(appOrigin, signInPath, query);
export const linkPage = (appOrigin: string, query: { token: string; next?: string | undefined }) =>
  page(appOrigin, linkPath, query);
export const invitationPage = (appOrigin: string, token: string) =>
  page(appOrigin, invitationPath, { token });

/**
 * The address to open after a sign-in, whole. A page of the app, or the approval page of the API, which sends
 * a person without a session here. Anything else opens the app's own first page: a link that a stranger made
 * must not carry a person who just signed in to another site.
 */
export function openAfter(next: string | undefined, config: Pick<Config, 'appOrigin' | 'apiOrigin'>): string {
  const home = new URL('/', config.appOrigin).href;
  if (next === undefined || !URL.canParse(next, config.appOrigin)) return home;
  const url = new URL(next, config.appOrigin);
  if (url.origin === config.appOrigin) return url.href;
  return url.origin === config.apiOrigin && url.pathname.startsWith('/oauth/') ? url.href : home;
}
