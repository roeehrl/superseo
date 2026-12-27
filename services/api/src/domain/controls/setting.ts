/** One row of `platform_settings`, as `plan.save`, `level.default_set` and `abuse.limit_set` change it. */
import { type JsonObject, json } from '@superseo/db';
import { sql } from 'kysely';
import type { ReadContext, WriteContext } from '../../context.ts';

/** One change of a setting at a time. It may have no row yet, so the row itself cannot be locked. */
export async function lockSetting(ctx: ReadContext, key: string): Promise<void> {
  await sql`select pg_advisory_xact_lock(hashtextextended(${key}, 0))`.execute(ctx.trx);
}

/** Answers the id of the row. */
export async function saveSetting(ctx: WriteContext, key: string, value: object): Promise<string> {
  const set = { value: json(value as JsonObject), changed_by: ctx.who.identity_id, changed_at: ctx.now };
  const { id } = await ctx.trx
    .insertInto('platform_settings')
    .values({ key, ...set })
    .onConflict((conflict) => conflict.column('key').doUpdateSet(set))
    .returning('id')
    .executeTakeFirstOrThrow();
  return id;
}
