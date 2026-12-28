/** The release of a sequence, and its life after that. Chapter 14 sections 6.4 to 6.7, chapter 21 section 12. */

import { refuse } from '@superseo/api-contract/ops';
import contracts, { sequencePayloadSchema } from '@superseo/api-contract/ops/main/outreach';
import type { ReadContext } from '../../../context.ts';
import { mainPart, person } from '../../../declare.ts';
import {
  askStart,
  deleteSequence,
  findSequence,
  mayBeDeleted,
  planToResume,
  previewSequence,
  resumeSequence,
  showOne,
  startActsOn,
  startSequence,
  stopSequence,
} from '../../../domain/outreach/index.ts';

async function toStop(ctx: ReadContext, id: string, lock = false) {
  const row = await findSequence(ctx, id, lock);
  if (row.state === 'running' || row.state === 'paused' || row.state === 'paused_itself') return row;
  if (row.state === 'finished' || row.state === 'stopped') {
    throw refuse.state(row.state, 'It has ended already.', 'outreach.sequence_get');
  }
  throw refuse.state(
    row.state.replaceAll('_', ' '),
    'Nothing of it is on its way. Take its people out, or delete it if it was never released.',
    'outreach.sequence_remove',
  );
}

export const release = mainPart(contracts, {
  'outreach.sequence_preview': {
    run: async (ctx, input) => previewSequence(ctx, await findSequence(ctx, input.sequence_id)),
  },

  'outreach.sequence_start': person({
    payload: sequencePayloadSchema,
    acts_on: (ctx, input: { sequence_id: string }) => startActsOn(ctx, input.sequence_id),
    request: askStart,
    run: startSequence,
  }),

  'outreach.sequence_pause': {
    async run(ctx, input) {
      const row = await findSequence(ctx, input.sequence_id, true);
      if (row.state === 'paused') ctx.unchanged();
      else {
        await ctx.transition({ table: 'sequences', id: row.id, from: ['running'], to: 'paused' });
      }
      return showOne(ctx, row.id);
    },
  },

  'outreach.sequence_resume': {
    async would(ctx, input) {
      const row = await findSequence(ctx, input.sequence_id);
      const { sends } = await planToResume(ctx, row);
      return {
        what: `"${row.name}" goes on inside the same release, with ${sends.length} emails left. Nothing is caught up.`,
      };
    },
    run: async (ctx, input) => resumeSequence(ctx, await findSequence(ctx, input.sequence_id, true)),
  },

  'outreach.sequence_stop': {
    async would(ctx, input) {
      const row = await toStop(ctx, input.sequence_id);
      const { count } = await ctx.trx
        .selectFrom('sequence_messages')
        .select(({ fn }) => fn.countAll<string>().as('count'))
        .where('org_id', '=', ctx.orgId)
        .where('sequence_id', '=', row.id)
        .where('state', '=', 'planned')
        .executeTakeFirstOrThrow();
      return { what: `"${row.name}" ends for good, and its ${count} unsent emails are cancelled.` };
    },
    run: async (ctx, input) => stopSequence(ctx, await toStop(ctx, input.sequence_id, true)),
  },

  'outreach.sequence_delete': {
    async would(ctx, input) {
      const row = await findSequence(ctx, input.sequence_id);
      mayBeDeleted(row);
      return { what: `"${row.name}" is deleted with its texts. Its people stay in Leads.` };
    },
    run: async (ctx, input) => deleteSequence(ctx, await findSequence(ctx, input.sequence_id, true)),
  },
});
