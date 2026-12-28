/**
 * What a session is opened for: its task, the approved item it carries out, its account and its place. Chapter
 * 23 section 14: the task fixes them, and a caller cannot put others beside them. What the call acts on, for the
 * autonomy rows of 23 section 15, and what is opened come from this one place.
 */
import { type MainInput, refuse } from '@superseo/api-contract/ops';
import type { ReadContext } from '../../context.ts';
import { experimentOperations } from './writing.ts';

export type Opening = MainInput<'browser.session_open'>;

async function findTask(ctx: ReadContext, id: string) {
  const task = await ctx.trx
    .selectFrom('tasks')
    .select(['id', 'title', 'product_id', 'venue_id', 'account_id', 'opportunity_id', 'state'])
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .executeTakeFirst();
  if (task === undefined) throw refuse.notFound('task');
  ctx.inScope(task.product_id);
  if (['done', 'skipped', 'not_posted', 'cancelled'].includes(task.state)) {
    throw refuse.state(task.state, 'A task that has ended needs no browser.', 'task.get');
  }
  return task;
}
export type TaskToOpen = Awaited<ReturnType<typeof findTask>>;

/**
 * The operations whose approved item leaves through a browser: the write that the Operator asked for itself, the
 * release of a text whose route is the browser (19 section 10, rows 7 to 9), and the start and the stop of an
 * experiment in the console of a store that has no other way in (11 section 5.3).
 */
const byBrowser = ['browser.act', 'approval.request', ...experimentOperations];

/** An approved write by the browser that has not left: the one named, or the one that waits for this task. */
async function findApproval(ctx: ReadContext, input: Opening, task: TaskToOpen | null) {
  let query = ctx.trx
    .selectFrom('approvals')
    .select(['id', 'state', 'product_id', 'task_id', 'venue_id', 'account_id', 'payload', 'leaves_at'])
    .where('org_id', '=', ctx.orgId)
    .where('operation', 'in', byBrowser)
    .where('route', '=', 'browser');
  if (input.approval_id != null) {
    query = query.where('id', '=', input.approval_id);
  } else {
    if (task === null) return null;
    query = query
      .where('task_id', '=', task.id)
      .where('state', '=', 'approved')
      .where('sending_since', 'is', null)
      // Null asks for the open web, so it finds only what is written with no sign-in.
      .$if(input.account_id !== undefined, (found) =>
        found.where('account_id', 'is not distinct from', input.account_id ?? null),
      )
      .orderBy('leaves_at')
      .orderBy('id')
      .limit(1);
  }
  const approval = await query.executeTakeFirst();
  if (approval === undefined) {
    if (input.approval_id == null) return null;
    throw refuse.notFound('approved write of the browser');
  }
  ctx.inScope(approval.product_id);
  if (approval.state !== 'approved') {
    throw refuse.state(approval.state, 'Only an approved item is carried out.', 'approval.get');
  }
  if (task !== null && approval.task_id !== null && approval.task_id !== task.id) {
    throw refuse.invalid('approval_id', 'The approved item belongs to another task.');
  }
  return approval;
}

/** The account that signs in: the item's, else the one that the task names, else the caller's. */
function accountOf(
  input: Opening,
  task: TaskToOpen | null,
  named: { readonly account_id: string | null } | null,
): string | null {
  const isFixed = named !== null || task?.account_id != null;
  const fixed = named === null ? (task?.account_id ?? null) : named.account_id;
  if (isFixed && input.account_id != null && input.account_id !== fixed) {
    throw refuse.invalid('account_id', 'The task is for another account.');
  }
  if (named !== null) return named.account_id;
  return input.account_id === undefined ? fixed : input.account_id;
}

/** Reads what is to be opened, and refuses what differs from what the task or the approved item names. */
export async function resolveOpening(ctx: ReadContext, input: Opening) {
  const task = input.task_id == null ? null : await findTask(ctx, input.task_id);
  if (task !== null && input.product_id != null && input.product_id !== task.product_id) {
    throw refuse.invalid('product_id', 'The task belongs to another product.');
  }
  const named = await findApproval(ctx, input, task);
  const account_id = accountOf(input, task, named);
  const fixedPlace = named?.venue_id ?? task?.venue_id ?? null;
  if (fixedPlace !== null && input.venue_id != null && input.venue_id !== fixedPlace) {
    throw refuse.invalid('venue_id', 'The task is for another place, and it alone says what may be opened.');
  }
  const account =
    account_id === null
      ? undefined
      : await ctx.trx
          .selectFrom('accounts')
          .select('venue_id')
          .where('org_id', '=', ctx.orgId)
          .where('id', '=', account_id)
          .where('removed_at', 'is', null)
          .executeTakeFirst();
  if (account_id !== null && account === undefined) throw refuse.notFound('account');
  const accountPlace = account?.venue_id ?? null;
  const isTheirs = named === null && task?.account_id == null;
  if (isTheirs && fixedPlace !== null && accountPlace !== null && accountPlace !== fixedPlace) {
    throw refuse.invalid('account_id', 'The account belongs to another place than the task.');
  }
  return {
    task,
    named,
    account_id,
    product_id: task?.product_id ?? named?.product_id ?? input.product_id ?? null,
    /** The place that the session is for, and that of its account, where it signs in. */
    venue_id: fixedPlace ?? input.venue_id ?? null,
    account_venue_id: accountPlace,
  };
}
