import { refuse } from '@superseo/api-contract/ops';
import contracts from '@superseo/api-contract/ops/admin/abuse';
import type { ReadContext } from '../../context.ts';
import { adminRoutes } from '../../declare.ts';
import { readFlags } from '../../domain/controls/flags.ts';
import { sayLevels, setLevels } from '../../domain/controls/levels.ts';
import {
  sayMailboxStop,
  saySendingStop,
  saySuspension,
  stopMailbox,
  stopSending,
  suspend,
} from '../../domain/controls/stops.ts';
import get from './abuse/get.ts';
import list from './abuse/list.ts';
import notices from './abuse/notices.ts';

async function flagOf(ctx: ReadContext, flagId: string) {
  const [flag] = await readFlags(ctx, { orgIds: [ctx.orgId], closed: 1, flagId });
  if (flag === undefined) throw refuse.notFound('flag');
  return flag;
}

export default adminRoutes(contracts, {
  ...list,
  ...get,
  ...notices,

  'abuse.flag_resolve': {
    async run(ctx, input) {
      const before = await flagOf(ctx, input.flag_id);
      if (before.state === 'resolved') throw refuse.state('resolved', 'Its note is on it, and stays.');
      await ctx.transition({
        table: 'abuse_flags',
        id: before.id,
        from: ['open'],
        to: 'resolved',
        set: { note: input.note },
      });
      ctx.record({ kind: 'abuse_flag', id: before.id, name: before.kind });
      ctx.audit({ reason: input.note, details: { mailbox_id: before.mailbox?.id ?? null } });
      return flagOf(ctx, before.id);
    },
  },

  // The release step and the worker's gate read the switch, and nothing waits in between: an email that was
  // released stays where it is and leaves after the stop, at the pace of its mailbox.
  'abuse.sending_suspend': {
    would: (ctx) => saySendingStop(ctx, true),
    run: (ctx, input) => stopSending(ctx, true, input.reason),
  },

  'abuse.sending_resume': {
    would: (ctx) => saySendingStop(ctx, false),
    run: (ctx, input) => stopSending(ctx, false, input.reason),
  },

  'abuse.mailbox_suspend': {
    would: (ctx, input) => sayMailboxStop(ctx, input.mailbox_id, true),
    run: (ctx, input) => stopMailbox(ctx, { ...input, isOn: true }),
  },

  // Only the platform's own stop goes. A mailbox that paused itself keeps that state, which its customer ends.
  'abuse.mailbox_resume': {
    would: (ctx, input) => sayMailboxStop(ctx, input.mailbox_id, false),
    run: (ctx, input) => stopMailbox(ctx, { ...input, isOn: false }),
  },

  // The pipeline refuses every call of the organization while it holds, those of its agent logins included, and
  // the worker starts nothing for it. The logins themselves stay, and work again when it is lifted.
  'abuse.suspend': {
    would: (ctx) => saySuspension(ctx, true),
    run: (ctx, input) => suspend(ctx, true, input.reason),
  },

  'abuse.unsuspend': {
    would: (ctx) => saySuspension(ctx, false),
    run: (ctx, input) => suspend(ctx, false, input.reason),
  },

  'abuse.limit_set': {
    would: (ctx, input) => sayLevels(ctx, input.levels),
    run: (ctx, input) => setLevels(ctx, input.levels, input.reason),
  },
});
