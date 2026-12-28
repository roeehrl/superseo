import contracts from '@superseo/api-contract/ops/main/draft';
import { actorsOf } from '../../actors.ts';
import { mainRoutes } from '../../declare.ts';
import { checkText } from '../../domain/tasks_drafts/check-text.ts';
import { summarizeDrafts } from '../../domain/tasks_drafts/draft-summary.ts';
import {
  draftOfVersion,
  findDraft,
  selectDrafts,
  showDraft,
  wholeDraft,
  writerOf,
} from '../../domain/tasks_drafts/drafts.ts';
import { saveDraft } from '../../domain/tasks_drafts/save-draft.ts';
import {
  discardDraft,
  overrideFlag,
  recheckDraft,
  wouldOverride,
} from '../../domain/tasks_drafts/settle-draft.ts';
import { mustBeThere } from '../../named.ts';
import { isAfter, readCursor, toPage } from '../../page.ts';

export default mainRoutes(contracts, {
  'draft.list': {
    async run(ctx, input) {
      await mustBeThere(ctx, input);
      const { product_id = ctx.productId } = input;
      let query = selectDrafts(ctx.trx, ctx.orgId).where(
        isAfter('drafts.created_at', 'drafts.id', readCursor(input.cursor)),
      );
      if (product_id !== null) query = query.where('drafts.product_id', '=', product_id);
      for (const name of ['venue_id', 'campaign_id', 'task_id', 'kind'] as const) {
        const value = input[name];
        if (value !== undefined) query = query.where(`drafts.${name}`, '=', value);
      }
      // What was dropped is not listed, unless it is asked for (21 section 6).
      query =
        input.states === undefined
          ? query.where('drafts.state', '!=', 'discarded')
          : query.where('drafts.state', 'in', input.states);
      const rows = await query
        .orderBy('drafts.created_at', 'desc')
        .orderBy('drafts.id', 'desc')
        .limit(input.limit + 1)
        .execute();
      const named = await actorsOf(ctx, rows.map(writerOf));
      return toPage(
        rows,
        input.limit,
        (row) => [row.created_at, row.id],
        (row) => showDraft(row, named),
      );
    },
  },

  'draft.get': {
    async run(ctx, { draft_id, draft_version_id }) {
      const id = draft_id ?? (await draftOfVersion(ctx, draft_version_id ?? ''));
      return wholeDraft(ctx, await findDraft(ctx, id));
    },
  },

  'draft.summary': { run: summarizeDrafts },
  'draft.check': { run: checkText },

  'draft.save': {
    async run(ctx, input) {
      return wholeDraft(ctx, await findDraft(ctx, await saveDraft(ctx, input)));
    },
  },

  'draft.recheck': {
    async run(ctx, { draft_id }) {
      await recheckDraft(ctx, await findDraft(ctx, draft_id, true));
      return wholeDraft(ctx, await findDraft(ctx, draft_id));
    },
  },

  'draft.check_override': {
    would: wouldOverride,
    async run(ctx, input) {
      return wholeDraft(ctx, await findDraft(ctx, await overrideFlag(ctx, input)));
    },
  },

  'draft.discard': {
    async run(ctx, { draft_id }) {
      await discardDraft(ctx, await findDraft(ctx, draft_id, true));
      return wholeDraft(ctx, await findDraft(ctx, draft_id));
    },
  },
});
