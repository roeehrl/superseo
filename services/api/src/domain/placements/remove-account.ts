/**
 * An account goes, with its sign-ins and its sign-in secrets. What went out from it stays, under its name.
 * Chapter 18b section 3.2 and chapter 04 section 7.
 */
import { type MainData, refuse, type Wire } from '@superseo/api-contract/ops';
import { sql } from 'kysely';
import type { ReadContext, WriteContext } from '../../context.ts';
import { removeOnRunner, tellRunner } from '../browser/door.ts';
import { sessionOfAccount } from '../browser/places.ts';
import { some } from '../products/find.ts';
import { follow } from '../release/desk.ts';
import { cancelRow } from '../release/rows.ts';
import { endItself } from '../release/standing-stop.ts';
import { runwayJob } from '../runway/index.ts';
import { listVaultEntries, removeVaultEntry } from '../secrets/vault.ts';
import { findAccount, mustBeKept } from './accounts.ts';
import { asideOf } from './aside.ts';
import { recorded } from './change-account.ts';
import type { AccountRow } from './pace.ts';
import { openTasks } from './waiting.ts';

type Removed = Pick<Wire<MainData<'account.remove'>>, 'ended' | 'on_runners'>;

const reason = 'Its account was removed';

/** Nothing is cut off in the middle: a session writes its profile back, and an item is out or it is not. */
async function mayRemove(ctx: ReadContext, id: string, lock = false): Promise<AccountRow> {
  const account = await findAccount(ctx, id, lock);
  mustBeKept(account);
  const session = await sessionOfAccount(ctx, account.id);
  if (session !== undefined)
    throw refuse.state('in use', `The browser session ${session.id} is live.`, 'browser.session_close');
  const leaving = await ctx.trx
    .selectFrom('approvals')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('account_id', '=', account.id)
    .where('state', '=', 'approved')
    .where('sending_since', 'is not', null)
    .limit(1)
    .executeTakeFirst();
  if (leaving !== undefined)
    throw refuse.state(
      'sending',
      `The approved item ${leaving.id} is on its way out. Try again in a minute.`,
      'approval.get',
    );
  return account;
}

const requestsOf = (ctx: ReadContext, id: string) =>
  ctx.trx
    .selectFrom('approvals')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('account_id', '=', id)
    .where('state', 'in', ['pending', 'approved'])
    .orderBy('id');

async function standingOf(ctx: ReadContext, id: string): Promise<string[]> {
  const rows = await ctx.trx
    .selectFrom('standing_approvals')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('account_id', '=', id)
    .where('state', 'in', ['proposed', 'active', 'paused'])
    .orderBy('id')
    .execute();
  return rows.map((row) => row.id);
}

const profilesOf = (ctx: ReadContext, id: string) =>
  ctx.trx
    .selectFrom('browser_profiles')
    .select(['id', 'place', 'runner_id'])
    .where('org_id', '=', ctx.orgId)
    .where('account_id', '=', id)
    .orderBy('id')
    .execute();

/** Those that would go out from it, and those that ask a person about it or about one of its sign-ins. */
async function tasksOf(ctx: ReadContext, id: string, states: readonly string[]) {
  const { rows } = await sql<{ id: string; kind: string }>`
    select t.id, t.kind from tasks t
    where t.org_id = ${ctx.orgId} and t.state = any(${[...states]}::text[]) and (
      t.account_id = ${id}
      or (t.record_kind = 'account' and t.record_id = ${id})
      or (t.record_kind = 'browser_profile' and t.record_id in (
        select p.id from browser_profiles p where p.org_id = ${ctx.orgId} and p.account_id = ${id})))
    order by t.id`.execute(ctx.trx);
  return rows;
}

export async function wouldRemove(ctx: ReadContext, id: string): Promise<{ what: string }> {
  const account = await mayRemove(ctx, id);
  const standing = await standingOf(ctx, account.id);
  const requests = await requestsOf(ctx, account.id).execute();
  // One that is approved has a task that says `sending`, and it comes back when its approval is withdrawn.
  const tasks = await tasksOf(ctx, account.id, [...openTasks, 'sending']);
  const profiles = await profilesOf(ctx, account.id);
  const entries = await listVaultEntries(ctx.port, { account_id: account.id });
  const ends = [
    ...(tasks.length === 0 ? [] : [some(tasks.length, 'task', 'tasks')]),
    ...(requests.length === 0 ? [] : [some(requests.length, 'request', 'requests')]),
    ...(standing.length === 0 ? [] : [some(standing.length, 'standing approval', 'standing approvals')]),
  ];
  return {
    what: [
      `Removes ${account.handle}, ${some(profiles.length, 'sign-in', 'sign-ins')} and ${some(entries.length, 'secret', 'secrets')} of it in the vault.`,
      ...(ends.length === 0 ? [] : [`This ends ${ends.join(', ')}.`]),
      'Its placements stay. The account on the network itself stays as it is: sign out its other sessions there.',
    ].join(' '),
  };
}

/** The posts that speak of a launch do not go out behind one that is not made (21 section 4). */
async function holdFollowers(ctx: WriteContext, launches: readonly string[]): Promise<void> {
  if (launches.length === 0) return;
  const desk = asideOf(ctx);
  const followers = await ctx.trx
    .selectFrom('tasks')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('after_task_id', 'in', launches)
    .where('state', 'in', ['scheduled', 'preparing'])
    .orderBy('id')
    .execute();
  for (const { id } of followers)
    await follow(desk, 'tasks', id, {
      from: ['scheduled', 'preparing'],
      to: 'held',
      set: { held_reason: 'the launch post was not made' },
      event: 'task.held',
    });
}

export async function removeAccount(ctx: WriteContext, id: string): Promise<Removed> {
  const { trx, orgId, now } = ctx;
  const account = await mayRemove(ctx, id, true);
  recorded(ctx, account);
  const desk = asideOf(ctx);

  const standing = await standingOf(ctx, account.id);
  const asked = await requestsOf(ctx, account.id).execute();
  for (const one of standing) await endItself(desk, one, { reason });
  // The end of a standing approval withdrew what it released.
  for (const row of await requestsOf(ctx, account.id).forUpdate().execute())
    await cancelRow(desk, row, { reason });

  const tasks = await tasksOf(ctx, account.id, openTasks);
  for (const task of tasks)
    await follow(desk, 'tasks', task.id, {
      from: openTasks,
      to: 'cancelled',
      set: { cancel_reason: reason },
      event: 'task.cancelled',
      params: { reason },
    });
  await holdFollowers(
    ctx,
    tasks.flatMap((task) => (task.kind === 'communities.launch_post' ? [task.id] : [])),
  );

  const queued = await trx
    .selectFrom('browser_sessions')
    .select('id')
    .where('org_id', '=', orgId)
    .where('account_id', '=', account.id)
    .where('state', '=', 'queued')
    .orderBy('id')
    .execute();
  for (const session of queued)
    await follow(desk, 'browser_sessions', session.id, {
      from: ['queued'],
      to: 'stopped',
      set: {
        ends_as: 'stopped',
        end_reason: 'task_cancelled',
        end_detail: reason,
        closed_by: ctx.who.membership_id,
        closed_via_login_id: ctx.who.login_id,
      },
      event: 'session.stopped',
      params: { reason: 'task_cancelled' },
    });

  const profiles = await profilesOf(ctx, account.id);
  // The key of a cloud profile goes with its row, so its file cannot be opened any more, wherever a copy is.
  await trx
    .deleteFrom('browser_profiles')
    .where('org_id', '=', orgId)
    .where('account_id', '=', account.id)
    .execute();
  const entries = await listVaultEntries(ctx.port, { account_id: account.id });
  for (const entry of entries) await removeVaultEntry(ctx.port, entry.id);
  // "Let the platform post here as me" ends with the account that it was for.
  await sql`
    update org_venue_overrides set autopost = autopost - ${account.id}::text
    where org_id = ${orgId} and autopost ? ${account.id}::text`.execute(trx);
  await trx
    .updateTable('accounts')
    .set({
      removed_at: now,
      removed_by: ctx.who.membership_id,
      removed_via_login_id: ctx.who.login_id,
      code_source: 'none',
    })
    .where('org_id', '=', orgId)
    .where('id', '=', account.id)
    .execute();

  const ended = {
    tasks: tasks.length,
    requests: asked.length,
    standing_approvals: standing.length,
    sign_ins: profiles.length,
    vault_entries: entries.length,
  };
  ctx.audit({ details: ended });
  await ctx.enqueue(runwayJob(orgId));

  // Last, because it cannot be undone.
  const onRunners = new Map<string, Removed['on_runners'][number]['result']>();
  const removeOn = async (runnerId: string | null, message: Parameters<typeof tellRunner>[2]) => {
    const result = await removeOnRunner(ctx, runnerId, message);
    if (runnerId !== null && result !== null) onRunners.set(runnerId, result);
  };
  for (const { id: vault_entry_id, runner_id } of entries)
    await removeOn(runner_id, { kind: 'vault_remove', vault_entry_id });
  for (const { id: profile_id, place, runner_id } of profiles) {
    const message = { kind: 'profile_reset', profile_id } as const;
    if (place === 'cloud') await tellRunner(ctx, null, message);
    else await removeOn(runner_id, message);
  }
  return { ended, on_runners: [...onRunners].map(([runner_id, result]) => ({ runner_id, result })) };
}
