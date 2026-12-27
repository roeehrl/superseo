/** The records that a plan item, a campaign and a revision point at, with their names. */
import type { ReadContext } from '../../context.ts';
import { zoneOf } from '../release/slots.ts';
import { localTime } from '../release/zone.ts';

export const present = (ids: readonly (string | null | undefined)[]): string[] => [
  ...new Set(ids.filter((id) => typeof id === 'string')),
];

/** Reads the rows behind these ids of the organization at once, by their id. */
export async function byIds<Row extends { readonly id: string }>(
  ids: readonly (string | null | undefined)[],
  read: (ids: string[]) => Promise<readonly Row[]>,
): Promise<ReadonlyMap<string, Row>> {
  const wanted = present(ids);
  return new Map((wanted.length === 0 ? [] : await read(wanted)).map((row) => [row.id, row]));
}

/** The day of the organization. */
export const todayOf = async (ctx: ReadContext): Promise<string> =>
  localTime(ctx.now, await zoneOf(ctx.trx, ctx.orgId)).date;

/** The newest chat thread about each record that the caller may read, by the record's id. */
export async function threadsOf(
  ctx: ReadContext,
  kind: 'plan_item' | 'campaign' | 'revision',
  ids: readonly string[],
): Promise<ReadonlyMap<string, string>> {
  if (ids.length === 0) return new Map();
  const rows = await ctx.trx
    .selectFrom('chat_threads')
    .select(['id', 'anchor_id'])
    .where('org_id', '=', ctx.orgId)
    .where('anchor_kind', '=', kind)
    .where('anchor_id', 'in', [...ids])
    .orderBy('created_at')
    .orderBy('id')
    .execute();
  return new Map(rows.flatMap(({ id, anchor_id }) => (anchor_id === null ? [] : [[anchor_id, id]])));
}
