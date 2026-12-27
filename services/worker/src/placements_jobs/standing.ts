/**
 * The network warned an account, or holds it back. Chapter 13 section 5.5: its tasks stop, a standing approval that
 * posts from it pauses itself, and a person is asked what they saw. Chapter 21 section 13.
 */
import { runwayJob } from '@superseo/api/domain/runway/index';
import { activityOf, askForLook, type findAccount, holdTasks } from '@superseo/api/placements';
import { readAgainAfter } from '@superseo/api/venues';
import { json } from '@superseo/db';
import type { WriteContext } from '../api.ts';

type Account = Awaited<ReturnType<typeof findAccount>>;
export type Held = 'limited' | 'restricted';

/** A restriction stays one until a person, or the network, says that it is over. */
export const heldAfter = (standing: string, seen: Held | null): Held =>
  standing === 'restricted' || seen === 'restricted' ? 'restricted' : 'limited';

/** `why` is a sentence of ours: what the network wrote is not put into it. */
export async function warnAccount(
  ctx: WriteContext,
  account: Account,
  warned: {
    readonly at: Date;
    readonly held: Held | null;
    readonly why: string;
    readonly product_id?: string;
    /** The community whose moderator warned it. */
    readonly venue_id?: string;
  },
): Promise<void> {
  const { warned_at } = activityOf(account);
  // Each warning counts once, however often it is read.
  if (warned_at !== undefined && Date.parse(warned_at) >= warned.at.getTime()) return;
  const to = heldAfter(account.standing, warned.held);
  const set = {
    standing_reason: warned.why,
    standing_at: ctx.now,
    recent_activity: json({ ...activityOf(account), warned_at: warned.at.toISOString() }),
  };
  if (to === account.standing) {
    await ctx.trx
      .updateTable('accounts')
      .set(set)
      .where('org_id', '=', ctx.orgId)
      .where('id', '=', account.id)
      .execute();
  } else {
    await ctx.transition({ table: 'accounts', id: account.id, from: [account.standing], to, set });
  }
  await ctx.trip('account_warning', { kind: 'account', id: account.id });
  await holdTasks(ctx, account.id, 'warned');
  await askForLook(ctx, account, `${warned.why} Its tasks wait until you decide.`, warned.product_id);
  // The rules may have changed, of the network and of the community that warned it (16 section 12).
  for (const id of new Set([account.venue_id, warned.venue_id ?? account.venue_id])) {
    await readAgainAfter(ctx, id, 'account_warning');
  }
  await ctx.enqueue(runwayJob(ctx.orgId));
}
