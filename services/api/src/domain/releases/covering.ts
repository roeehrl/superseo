/** Which standing approval that nobody gave yet would cover an item. Chapter 18a section 8.2. */
import { standingKind } from '@superseo/api-contract/manifest/standing-kinds';
import type { ReadContext } from '../../context.ts';
import { type AboutItem, type ItemFacts, readFacts } from '../release/facts.ts';
import type { ApprovalRow, StandingRow } from '../release/index.ts';
import { isInside, mayBeReleased, neverInside } from '../release/inside.ts';
import { aboutRow } from '../release/rows.ts';

const day = 86_400_000;

/** The row as it would be if it had been given: it works at the moment that is asked about. */
export const asGiven = (row: StandingRow, at: Date): StandingRow => ({
  ...row,
  starts_at: at,
  ends_at: new Date(Math.max(row.ends_at.getTime(), at.getTime() + day)),
});

/** What the columns say already, before any record behind the item is read. */
export const couldCover = (row: StandingRow, item: AboutItem): boolean =>
  item.standing_kind !== null &&
  row.kind === item.standing_kind &&
  row.product_id === item.product_id &&
  row.account_id === item.account_id &&
  row.mailbox_id === item.mailbox_id &&
  row.route === item.route &&
  (!standingKind(item.standing_kind).names_venue || row.venue_id === item.venue_id);

/** Whether the item is inside the scope, were it given at `at`. */
export const wouldCover = async (
  ctx: ReadContext,
  row: StandingRow,
  item: AboutItem,
  facts: ItemFacts,
  at: Date = ctx.now,
): Promise<boolean> =>
  neverInside(item, facts) === null &&
  (await isInside(ctx.trx, ctx.orgId, asGiven(row, at), item, facts, at));

/** A person who was written to by one of these emails was new to it then. */
export const asBefore = (facts: ItemFacts): ItemFacts => ({
  ...facts,
  people: facts.people.map((person) => ({ ...person, last_written_at: null, stage: 'qualified' })),
});

/** For each request that waits, the proposed standing approval that would cover it. By the id of the request. */
export async function proposedFor(
  ctx: ReadContext,
  requests: readonly ApprovalRow[],
): Promise<ReadonlyMap<string, StandingRow>> {
  const found = new Map<string, StandingRow>();
  const waiting = requests.filter(
    ({ state, kind, operation }) => state === 'pending' && kind === 'item' && mayBeReleased(operation),
  );
  if (waiting.length === 0) return found;
  const proposed = await ctx.trx
    .selectFrom('standing_approvals')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('state', '=', 'proposed')
    .orderBy('created_at', 'desc')
    .orderBy('id')
    .execute();
  for (const request of waiting) {
    const item = aboutRow(request);
    const near = proposed.filter((row) => couldCover(row, item));
    if (near.length === 0) continue;
    const facts = await readFacts(ctx.trx, ctx.orgId, item);
    for (const row of near) {
      if (await wouldCover(ctx, row, item, facts)) {
        found.set(request.id, row);
        break;
      }
    }
  }
  return found;
}
