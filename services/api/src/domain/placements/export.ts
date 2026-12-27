/** `placement.export`: what `placement.list` shows, one row for each placement. Chapter 18a section 11.2. */
import type { ReadContext } from '../../context.ts';
import { type FileColumn, mostRowsInFile, rowsAsFile } from '../org_data/rows-file.ts';
import { filterPlacements, type PlacementFilter, type ShownPlacement, showPlacements } from './placements.ts';

const columns: readonly FileColumn<ShownPlacement>[] = [
  { key: 'id', of: ({ id }) => id },
  { key: 'posted_at', of: ({ posted_at }) => posted_at },
  { key: 'product', of: ({ product }) => product?.name },
  { key: 'network', of: ({ place }) => place.network },
  { key: 'place', of: ({ place }) => place.name },
  { key: 'title', of: ({ title }) => title },
  { key: 'url', of: ({ url }) => url },
  { key: 'state', of: ({ state }) => state },
  { key: 'route', of: ({ route }) => route },
  { key: 'released', of: ({ released }) => released.how },
  { key: 'approval_id', of: ({ released }) => released.approval_id },
  { key: 'standing_approval_id', of: ({ released }) => released.standing_approval?.id },
  { key: 'account', of: ({ account }) => account?.handle },
  { key: 'posted_by', of: ({ posted_by }) => posted_by?.name },
  { key: 'campaign', of: ({ campaign }) => campaign?.name },
  { key: 'task_id', of: ({ task_id }) => task_id },
  { key: 'task_kind', of: ({ task_kind }) => task_kind },
  { key: 'is_promotional', of: ({ is_promotional }) => is_promotional },
  { key: 'verified_by', of: ({ verified_by }) => verified_by },
  { key: 'live_verified_at', of: ({ live_verified_at }) => live_verified_at },
  { key: 'last_checked_at', of: ({ last_checked_at }) => last_checked_at },
  { key: 'differs_from_approved', of: ({ differs_from_approved }) => differs_from_approved },
  { key: 'removed_at', of: ({ removed }) => removed?.at },
  { key: 'removed_by_whom', of: ({ removed }) => removed?.by_whom },
  { key: 'removed_reason', of: ({ removed }) => removed?.reason },
  { key: 'removed_rule', of: ({ removed }) => removed?.rule },
  { key: 'link_tag', of: ({ link }) => link?.tag },
  { key: 'link_url', of: ({ link }) => link?.url },
  { key: 'clicks', of: ({ clicks }) => clicks.value },
  { key: 'clicks_counted_by', of: ({ clicks }) => clicks.counted_by },
  // An empty cell of `clicks` is no zero, and this says why it is empty.
  { key: 'clicks_why_none', of: ({ clicks }) => clicks.why_none },
  { key: 'conversations', of: ({ conversations }) => conversations },
];

export async function exportPlacements(
  ctx: ReadContext,
  { format, ...filter }: PlacementFilter & { readonly format: 'csv' | 'json' },
) {
  const rows = await (await filterPlacements(ctx, filter))
    .orderBy('placements.posted_at', 'desc')
    .orderBy('placements.id', 'desc')
    .limit(mostRowsInFile + 1)
    .execute();
  const show = await showPlacements(ctx, rows);
  return rowsAsFile(ctx, { name: 'placements', format, columns, rows: rows.map(show) });
}
