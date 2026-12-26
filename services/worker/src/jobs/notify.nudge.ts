import { z } from 'zod';
import { defineJob } from '../define.ts';
import { notifierOf } from '../notifier/index.ts';

export default defineJob({
  kind: 'notify.nudge',
  payload: z.object({ org_id: z.uuid(), notification_id: z.uuid() }),
  async run(ctx, { org_id, notification_id }) {
    await notifierOf(ctx).nudge(org_id, notification_id);
    return undefined;
  },
});
