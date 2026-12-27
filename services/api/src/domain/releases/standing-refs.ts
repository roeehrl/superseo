/** Standing approvals as another record names them: the kind, and the scope in one sentence. */
import type { StandingKind } from '@superseo/api-contract/manifest/standing-kinds';
import type { ReadContext } from '../../context.ts';
import type { StandingRow } from '../release/index.ts';
import { type Names, namesOf, type Pointing } from './names.ts';
import { campaignOf, sentenceOf } from './scope-words.ts';

export interface StandingRef {
  readonly id: string;
  readonly kind: StandingKind;
  readonly sentence: string;
}

export const pointingOf = (row: StandingRow): Pointing => ({
  product_id: row.product_id,
  venue_id: row.venue_id,
  account_id: row.account_id,
  mailbox_id: row.mailbox_id,
  campaign_id: campaignOf(row.scope),
});

export const sentenceFor = (row: StandingRow, names: Names): string =>
  sentenceOf(row.kind as StandingKind, row.scope, {
    product: names.product?.name ?? 'a product that is gone',
    place: names.place?.name ?? null,
    from: names.account?.handle ?? names.mailbox?.address ?? null,
  });

export async function refsOfRows(
  ctx: ReadContext,
  rows: readonly StandingRow[],
): Promise<ReadonlyMap<string, StandingRef>> {
  const names = await namesOf(ctx, rows.map(pointingOf));
  return new Map(
    rows.map((row) => [
      row.id,
      { id: row.id, kind: row.kind as StandingKind, sentence: sentenceFor(row, names(pointingOf(row))) },
    ]),
  );
}

export async function standingRefs(
  ctx: ReadContext,
  ids: readonly string[],
): Promise<ReadonlyMap<string, StandingRef>> {
  if (ids.length === 0) return new Map();
  const rows = await ctx.trx
    .selectFrom('standing_approvals')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('id', 'in', [...ids])
    .execute();
  return refsOfRows(ctx, rows);
}
