/** Holding a session for a person: `browser.handoff_open`, and a write that the page did not allow. */
import { timer } from '@superseo/api-contract/manifest/timers';
import { refuse } from '@superseo/api-contract/ops';
import type { WriteContext } from '../../context.ts';
import { deskOf, follow } from '../release/desk.ts';
import type { HandoffRow, SessionRow } from './records.ts';

export interface AskedOfPerson {
  readonly reason: string;
  readonly detail: string;
  readonly origin: string | null;
}

/** One that the account did not have before pauses the standing approvals that post from it (21 section 8.1). */
async function tripForNewChallenge(
  ctx: WriteContext,
  session: SessionRow,
  reason: string,
  handoffId: string,
): Promise<void> {
  if (session.account_id === null) return;
  const before = await ctx.trx
    .selectFrom('handoffs')
    .innerJoin('browser_sessions as held', (join) =>
      join.onRef('held.id', '=', 'handoffs.session_id').onRef('held.org_id', '=', 'handoffs.org_id'),
    )
    .select('handoffs.id')
    .where('handoffs.org_id', '=', ctx.orgId)
    .where('held.account_id', '=', session.account_id)
    .where('handoffs.reason', '=', reason)
    .where('handoffs.id', '<>', handoffId)
    .limit(1)
    .executeTakeFirst();
  if (before === undefined) await ctx.trip('account_warning', { kind: 'account', id: session.account_id });
}

/**
 * Opens the hand-off and holds the session until somebody takes it or it lapses. Its task waits for the person
 * under "Would move faster with you", and nothing else waits with it (21 sections 4 and 14). A session that is
 * held already keeps the hand-off it has.
 */
export async function holdForPerson(
  ctx: WriteContext,
  session: SessionRow,
  asked: AskedOfPerson,
): Promise<{ handoff: HandoffRow; is_new: boolean }> {
  if (session.state === 'handoff') {
    const handoff = await ctx.trx
      .selectFrom('handoffs')
      .selectAll()
      .where('org_id', '=', ctx.orgId)
      .where('session_id', '=', session.id)
      .where('state', 'in', ['open', 'taken'])
      .executeTakeFirst();
    if (handoff !== undefined) return { handoff, is_new: false };
  }
  if (session.state !== 'starting' && session.state !== 'running') {
    throw refuse.state(
      session.state,
      'Only a session that runs is handed to a person.',
      'browser.session_get',
    );
  }
  const task =
    session.task_id === null
      ? undefined
      : await ctx.trx
          .selectFrom('tasks')
          .select(['id', 'handoff_tries'])
          .where('org_id', '=', ctx.orgId)
          .where('id', '=', session.task_id)
          .executeTakeFirst();
  const later = (key: 'handoff_pick_up' | 'handoff_reminder') =>
    new Date(ctx.now.getTime() + (timer(key).lasts?.counts[0] ?? 0) * 60_000);
  const { id } = await ctx.trx
    .insertInto('handoffs')
    .values({
      ...asked,
      id: ctx.ids.next(),
      org_id: ctx.orgId,
      session_id: session.id,
      try_number: (task?.handoff_tries ?? 0) + 1,
      opened_at: ctx.now,
      lapses_at: later('handoff_pick_up'),
      next_reminder_at: later('handoff_reminder'),
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  await ctx.transition({
    table: 'browser_sessions',
    id: session.id,
    from: ['starting', 'running'],
    to: 'handoff',
    as: 'browser.handoff_open',
  });
  if (asked.reason !== 'outside_payload' && asked.reason !== 'sign_in') {
    // `Accounts` suggests another place when a site challenges a profile too often (04 section 7.1).
    await ctx.trx
      .updateTable('browser_sessions')
      .set((eb) => ({ challenge_count: eb('challenge_count', '+', 1) }))
      .where('org_id', '=', ctx.orgId)
      .where('id', '=', session.id)
      .execute();
    await tripForNewChallenge(ctx, session, asked.reason, id);
  }
  await ctx.emit({
    name: 'handoff.opened',
    record: { kind: 'handoff', id },
    product_id: session.product_id,
    state_after: 'open',
  });
  if (task !== undefined) {
    // The task follows its session, whoever asked for the person. That of an approved item is `sending` by now.
    await follow(deskOf(ctx), 'tasks', task.id, {
      from: ['preparing', 'sending'],
      to: 'needs_person',
      set: { queue_group: 'unblock' },
      event: 'task.needs_person',
    });
  }
  ctx.record({
    kind: 'handoff',
    id,
    name: asked.reason.replaceAll('_', ' '),
    product_id: session.product_id,
  });
  const handoff = await ctx.trx
    .selectFrom('handoffs')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .executeTakeFirstOrThrow();
  return { handoff, is_new: true };
}

/** Whether an approved write of the browser that this session or this task carries has not left yet. */
async function hasUnsentItem(ctx: WriteContext, session: SessionRow, taskId: string): Promise<boolean> {
  const item = await ctx.trx
    .selectFrom('approvals')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('route', '=', 'browser')
    .where('state', '=', 'approved')
    .where((eb) => eb.or([eb('id', '=', session.approval_id), eb('task_id', '=', taskId)]))
    .limit(1)
    .executeTakeFirst();
  return item !== undefined;
}

/**
 * After the hand-off the agent goes on with the task, which waited for this person alone: back to `sending` where
 * an approved item is still to leave, so that it is sent and not prepared a second time.
 */
export async function goOnWithTask(ctx: WriteContext, session: SessionRow): Promise<void> {
  if (session.task_id === null) return;
  const task = await ctx.trx
    .selectFrom('tasks')
    .select(['state', 'queue_group'])
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', session.task_id)
    .executeTakeFirst();
  // One that waits for an approval too goes on waiting for it. One whose post the person found is done.
  if (task?.state !== 'needs_person' || task.queue_group !== 'unblock') return;
  const isSending = await hasUnsentItem(ctx, session, session.task_id);
  await follow(deskOf(ctx), 'tasks', session.task_id, {
    from: ['needs_person'],
    to: isSending ? 'sending' : 'preparing',
    set: { queue_group: null },
    event: isSending ? 'task.sending' : 'task.preparing',
  });
}
