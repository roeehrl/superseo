/**
 * The prover, by Better Auth. It carries the state and the PKCE pair of Google sign-in, and keeps and uses up
 * the emailed links.
 *
 * Better Auth wants to own people and sessions. Here it does not: each step gets an instance over an empty
 * store of its own, and what it would have written there is the proof. Nothing of one request is there for
 * the next. What has to last between two requests is the state of a Google sign-in, sealed in a cookie, and
 * the hash of a link, in Redis for its 15 minutes. When Redis loses it the link stops working and the person
 * asks for another.
 */
import { createHash } from 'node:crypto';
import { betterAuth } from 'better-auth';
import { memoryAdapter } from 'better-auth/adapters/memory';
import { genericOAuth } from 'better-auth/plugins/generic-oauth';
import { magicLink } from 'better-auth/plugins/magic-link';
import type { Log } from '../log.ts';
import { type GoogleAccounts, type GooglePerson, googleAddresses, runsMailbox } from './google.ts';
import type { Prover } from './prover.ts';

/** The one-time values, in Redis. `ioredis` has these. */
export interface OneTimeStore {
  set(key: string, value: string, mode: 'EX', seconds: number): Promise<unknown>;
  get(key: string): Promise<string | null>;
  getdel(key: string): Promise<string | null>;
  del(key: string): Promise<unknown>;
}

export const linkLastsMs = 15 * 60_000;

export interface BetterAuthOptions {
  /** `main` or `admin`: a link of one app is unknown to the other. */
  readonly server: string;
  readonly apiOrigin: string;
  readonly secret: string;
  readonly googleClientId: string;
  readonly google: GoogleAccounts;
  readonly store: OneTimeStore;
  readonly log: Log;
}

interface Kept {
  user: { email: string; name: string }[];
  account: { providerId: string; accountId: string }[];
  session: unknown[];
  verification: unknown[];
}

const googleKey = 'google';

export function createBetterAuthProver(options: BetterAuthOptions): Prover {
  const { apiOrigin, store } = options;
  const kept = (): Kept => ({ user: [], account: [], session: [], verification: [] });

  const shared = (memory: Kept) => ({
    baseURL: apiOrigin,
    basePath: '/auth',
    secret: options.secret,
    trustedOrigins: [apiOrigin],
    database: memoryAdapter(memory as unknown as Record<string, unknown[]>),
    rateLimit: { enabled: false },
    telemetry: { enabled: false },
    logger: {
      level: 'warn' as const,
      // The message alone: what comes with it can hold a code or an address.
      log: (_level: unknown, message: string) => options.log.warn({ from: 'better-auth' }, message),
    },
  });

  function forGoogle(memory: Kept, met: { person?: GooglePerson }) {
    return betterAuth({
      ...shared(memory),
      account: { storeStateStrategy: 'cookie' },
      advanced: {
        useSecureCookies: false,
        defaultCookieAttributes: { secure: true, httpOnly: true, sameSite: 'lax', path: '/' },
        cookies: { oauth_state: { name: stateCookie(options.server) } },
      },
      plugins: [
        genericOAuth({
          config: [
            {
              providerId: googleKey,
              authorizationUrl: googleAddresses.authorize,
              clientId: options.googleClientId,
              scopes: ['openid', 'email', 'profile'],
              pkce: true,
              // The person sees which account they are about to use, on a shared machine above all.
              prompt: 'select_account',
              async getToken({ code, codeVerifier, redirectURI }) {
                if (codeVerifier === undefined) throw new Error('The sign-in was started without PKCE');
                met.person = await options.google.person({ code, codeVerifier, redirectUri: redirectURI });
                return {};
              },
              async getUserInfo() {
                const { person } = met;
                if (person === undefined) return null;
                return {
                  id: person.sub,
                  email: person.email,
                  emailVerified: person.email_verified,
                  name: person.name,
                };
              },
            },
          ],
        }),
      ],
    });
  }

  function forLinks(memory: Kept, token: string) {
    const prefix = `sign-in:${options.server}:`;
    // Better Auth would put the session it makes here too. Only the links may last.
    const isLink = (key: string) => key.startsWith('verification:');
    return betterAuth({
      ...shared(memory),
      secondaryStorage: {
        get: async (key) => (isLink(key) ? store.get(prefix + key) : null),
        getAndDelete: async (key) => (isLink(key) ? store.getdel(prefix + key) : null),
        async set(key, value, ttl) {
          if (isLink(key)) await store.set(prefix + key, value, 'EX', ttl ?? linkLastsMs / 1000);
        },
        async delete(key) {
          if (isLink(key)) await store.del(prefix + key);
        },
        // Counts for a rate limit of its own, which is off: the limits are those of chapter 24 section 14.
        increment: async () => 1,
      },
      plugins: [
        magicLink({
          expiresIn: linkLastsMs / 1000,
          generateToken: () => token,
          storeToken: {
            type: 'custom-hasher',
            hash: async (value) => createHash('sha256').update(value).digest('base64url'),
          },
          // The mail is ours to send.
          async sendMagicLink() {},
        }),
      ],
    });
  }

  return {
    async startGoogle(carried) {
      const done = new URL('/auth/done', apiOrigin);
      done.searchParams.set('carried', carried);
      const { headers, response } = await forGoogle(kept(), {}).api.signInSocial({
        body: {
          provider: googleKey as 'google',
          callbackURL: done.href,
          errorCallbackURL: done.href,
          disableRedirect: true,
        },
        returnHeaders: true,
      });
      if (!('url' in response) || typeof response.url !== 'string') throw new Error('No address of Google');
      return { url: response.url, cookies: headers.getSetCookie() };
    },

    async finishGoogle(url, cookie) {
      const met: { person?: GooglePerson } = {};
      const memory = kept();
      const response = await forGoogle(memory, met).handler(new Request(url, { headers: { cookie } }));
      const location = response.headers.get('location');
      const done = location === null ? undefined : new URL(location, apiOrigin);
      const carried = done?.searchParams.get('carried') ?? null;
      const error = done === undefined ? 'no_answer' : done.searchParams.get('error');
      // Only the state's cookie is for the browser. The session it made stays in the store of this request.
      const cookies = response.headers
        .getSetCookie()
        .filter((line) => line.startsWith(`${stateCookie(options.server)}=`));
      const [user] = memory.user;
      const [account] = memory.account;
      const { person } = met;
      if (error !== null || carried === null || !user || !account || person === undefined) {
        const detail = done?.searchParams.get('error_description') ?? null;
        return { ok: false, error: error ?? 'no_answer', detail, carried, cookies };
      }
      return {
        ok: true,
        proof: {
          method: 'google',
          email: user.email.toLowerCase(),
          name: user.name,
          google: { sub: account.accountId, runs_mailbox: runsMailbox(person) },
        },
        carried,
        cookies,
      };
    },

    async keepLink(email, token) {
      await forLinks(kept(), token).api.signInMagicLink({ body: { email }, headers: new Headers() });
    },

    async useLink(token) {
      const memory = kept();
      try {
        const answer = await forLinks(memory, token).api.magicLinkVerify({
          query: { token },
          headers: new Headers(),
        });
        if (answer?.user === undefined) return undefined;
      } catch (error) {
        // An unknown link is a redirect to an error page, which Better Auth throws.
        if (isRedirect(error)) return undefined;
        throw error;
      }
      const [user] = memory.user;
      if (user === undefined) return undefined;
      return { method: 'email_link', email: user.email.toLowerCase(), name: '', google: null };
    },
  };
}

export const stateCookie = (server: string): string =>
  server === 'main' ? '__Host-superseo_google' : '__Host-superseo_admin_google';

const isRedirect = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && (error as { statusCode?: unknown }).statusCode === 302;
