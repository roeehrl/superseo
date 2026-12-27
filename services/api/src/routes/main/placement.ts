import contracts from '@superseo/api-contract/ops/main/placement';
import { mainRoutes } from '../../declare.ts';
import {
  askForCheck,
  exportPlacements,
  filterPlacements,
  findPlacement,
  placementNow,
  recordPlacement,
  recordRemoval,
  retrySend,
  selectAllReplies,
  showPlacements,
  showReply,
  summarize,
  verifyPlacement,
  wholePlacement,
  wouldRetry,
} from '../../domain/placements/index.ts';
import { mustBeThere } from '../../named.ts';
import { isAfter, readCursor, toPage } from '../../page.ts';

export default mainRoutes(contracts, {
  'placement.list': {
    async run(ctx, { cursor, limit, ...filter }) {
      const after = readCursor(cursor);
      const rows = await (await filterPlacements(ctx, filter))
        .where(isAfter('placements.posted_at', 'placements.id', after))
        .orderBy('placements.posted_at', 'desc')
        .orderBy('placements.id', 'desc')
        .limit(limit + 1)
        .execute();
      const whole = after === undefined ? await summarize(ctx, filter) : null;
      const show = await showPlacements(ctx, rows, whole?.counts);
      return {
        ...toPage(rows, limit, (row) => [row.posted_at, row.id], show),
        summary: whole?.summary ?? null,
      };
    },
  },

  'placement.get': {
    async run(ctx, { placement_id }) {
      return wholePlacement(ctx, await findPlacement(ctx, placement_id));
    },
  },

  'placement.record': {
    async run(ctx, input) {
      const { id, over_pace, tasks_held } = await recordPlacement(ctx, input);
      return { ...(await placementNow(ctx, id)), over_pace, tasks_held };
    },
  },

  'placement.verify': {
    async run(ctx, input) {
      await verifyPlacement(ctx, input);
      return placementNow(ctx, input.placement_id);
    },
  },

  'placement.check': {
    async run(ctx, { placement_id }) {
      const row = await askForCheck(ctx, placement_id);
      ctx.show({ placement: row.id });
      return {
        placement_id: row.id,
        state: row.state as 'recorded' | 'live' | 'not_found' | 'removed',
        asked_at: ctx.now,
        last_checked_at: row.last_checked_at,
        next_check_at: row.next_check_at,
      };
    },
  },

  'placement.removal_record': {
    async run(ctx, input) {
      const done = await recordRemoval(ctx, input);
      return { ...(await placementNow(ctx, input.placement_id)), ...done };
    },
  },

  'placement.send_retry': { would: wouldRetry, run: retrySend },

  'placement.reply_list': {
    async run(ctx, input) {
      await mustBeThere(ctx, input);
      const { product_id = ctx.productId, placement_id, kinds, states } = input;
      if (placement_id !== undefined) await findPlacement(ctx, placement_id);
      let query = selectAllReplies(ctx).where(
        isAfter('opportunities.seen_at', 'opportunities.id', readCursor(input.cursor)),
      );
      if (placement_id !== undefined) query = query.where('opportunities.placement_id', '=', placement_id);
      if (product_id !== null) query = query.where('placements.product_id', '=', product_id);
      if (kinds !== undefined) query = query.where('opportunities.reply_kind', 'in', kinds);
      if (states !== undefined) query = query.where('opportunities.state', 'in', states);
      const rows = await query
        .orderBy('opportunities.seen_at', 'desc')
        .orderBy('opportunities.id', 'desc')
        .limit(input.limit + 1)
        .execute();
      return toPage(
        rows,
        input.limit,
        (row) => [row.seen_at, row.id],
        (row) => showReply(ctx, row),
      );
    },
  },

  'placement.export': { run: exportPlacements },
});
