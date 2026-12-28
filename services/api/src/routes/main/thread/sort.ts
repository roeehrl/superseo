/** The kind of a reply: the Sorter's result, or a person's correction. Chapter 14 section 8.1. */
import contracts from '@superseo/api-contract/ops/main/thread';
import { mainPart } from '../../../declare.ts';
import { findThread, showThread, sortReply } from '../../../domain/leads/index.ts';

export const sorting = mainPart(contracts, {
  'thread.kind_set': {
    async run(ctx, input) {
      const found = await findThread(ctx, input.thread_id, true);
      const { did, lead_stage, ...sorted } = await sortReply(ctx, found, input);
      const thread = await showThread(ctx, found.row.id);
      ctx.record({
        kind: 'mail_thread',
        id: found.row.id,
        name: `The conversation with ${thread.lead.name}`,
        product_id: found.product_id,
      });
      if (!sorted.changed) ctx.unchanged();
      else {
        ctx.audit({
          details: {
            message_id: sorted.message_id,
            kind: sorted.kind,
            detail: sorted.detail,
            people_stopped: did.people_stopped,
            messages_cancelled: did.messages_cancelled,
          },
        });
      }
      return {
        thread,
        ...sorted,
        did: { ...did, lead_stage, standing_approvals_paused: [...did.standing_approvals_paused] },
      };
    },
  },
});
