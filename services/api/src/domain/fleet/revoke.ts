/**
 * The end of a runner. Chapter 24 sections 10 and 11: its key is refused from then on, and what it kept of the
 * organization is lost with it, because it was sealed for that machine alone.
 */
import type { MainData, Wire } from '@superseo/api-contract/ops';
import type { MachinePort } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { sql } from 'kysely';
import type { ReadContext, WriteContext } from '../../context.ts';
import { failSession, lockSession } from '../browser/session-ends.ts';
import { raiseSignIn } from '../browser/sign-ins.ts';
import { actOf, deskOf, follow } from '../release/desk.ts';
import { runwayJob } from '../runway/consumer.ts';
import { liveStates } from './own.ts';

type SignedOut = Wire<MainData<'runner.revoke'>>['signed_out'][number];

/** The states in which a session ends with its machine: it is there, or it is a sign-in that waits for it. */
const endedStates = [...liveStates, 'queued'] as const;

const sessionsOn = ({ trx, orgId }: ReadContext, runnerId: string) =>
  trx
    .selectFrom('browser_sessions')
    .select(['id', 'state'])
    .where('org_id', '=', orgId)
    .where('runner_id', '=', runnerId)
    .where('state', 'in', [...endedStates])
    .orderBy('id');

/** The accounts with a sign-in on the machine, by handle. */
async function signedInOn({ trx, orgId }: ReadContext, runnerId: string): Promise<SignedOut[]> {
  // An account that may not run in the other place is signed in nowhere that helps it.
  const { rows } = await sql<SignedOut>`
    select a.id as account_id, a.handle,
      exists (select from browser_profiles o where o.org_id = a.org_id and o.account_id = a.id
        and o.state = 'ready' and o.runner_id is distinct from ${runnerId}::uuid
        and a.runs_on <> case o.place when 'cloud' then 'runner_only' else 'cloud_only' end)
        as signed_in_elsewhere
    from browser_profiles p
    join accounts a on a.org_id = p.org_id and a.id = p.account_id
    where p.org_id = ${orgId} and p.runner_id = ${runnerId} and p.signed_in_at is not null
    order by a.handle, a.id`.execute(trx);
  return rows;
}

/** What would end with the runner now. `endAllOn` ends exactly this. */
export async function endsWith(ctx: ReadContext, runnerId: string) {
  const { rows } = await sql<{ vault_entries: number; recordings: number }>`
    select
      (select count(*) from vault_entries where org_id = ${ctx.orgId} and runner_id = ${runnerId})::integer
        as vault_entries,
      (select count(*) from recordings where org_id = ${ctx.orgId} and runner_id = ${runnerId}
        and state = 'stored')::integer as recordings`.execute(ctx.trx);
  return {
    accounts: await signedInOn(ctx, runnerId),
    sessions: await sessionsOn(ctx, runnerId).execute(),
    vault_entries: rows[0]?.vault_entries ?? 0,
    recordings: rows[0]?.recordings ?? 0,
  };
}

/** The steps of the session's machine that its broker would take, and has no broker any more to take. */
const withNoBroker: MachinePort<Trx> = {
  async transition(call, { table, id, to, from, set, event, params }) {
    const before = (await lockSession(call, id))?.state ?? '';
    const row = await follow(actOf(call), table, id, {
      from: from ?? liveStates,
      to,
      ...(set === undefined ? {} : { set }),
      ...(event === undefined ? {} : { event }),
      ...(params === undefined ? {} : { params }),
    });
    if (row === null) throw new Error(`The ${table} row ${id} changed while it was locked`);
    return { from: before, to, row, event: null };
  },
  created() {
    throw new Error('Nothing is made when a runner is revoked');
  },
};

/**
 * An account that is signed in nowhere else needs a person, and one task asks for that (21 section 14.1). It is
 * about the account and not about a sign-in, since the one that it had is gone and the next may be made in any
 * place. A task that asked to renew the old one becomes it. Its queued sessions wait meanwhile, as they do for every account with no sign-in that is ready.
 */
async function askToSignIn(
  ctx: WriteContext,
  runnerId: string,
  label: string,
  accounts: readonly SignedOut[],
) {
  const { trx, orgId } = ctx;
  const profiles = await trx
    .selectFrom('browser_profiles')
    .select(['id', 'account_id'])
    .where('org_id', '=', orgId)
    .where('runner_id', '=', runnerId)
    .execute();
  for (const { account_id, signed_in_elsewhere } of accounts) {
    const profile = profiles.find((one) => one.account_id === account_id);
    if (signed_in_elsewhere || profile === undefined) continue;
    const { rows: asked } = await sql`
      select from tasks where org_id = ${orgId} and state = 'needs_person' and kind = 'communities.account_setup'
        and ((record_kind = 'account' and record_id = ${account_id})
          or (record_kind = 'browser_profile' and record_id in (select id from browser_profiles
            where org_id = ${orgId} and account_id = ${account_id} and id <> ${profile.id})))`.execute(trx);
    // A person was asked already, for the account or for its sign-in at another place.
    if (asked.length > 0) continue;
    const task = await raiseSignIn(
      ctx.port,
      profile.id,
      `The runner ${label}, which held its sign-in, was revoked`,
    );
    if (task === null) continue;
    await trx
      .updateTable('tasks')
      .set({ record_kind: 'account', record_id: String(account_id) })
      .where('org_id', '=', orgId)
      .where('id', '=', task)
      .execute();
  }
}

async function dropSignIns(ctx: WriteContext, runnerId: string): Promise<void> {
  const { trx, orgId } = ctx;
  const gone = await trx
    .deleteFrom('browser_profiles')
    .where('org_id', '=', orgId)
    .where('runner_id', '=', runnerId)
    .returning('id')
    .execute();
  await trx
    .deleteFrom('vault_entries')
    .where('org_id', '=', orgId)
    .where('runner_id', '=', runnerId)
    .execute();
  if (gone.length === 0) return;
  // A task that asked a person to renew one of these sign-ins has nothing left to renew.
  const asked = await trx
    .selectFrom('tasks')
    .select('id')
    .where('org_id', '=', orgId)
    .where('record_kind', '=', 'browser_profile')
    .where(
      'record_id',
      'in',
      gone.map(({ id }) => id),
    )
    .where('state', '=', 'needs_person')
    .execute();
  for (const { id } of asked) {
    await follow(deskOf(ctx), 'tasks', id, {
      from: ['needs_person'],
      to: 'cancelled',
      set: { cancel_reason: 'The runner that held this sign-in was revoked' },
      event: 'task.cancelled',
    });
  }
}

/** Answers how many sessions ended. */
async function endSessions(ctx: WriteContext, runnerId: string, label: string): Promise<number> {
  const sessions = await sessionsOn(ctx, runnerId).forUpdate().execute();
  const end_detail = `The runner ${label} was revoked`;
  for (const { id, state } of sessions) {
    if (state !== 'queued') {
      await failSession({ call: ctx.port, machines: withNoBroker }, id, {
        reason: 'place_lost',
        detail: end_detail,
        cookies_changed: false,
      });
      continue;
    }
    // A sign-in that waited for this machine. It never started, so it did not fail: whoever revokes the
    // machine ends it, as `browser.session_close` would.
    await follow(deskOf(ctx), 'browser_sessions', id, {
      from: ['queued'],
      to: 'stopped',
      set: {
        ends_as: 'stopped',
        end_reason: 'place_lost',
        end_detail,
        closed_by: ctx.who.membership_id,
        closed_via_login_id: ctx.who.login_id,
      },
      event: 'session.stopped',
      params: { reason: 'place_lost' },
    });
  }
  return sessions.length;
}

/** The films stay on a machine that is refused from now on, so nobody can play or delete them there. */
async function loseRecordings({ trx, orgId }: WriteContext, runnerId: string): Promise<number> {
  const lost = await trx
    .updateTable('recordings')
    .set({ state: 'lost' })
    .where('org_id', '=', orgId)
    .where('runner_id', '=', runnerId)
    .where('state', '=', 'stored')
    .returning('id')
    .execute();
  return lost.length;
}

/** All that ends with the runner, before its own row changes. */
export async function endAllOn(
  ctx: WriteContext,
  runner: { readonly id: string; readonly label: string },
): Promise<{ signed_out: SignedOut[]; sessions_ended: number; recordings_lost: number }> {
  const signed_out = await signedInOn(ctx, runner.id);
  await askToSignIn(ctx, runner.id, runner.label, signed_out);
  // The sign-ins go before the sessions: with none left, the end of a session asks nobody to renew one.
  await dropSignIns(ctx, runner.id);
  const sessions_ended = await endSessions(ctx, runner.id, runner.label);
  const recordings_lost = await loseRecordings(ctx, runner.id);
  // Which accounts can work decides how many days of work are ready.
  if (signed_out.length > 0) await ctx.enqueue(runwayJob(ctx.orgId));
  return { signed_out, sessions_ended, recordings_lost };
}
