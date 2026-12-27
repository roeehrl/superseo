/**
 * Asks Gmail for its push notices for another week, every day. Chapter 14 section 4.1. The point that Gmail answers
 * with is not stored: what came in before it may not have been read yet. After the last try the old watch runs out
 * at `watch_expires_at`, and the reading of every 10 minutes misses nothing.
 */
import { isConnectorError } from '@superseo/connectors';
import { z } from 'zod';
import { isUsable } from '../api.ts';
import { defineJob } from '../define.ts';
import {
  askGmail,
  connectionState,
  openMailbox,
  watchShape,
  whileReading,
} from '../mailbox_reading_jobs/index.ts';

export default defineJob({
  kind: 'mail.watch_renew',
  payload: z.object({ org_id: z.uuid(), mailbox_id: z.uuid() }),
  async run(ctx, payload) {
    const mailbox = await openMailbox(ctx, payload);
    if (mailbox === null) return undefined;
    return whileReading(ctx, mailbox, async () => {
      try {
        const { expires_at } = await askGmail(ctx, mailbox, 'watch', {}, watchShape);
        await ctx.inOrg(payload.org_id, ({ trx }) =>
          trx
            .updateTable('mailboxes')
            .set({ watch_expires_at: expires_at })
            .where('org_id', '=', payload.org_id)
            .where('id', '=', mailbox.id)
            .execute(),
        );
      } catch (error) {
        // The platform's own app has no topic. That is no fault of the mailbox, which is read every 10 minutes.
        const isUnset =
          isConnectorError(error, 'not_connected') && isUsable(await connectionState(ctx, mailbox));
        if (!isUnset) throw error;
        ctx.log.warn(
          { org_id: payload.org_id },
          'Gmail sends no notices, because the platform’s app has no topic',
        );
      }
    });
  },
});
