/** The rows of `platform_settings` that this area reads and writes. Chapter 27 section 18. */
import type { JsonObject, Trx } from '@superseo/db';
import { type RawBuilder, sql } from 'kysely';
import type { WriteContext } from '../../context.ts';

export const readSetting = async (trx: Trx, key: string) =>
  trx
    .selectFrom('platform_settings')
    .select(['id', 'value', 'changed_by', 'changed_at'])
    .where('key', '=', key)
    .executeTakeFirst();

/** Two people who change one setting at once wait for each other. Call it before the setting is read. */
export async function holdSetting({ trx }: Pick<WriteContext, 'trx'>, key: string): Promise<void> {
  await sql`select pg_advisory_xact_lock(hashtextextended(${`setting ${key}`}, 0))`.execute(trx);
}

/** Answers the id of the row, which the event and the audit row name. */
export async function writeSetting(
  ctx: WriteContext,
  key: string,
  value: RawBuilder<JsonObject>,
): Promise<string> {
  const changed = { value, changed_by: ctx.who.identity_id, changed_at: ctx.now };
  const { id } = await ctx.trx
    .insertInto('platform_settings')
    .values({ id: ctx.ids.next(), key, ...changed })
    .onConflict((conflict) => conflict.column('key').doUpdateSet(changed))
    .returning('id')
    .executeTakeFirstOrThrow();
  return id;
}
