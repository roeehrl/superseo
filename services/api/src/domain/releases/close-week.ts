/** Closing one's own weekly review. It decides nothing. Chapter 21 section 28, chapter 27 section 22. */
import { type MainData, type MainInput, refuse, type Wire } from '@superseo/api-contract/ops';
import type { WriteContext } from '../../context.ts';
import { ownMembership } from '../connected_events/reader.ts';
import { isOver, readWeek, reviewOf, weekFor } from './weekly.ts';

export async function closeWeek(
  ctx: WriteContext,
  input: MainInput<'weekly.close'>,
): Promise<Wire<MainData<'weekly.close'>>> {
  const membership_id = ownMembership(ctx);
  const week = await weekFor(ctx, input.week);
  if (!isOver(week)) {
    throw refuse.state('running', 'The week is not over. It can be reviewed once it is.', 'weekly.get');
  }
  const shown = await readWeek(ctx, { week: week.monday, opens: false });
  const closed = {
    closed_at: ctx.now,
    closed_by: ctx.who.membership_id,
    closed_via_login_id: ctx.who.login_id,
    went_out_count: shown.counts.went_out,
    decided_without_count: shown.counts.decided_without,
    asked_count: shown.counts.asked,
  };
  const row = await ctx.trx
    .insertInto('weekly_reviews')
    .values({ org_id: ctx.orgId, membership_id, week_start: week.monday, ...closed })
    .onConflict((conflict) =>
      conflict
        .columns(['org_id', 'membership_id', 'week_start'])
        .doUpdateSet(closed)
        .where('weekly_reviews.closed_at', 'is', null),
    )
    .returning('id')
    .executeTakeFirst();
  // It was closed before. Who closed it and what it showed then stay as they are.
  if (row === undefined) ctx.unchanged();
  else {
    ctx.record({ kind: 'weekly_review', id: row.id, name: week.monday });
    ctx.audit({ details: { week: week.monday, ...shown.counts } });
  }
  const kept = await ctx.trx
    .selectFrom('weekly_reviews')
    .select(['went_out_count', 'decided_without_count', 'asked_count'])
    .where('org_id', '=', ctx.orgId)
    .where('membership_id', '=', membership_id)
    .where('week_start', '=', week.monday)
    .executeTakeFirstOrThrow();
  const review = await reviewOf(ctx, week);
  if (review === null) throw new Error('A review that was closed is there');
  return {
    week: week.monday,
    review,
    counts: {
      went_out: kept.went_out_count,
      decided_without: kept.decided_without_count,
      asked: kept.asked_count,
    },
    runs_alone: shown.runs_alone,
  };
}
