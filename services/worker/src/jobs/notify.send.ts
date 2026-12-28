import { z } from 'zod';
import { defineJob, later } from '../define.ts';
import { notifierOf } from '../notifier/index.ts';

/**
 * With a notice it sends what is due of it to one person on one channel. With `receipts` it asks what became
 * of the pushes. With no notice it is the test that a person sends to their own devices.
 */
export default defineJob({
  kind: 'notify.send',
  payload: z.object({
    org_id: z.uuid(),
    membership_id: z.uuid(),
    notification_id: z.uuid().optional(),
    channel: z.enum(['push', 'email']).default('push'),
    receipts: z.boolean().default(false),
  }),
  async run(ctx, { org_id, notification_id, membership_id, channel, receipts }) {
    const notifier = notifierOf(ctx);
    if (notification_id === undefined) {
      await notifier.sendTest(org_id, membership_id);
      return undefined;
    }
    const asked = { notification_id, membership_id };
    const again = receipts
      ? await notifier.readReceipts(org_id, asked)
      : await notifier.send(org_id, { ...asked, channel });
    return again === null ? undefined : later(again, 'More of it is due then');
  },
});
