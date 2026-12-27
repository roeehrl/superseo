/** The answer to a reply: written, asked for and sent. Chapter 14 sections 8.3 to 8.5. */
import contracts, { answerPayloadSchema } from '@superseo/api-contract/ops/main/thread';
import { mainPart, person } from '../../../declare.ts';
import {
  answerActsOn,
  answerOuting,
  askAnswer,
  costOfOutreach,
  findThread,
  saveAnswer,
  sendAnswer,
  showThread,
  startOutreach,
} from '../../../domain/leads/index.ts';
import { findProduct, mustBeInUse } from '../../../domain/products/index.ts';

export const answering = mainPart(contracts, {
  'thread.reply_draft': {
    async acts_on(ctx, input) {
      const found = await findThread(ctx, input.thread_id);
      const about = {
        product_id: found.product_id,
        lead_ids: [found.row.lead_id],
        record: { kind: 'mail_thread', id: found.row.id },
      };
      if (input.body !== undefined) return { ...about, cost_micros: 0 };
      const { running, outing } = await answerOuting(ctx, found, input.note);
      return { ...about, cost_micros: running === null ? await costOfOutreach(ctx, outing) : 0 };
    },
    async run(ctx, { body, ...input }) {
      // The lock makes the second of two that come at once see the run or the text of the first.
      const found = await findThread(ctx, input.thread_id, true);
      const { row, product_id } = found;
      const done = async (details: Readonly<Record<string, string | number>> | null) => {
        const thread = await showThread(ctx, row.id);
        ctx.record({
          kind: 'mail_thread',
          id: row.id,
          name: `The conversation with ${thread.lead.name}`,
          product_id,
        });
        if (details === null) ctx.unchanged();
        else ctx.audit({ details });
        return thread;
      };
      if (body !== undefined) {
        const saved = await saveAnswer(ctx, row, { ...input, body });
        return { thread: await done({ ...saved }), ...saved, run: null };
      }
      mustBeInUse(await findProduct(ctx, product_id));
      const { running, outing } = await answerOuting(ctx, found, input.note);
      const none = { draft_id: null, draft_version_id: null, requests_withdrawn: 0 };
      if (running !== null) {
        return { thread: await done(null), ...none, run: { run_id: running, was_running: true } };
      }
      const run_id = await startOutreach(ctx, outing);
      return { thread: await done({ run_id }), ...none, run: { run_id, was_running: false } };
    },
  },

  'thread.reply_send': person({
    payload: answerPayloadSchema,
    acts_on: (ctx, input) => answerActsOn(ctx, input.thread_id),
    request: askAnswer,
    run: sendAnswer,
  }),
});
