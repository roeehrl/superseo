/**
 * So that nothing is sent twice. Chapter 19 section 18, step 10.
 *
 * Every write has a key, such as the id of the placement. Before the provider is called, the key is
 * committed to `idempotency_keys`; after the answer, so is the answer. The same key again answers what the
 * first one did. When a program stopped in between, the row says that the write was started and not how it
 * ended, and the adapter's `repeat` says what may be done then.
 */
import { createHash } from 'node:crypto';
import type { PortCall } from '@superseo/api-contract/ports';
import { type JsonValue, json, type Trx } from '@superseo/db';
import { sql } from 'kysely';
import { z } from 'zod';

const heldSchema = z.discriminatedUnion('state', [
  z.object({
    state: z.literal('started'),
    started_at: z.string(),
    /** Until then the one who started it may still be at it. */
    until: z.string(),
  }),
  z.object({ state: z.literal('done'), answer: z.unknown() }),
]);

export interface WriteAt {
  /** The id of the connection, or the provider that is written to with none. */
  readonly owner: string;
  readonly method: string;
  readonly key: string;
  /** What is written. The same key with something else is a mistake of the caller. */
  readonly args: unknown;
}

export type Begun =
  | { readonly state: 'new' }
  | { readonly state: 'done'; readonly answer: unknown }
  /** Another call is at it now. */
  | { readonly state: 'running'; readonly until: Date }
  /** It was started and nobody knows how it ended. The key is this caller's now. */
  | { readonly state: 'open'; readonly since: Date }
  | { readonly state: 'other_content' };

/** Longer than a write may take. */
export const writeLeaseMs = 120_000;
/** A key counts for longer than any approval waits and any task is tried again. */
const keptMs = 180 * 24 * 3_600_000;

const canonical = (value: unknown): string =>
  JSON.stringify(value, (_, item: unknown) =>
    typeof item === 'object' && item !== null && !Array.isArray(item)
      ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => (a < b ? -1 : 1)))
      : item,
  ) ?? 'null';

const callerOf = ({ owner }: Pick<WriteAt, 'owner'>) => `connector:${owner}`;

/** In a transaction of its own, which commits before the provider is called. */
export async function beginWrite(call: PortCall<Trx>, at: WriteAt): Promise<Begun> {
  const now = call.clock.now();
  const started = (since: string) =>
    json({
      state: 'started',
      started_at: since,
      until: new Date(now.getTime() + writeLeaseMs).toISOString(),
    });
  const hash = createHash('sha256')
    .update(`${at.method} ${canonical(at.args)}`)
    .digest();
  const made = await call.trx
    .insertInto('idempotency_keys')
    .values({
      id: call.ids.next(),
      org_id: call.orgId,
      app: 'app',
      caller: callerOf(at),
      key: at.key,
      operation: at.method,
      body_hash: hash,
      answer: started(now.toISOString()),
      expires_at: new Date(now.getTime() + keptMs),
    })
    .onConflict((conflict) => conflict.constraint('idempotency_keys_key_key').doNothing())
    .returning('id')
    .executeTakeFirst();
  if (made !== undefined) return { state: 'new' };
  const row = await rowOf(call, at).select(['id', 'body_hash', 'answer']).forUpdate().executeTakeFirst();
  // Its first try was given up between the two statements.
  if (row === undefined) return beginWrite(call, at);
  if (!row.body_hash.equals(hash)) return { state: 'other_content' };
  const held = heldSchema.parse(row.answer);
  if (held.state === 'done') return { state: 'done', answer: held.answer };
  const until = new Date(held.until);
  if (until > now) return { state: 'running', until };
  await call.trx
    .updateTable('idempotency_keys')
    .set({ answer: started(held.started_at) })
    .where('id', '=', row.id)
    .execute();
  return { state: 'open', since: new Date(held.started_at) };
}

const rowOf = (call: PortCall<Trx>, at: Pick<WriteAt, 'owner' | 'key'>) =>
  call.trx
    .selectFrom('idempotency_keys')
    .where('org_id', '=', call.orgId)
    .where('app', '=', 'app')
    .where('caller', '=', callerOf(at))
    .where('key', '=', at.key);

/** The provider did it. */
export async function finishWrite(
  call: PortCall<Trx>,
  at: Pick<WriteAt, 'owner' | 'key'>,
  answer: unknown,
): Promise<void> {
  await call.trx
    .updateTable('idempotency_keys')
    .set({ answer: json({ state: 'done', answer: (answer ?? null) as JsonValue }) })
    .where('org_id', '=', call.orgId)
    .where('app', '=', 'app')
    .where('caller', '=', callerOf(at))
    .where('key', '=', at.key)
    .execute();
}

/** It surely did not happen: the key is free, and the same write may be asked for again. */
export async function forgetWrite(call: PortCall<Trx>, at: Pick<WriteAt, 'owner' | 'key'>): Promise<void> {
  await call.trx
    .deleteFrom('idempotency_keys')
    .where('org_id', '=', call.orgId)
    .where('app', '=', 'app')
    .where('caller', '=', callerOf(at))
    .where('key', '=', at.key)
    .where(sql<boolean>`answer ->> 'state' = 'started'`)
    .execute();
}

/** Nobody knows. The next call need not wait for the lease of this one. */
export async function leaveWriteOpen(call: PortCall<Trx>, at: Pick<WriteAt, 'owner' | 'key'>): Promise<void> {
  const row = await rowOf(call, at).select(['id', 'answer']).forUpdate().executeTakeFirst();
  if (row === undefined) return;
  const held = heldSchema.parse(row.answer);
  if (held.state === 'done') return;
  await call.trx
    .updateTable('idempotency_keys')
    .set({ answer: json({ ...held, until: call.clock.now().toISOString() }) })
    .where('id', '=', row.id)
    .execute();
}
