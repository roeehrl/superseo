/**
 * Checks every open thread of a mailbox against the mailbox, each night: what a notice and the changes missed is
 * found here. Chapter 14 section 4.1. After the last try `last_full_check_at` stands still, and the sweep asks again.
 */
import { z } from 'zod';
import { defineJob } from '../define.ts';
import { checkMailbox, openMailbox } from '../mailbox_reading_jobs/index.ts';

export default defineJob({
  kind: 'mail.full_check',
  payload: z.object({ org_id: z.uuid(), mailbox_id: z.uuid() }),
  async run(ctx, payload) {
    const mailbox = await openMailbox(ctx, payload);
    return mailbox === null ? undefined : checkMailbox(ctx, mailbox);
  },
});
