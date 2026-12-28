import { z } from 'zod';
import type { FailedAnswer, ReadError } from '../../core/http.ts';
import { readOAuthError } from '../../core/oauth.ts';

/** Every address of the Graph API answers so. */
const graphSchema = z.object({
  error: z.object({
    message: z.string().optional(),
    code: z.number().optional(),
    error_subcode: z.number().optional(),
  }),
});
/** The exchange of a code answers in a form of its own. */
const exchangeSchema = z.object({ error_type: z.string(), error_message: z.string().optional() });

/** The numbers that all of Meta's APIs share. */
function kindOf(code: number, subcode: number | undefined, message: string): ReadError['kind'] {
  // The app's own id or secret.
  if (code === 101 || /client[ _]secret|validating application/i.test(message)) return 'app_refused';
  if (code === 190 || code === 102) return 'credential_refused';
  if (code === 10 || code === 368 || (code >= 200 && code <= 299)) return 'forbidden';
  if ([4, 17, 32, 613].includes(code)) return 'rate_limited';
  // The posts of 24 hours are used up.
  if (code === 9) return 'quota_spent';
  if (code === 1 || code === 2) return 'unavailable';
  if (code === 100 && subcode === 33) return 'not_found';
  return code === 100 ? 'invalid' : undefined;
}

export function readThreadsError(answer: FailedAnswer): ReadError | null {
  const graph = graphSchema.safeParse(answer.body);
  if (graph.success) {
    const { message = '', code, error_subcode } = graph.data.error;
    const kind = code === undefined ? undefined : kindOf(code, error_subcode, message);
    return {
      message,
      ...(code === undefined ? {} : { code: [code, error_subcode].filter(Boolean).join('/') }),
      ...(kind === undefined ? {} : { kind }),
    };
  }
  const exchange = exchangeSchema.safeParse(answer.body);
  if (exchange.success) {
    const { error_type, error_message = error_type } = exchange.data;
    const isApp = /client[ _](?:id|secret)|platform app|redirect_uri/i.test(error_message);
    return { code: error_type, message: error_message, kind: isApp ? 'app_refused' : 'credential_refused' };
  }
  return readOAuthError(answer);
}
