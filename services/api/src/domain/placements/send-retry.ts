/**
 * What the provider refused is sent again, exactly as it was approved: chapter 19 section 7, chapter 21 sections 4
 * and 8. The sender `send.approved` asks everything once more as it leaves. What is asked here is what a person
 * can do something about now.
 */
import { type InputOf, refuse } from '@superseo/api-contract/ops';
import type contracts from '@superseo/api-contract/ops/main/placement';
import type { ReadContext, WriteContext } from '../../context.ts';
import { deskOf } from '../release/desk.ts';
import { readFacts } from '../release/facts.ts';
import { sendingStates } from '../release/fit.ts';
import { pauseOn } from '../release/pauses.ts';
import { storedAs } from '../release/payload.ts';
import { type ApprovalRow, aboutRow } from '../release/rows.ts';
import { closeChanged } from '../release/sender.ts';
import { promotes } from '../release/slots.ts';
import { stopsOf } from './stopped.ts';

type Input = InputOf<(typeof contracts)['operations']['placement.send_retry']>;

const words = (state: string): string => state.replaceAll('_', ' ');

async function taskOf(ctx: ReadContext, id: string) {
  const task = await ctx.trx
    .selectFrom('tasks')
    .select(['id', 'title', 'state', 'product_id'])
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .executeTakeFirst();
  if (task === undefined) throw refuse.notFound('task');
  ctx.inScope(task.product_id);
  return task;
}

async function approvalOf(ctx: ReadContext, input: Input, lock: boolean): Promise<ApprovalRow> {
  if ((input.task_id === undefined) === (input.approval_id === undefined))
    throw refuse.invalid('approval_id', 'Name the task or the approval, and only one of them.');
  let query = ctx.trx.selectFrom('approvals').selectAll().where('org_id', '=', ctx.orgId);
  if (input.approval_id !== undefined) query = query.where('id', '=', input.approval_id);
  else {
    const task = await taskOf(ctx, input.task_id ?? '');
    query = query
      .where('task_id', '=', task.id)
      .where('refused_at', 'is not', null)
      .orderBy('refused_at', 'desc')
      .limit(1);
    if ((await query.executeTakeFirst()) === undefined)
      throw refuse.state(words(task.state), 'No provider refused a send of it.', 'task.get');
  }
  const row = await (lock ? query.forUpdate() : query).executeTakeFirst();
  if (row === undefined) throw refuse.notFound('approval');
  ctx.inScope(row.product_id);
  return row;
}

async function fromWhere(ctx: ReadContext, row: ApprovalRow): Promise<string> {
  const reason = await pauseOn(ctx.trx, ctx.orgId, ctx.hard, row);
  if (reason !== null) throw refuse.paused(reason);
  if (row.account_id !== null) {
    const account = await ctx.trx
      .selectFrom('accounts')
      .select(['handle', 'standing', 'paused_at', 'removed_at'])
      .where('org_id', '=', ctx.orgId)
      .where('id', '=', row.account_id)
      .executeTakeFirstOrThrow();
    if (account.removed_at !== null)
      throw refuse.state('approved', `The account ${account.handle} was removed.`, 'approval.cancel');
    if (account.paused_at !== null)
      throw refuse.state('approved', `The account ${account.handle} is paused.`, 'account.resume');
    // A refusal is often the first sign of a restriction, so the stop is asked for here as well (23 section 8).
    const stop = (await stopsOf(ctx.trx, ctx.orgId, [row.account_id])).get(row.account_id);
    if (stop !== undefined)
      throw refuse.state(
        'approved',
        `${stop.why === 'removal' ? `A post of ${account.handle} was removed` : `Something happened to ${account.handle}`}. Decide first whether it goes on.`,
        'account.resume',
      );
    if (
      account.standing === 'restricted' &&
      (await promotes(ctx.trx, ctx.orgId, await readFacts(ctx.trx, ctx.orgId, aboutRow(row))))
    )
      throw refuse.state(
        'approved',
        `The network restricts ${account.handle}, so nothing that promotes goes out from it. Have its standing read again.`,
        'account.standing_check',
      );
    return ` from ${account.handle}`;
  }
  if (row.mailbox_id === null) return '';
  const mailbox = await ctx.trx
    .selectFrom('mailboxes')
    .select(['address', 'state'])
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', row.mailbox_id)
    .executeTakeFirstOrThrow();
  if (!sendingStates.includes(mailbox.state))
    throw refuse.state('approved', `The mailbox ${mailbox.address} is not sending.`, 'mailbox.get');
  return ` from ${mailbox.address}`;
}

interface Retry {
  readonly row: ApprovalRow;
  /** What is stored is what was approved. */
  readonly fits: boolean;
  readonly task: Awaited<ReturnType<typeof taskOf>> | null;
  readonly from: string;
}

async function prepare(ctx: ReadContext, input: Input, lock = false): Promise<Retry> {
  const row = await approvalOf(ctx, input, lock);
  if (row.record_kind === 'sequence' || row.record_kind === 'prompt_set')
    throw refuse.state(
      words(row.state),
      'It is no single send: what it covers sends its own messages.',
      'approval.get',
    );
  if (row.state !== 'approved')
    throw refuse.state(words(row.state), 'Only what is still approved is sent again.', 'approval.get');
  const task = row.task_id === null ? null : await taskOf(ctx, row.task_id);
  if (storedAs(row) === null) return { row, fits: false, task, from: '' };
  if (row.sending_since !== null)
    throw refuse.state('sending', 'It is on its way. See what comes of it.', 'approval.get');
  if (row.refused_at === null)
    throw refuse.state('approved', 'No provider refused it, and it leaves by itself.', 'approval.get');
  if (row.use_by !== null && row.use_by <= ctx.now)
    throw refuse.expired('Its time to be sent has passed. Ask for a new approval.', {
      operation: 'approval.request',
    });
  if (task !== null && task.state !== 'needs_person')
    throw refuse.state(words(task.state), `The task "${task.title}" waits for no send.`, 'task.get');
  return { row, fits: true, task, from: await fromWhere(ctx, row) };
}

export async function wouldRetry(ctx: ReadContext, input: Input): Promise<{ what: string }> {
  const { row, fits, task, from } = await prepare(ctx, input);
  const what = task === null ? 'the approved item' : `"${task.title}"`;
  if (!fits)
    return {
      what: `Sends nothing: what is stored for ${what} is not what was approved. Its approval becomes void, and a new one has to be asked for.`,
    };
  return {
    what: `Sends ${what}${from} again, exactly as it was approved. The provider refused it before: ${row.refused_reason ?? 'it gave no reason'}.`,
  };
}

export async function retrySend(ctx: WriteContext, input: Input) {
  const { row, fits, task } = await prepare(ctx, input, true);
  const answer = { approval_id: row.id, task_id: row.task_id, use_by: row.use_by };
  if (!fits) {
    ctx.record({ kind: 'approval', id: row.id, product_id: row.product_id });
    // It is answered and not refused, because a refusal would undo that it is void now.
    await closeChanged(deskOf(ctx), row.id);
    return { ...answer, state: 'void' as const };
  }
  ctx.record(
    task === null
      ? { kind: 'approval', id: row.id, product_id: row.product_id }
      : { kind: 'task', id: task.id, name: task.title, product_id: task.product_id },
  );
  await ctx.trx
    .updateTable('approvals')
    .set({ refused_at: null, refused_reason: null })
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', row.id)
    .execute();
  if (task !== null)
    await ctx.transition({
      table: 'tasks',
      id: task.id,
      from: ['needs_person'],
      to: 'sending',
      set: { queue_group: null },
    });
  const queue =
    row.account_id !== null
      ? `account:${row.account_id}`
      : row.mailbox_id !== null
        ? `mailbox:${row.mailbox_id}`
        : null;
  await ctx.enqueue({
    kind: 'send.approved',
    payload: { approval_id: row.id },
    key: `send.approved:${row.id}`,
    ...(queue === null ? {} : { queue }),
  });
  ctx.audit({ details: { approval_id: row.id, refused_at: row.refused_at?.toISOString() ?? null } });
  return { ...answer, state: 'sending' as const };
}
