/**
 * The cookies of a running browser: those that end with it and are kept beside the profile, and whether a site
 * changed the sign-in since the copy was made (21 section 14.1). Their values are compared by a hash with a salt
 * of this run, and never logged.
 */
import { createHmac, randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { Protocol } from 'devtools-protocol';
import type { Cdp } from '../chrome/cdp.ts';

type Cookie = Protocol.Network.Cookie;
const keptFile = (home: string) => join(home, 'kept', 'session-cookies.json');
/** Which cookies the last sign-in brought: their names alone. */
const signInFile = (home: string) => join(home, 'kept', 'sign-in-cookies.json');
const keyOf = ({ domain, path, name }: Pick<Cookie, 'domain' | 'path' | 'name'>) =>
  JSON.stringify([domain, path, name]);

/** Counters and the marks of balancers and shields, which change at each request and sign nobody in. */
const noise =
  /^(?:_ga|_gid|_gat|_gcl|_fbp|_fbc|_uet|_hj|_pk_|_clck|_clsk|__utm|__cf_bm|cf_clearance|_cfuvid|__cfruid|AWSALB|ARRAffinity|ak_bmsc|bm_|datadome|_dd_s|amplitude|mp_|ajs_|intercom|OptanonConsent)/i;

const readAll = async (cdp: Cdp): Promise<Cookie[]> =>
  (await cdp.send('Storage.getCookies', {}, null)).cookies;

const belongs = (cookie: Cookie, origins: readonly string[]) =>
  origins.some((origin) => {
    const host = URL.parse(origin)?.hostname ?? '';
    const domain = cookie.domain.replace(/^\./, '');
    return host === domain || host.endsWith(`.${domain}`) || domain.endsWith(`.${host}`);
  });

export function createCookies(cdp: Cdp, home: string) {
  const salt = randomBytes(32);
  let copied: string | null = null;
  /** How each stood before the sign-in, and those that the sign-in brought. */
  let before: ReadonlyMap<string, string> | null = null;
  let ofSignIn: ReadonlySet<string> = new Set();
  const stampOf = ({ value }: Cookie) => createHmac('sha256', salt).update(value).digest('hex');
  const markOf = (all: readonly Cookie[]) => {
    const lines = all
      .filter(({ name }) => !noise.test(name))
      .map(({ name, domain, path, value }) => JSON.stringify([domain, path, name, value]))
      .sort();
    return createHmac('sha256', salt).update(lines.join('\n')).digest('hex');
  };
  return {
    /** Puts back what ended with the last browser, and remembers how everything stood. */
    async begin(): Promise<void> {
      let text: string;
      try {
        text = await readFile(keptFile(home), 'utf8');
      } catch {
        text = '[]';
      }
      const cookies = (JSON.parse(text) as Cookie[]).map(
        ({
          name,
          value,
          domain,
          path,
          httpOnly,
          secure,
          sameSite,
          priority,
          sourceScheme,
          sourcePort,
          partitionKey,
        }) => ({
          name,
          value,
          domain,
          path,
          httpOnly,
          secure,
          priority,
          sourceScheme,
          sourcePort,
          ...(sameSite === undefined ? {} : { sameSite }),
          ...(partitionKey === undefined ? {} : { partitionKey }),
        }),
      );
      if (cookies.length > 0) await cdp.send('Storage.setCookies', { cookies }, null);
      copied = markOf(await readAll(cdp));
      try {
        ofSignIn = new Set(JSON.parse(await readFile(signInFile(home), 'utf8')) as string[]);
      } catch {
        // The profile is new.
      }
    },
    /** A sign-in begins. What the site sets from here on is what the sign-in brought. */
    async beforeSignIn(): Promise<void> {
      before = new Map((await readAll(cdp)).map((cookie) => [keyOf(cookie), stampOf(cookie)]));
    },
    /** The site set, changed or took away something that may be the sign-in. */
    async haveChanged(): Promise<boolean> {
      return copied !== null && markOf(await readAll(cdp)) !== copied;
    },
    /** Those that end with the browser, for the next one. Written into memory, and packed from there. */
    async keep(): Promise<void> {
      const ending = (await readAll(cdp)).filter(({ session }) => session);
      await mkdir(dirname(keptFile(home)), { recursive: true, mode: 0o700 });
      await writeFile(keptFile(home), JSON.stringify(ending), { mode: 0o600 });
      await writeFile(signInFile(home), JSON.stringify([...ofSignIn]), { mode: 0o600 });
    },
    /**
     * When the sign-in of these sites lapses by their own cookies. It is held by those that the sign-in brought and
     * that scripts cannot read, and it lasts as long as the longest of them: the short ones beside it are renewed
     * from that one. The marks that a site gives every visitor were there before, and count for nothing. Null:
     * none has a date.
     */
    async signInEndsAt(origins: readonly string[], now: Date): Promise<Date | null> {
      const all = await readAll(cdp);
      if (before !== null) {
        const stood = before;
        const brought = all.filter((cookie) => stood.get(keyOf(cookie)) !== stampOf(cookie)).map(keyOf);
        if (brought.length > 0) ofSignIn = new Set(brought);
        before = null;
      }
      const isKnown = all.some((cookie) => ofSignIn.has(keyOf(cookie)));
      const ends = all
        .filter((cookie) => !isKnown || ofSignIn.has(keyOf(cookie)))
        .filter((cookie) => cookie.httpOnly && !cookie.session && !noise.test(cookie.name))
        .filter((cookie) => belongs(cookie, origins))
        .map(({ expires }) => expires * 1000)
        // One that is gone within the hour is renewed at each visit, or belongs to a step of the sign-in.
        .filter((at) => at > now.getTime() + 3_600_000);
      if (ends.length === 0) return null;
      // Of a sign-in that nobody watched, the first end is the one that is safe.
      return new Date(isKnown ? Math.max(...ends) : Math.min(...ends));
    },
  };
}
export type Cookies = ReturnType<typeof createCookies>;
