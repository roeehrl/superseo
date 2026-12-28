/**
 * Reads what changed in a mailbox since the last stored point: replies, bounces, complaints and opt-outs. Chapter 14
 * sections 4.1, 4.4, 6.3 and 8, chapter 21 sections 11 to 13.
 *
 * The push notice, the sweep of every 10 minutes and the operations that ask for a reading queue it, on the queue of
 * the mailbox, where one job runs at a time. After the last try nothing is written: `last_synced_at` stands still,
 * and a mailbox without news for some hours sends nothing (chapter 23 section 18).
 */
import { z } from 'zod';
import { defineJob } from '../define.ts';
import { openMailbox, syncMailbox } from '../mailbox_reading_jobs/index.ts';

export default defineJob({
  kind: 'mail.sync',
  payload: z.object({ org_id: z.uuid(), mailbox_id: z.uuid() }),
  async run(ctx, payload) {
    const mailbox = await openMailbox(ctx, payload);
    return mailbox === null ? undefined : syncMailbox(ctx, mailbox);
  },
});
