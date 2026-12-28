/**
 * IndexNow: tells the search engines that take part which addresses changed. Chapter 09 section 4.
 *
 * One address of the protocol passes a notice on to all of them. The proof that the site is ours is a file
 * on it that holds the key, so the key is public and no credential.
 *
 * https://www.indexnow.org/documentation and https://www.indexnow.org/faq
 */
import { z } from 'zod';
import { defineConnector, write } from '../../core/adapter.ts';
import { ConnectorError } from '../../core/errors.ts';
import { type FailedAnswer, type ReadError, readRetryAfter } from '../../core/http.ts';

const provider = 'indexnow';
const submitUrl = 'https://api.indexnow.org/indexnow';
/** An address is not sent again within 10 minutes, and neither is a notice that was too much. */
const pauseMs = 10 * 60_000;

const reasons: Readonly<Record<number, string>> = {
  403: 'The key file is not on the site, or does not hold this key',
  422: 'An address is not of this site, or the key does not have the right form',
};

function readError({ status, body }: FailedAnswer): ReadError | null {
  const parsed = z
    .object({
      errorCode: z.string().optional(),
      message: z.string().optional(),
      details: z.array(z.object({ message: z.string() })).nullish(),
    })
    .safeParse(body);
  const { errorCode, message, details } = parsed.success ? parsed.data : {};
  const words = reasons[status] ?? details?.[0]?.message ?? message;
  if (words === undefined && errorCode === undefined) return null;
  return {
    ...(words === undefined ? {} : { message: words }),
    ...(errorCode === undefined ? {} : { code: errorCode }),
  };
}

const address = z.url({ protocol: /^https?$/ });

const submission = z
  .strictObject({
    /** The host that all addresses are of, such as `www.shop.example`. */
    host: z.hostname().transform((host) => host.toLowerCase()),
    key: z.string().regex(/^[A-Za-z0-9-]{8,128}$/, 'A key has 8 to 128 letters, digits and dashes'),
    /** Left out: `https://<host>/<key>.txt`. A file deeper in the site covers only what is beside and under it. */
    key_location: address.optional(),
    urls: z.array(address).min(1).max(10_000),
  })
  .superRefine(({ host, key_location, urls }, check) => {
    const folder = key_location === undefined ? '/' : new URL('.', key_location).pathname;
    if (key_location !== undefined && new URL(key_location).hostname !== host) {
      check.addIssue({
        code: 'custom',
        path: ['key_location'],
        message: `The key file has to be on ${host}`,
      });
    }
    for (const [index, url] of urls.entries()) {
      const { hostname, pathname } = new URL(url);
      if (hostname !== host) {
        check.addIssue({
          code: 'custom',
          path: ['urls', index],
          message: `This is not an address of ${host}`,
        });
      } else if (!pathname.startsWith(folder)) {
        check.addIssue({
          code: 'custom',
          path: ['urls', index],
          message: `The key file covers ${folder} only`,
        });
      }
    }
  });

export default defineConnector({
  provider,
  hosts: ['api.indexnow.org', 'www.indexnow.org'],
  capabilities: ['urls.submit'],
  // Each engine has its own limit for a site and tells it to nobody. The real one is the pause above.
  limits: [{ name: 'submissions', scope: 'connection', amount: 30, per_ms: 60_000, burst: 5 }],
  credential_place: 'none',
  connect: { kind: 'none' },
  readError,
  /** The protocol has no call that only tries. Its list of the engines shows that it is there. */
  async check(context) {
    const { body } = await context.http.send({
      url: 'https://www.indexnow.org/searchengines.json',
      answer: z.record(z.string(), address),
    });
    return {
      capabilities: {
        'urls.submit':
          Object.keys(body).length > 0
            ? { state: 'works' }
            : { state: 'refused', reason: 'No search engine takes part in IndexNow any more' },
      },
      quota_used: null,
    };
  },
  reads: {},
  writes: {
    submit: write({
      args: submission,
      answer: z.strictObject({
        /** `received` means that and nothing more. `key_pending`: the key file is fetched first. */
        outcome: z.enum(['received', 'key_pending']),
        urls: z.int(),
      }),
      capability: 'urls.submit',
      // Sending it again at once is what the engines ask not to do.
      repeat: 'never',
      async run(context, { host, key, key_location, urls }) {
        const urlList = [...new Set(urls)];
        const { status, headers } = await context.http.send({
          method: 'POST',
          url: submitUrl,
          json: { host, key, ...(key_location === undefined ? {} : { keyLocation: key_location }), urlList },
          answer: 'nothing',
          // Read here: the client would try again after a second.
          also_ok: [429],
        });
        if (status === 429) {
          const now = context.clock.now();
          const earliest = now.getTime() + pauseMs;
          const asked = readRetryAfter(headers, now)?.getTime() ?? earliest;
          throw new ConnectorError('rate_limited', 'IndexNow was told of too many addresses of this site', {
            provider,
            status,
            retry_at: new Date(Math.max(asked, earliest)),
          });
        }
        return { outcome: status === 202 ? 'key_pending' : 'received', urls: urlList.length };
      },
    }),
  },
});
