/** A conversation that needs nothing more. Chapter 21 section 11, chapter 18a on the Inbox. */
import contracts from '@superseo/api-contract/ops/main/thread';
import { mainPart } from '../../../declare.ts';
import { dropDraft, findThread, showThread, withdrawAnswer } from '../../../domain/leads/index.ts';
import { deskOf } from '../../../domain/release/desk.ts';
import { dataOf } from '../../../domain/sources/index.ts';

/** What a reply said that ends the lead with its conversation. */
const endings = { declines: 'declined', wrong_person: 'wrong_person' } as const;

export const closing = mainPart(contracts, {
  'thread.close': {
    async run(ctx, input) {
      const { row, product_id } = await findThread(ctx, input.thread_id, true);
      let requests_withdrawn = 0;
      let draft_discarded = false;
      const isOpen = row.state !== 'closed';
      if (isOpen) {
        requests_withdrawn = await withdrawAnswer(deskOf(ctx), row, 'The conversation was closed');
        draft_discarded = row.draft_id !== null && (await dropDraft(ctx, row.draft_id));
        await ctx.transition({ table: 'mail_threads', id: row.id, to: 'closed' });
      }
      const thread = await showThread(ctx, row.id);
      // "Not interested" on the Inbox is the kind of the reply and then this: the lead is closed with it.
      const { reply } = thread;
      const reason =
        reply?.reply_kind === 'not_now' ? endings[reply.reply_detail as keyof typeof endings] : undefined;
      if (isOpen && reason !== undefined && !['closed', 'won'].includes(thread.lead.stage)) {
        dataOf(await ctx.call('lead.close', { lead_id: row.lead_id, reason }));
      }
      ctx.record({
        kind: 'mail_thread',
        id: row.id,
        name: `The conversation with ${thread.lead.name}`,
        product_id,
      });
      if (isOpen) ctx.audit({ details: { requests_withdrawn, draft_discarded } });
      else ctx.unchanged();
      return { thread: await showThread(ctx, row.id), requests_withdrawn, draft_discarded };
    },
  },
});
