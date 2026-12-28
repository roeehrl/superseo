import { z } from 'zod';
import type { FailedAnswer, ReadError } from '../../core/http.ts';
import { readOAuthError } from '../../core/oauth.ts';

const errorSchema = z.object({
  message: z.string().optional(),
  code: z.string().optional(),
  serviceErrorCode: z.number().optional(),
});

/** LinkedIn counts a day's calls until midnight in UTC, and says so with no `retry-after`. */
function midnightAfter(headers: Headers): Date | null {
  const now = Date.parse(headers.get('date') ?? '');
  if (!Number.isFinite(now)) return null;
  const day = 24 * 3_600_000;
  return new Date((Math.floor(now / day) + 1) * day);
}

export function readLinkedInError(answer: FailedAnswer): ReadError | null {
  const oauth = readOAuthError(answer);
  if (oauth !== null) {
    // An ended refresh token and a used code are both an `invalid_request`, and only the words tell.
    const ended = /refresh token|authorization (?:code|grant)/i.test(oauth.message ?? '');
    if (oauth.code === 'invalid_request' && ended) return { ...oauth, kind: 'credential_refused' };
    if (oauth.code === 'invalid_redirect_uri') return { ...oauth, kind: 'app_refused' };
    return oauth;
  }
  const parsed = errorSchema.safeParse(answer.body);
  if (!parsed.success) return null;
  const { message, code, serviceErrorCode } = parsed.data;
  const name = code ?? serviceErrorCode?.toString();
  const more = {
    ...(name === undefined ? {} : { code: name }),
    ...(message === undefined ? {} : { message }),
  };
  // The version of the API that this adapter asks for has ended: ours to mend, and no fault of the member.
  if (answer.status === 426) return { ...more, kind: 'app_refused' };
  if (answer.status === 429 && /limit for calls to this resource/i.test(message ?? '')) {
    const retry_at = midnightAfter(answer.headers);
    return { ...more, kind: 'quota_spent', ...(retry_at === null ? {} : { retry_at }) };
  }
  return more;
}
