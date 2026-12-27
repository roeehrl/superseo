import { refuse } from '@superseo/api-contract/ops';
import contracts from '@superseo/api-contract/ops/main/member';
import { sql } from 'kysely';
import {
  acceptInvitation,
  cancelInvitation,
  createInvitation,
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

/** Of two calls for one address, the second waits here and then finds the invitation of the first. */
const oneAtATime = (ctx: WriteContext, email: string) =>
  sql`select pg_advisory_xact_lock(hashtextextended(${`invitation ${ctx.orgId} ${email.trim().toLowerCase()}`}, 0))`.execute(
    ctx.trx,
  );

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
      const invitation = await invitationOf(ctx.trx, token, ctx.now);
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
