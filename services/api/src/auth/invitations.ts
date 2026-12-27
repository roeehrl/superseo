/**
 * Invitations: chapter 24 section 4, chapter 21 section 25. The row is made by member.invite and
 * customer.invite, the mail leaves from the job `notify.system_mail`, and the invited person accepts under
 * their own session.
 */
import { createHmac, randomBytes } from 'node:crypto';
import type { MainRole } from '@superseo/api-contract/manifest/access';
import { refuse } from '@superseo/api-contract/ops';
import type { Clock } from '@superseo/api-contract/primitives';
import type { Database, Trx } from '@superseo/db';
import { sql } from 'kysely';
import type { ReadContext, WriteContext } from '../context.ts';
import { checkRoom } from '../domain/controls/limits.ts';
import { hashToken } from '../pipeline/identify.ts';
import { invitationPage } from './addresses.ts';
import type { Mailer } from './mail/mailer.ts';
import { invitationMail, staffMail } from './mail/messages.ts';

export const invitationLastsMs = 7 * 86_400_000;

const newToken = (): string => randomBytes(32).toString('base64url');
const lastsUntil = (now: Date): Date => new Date(now.getTime() + invitationLastsMs);
const cleanAddress = (email: string): string => email.trim().toLowerCase();

export interface OpenInvitation {
  readonly id: string;
  readonly email: string;
  readonly role: MainRole;
  readonly invited_by: string | null;
  readonly sent_at: Date;
  readonly expires_at: Date;
}

/** The open invitations of the organization, the newest first. For member.list. */
export async function openInvitations(ctx: Pick<ReadContext, 'trx' | 'orgId' | 'now'>) {
  const rows = await ctx.trx
    .selectFrom('invitations')
    .select(['id', 'email', 'role', 'invited_by', 'sent_at', 'expires_at'])
    .where('org_id', '=', ctx.orgId)
    .where('state', '=', 'open')
    .where('expires_at', '>', ctx.now)
    .orderBy('sent_at', 'desc')
    .orderBy('id')
    .execute();
  return rows as OpenInvitation[];
}

/**
 * For member.invite, and for customer.invite on the admin server, where nobody of the organization invites.
 * It queues the mail. The caller names the record in its own words.
 */
export async function createInvitation(
  ctx: WriteContext,
  given: { email: string; role: MainRole },
): Promise<OpenInvitation> {
  const { trx, orgId, now } = ctx;
  const email = cleanAddress(given.email);
  if (ctx.server === 'main' && given.role === 'owner') ctx.needRole('owner');
  const members = await sql<{ email: string; state: string }>`
    select email, state from app.people_of_org()`.execute(trx);
  if (members.rows.some((row) => row.state === 'active' && row.email.toLowerCase() === email)) {
    throw refuse.invalid('email', 'This person is a member already.');
  }
  const open = await trx
    .selectFrom('invitations')
    .select(['id', 'expires_at'])
    .where('org_id', '=', orgId)
    .where('email', '=', email)
    .where('state', '=', 'open')
    .forUpdate()
    .executeTakeFirst();
  if (open !== undefined && open.expires_at > now) {
    throw refuse.state(
      'open',
      'This address has an invitation. Send it again, or withdraw it first.',
      ctx.server === 'main' ? 'member.invite_resend' : undefined,
    );
  }
  // Its 7 days are over and the sweep has not come by: the new one takes its place.
  if (open !== undefined) {
    await ctx.transition({ table: 'invitations', id: open.id, to: 'cancelled', as: 'member.invite_cancel' });
  }
  const row = await trx
    .insertInto('invitations')
    .values({
      id: ctx.ids.next(),
      org_id: orgId,
      email,
      role: given.role,
      invited_by: ctx.who.membership_id,
      // Nobody holds this one: the token of the mail is made when the mail is.
      token_hash: hashToken(newToken()),
      sent_at: now,
      expires_at: lastsUntil(now),
    })
    .returning(['id', 'email', 'role', 'invited_by', 'sent_at', 'expires_at'])
    .executeTakeFirstOrThrow();
  await queueMail(ctx, row.id);
  return row as OpenInvitation;
}

/** For member.invite_resend: the same address and role, 7 new days, and the earlier link stops working. */
export async function resendInvitation(ctx: WriteContext, id: string): Promise<OpenInvitation> {
  const { now } = ctx;
  const row = await ctx.trx
    .selectFrom('invitations')
    .select(['state', 'expires_at', 'role'])
    .where('id', '=', id)
    .where('org_id', '=', ctx.orgId)
    .executeTakeFirst();
  if (row === undefined) throw refuse.notFound('invitation');
  if (row.state === 'open' && row.expires_at <= now) {
    throw refuse.state('expired', 'Invite the person again.', 'member.invite');
  }
  if (ctx.server === 'main' && row.role === 'owner') ctx.needRole('owner');
  const changed = await ctx.transition({
    table: 'invitations',
    id,
    to: 'open',
    from: ['open'],
    set: { token_hash: hashToken(newToken()), sent_at: now, expires_at: lastsUntil(now) },
  });
  await queueMail(ctx, id);
  const { email, role, invited_by } = changed.row as unknown as OpenInvitation;
  return { id, email, role, invited_by, sent_at: now, expires_at: lastsUntil(now) };
}

/** For member.invite_cancel. */
export async function cancelInvitation(ctx: WriteContext, id: string): Promise<void> {
  await ctx.transition({ table: 'invitations', id, to: 'cancelled', from: ['open'] });
}

const queueMail = (ctx: WriteContext, id: string): Promise<void> =>
  ctx.enqueue({ kind: 'notify.system_mail', payload: { invitation_id: id }, key: `invitation:${id}` });

export interface MailParts {
  /** As superseo_api: the job works for one organization. */
  readonly database: Database;
  readonly mailer: Mailer;
  readonly clock: Pick<Clock, 'now'>;
  /** APP_ORIGIN and ADMIN_ORIGIN. */
  readonly appOrigin: string;
  readonly adminOrigin: string;
  /** Server secret used to derive a retry-stable invitation token per `(invitationId, sent_at, expires_at)`. */
  readonly tokenSecret?: string;
}

/**
 * For the job `notify.system_mail`. Makes the token, so that it is in the mail alone and in no queue, and
 * sends the invitation. Retries for the same send (`sent_at`, `expires_at`) derive the same token and
 * idempotency key when `tokenSecret` is given. False: it is not open any more. A throw is tried again unless
 * `isWorthRetry` of ./mail/mailer.ts says no.
 */
export async function sendInvitation(
  parts: MailParts,
  about: { orgId: string; invitationId: string },
): Promise<boolean> {
  const { database, mailer, clock, tokenSecret } = parts;
  const found = await database.transaction({ kind: 'job', app: 'app', orgId: about.orgId }, async (trx) => {
    const existing = await trx
      .selectFrom('invitations')
      .select(['email', 'role', 'sent_at', 'expires_at', 'invited_by', 'token_hash'])
      .where('id', '=', about.invitationId)
      .where('org_id', '=', about.orgId)
      .where('state', '=', 'open')
      .where('expires_at', '>', clock.now())
      .forUpdate()
      .executeTakeFirst();
    if (existing === undefined) return undefined;
    const token =
      tokenSecret === undefined
        ? newToken()
        : createHmac('sha256', tokenSecret)
            .update(
              `invitation:${about.orgId}:${about.invitationId}:${existing.sent_at.toISOString()}:${existing.expires_at.toISOString()}`,
            )
            .digest('base64url');
    const tokenHash = hashToken(token);
    if (!existing.token_hash.equals(tokenHash)) {
      await trx
        .updateTable('invitations')
        .set({ token_hash: tokenHash })
        .where('id', '=', about.invitationId)
        .where('org_id', '=', about.orgId)
        .execute();
    }
    const { name: organization } = await trx
      .selectFrom('organizations')
      .select('name')
      .where('id', '=', about.orgId)
      .executeTakeFirstOrThrow();
    const people = await sql<{ membership_id: string; name: string; email: string }>`
      select membership_id, name, email from app.people_of_org()`.execute(trx);
    const by = people.rows.find(({ membership_id }) => membership_id === existing.invited_by);
    return {
      ...existing,
      token,
      tokenHash,
      organization,
      by: by === undefined ? null : by.name || by.email,
    };
  });
  if (found === undefined) return false;
  await mailer.send(
    invitationMail({
      to: found.email,
      url: invitationPage(parts.appOrigin, found.token),
      organization: found.organization,
      invitedBy: found.by,
      role: found.role,
      expiresAt: found.expires_at,
      // Same token hash on retries for the same invitation send so the mail service deduplicates.
      key: `invitation-${found.tokenHash.toString('hex')}`,
    }),
  );
  return true;
}

/** The mail of staff.invite. There is no token: the first sign-in with the address opens the place. */
export async function sendStaffInvitation(
  parts: Pick<MailParts, 'mailer' | 'adminOrigin'>,
  about: { staffId: string; email: string; role: string },
): Promise<void> {
  await parts.mailer.send(
    staffMail({
      to: about.email,
      url: new URL('/sign-in', parts.adminOrigin).href,
      role: about.role,
      key: `staff-invitation-${about.staffId}`,
    }),
  );
}

export interface InvitationSeen {
  readonly id: string;
  readonly org_id: string;
  readonly org_name: string;
  readonly email: string;
  readonly role: MainRole;
  /** `expired` from the moment its time is over, whether or not the sweep came by. */
  readonly state: 'open' | 'accepted' | 'cancelled' | 'expired';
  readonly expires_at: Date;
}

/** What the invitation page shows to whoever holds the link. */
export async function invitationOf(trx: Trx, token: string, now: Date): Promise<InvitationSeen | undefined> {
  const found = await sql<InvitationSeen>`
    select * from app.invitation_by_token(${hashToken(token)})`.execute(trx);
  const [row] = found.rows;
  if (row === undefined) return undefined;
  return row.state === 'open' && row.expires_at <= now ? { ...row, state: 'expired' } : row;
}

export type AcceptContext = Pick<WriteContext, 'trx' | 'caller' | 'now' | 'ids' | 'transition'>;

/**
 * For member.invite_accept. `ctx.trx` works for the organization that invited, which is not yet one of the
 * person's: `invitationOf` says which it is. The person's session moves there.
 */
export async function acceptInvitation(
  ctx: AcceptContext,
  token: string,
): Promise<{ org_id: string; org_name: string; membership_id: string; role: MainRole }> {
  const { trx, caller, now } = ctx;
  if (caller.kind !== 'person' || caller.sessionId === null) {
    throw refuse.never({ text: 'The invited person accepts it in the page.', screen: 'SignIn' });
  }
  const found = await invitationOf(trx, token, now);
  if (found === undefined) throw refuse.notFound('invitation');
  // Of two that accept it at the same moment, the second waits here and then sees that it is accepted.
  await trx
    .selectFrom('invitations')
    .select('id')
    .where('org_id', '=', found.org_id)
    .where('id', '=', found.id)
    .forUpdate()
    .execute();
  const invitation = (await invitationOf(trx, token, now)) ?? found;
  if (invitation.state !== 'open') {
    throw refuse.state(invitation.state, 'Ask the person who invited you for a new one.');
  }
  const identity = await trx
    .selectFrom('identities')
    .select(['email', 'email_verified_at'])
    .where('id', '=', caller.identityId)
    .executeTakeFirstOrThrow();
  // The address was proved by a sign-in: a session that Google opened for another address holds nothing here.
  if (
    cleanAddress(identity.email) !== cleanAddress(invitation.email) ||
    identity.email_verified_at === null
  ) {
    throw refuse.role('the invited address', `Sign in with ${invitation.email} to accept this invitation.`);
  }
  const { org_id, role } = invitation;
  const before = await trx
    .selectFrom('memberships')
    .select(['id', 'state'])
    .where('org_id', '=', org_id)
    .where('identity_id', '=', caller.identityId)
    .forUpdate()
    .executeTakeFirst();
  if (before?.state === 'active') {
    throw refuse.state('accepted', 'You are a member of this organization already.');
  }
  await checkRoom({ trx, now, orgId: org_id }, 'people');
  let membershipId = before?.id;
  if (membershipId === undefined) {
    membershipId = ctx.ids.next();
    await trx
      .insertInto('memberships')
      .values({ id: membershipId, org_id, identity_id: caller.identityId, role, joined_at: now })
      .execute();
  } else {
    // A person who was removed and comes back has the same row, so that what they decided keeps its name.
    await trx
      .updateTable('memberships')
      .set({ state: 'active', role, joined_at: now, removed_at: null, removed_by: null })
      .where('org_id', '=', org_id)
      .where('id', '=', membershipId)
      .execute();
  }
  await ctx.transition({
    table: 'invitations',
    id: invitation.id,
    to: 'accepted',
    from: ['open'],
    as: 'member.invite_accept',
    set: { accepted_as: membershipId, accepted_at: now },
  });
  await trx
    .updateTable('sessions')
    .set({ current_org_id: org_id })
    .where('id', '=', caller.sessionId)
    .execute();
  return { org_id, org_name: invitation.org_name, membership_id: membershipId, role };
}
