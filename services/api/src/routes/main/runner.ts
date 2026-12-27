import { refuse } from '@superseo/api-contract/ops';
import contracts from '@superseo/api-contract/ops/main/runner';
import { sql } from 'kysely';
import type { ReadContext, WriteContext } from '../../context.ts';
import { mainRoutes } from '../../declare.ts';
import { enrollCodeHash, enrollCodeLasts, newEnrollCode } from '../../domain/fleet/enroll.ts';
import { liveStates, ownRunners, showOwn, waitsFor, week } from '../../domain/fleet/own.ts';
import { endAllOn, endsWith } from '../../domain/fleet/revoke.ts';
import { checkRunnerRoom } from '../../domain/fleet/room.ts';
import { heartbeats, type RunnerRead, runnerColumns } from '../../domain/fleet/runners.ts';
import { isAfter, readCursor, toPage } from '../../page.ts';

type Kind = 'open_web' | 'signed_in' | 'sign_in' | 'keep_alive';
type ProfileState = 'signing_in' | 'ready' | 'needs_sign_in';

/** The accounts with a sign-in on the machine, by handle. */
async function accountsOn({ trx, orgId, productId, now }: ReadContext, runnerId: string) {
  const { rows } = await sql<{
    account_id: string;
    handle: string;
    label: string;
    profile_id: string;
    state: ProfileState;
    signed_in_at: Date | null;
    last_used_at: Date | null;
    sign_in_ends_at: Date | null;
    sessions_28d: number;
    challenged_28d: number;
  }>`
    select a.id as account_id, a.handle, a.label, p.id as profile_id, p.state, p.signed_in_at, p.last_used_at,
      p.sign_in_ends_at, s.sessions_28d, s.challenged_28d
    from browser_profiles p
    join accounts a on a.org_id = p.org_id and a.id = p.account_id
    cross join lateral (
      select count(*)::integer as sessions_28d,
        (count(*) filter (where s.challenge_count > 0))::integer as challenged_28d
      from browser_sessions s
      where s.org_id = p.org_id and s.account_id = p.account_id and s.runner_id = p.runner_id
        and s.starting_at > ${now}::timestamptz - interval '28 days'
        and (${productId}::uuid is null or s.product_id = ${productId}::uuid)
    ) s
    where p.org_id = ${orgId} and p.runner_id = ${runnerId}
    order by a.handle, a.id`.execute(trx);
  return rows;
}

/** What it runs or holds, and then what waits for it, the oldest first. */
async function queueOf({ trx, orgId, productId }: ReadContext, runnerId: string) {
  const { rows } = await sql<{
    session_id: string;
    kind: Kind;
    state: 'queued' | (typeof liveStates)[number];
    account_id: string | null;
    handle: string | null;
    task_id: string | null;
    title: string | null;
    product_id: string | null;
    queued_at: Date;
    started_at: Date | null;
  }>`
    select s.id as session_id, s.kind, s.state, a.id as account_id, a.handle, t.id as task_id, t.title, s.product_id,
      s.queued_at, s.starting_at as started_at
    from browser_sessions s
    left join accounts a on a.org_id = s.org_id and a.id = s.account_id
    left join tasks t on t.org_id = s.org_id and t.id = s.task_id
    where s.org_id = ${orgId} and (${productId}::uuid is null or s.product_id = ${productId}::uuid)
      and ((s.runner_id = ${runnerId} and s.state = any (${[...liveStates]}::text[]))
        or ${waitsFor(sql`${runnerId}::uuid`)})
    order by s.state = 'queued', coalesce(s.starting_at, s.queued_at), s.id`.execute(trx);
  return rows.map(({ account_id, handle, task_id, title, ...session }) => ({
    ...session,
    account: account_id === null ? null : { id: account_id, handle: handle ?? '' },
    task: task_id === null ? null : { id: task_id, title: title ?? '' },
  }));
}

async function show(ctx: ReadContext, row: RunnerRead) {
  const [runner] = await showOwn(ctx, [row]);
  if (runner === undefined) throw refuse.notFound('runner');
  return runner;
}

/** The runner, locked: what a call decides by does not change under it. */
async function lockRunner(ctx: WriteContext, id: string): Promise<RunnerRead> {
  const row = await ownRunners(ctx).where('id', '=', id).forUpdate().executeTakeFirst();
  if (row === undefined) throw refuse.notFound('runner');
  return row;
}

function mustNotBeRevoked(runner: RunnerRead): void {
  if (runner.state !== 'revoked') return;
  throw refuse.state('revoked', 'Enrol the machine again to use it.', 'runner.enroll_start');
}

const counted = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

export default mainRoutes(contracts, {
  'runner.list': {
    async run(ctx, input) {
      const states = input.states ?? ['enrolling', 'enrolled'];
      const rows = await ownRunners(ctx)
        .where('state', 'in', [...states])
        // A code that ran out unused is no runner. Making the next one deletes it.
        .where((eb) => eb.or([eb('state', '<>', 'enrolling'), eb('enroll_expires_at', '>', ctx.now)]))
        .where(isAfter('created_at', 'id', readCursor(input.cursor)))
        .orderBy('created_at', 'desc')
        .orderBy('id', 'desc')
        .limit(input.limit + 1)
        .execute();
      const shown = await showOwn(ctx, rows);
      const byId = new Map(shown.map((runner) => [runner.id, runner]));
      const page = toPage(
        rows,
        input.limit,
        (row) => [row.created_at, row.id],
        (row) => byId.get(row.id),
      );
      return { ...page, items: page.items.filter((runner) => runner !== undefined) };
    },
  },

  'runner.get': {
    async run(ctx, input) {
      const row = await ownRunners(ctx).where('id', '=', input.runner_id).executeTakeFirst();
      if (row === undefined) throw refuse.notFound('runner');
      return {
        ...(await show(ctx, row)),
        accounts: await accountsOn(ctx, row.id),
        queue: await queueOf(ctx, row.id),
        off_7d: heartbeats(row, new Date(ctx.now.getTime() - week), ctx.now).off,
      };
    },
  },

  'runner.enroll_start': {
    async run(ctx, input) {
      const { trx, orgId, now } = ctx;
      await trx
        .deleteFrom('runners')
        .where('org_id', '=', orgId)
        .where('state', '=', 'enrolling')
        .where('enroll_expires_at', '<=', now)
        .execute();
      await checkRunnerRoom(ctx);
      const code = newEnrollCode();
      const expires_at = new Date(now.getTime() + enrollCodeLasts);
      const row = await trx
        .insertInto('runners')
        .values({
          id: ctx.ids.next(),
          org_id: orgId,
          label: input.label,
          enroll_code_hash: enrollCodeHash(code),
          enroll_expires_at: expires_at,
          enroll_started_by: ctx.who.membership_id,
        })
        .returning(runnerColumns)
        .executeTakeFirstOrThrow();
      ctx.record({ kind: 'runner', id: row.id, name: row.label });
      ctx.audit({ details: { expires_at: expires_at.toISOString() } });
      return { runner: await show(ctx, row), code, expires_at };
    },
  },

  'runner.update': {
    async run(ctx, input) {
      const before = await lockRunner(ctx, input.runner_id);
      if (before.label === input.label) {
        ctx.unchanged();
        return show(ctx, before);
      }
      const row = await ctx.trx
        .updateTable('runners')
        .set({ label: input.label })
        .where('org_id', '=', ctx.orgId)
        .where('id', '=', before.id)
        .returning(runnerColumns)
        .executeTakeFirstOrThrow();
      ctx.record({ kind: 'runner', id: row.id, name: row.label });
      ctx.audit({ details: { label_before: before.label, label: row.label } });
      return show(ctx, row);
    },
  },

  'runner.revoke': {
    async would(ctx, input) {
      const row = await ownRunners(ctx).where('id', '=', input.runner_id).executeTakeFirst();
      if (row === undefined) throw refuse.notFound('runner');
      mustNotBeRevoked(row);
      if (row.state === 'enrolling') {
        return { what: `Cancels the one-time code of ${row.label}. No machine has used it.` };
      }
      const { accounts, vault_entries, recordings, sessions } = await endsWith(ctx, row.id);
      const waiting = sessions.filter(({ state }) => state === 'queued').length;
      const stranded = accounts.filter(({ signed_in_elsewhere }) => !signed_in_elsewhere);
      const parts = [
        `Ends the connection of ${row.label} for good and refuses its key.`,
        `It ends ${counted(sessions.length, 'session')} and removes ${counted(accounts.length, 'sign-in')} and ${counted(vault_entries, 'vault entry', 'vault entries')}.`,
        ...(waiting === 0
          ? []
          : [
              `Of the sessions, ${counted(waiting, 'sign-in that waits', 'sign-ins that wait')} for this machine.`,
            ]),
        ...(recordings === 0
          ? []
          : [`${counted(recordings, 'recording')} on the machine can no longer be played.`]),
        ...(stranded.length === 0
          ? []
          : [
              `Signed in nowhere else: ${stranded.map(({ handle }) => handle).join(', ')}. Their sessions wait until a person signs in again, and a task asks for it.`,
            ]),
        'To use the machine again, enrol it with a new code.',
      ];
      return { what: parts.join(' ') };
    },
    async run(ctx, input) {
      const before = await lockRunner(ctx, input.runner_id);
      mustNotBeRevoked(before);
      const { signed_out, sessions_ended, recordings_lost } = await endAllOn(ctx, before);
      const row = await ctx.trx
        .updateTable('runners')
        .set({
          state: 'revoked',
          enroll_code_hash: null,
          revoked_at: ctx.now,
          revoked_by: ctx.who.membership_id,
          revoked_via_login_id: ctx.who.login_id,
          online_since: null,
          ...(before.online_since === null ? {} : { offline_since: ctx.now }),
        })
        .where('org_id', '=', ctx.orgId)
        .where('id', '=', before.id)
        .returning(runnerColumns)
        .executeTakeFirstOrThrow();
      ctx.record({ kind: 'runner', id: row.id, name: row.label });
      ctx.audit({
        details: {
          state_before: before.state,
          sign_ins_removed: signed_out.length,
          sessions_ended,
          recordings_lost,
        },
      });
      return { runner: await show(ctx, row), signed_out, sessions_ended, recordings_lost };
    },
  },
});
