/**
 * What an emailed sign-in link carries. It completes only in the browser that asked (chapter 24 section 4):
 * the token is sealed with a key that only that browser holds, so a link that was read on its way is worth
 * nothing. Whether the link was used already is the prover's to say.
 */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Server } from '@superseo/api-contract/ops';
import { linkLastsMs } from './better-auth.ts';

/** The cookie, or the phone's secure store, holds this from the moment a link is asked for. */
export const newBrowserKey = (): string => randomBytes(32).toString('base64url');
export const isBrowserKey = (value: string | undefined): value is string =>
  value !== undefined && /^[\w-]{43}$/.test(value);

export interface LinkTokens {
  make(browserKey: string, now: Date): string;
  /** `other_browser` for a link that this browser did not ask for, a changed one included. */
  check(token: string, browserKey: string | undefined, now: Date): 'good' | 'old' | 'other_browser';
}

export function createLinkTokens(options: { server: Server; secret: string }): LinkTokens {
  const seal = (browserKey: string, value: string, asked: string) =>
    createHmac('sha256', options.secret)
      .update(['sign-in link', options.server, browserKey, value, asked].join('\n'))
      .digest('base64url');
  return {
    make(browserKey, now) {
      const value = randomBytes(24).toString('base64url');
      const asked = now.getTime().toString(36);
      return `${value}.${asked}.${seal(browserKey, value, asked)}`;
    },
    check(token, browserKey, now) {
      const [value = '', asked = '', given = ''] = token.split('.');
      if (!isBrowserKey(browserKey)) return 'other_browser';
      const wanted = Buffer.from(seal(browserKey, value, asked));
      const got = Buffer.from(given);
      if (wanted.length !== got.length || !timingSafeEqual(wanted, got)) return 'other_browser';
      return now.getTime() - Number.parseInt(asked, 36) < linkLastsMs ? 'good' : 'old';
    },
  };
}
