/** A person says that a post of ours was taken down. Chapter 13 section 5.9, chapter 21 section 9. */
import { type InputOf, refuse } from '@superseo/api-contract/ops';
import type contracts from '@superseo/api-contract/ops/main/placement';
import { sql } from 'kysely';
import type { WriteContext } from '../../context.ts';
import { tripStanding } from '../release/trips.ts';
import { runwayJob } from '../runway/index.ts';
import { readAgainAfter } from '../venues/requests.ts';
import { findAccount } from './accounts.ts';
import { asideOf } from './aside.ts';
import { askForReading } from './change-account.ts';
import { findPlacement, type PlacementView } from './placements.ts';
import { askForLook, holdTasks } from './waiting.ts';

type Input = InputOf<(typeof contracts)['operations']['placement.removal_record']>;

/** Only what was seen live can have been taken down. */
function mustBeLive(row: PlacementView): void {
  if (row.state === 'live') return;
  if (row.state === 'removed')
    throw refuse.state('removed', 'A new check says whether it is back.', 'placement.check');
  if (row.pr_state === 'open')
    throw refuse.state(
      'not merged',
      'Its pull request is open. A check reads how it ends.',
      'placement.check',
    );
  throw refuse.state(
    row.state === 'recorded' ? 'recorded' : 'not found',
    'It was never seen live. Say first that it was there, or have it checked.',
    'placement.verify',
  );
}

export async function recordRemoval(ctx: WriteContext, input: Input) {
  const row = await findPlacement(ctx, input.placement_id, true);
  mustBeLive(row);
  await ctx.transition({
    table: 'placements',
    id: row.id,
    from: ['live'],
    to: 'removed',
    set: {
      removed_by_whom: input.by_whom ?? null,
      removed_reason: input.reason ?? null,
      removed_rule: input.rule ?? null,
      removal_recorded_by: ctx.who.membership_id,
      removal_recorded_via_login_id: ctx.who.login_id,
    },
  });
  if (input.rule === undefined || input.rule === null || input.rule.trim() === '') {
    const seenOn = ctx.now.toISOString().slice(0, 10);
    await sql`select app.venue_observe_removal(${row.venue_id}::uuid, ${seenOn}::date)`.execute(ctx.trx);
  }
  const { paused } = await tripStanding(asideOf(ctx), 'removed', { kind: 'placement', id: row.id });

  let tasks_held = 0;
  if (row.account_id !== null) {
    const account = await findAccount(ctx, row.account_id, true);
    if (account.removed_at === null) {
      tasks_held = await holdTasks(ctx, account.id, 'removal');
      await askForLook(
        ctx,
        account,
        `Its post on ${row.venue_name} was removed. Its tasks wait until you decide.`,
        row.product_id,
      );
      await askForReading(ctx, account.id);
    }
  }
  // The rules of the place may have changed, so its entry is read again (16 section 12).
  await readAgainAfter(ctx, row.venue_id, 'removal');
  await ctx.enqueue(runwayJob(ctx.orgId));
  ctx.audit({ details: { standing_approvals_paused: paused, tasks_held } });
  return { standing_approvals_paused: paused, tasks_held };
}
