/** The sessions of "View as", as AdminSupport and AdminRecords show them. Chapter 24 section 12. */
import type { MainRole } from '@superseo/api-contract/manifest/access';
import { refuse } from '@superseo/api-contract/ops';
import { adminOperations } from '@superseo/api-contract/registry';
import { sql } from 'kysely';
import type { ViewAsSession } from '../../auth/view-as.ts';
import type { ReadContext, WriteContext } from '../../context.ts';
import { namedBy } from '../../pipeline/who.ts';
import { distinct, peopleAt } from './people.ts';

interface Trace {
  readonly session_id: string;
  /** The moments come as the text that PostgreSQL puts into JSON. */
  readonly screens: { readonly screen: string; readonly at: string }[];
  readonly row_id: string | null;
  readonly row_at: Date | null;
  readonly row_name: string | null;
  readonly row_reason: string | null;
}

/** What starts, widens and ends a session is no change that was made in it. */
const ofTheSession = adminOperations.filter(({ group }) => group === 'support').map(({ name }) => name);

/** The changes that were made in each session, and those that were refused. */
async function writesOf(ctx: ReadContext, sessions: readonly ViewAsSession[]) {
  const begins = sessions.map((session) => session.started_at.getTime());
  const rows = await ctx.trx
    .selectFrom('audit_log')
    .select([
      'support_session_id',
      sql<string>`count(*) filter (where outcome in ('ok', 'released'))`.as('made'),
      sql<string>`count(*) filter (where outcome = 'refused')`.as('refused'),
    ])
    .where(
      'support_session_id',
      'in',
      sessions.map(({ id }) => id),
    )
    // The table is cut by month, so the time says which months are read.
    .where('at', '>=', new Date(Math.min(...begins)))
    .where('effect', 'in', ['WRITE', 'DANGER'])
    .where('operation', 'not in', ofTheSession)
    .groupBy('support_session_id')
    .execute();
  return new Map(
    rows.map((row) => [row.support_session_id, { made: Number(row.made), refused: Number(row.refused) }]),
  );
}

/** Reads what belongs to these sessions, and answers each as it is shown. */
export async function showSessions(ctx: ReadContext, sessions: readonly ViewAsSession[]) {
  if (sessions.length === 0) return [];
  const { trx, now } = ctx;
  const traces = await sql<Trace>`
    select * from app.view_as_traces(${sessions.map(({ id }) => id)}::uuid[])`.execute(trx);
  const writes = await writesOf(ctx, sessions);
  const chosen = distinct(sessions.map((session) => session.reads_as_membership_id));
  const members = new Map(
    chosen.length === 0
      ? []
      : (
          await trx
            .selectFrom('memberships')
            .select(['id', 'identity_id'])
            .where('id', 'in', chosen)
            .execute()
        ).map((row) => [row.id, row.identity_id] as const),
  );
  const named = await peopleAt(
    ctx,
    [...sessions.map((session) => session.identity_id), ...members.values()].map((identity_id) => ({
      identity_id,
      org_id: null,
    })),
  );
  const nameOf = (identityId: string) => named({ identity_id: identityId, org_id: null }).name;

  return sessions.map((session) => {
    const trace = traces.rows.find((row) => row.session_id === session.id);
    const member = session.reads_as_membership_id;
    const memberIdentity = member === null ? undefined : members.get(member);
    // The sweep closes a session that ran out within a minute. It is over from the moment itself.
    const is_open = session.ended_at === null && session.ends_at > now;
    const ends_at = session.ended_at ?? session.ends_at;
    const until = is_open ? now : ends_at;
    return {
      id: session.id,
      by: { identity_id: session.identity_id, name: nameOf(session.identity_id) },
      organization: { id: session.org_id, name: session.org_name },
      reads_as: {
        role: session.reads_as_role as MainRole,
        member:
          member === null || memberIdentity === undefined
            ? null
            : { membership_id: member, name: nameOf(memberIdentity) },
      },
      reason: session.reason,
      is_open,
      started_at: session.started_at,
      ends_at,
      how_ended: is_open ? null : ((session.how_ended ?? 'ran_out') as 'by_hand' | 'ran_out'),
      duration_seconds: Math.max(0, Math.floor((until.getTime() - session.started_at.getTime()) / 1000)),
      writing:
        session.write_enabled_at === null
          ? null
          : { enabled_at: session.write_enabled_at, reason: session.write_reason ?? '' },
      writes: writes.get(session.id) ?? { made: 0, refused: 0 },
      screens: (trace?.screens ?? []).map(({ screen, at }) => ({ screen, at: new Date(at) })),
      customer_sees:
        trace?.row_id == null || trace.row_at === null
          ? null
          : {
              id: trace.row_id,
              at: trace.row_at,
              name: trace.row_name ?? '',
              reason: trace.row_reason ?? '',
            },
    };
  });
}

/**
 * What stands in the way of a new session, in the words with which `startViewAs` refuses it. `would` asks it before
 * the person signs in again for a session that could not start (chapter 20 section 2).
 */
export async function checkCanStart(ctx: ReadContext): Promise<void> {
  const before = await ctx.trx
    .selectFrom('support_sessions')
    .select(['org_id', 'org_name', 'ends_at'])
    .where('identity_id', '=', ctx.who.identity_id)
    .where('ended_at', 'is', null)
    .executeTakeFirst();
  if (before === undefined) return;
  if (before.ends_at > ctx.now) {
    throw refuse.state('open', `End the session in ${before.org_name} first.`, 'support.view_as_end');
  }
  // It ran out, and the sweep of the timers has not closed it yet. One of the same organization is closed by the start.
  if (before.org_id !== ctx.orgId) {
    throw refuse.state('closing', `The session in ${before.org_name} is closing. Try again in a minute.`);
  }
}

/**
 * Ends a session of the caller before its 30 minutes are over: by hand, from inside it, or by the owner's agent,
 * which may end one although it can never start one (18b section 5.4). The customer's own log says how long it was.
 */
export async function endSession(ctx: WriteContext, id: string): Promise<ViewAsSession> {
  const { trx, orgId, now, caller } = ctx;
  const identityId = ctx.who.identity_id;
  const session =
    identityId === null
      ? undefined
      : await trx
          .selectFrom('support_sessions')
          .selectAll()
          .where('org_id', '=', orgId)
          .where('id', '=', id)
          .where('identity_id', '=', identityId)
          .forUpdate()
          .executeTakeFirst();
  if (session === undefined) throw refuse.notFound('"View as" session');
  if (session.ended_at !== null || session.ends_at <= now) {
    throw refuse.state('over', 'It has ended already. Nothing is open.', 'support.view_as_list');
  }
  const ended = await trx
    .updateTable('support_sessions')
    .set({ ended_at: now, how_ended: 'by_hand', ended_by: identityId })
    .where('id', '=', id)
    .returningAll()
    .executeTakeFirstOrThrow();
  await trx
    .insertInto('access_log')
    .values({
      org_id: orgId,
      kind: 'support_session',
      ...namedBy(caller),
      support_session_id: id,
      support_step: 'ended',
      reason: session.reason,
      duration_seconds: Math.max(0, Math.floor((now.getTime() - session.started_at.getTime()) / 1000)),
    })
    .execute();
  return ended;
}
