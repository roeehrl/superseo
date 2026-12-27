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
    },
    /**
     * When the sign-in of these sites lapses by their own cookies: the first end among those that scripts cannot
     * read, which is where a sign-in is kept. Null: none has a date.
     */
    async signInEndsAt(origins: readonly string[], now: Date): Promise<Date | null> {
      const ends = (await readAll(cdp))
        .filter((cookie) => cookie.httpOnly && !cookie.session && !noise.test(cookie.name))
        .filter((cookie) => belongs(cookie, origins))
        .map(({ expires }) => expires * 1000)
        // One that is gone within the hour is renewed at each visit, or belongs to a step of the sign-in.
        .filter((at) => at > now.getTime() + 3_600_000);
      return ends.length === 0 ? null : new Date(Math.min(...ends));
    },
  };
}
export type Cookies = ReturnType<typeof createCookies>;
