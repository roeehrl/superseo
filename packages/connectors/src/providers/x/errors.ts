import { z } from 'zod';
import type { FailedAnswer, ReadError } from '../../core/http.ts';

/** The token endpoint answers in the form of RFC 6749. */
const oauthSchema = z.object({ error: z.string(), error_description: z.string().optional() });
/** Everything else answers with a problem (RFC 9457), whose type is an address that ends in its name. */
const problemSchema = z.object({
  type: z.string().optional(),
  title: z.string().optional(),
  detail: z.string().optional(),
});

const kinds: Readonly<Record<string, ReadError['kind']>> = {
  // The credit is the customer's, and comes back when they add some or the month ends.
  'credits-depleted': 'quota_spent',
  'spend-cap-reached': 'quota_spent',
  'usage-capped': 'quota_spent',
  'missing-scopes': 'forbidden',
  'client-forbidden': 'forbidden',
  'unsupported-authentication': 'forbidden',
  'user-suspended': 'forbidden',
  'resource-not-found': 'not_found',
  'invalid-request': 'invalid',
};

/** X gives `retry-after`, and always the second at which the window begins again. */
function windowEnd(headers: Headers): Date | null {
  const seconds = Number(headers.get('x-rate-limit-reset') ?? '');
  return seconds > 0 && !headers.has('retry-after') ? new Date(seconds * 1000) : null;
}

export function readXError({ status, headers, body }: FailedAnswer): ReadError | null {
  const oauth = oauthSchema.safeParse(body);
  if (oauth.success) {
    const { error, error_description } = oauth.data;
    // The app at X is the customer's own, so a refused app is a refused credential like a refused token.
    // A refresh token that was used already is answered with `invalid_request`.
    const refused = [
      'invalid_grant',
      'invalid_request',
      'invalid_client',
      'unauthorized_client',
      'invalid_token',
    ].includes(error);
    return {
      code: error,
      message: error_description ?? error,
      ...(refused && status < 500 ? { kind: 'credential_refused' as const } : {}),
    };
  }
  const parsed = problemSchema.safeParse(body);
  const { type, title, detail } = parsed.success ? parsed.data : {};
  const code = type?.split('/').at(-1);
  const retryAt = status === 429 ? windowEnd(headers) : null;
  const more = {
    ...(code === undefined || code === 'about:blank' ? {} : { code }),
    ...(detail === undefined && title === undefined ? {} : { message: detail ?? title ?? '' }),
    ...(retryAt === null ? {} : { retry_at: retryAt }),
  };
  const kind = code === undefined ? undefined : kinds[code];
  // Whatever its status is: a spent credit does not come back with the next window.
  if (status === 402 || kind === 'quota_spent') return { ...more, kind: 'quota_spent' };
  if (status === 401 || status === 429 || status >= 500) return more;
  if (code === 'not-authorized-for-resource') {
    // A list of allowed addresses at the customer's developer account, or a post that is not public.
    return { ...more, kind: /\bIP\b/.test(detail ?? '') ? 'forbidden' : 'not_found' };
  }
  if (kind !== undefined) return { ...more, kind };
  // X answers 403 with words alone when it refuses one post: a duplicate, or a reply to somebody who did
  // not mention the account. The credential is good, and the next post may go out.
  if (status === 403 && detail !== undefined) return { ...more, kind: 'invalid' };
  return more;
}
