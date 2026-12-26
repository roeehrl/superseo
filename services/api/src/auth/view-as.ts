/**
 * "View as": chapter 24 section 12. The platform owner reads one organization through the admin routes for 30
 * minutes. The customer sees it in their own access log (D48): who, when, how long and why.
 *
 * Every function here works in a transaction of the admin server that names the organization, so the
 * contracts of `support.view_as_*` that change something take `org_id`.
 */
import type { MainRole } from '@superseo/api-contract/manifest/access';
import { refuse } from '@superseo/api-contract/ops';
import type { ApiCaller } from '@superseo/api-contract/ports';
import type { SupportSessions, Trx } from '@superseo/db';
import type { Selectable } from 'kysely';
import type { WriteContext } from '../context.ts';
import { namedBy } from '../pipeline/who.ts';

export const viewAsLastsMs = 30 * 60_000;

export type ViewAsSession = Selectable<SupportSessions>;
type Step = 'started' | 'screen_opened' | 'writing_enabled' | 'ended';
type ViewAsContext = Pick<WriteContext, 'trx' | 'caller' | 'now' | 'orgId' | 'ids'>;

/** The customer's own record of it. */
async function tell(
  trx: Trx,
  caller: ApiCaller,
  row: {
    orgId: string;
    sessionId: string;
    step: Step;
    reason: string;
    subject?: string;
    durationSeconds?: number;
  },
): Promise<void> {
  await trx
    .insertInto('access_log')
    .values({
      org_id: row.orgId,
      kind: 'support_session',
      ...namedBy(caller),
      support_session_id: row.sessionId,
      support_step: row.step,
      reason: row.reason,
      subject: row.subject ?? '',
      duration_seconds: row.durationSeconds ?? null,
    })
    .execute();
}

function ownerOf(caller: ApiCaller) {
  if ((caller.kind !== 'person' && caller.kind !== 'support') || caller.server !== 'admin') {
    throw refuse.never({
      text: 'The platform owner opens "View as" in the admin app.',
      screen: 'AdminSupport',
    });
  }
  if (caller.role !== 'owner') throw refuse.role('owner');
  return caller;
}

function typed(reason: string): string {
  const text = reason.trim();
  if (text === '') throw refuse.invalid('reason', 'Type why you open it. The customer reads this.');
  return text;
}

const seconds = (from: Date, to: Date): number =>
  Math.max(0, Math.floor((to.getTime() - from.getTime()) / 1000));

/** The session that is open now, or undefined. */
export async function openViewAs(
  ctx: Pick<WriteContext, 'trx' | 'now'>,
  identityId: string,
): Promise<ViewAsSession | undefined> {
  return ctx.trx
    .selectFrom('support_sessions')
    .selectAll()
    .where('identity_id', '=', identityId)
    .where('ended_at', 'is', null)
    .where('ends_at', '>', ctx.now)
    .executeTakeFirst();
}

/** For support.view_as_start. The pipeline has checked the role, the confirmation and the fresh sign-in. */
export async function startViewAs(
  ctx: ViewAsContext,
  given: { reason: string; readsAsRole: MainRole; readsAsMembershipId?: string | null },
): Promise<ViewAsSession> {
  const { trx, orgId, now } = ctx;
  const caller = ownerOf(ctx.caller);
  if (caller.kind !== 'person')
    throw refuse.never({ text: 'End this session first.', screen: 'AdminSupport' });
  const reason = typed(given.reason);
  const organization = await trx
    .selectFrom('organizations')
    .select('name')
    .where('id', '=', orgId)
    .executeTakeFirst();
  if (organization === undefined) throw refuse.notFound('organization');

  let role: MainRole = given.readsAsRole;
  if (given.readsAsMembershipId != null) {
    const member = await trx
      .selectFrom('memberships')
      .select('role')
      .where('id', '=', given.readsAsMembershipId)
      .where('org_id', '=', orgId)
      .where('state', '=', 'active')
      .executeTakeFirst();
    if (member === undefined) throw refuse.notFound('member');
    role = member.role as MainRole;
  }

  const before = await trx
    .selectFrom('support_sessions')
    .selectAll()
    .where('identity_id', '=', caller.identityId)
    .where('ended_at', 'is', null)
    .forUpdate()
    .executeTakeFirst();
  if (before !== undefined) {
    if (before.ends_at > now) {
      throw refuse.state('open', `End the session in ${before.org_name} first.`, 'support.view_as_end');
    }
    // Its row for the customer can be written here only for the same customer. The sweep of the timers, which
    // runs every minute, writes the others.
    if (before.org_id !== orgId) {
      throw refuse.state('closing', `The session in ${before.org_name} is closing. Try again in a minute.`);
    }
    await close(trx, caller, before, before.ends_at, 'ran_out');
  }

  const session = await trx
    .insertInto('support_sessions')
    .values({
      id: ctx.ids.next(),
      identity_id: caller.identityId,
      org_id: orgId,
      org_name: organization.name,
      reads_as_role: role,
      reads_as_membership_id: given.readsAsMembershipId ?? null,
      reason,
      started_at: now,
      ends_at: new Date(now.getTime() + viewAsLastsMs),
    })
    .returningAll()
    .executeTakeFirstOrThrow();
  await tell(trx, caller, { orgId, sessionId: session.id, step: 'started', reason });
  return session;
}

async function lockOpen(ctx: ViewAsContext, id: string) {
  const caller = ownerOf(ctx.caller);
  const session = await ctx.trx
    .selectFrom('support_sessions')
    .selectAll()
    .where('id', '=', id)
    .where('identity_id', '=', caller.identityId)
    .where('org_id', '=', ctx.orgId)
    .forUpdate()
    .executeTakeFirst();
  if (session === undefined) throw refuse.notFound('"View as" session');
  if (session.ended_at !== null || session.ends_at <= ctx.now) {
    throw refuse.state('over', 'Start a new one.', 'support.view_as_start');
  }
  return { caller, session };
}

/** For support.view_as_write_enable. The time that is left stays as it is. */
export async function enableViewAsWriting(
  ctx: ViewAsContext,
  given: { id: string; reason: string },
): Promise<ViewAsSession> {
  const reason = typed(given.reason);
  const { caller, session } = await lockOpen(ctx, given.id);
  if (session.write_enabled_at !== null) throw refuse.state('open for writing', 'Writing is on already.');
  const changed = await ctx.trx
    .updateTable('support_sessions')
    .set({ write_enabled_at: ctx.now, write_reason: reason })
    .where('id', '=', session.id)
    .returningAll()
    .executeTakeFirstOrThrow();
  await tell(ctx.trx, caller, { orgId: ctx.orgId, sessionId: session.id, step: 'writing_enabled', reason });
  return changed;
}

/** For support.view_as_end. */
export async function endViewAs(ctx: ViewAsContext, id: string): Promise<ViewAsSession> {
  const { caller, session } = await lockOpen(ctx, id);
  return close(ctx.trx, caller, session, ctx.now, 'by_hand');
}

async function close(
  trx: Trx,
  caller: ReturnType<typeof ownerOf>,
  session: ViewAsSession,
  at: Date,
  how: 'by_hand' | 'ran_out',
): Promise<ViewAsSession> {
  const ended = await trx
    .updateTable('support_sessions')
    .set({ ended_at: at, how_ended: how, ended_by: how === 'by_hand' ? caller.identityId : null })
    .where('id', '=', session.id)
    .returningAll()
    .executeTakeFirstOrThrow();
  if (session.org_id !== null) {
    await tell(trx, caller, {
      orgId: session.org_id,
      sessionId: session.id,
      step: 'ended',
      reason: session.reason,
      durationSeconds: seconds(session.started_at, at),
    });
  }
  return ended;
}

/** The customer's log names each screen that was opened inside the session. */
export async function noteViewAsScreen(
  ctx: Pick<WriteContext, 'trx' | 'caller'>,
  screen: string,
): Promise<void> {
  const { trx, caller } = ctx;
  if (caller.kind !== 'support')
    throw refuse.expired('No "View as" session is open.', { screen: 'AdminSupport' });
  const { reason } = await trx
    .selectFrom('support_sessions')
    .select('reason')
    .where('id', '=', caller.supportSessionId)
    .executeTakeFirstOrThrow();
  await tell(trx, caller, {
    orgId: caller.orgId,
    sessionId: caller.supportSessionId,
    step: 'screen_opened',
    reason,
    subject: screen,
  });
}

/** The sessions of the whole team, the newest first, for support.view_as_list. */
export async function viewAsHistory(
  trx: Trx,
  page: { limit: number; before?: Date | undefined },
): Promise<readonly ViewAsSession[]> {
  let query = trx.selectFrom('support_sessions').selectAll();
  if (page.before !== undefined) query = query.where('started_at', '<', page.before);
  return query.orderBy('started_at', 'desc').orderBy('id', 'desc').limit(page.limit).execute();
}
