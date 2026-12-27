import { refuse } from '@superseo/api-contract/ops';
import contracts from '@superseo/api-contract/ops/main/member';
import { sql } from 'kysely';
import {
  acceptInvitation,
  cancelInvitation,
  createInvitation,
  type InvitationSeen,
  invitationOf,
  openInvitations,
  resendInvitation,
} from '../../auth/invitations.ts';
import type { ReadContext, WriteContext } from '../../context.ts';
import { mainRoutes } from '../../declare.ts';
import { checkRoom } from '../../domain/controls/limits.ts';
import { readMembers, showInvitations } from '../../domain/people/members.ts';
import { removeMember, sayRemoval, sayRole, setRole } from '../../domain/people/membership.ts';
import { endOwnSession, ownSessions, sayEnd, updateProfile } from '../../domain/people/own.ts';

async function invitationShown(ctx: ReadContext, invitation: Parameters<typeof showInvitations>[1][number]) {
  const [shown] = await showInvitations(ctx, [invitation]);
  if (shown === undefined) throw new Error('One invitation was given');
  return shown;
}

/** An invitation is named by its address: whoever reads the audit log sees whom it was for. */
const about = (ctx: WriteContext, { id, email }: { id: string; email: string }) =>
  ctx.record({ kind: 'invitation', id, name: email });

/** The plan's limit of people, for somebody who may accept this and would be one more. */
async function checkPlace(ctx: WriteContext, invitation: InvitationSeen): Promise<void> {
  if (invitation.state !== 'open') return;
  const { rows } = await sql`
    select from identities i where i.id = ${ctx.who.identity_id} and i.email = ${invitation.email}
      and not exists (select from memberships m
        where m.org_id = ${ctx.orgId} and m.identity_id = i.id and m.state = 'active')`.execute(ctx.trx);
  if (rows.length > 0) await checkRoom(ctx, 'people');
}

/** Of two calls for one address, the second waits here and then finds the invitation of the first. */
const oneAtATime = (ctx: WriteContext, email: string) =>
  sql`select pg_advisory_xact_lock(hashtextextended(${`invitation ${ctx.orgId} ${email.trim().toLowerCase()}`}, 0))`.execute(
    ctx.trx,
  );

/**
 * The invitation of this link as it is once no other call can change it: of two that accept it at the same
 * moment, the second waits and then sees that it is accepted.
 */
async function heldInvitation(ctx: WriteContext, token: string): Promise<InvitationSeen | undefined> {
  const found = await invitationOf(ctx.trx, token, ctx.now);
  if (found === undefined) return undefined;
  await ctx.trx
    .selectFrom('invitations')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', found.id)
    .forUpdate()
    .execute();
  return invitationOf(ctx.trx, token, ctx.now);
}

export default mainRoutes(contracts, {
  'member.list': {
    async run(ctx, input) {
      const page = await readMembers(ctx, input);
      const open = input.cursor === undefined ? await openInvitations(ctx) : [];
      return { ...page, invitations: await showInvitations(ctx, open) };
    },
  },

  'member.invite': {
    async run(ctx, input) {
      await oneAtATime(ctx, input.email);
      const invitation = await createInvitation(ctx, input);
      about(ctx, invitation);
      ctx.audit({ details: { role: invitation.role } });
      // Each open invitation keeps a place, so that nobody accepts one and is turned away. The first check waits
      // for a call that invites at the same moment, and the second sees what that one wrote.
      await checkRoom(ctx, 'people');
      const open = await openInvitations(ctx);
      await checkRoom(ctx, 'people', open.length);
      return invitationShown(ctx, invitation);
    },
  },

  'member.invite_cancel': {
    async run(ctx, { invitation_id }) {
      const found = await ctx.trx
        .selectFrom('invitations')
        .select(['id', 'email'])
        .where('org_id', '=', ctx.orgId)
        .where('id', '=', invitation_id)
        .executeTakeFirst();
      if (found === undefined) throw refuse.notFound('invitation');
      await cancelInvitation(ctx, found.id);
      about(ctx, found);
      return { ...found, state: 'cancelled' };
    },
  },

  'member.invite_resend': {
    async run(ctx, { invitation_id }) {
      const invitation = await resendInvitation(ctx, invitation_id);
      about(ctx, invitation);
      ctx.audit({ details: { role: invitation.role } });
      return invitationShown(ctx, invitation);
    },
  },

  'member.invite_accept': {
    async organization(trx, { token }, now) {
      return (await invitationOf(trx, token, now))?.org_id ?? null;
    },
    async run(ctx, { token }) {
      const invitation = await heldInvitation(ctx, token);
      if (invitation !== undefined) await checkPlace(ctx, invitation);
      const joined = await acceptInvitation(ctx, token);
      if (invitation !== undefined) about(ctx, invitation);
      ctx.audit({ details: { role: joined.role, membership_id: joined.membership_id } });
      return joined;
    },
  },

  'member.role_set': {
    would: (ctx, input) => sayRole(ctx, input),
    run: (ctx, input) => setRole(ctx, input),
  },

  'member.remove': {
    would: (ctx, { membership_id }) => sayRemoval(ctx, membership_id),
    run: (ctx, { membership_id }) => removeMember(ctx, membership_id),
  },

  'member.profile_update': { run: (ctx, input) => updateProfile(ctx, input) },

  'member.session_list': {
    async run(ctx) {
      return { sessions: await ownSessions(ctx) };
    },
  },

  'member.session_end': {
    would: (ctx, { session_id }) => sayEnd(ctx, session_id),
    run: (ctx, { session_id }) => endOwnSession(ctx, session_id),
  },
});
