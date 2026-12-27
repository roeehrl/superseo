/**
 * How dev.to is spoken to. Chapter 04 section 4: the author's own API key, which has no narrower form.
 *
 * https://developers.forem.com/api/v1
 * dev.to runs Forem, whose source says what its description leaves out, such as the limits and the errors:
 * https://github.com/forem/forem
 */
import { z } from 'zod';
import type { ConnectorContext, KeyConnect } from '../../core/adapter.ts';
import type { FailedAnswer, OutgoingRequest, ReadError } from '../../core/http.ts';

export const provider = 'dev_to';
export const site = 'https://dev.to';
export const api = `${site}/api`;

const credentialSchema = z.object({ api_key: z.string().trim().min(1) });

export function authorize({ credential }: ConnectorContext, { headers }: OutgoingRequest): void {
  headers.set('api-key', credentialSchema.parse(credential).api_key);
  // Without this it answers in the words of the API before this one.
  headers.set('accept', 'application/vnd.forem.api-v1+json');
}

/** Its status says the kind. A validation that failed says in `error` what is wrong with the article. */
export function readError({ body }: FailedAnswer): ReadError | null {
  const parsed = z.object({ error: z.string().min(1) }).safeParse(body);
  return parsed.success ? { message: parsed.data.error } : null;
}

const userSchema = z.object({
  id: z.int(),
  username: z.string().min(1),
  name: z.string(),
  summary: z.string().nullish(),
  /** A day in words: `Dec 27, 2015`. */
  joined_at: z.string(),
  followers_count: z.int().optional(),
});

/** The author whose key it is. */
export async function readMe(context: ConnectorContext) {
  const { body } = await context.http.send({ url: `${api}/users/me`, answer: userSchema });
  const joined = Date.parse(`${body.joined_at} UTC`);
  return {
    ref: String(body.id),
    handle: body.username,
    name: body.name || null,
    description: body.summary ?? '',
    url: `${site}/${body.username}`,
    /** The day, at its beginning. */
    created_at: Number.isNaN(joined) ? null : new Date(joined).toISOString(),
    /** Null where dev.to does not say it. */
    followers: body.followers_count ?? null,
  };
}

export const connect: KeyConnect = {
  kind: 'key',
  fields: [{ name: 'api_key', label: 'API key', secret: true, required: true }],
  async accept(context, { values, can_write }) {
    const me = await readMe(context);
    return {
      credential: credentialSchema.parse(values),
      expires_at: null,
      ends_at: null,
      external_id: me.ref,
      external_name: `@${me.handle}`,
      scopes: [],
      can_write,
      resources: [],
    };
  },
};
