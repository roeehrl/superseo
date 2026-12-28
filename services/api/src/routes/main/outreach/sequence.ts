/** Reading, making and changing sequences. Chapter 14 section 6, chapter 21 section 12. */
import { sequenceStateSchema } from '@superseo/api-contract/manifest/machines/sequence';
import { refuse } from '@superseo/api-contract/ops';
import contracts from '@superseo/api-contract/ops/main/outreach';
import { mainPart } from '../../../declare.ts';
import {
  changeSequence,
  findSequence,
  makeSequence,
  sequenceDetail,
  showSequences,
  writerOf,
} from '../../../domain/outreach/index.ts';
import { mustBeThere } from '../../../named.ts';
import { isAfter, readCursor, toPage } from '../../../page.ts';

export const sequences = mainPart(contracts, {
  'outreach.sequence_list': {
    async run(ctx, input) {
      await mustBeThere(ctx, input);
      const product = input.product_id ?? ctx.productId;
      let mine = ctx.trx.selectFrom('sequences').where('org_id', '=', ctx.orgId);
      if (product !== null) mine = mine.where('product_id', '=', product);
      if (input.campaign_id !== undefined) mine = mine.where('campaign_id', '=', input.campaign_id);
      if (input.mailbox_id !== undefined) mine = mine.where('mailbox_id', '=', input.mailbox_id);
      const counts = await mine
        .select(({ fn }) => ['state', fn.countAll<string>().as('count')])
        .groupBy('state')
        .execute();
      let query = mine.selectAll();
      if (input.states !== undefined) query = query.where('state', 'in', input.states);
      const rows = await query
        .where(isAfter('created_at', 'id', readCursor(input.cursor)))
        .orderBy('created_at', 'desc')
        .orderBy('id', 'desc')
        .limit(input.limit + 1)
        .execute();
      const shown = new Map((await showSequences(ctx, rows)).map((sequence) => [sequence.id, sequence]));
      return {
        ...toPage(
          rows,
          input.limit,
          (row) => [row.created_at, row.id],
          (row) => shown.get(row.id) as NonNullable<ReturnType<typeof shown.get>>,
        ),
        by_state: Object.fromEntries(
          sequenceStateSchema.options.map((state) => [
            state,
            Number(counts.find((row) => row.state === state)?.count ?? 0),
          ]),
        ) as Record<(typeof sequenceStateSchema.options)[number], number>,
      };
    },
  },

  'outreach.sequence_get': {
    run: async (ctx, input) => sequenceDetail(ctx, await findSequence(ctx, input.sequence_id)),
  },

  'outreach.sequence_create': {
    async run(ctx, { run_id, ...given }) {
      const writer = await writerOf(ctx, given.product_id, run_id);
      const id = await makeSequence(ctx, given, writer);
      return sequenceDetail(ctx, await findSequence(ctx, id));
    },
  },

  'outreach.sequence_update': {
    async run(ctx, { sequence_id, run_id, ...given }) {
      if (Object.values(given).every((value) => value === undefined)) {
        throw refuse.invalid('sequence_id', 'Give at least one thing to change.');
      }
      const row = await findSequence(ctx, sequence_id, true);
      const writer = await writerOf(ctx, row.product_id, run_id);
      const changed = await changeSequence(ctx, row, given, writer);
      return { sequence: await sequenceDetail(ctx, await findSequence(ctx, row.id)), ...changed };
    },
  },
});
