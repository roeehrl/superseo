import { z } from 'zod';
import { defineJob, later } from '../define.ts';
import { notifierOf } from '../notifier/index.ts';

export default defineJob({
  kind: 'notify.settle',
  payload: z.object({ org_id: z.uuid(), notification_id: z.uuid() }),
  async run(ctx, { org_id, notification_id }) {
    const again = await notifierOf(ctx).settle(org_id, notification_id);
    return again === null ? undefined : later(again, 'Another channel was just tried');
  },
});
