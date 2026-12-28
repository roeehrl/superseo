/** What a failed write at a provider means for the item that was sent. Chapter 19 section 18, chapter 25 section 6. */
import { ConnectorError, type ConnectorErrorKind } from '@superseo/connectors';
import type { Trx } from '@superseo/db';
import { sql } from 'kysely';
import { type Later, later } from '../define.ts';

/** Nothing was refused: the provider, its limit, a pause or a switch holds it for now. */
const passes: ReadonlySet<ConnectorErrorKind> = new Set([
  'rate_limited',
  'quota_spent',
  'unavailable',
  'timeout',
  'in_progress',
  'paused',
  'connector_off',
]);

export type Failed =
  | { readonly is: 'waiting'; readonly until: Later }
  /** The provider will answer the same again. Its words are for a person. */
  | { readonly is: 'refused'; readonly reason: string }
  /** It may be there or not, and the provider cannot be asked. */
  | { readonly is: 'unknown'; readonly reason: string };

/** How long it waits where the provider named no time. */
const waitsMs = 10 * 60_000;

/** An error that is no answer of a provider is a fault of ours, and is thrown on. */
export function failedAs(error: unknown, now: Date): Failed {
  if (!(error instanceof ConnectorError) || error.kind === 'cancelled') throw error;
  const { kind, message, retry_at } = error;
  if (kind === 'unknown_outcome') return { is: 'unknown', reason: message };
  // An answer without its form says nothing of what became of it. The next try looks first.
  if (kind === 'unexpected_answer') throw error;
  if (passes.has(kind)) {
    const at = retry_at !== null && retry_at > now ? retry_at : new Date(now.getTime() + waitsMs);
    return { is: 'waiting', until: later(at, message) };
  }
  return { is: 'refused', reason: message };
}

/** What the connector host kept of the writes of an item. */
export interface Written {
  /** `done`: the write under the key itself was answered, and `answer` is what it said. */
  readonly state: 'none' | 'started' | 'done';
  readonly answer?: unknown;
  /** When the first of them began. */
  readonly since: Date | null;
}

/** Reads the write under a key, and those of its steps (`<key>:<step>`). */
export async function writtenUnder(trx: Trx, orgId: string, key: string): Promise<Written> {
  const { rows } = await sql<{ key: string; state: string; answer: unknown; created_at: Date }>`
    select key, answer ->> 'state' as state, answer -> 'answer' as answer, created_at from idempotency_keys
    where org_id = ${orgId} and caller like 'connector:%' and (key = ${key} or starts_with(key, ${`${key}:`}))
    order by created_at`.execute(trx);
  const since = rows[0]?.created_at ?? null;
  const own = rows.find((row) => row.key === key && row.state === 'done');
  if (own !== undefined) return { state: 'done', answer: own.answer, since };
  return { state: rows.length === 0 ? 'none' : 'started', since };
}
