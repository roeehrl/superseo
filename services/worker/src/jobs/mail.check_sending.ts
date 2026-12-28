/**
 * Runs the sending checks of a mailbox: SPF, DKIM, DMARC, alignment, replies, sender name, separate domain and account
 * limit. Chapter 14 section 4.2, chapter 21 section 13.
 *
 * It is queued on connecting, every day, before a release and by `outreach.mailbox_check`, on the queue of the mailbox.
 * The first three gate the sending. After the last try the mailbox stays as it is: a DNS that nobody can read is no
 * check that fails.
 */
import { z } from 'zod';
import { defineJob } from '../define.ts';
import { openMailbox, whileReading } from '../mailbox_reading_jobs/index.ts';
import { checkSending, DnsUnreadableError, sayNotRun } from '../sequence_mail_jobs/index.ts';

export default defineJob({
  kind: 'mail.check_sending',
  payload: z.object({ org_id: z.uuid(), mailbox_id: z.uuid() }),
  async run(ctx, payload) {
    const box = await openMailbox(ctx, payload);
    if (box === null) return undefined;
    let again: Awaited<ReturnType<typeof checkSending>>;
    const held = await whileReading(ctx, box, async () => {
      again = await checkSending(ctx, box);
    });
    return held ?? again;
  },
  gaveUp: (ctx, payload, error) =>
    sayNotRun(
      ctx,
      payload,
      error instanceof DnsUnreadableError
        ? `${error.message}. It is tried again tomorrow.`
        : 'The checks could not run. They are tried again tomorrow.',
    ),
});
