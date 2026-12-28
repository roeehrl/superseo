import { z } from 'zod';
import { defineJob, later } from '../define.ts';
import { notifierOf } from '../notifier/index.ts';

export default defineJob({
  kind: 'notify.digest',
  payload: z.object({ org_id: z.uuid(), membership_id: z.uuid() }),
  async run(ctx, { org_id, membership_id }) {
    const again = await notifierOf(ctx).digest(org_id, membership_id);
    return again === null ? undefined : later(again, 'The mail service did not take it');
  },
});
