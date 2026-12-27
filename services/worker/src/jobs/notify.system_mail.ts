import { z } from 'zod';
import { defineJob, GiveUpError } from '../define.ts';
import { isWorthRetry, sendInvitation, sendStaffInvitation } from '../notifier/api.ts';
import { notifierOf } from '../notifier/index.ts';

const minute = 60_000;
const hour = 60 * minute;

/** The mail of an invitation. It waits in the queue for a day while the mail service is down (25 section 13). */
export default defineJob({
  kind: 'notify.system_mail',
  payload: z.union([
    z.object({ org_id: z.uuid(), invitation_id: z.uuid() }),
    z.object({ staff_id: z.uuid() }),
  ]),
  retry: { waits: [minute, 5 * minute, 30 * minute, hour, 3 * hour, 6 * hour, 6 * hour, 7 * hour] },
  async run(ctx, about) {
    const { mailer } = notifierOf(ctx);
    const { ADMIN_ORIGIN: adminOrigin } = ctx.config.api.values;
    const parts = {
      database: ctx.app,
      mailer,
      clock: ctx.clock,
      appOrigin: ctx.config.api.appOrigin,
      adminOrigin,
      tokenSecret: ctx.config.api.secret('SESSION_SECRET_FILE'),
    };
    try {
      if ('invitation_id' in about) {
        await sendInvitation(parts, { orgId: about.org_id, invitationId: about.invitation_id });
        return undefined;
      }
      const invited = await ctx.asPlatform(({ trx }) =>
        trx
          .selectFrom('platform_staff')
          .select(['email', 'role'])
          .where('id', '=', about.staff_id)
          .where('state', '=', 'invited')
          .executeTakeFirst(),
      );
      // Taken back, or the person was faster than the mail.
      if (invited !== undefined) await sendStaffInvitation(parts, { staffId: about.staff_id, ...invited });
    } catch (error) {
      if (isWorthRetry(error)) throw error;
      throw new GiveUpError('The mail service refused the invitation', { cause: error });
    }
    return undefined;
  },
});
