/**
 * Route files of the test's own for the lines that stand on the functions of this folder, so that each runs
 * in the pipeline as its operation will.
 */
import { mainRoleSchema } from '@superseo/api-contract/manifest/access';
import { operation, type Server } from '@superseo/api-contract/ops';
import { z } from 'zod';
import { groupLoaders } from '../../compose.ts';
import type { ReadContext, WriteContext } from '../../context.ts';
import type { AnyHandler, RouteGroup } from '../../declare.ts';
import type { GroupLoaders } from '../../pipeline/routes.ts';
import { endAccessOfMember, endAccessOfStaff } from '../access.ts';
import {
  cancelInvitation,
  createInvitation,
  type OpenInvitation,
  openInvitations,
  resendInvitation,
} from '../invitations.ts';
import { endSession, listSessions } from '../sessions.ts';
import { enableViewAsWriting, endViewAs, openViewAs, startViewAs, viewAsHistory } from '../view-as.ts';

const id = z.strictObject({ id: z.string() });
const invited = z.strictObject({ id: z.string(), email: z.string(), role: z.string() });
const ended = z.strictObject({ logins: z.int(), tokens: z.int() });
const would = () => ({ what: 'It happens.' });

const invitationOut = (ctx: WriteContext, made: OpenInvitation) => {
  ctx.record({ kind: 'invitation', id: made.id });
  return { id: made.id, email: made.email, role: made.role };
};

type Line = [RouteGroup['contracts'][string], object];

const group = (server: Server, name: string, lines: Record<string, Line>): RouteGroup => ({
  server,
  group: name,
  contracts: Object.fromEntries(Object.entries(lines).map(([key, [contract]]) => [key, contract])),
  handlers: Object.fromEntries(
    Object.entries(lines).map(([key, [, handler]]) => [key, handler as AnyHandler]),
  ),
});

const member = group('main', 'member', {
  'member.list': [
    operation({ input: z.strictObject({}), output: z.strictObject({ open: z.array(z.string()) }) }),
    { run: async (ctx: ReadContext) => ({ open: (await openInvitations(ctx)).map(({ email }) => email) }) },
  ],
  'member.invite': [
    operation({ input: z.strictObject({ email: z.email(), role: mainRoleSchema }), output: invited }),
    {
      run: async (ctx: WriteContext, input: { email: string; role: 'member' }) =>
        invitationOut(ctx, await createInvitation(ctx, input)),
    },
  ],
  'member.invite_resend': [
    operation({ input: id, output: invited }),
    {
      run: async (ctx: WriteContext, input: { id: string }) =>
        invitationOut(ctx, await resendInvitation(ctx, input.id)),
    },
  ],
  'member.invite_cancel': [
    operation({ input: id, output: id }),
    {
      async run(ctx: WriteContext, input: { id: string }) {
        await cancelInvitation(ctx, input.id);
        ctx.record({ kind: 'invitation', id: input.id });
        return input;
      },
    },
  ],
  'member.remove': [
    operation({ input: id, output: ended }),
    {
      would,
      async run(ctx: WriteContext, input: { id: string }) {
        await ctx.trx
          .updateTable('memberships')
          .set({ state: 'removed', removed_at: ctx.now, removed_by: ctx.who.membership_id })
          .where('id', '=', input.id)
          .execute();
        ctx.record({ kind: 'membership', id: input.id });
        return endAccessOfMember(ctx, input.id);
      },
    },
  ],
  'member.session_list': [
    operation({
      input: z.strictObject({}),
      output: z.strictObject({
        sessions: z.array(
          z.strictObject({
            id: z.string(),
            kind: z.string(),
            device_name: z.string(),
            signed_in_with: z.string(),
            signed_in_at: z.string(),
            last_used_at: z.string(),
            expires_at: z.string(),
          }),
        ),
      }),
    }),
    {
      run: async (ctx: ReadContext) => ({
        sessions: await listSessions(ctx.trx, {
          server: ctx.server,
          identityId: ctx.who.identity_id ?? '',
          now: ctx.now,
        }),
      }),
    },
  ],
  'member.session_end': [
    operation({ input: id, output: z.strictObject({ ended: z.boolean() }) }),
    {
      async run(ctx: WriteContext, input: { id: string }) {
        ctx.record({ kind: 'session', id: input.id });
        return { ended: await endSession(ctx.trx, input.id) };
      },
    },
  ],
});

const inOrg = z.strictObject({ org_id: z.uuid(), id: z.uuid() });
const session = z.strictObject({ id: z.string(), ends_at: z.string(), reads_as_role: z.string() });
const sessionOut = (ctx: WriteContext, row: { id: string; ends_at: Date; reads_as_role: string }) => {
  ctx.record({ kind: 'support_session', id: row.id });
  return { id: row.id, ends_at: row.ends_at, reads_as_role: row.reads_as_role };
};

const support = group('admin', 'support', {
  'support.view_as_list': [
    operation({
      input: z.strictObject({}),
      output: z.strictObject({ open: z.nullable(z.string()), reasons: z.array(z.string()) }),
    }),
    {
      run: async (ctx: ReadContext) => ({
        open: (await openViewAs(ctx, ctx.who.identity_id ?? ''))?.id ?? null,
        reasons: (await viewAsHistory(ctx.trx, { limit: 50 })).map(({ reason }) => reason),
      }),
    },
  ],
  'support.view_as_start': [
    operation({
      input: z.strictObject({
        org_id: z.uuid(),
        reason: z.string(),
        role: mainRoleSchema.default('viewer'),
        membership_id: z.uuid().optional(),
      }),
      output: session,
    }),
    {
      would,
      run: async (ctx: WriteContext, input: { reason: string; role: 'viewer'; membership_id?: string }) =>
        sessionOut(
          ctx,
          await startViewAs(ctx, {
            reason: input.reason,
            readsAsRole: input.role,
            readsAsMembershipId: input.membership_id ?? null,
          }),
        ),
    },
  ],
  'support.view_as_write_enable': [
    operation({ input: inOrg.extend({ reason: z.string() }), output: session }),
    {
      run: async (ctx: WriteContext, input: { id: string; reason: string }) =>
        sessionOut(ctx, await enableViewAsWriting(ctx, input)),
    },
  ],
  'support.view_as_end': [
    operation({ input: inOrg, output: session }),
    {
      run: async (ctx: WriteContext, input: { id: string }) =>
        sessionOut(ctx, await endViewAs(ctx, input.id)),
    },
  ],
});

const customer = group('admin', 'customer', {
  'customer.invite': [
    operation({ input: z.strictObject({ org_id: z.uuid(), email: z.email() }), output: invited }),
    {
      run: async (ctx: WriteContext, input: { email: string }) =>
        invitationOut(ctx, await createInvitation(ctx, { email: input.email, role: 'owner' })),
    },
  ],
});

const staff = group('admin', 'staff', {
  'staff.remove': [
    operation({ input: id, output: ended }),
    {
      would,
      async run(ctx: WriteContext, input: { id: string }) {
        await ctx.transition({
          table: 'platform_staff',
          id: input.id,
          to: 'removed',
          set: { removed_at: ctx.now },
        });
        ctx.record({ kind: 'platform_staff', id: input.id });
        return endAccessOfStaff(ctx, input.id);
      },
    },
  ],
});

const own: Readonly<Record<Server, readonly RouteGroup[]>> = {
  main: [member],
  admin: [support, customer, staff],
};

export async function authLoaders(server: Server): Promise<GroupLoaders> {
  const loaders = Object.fromEntries(
    own[server].map((routes) => [routes.group, async () => ({ default: routes })]),
  );
  return { ...(await groupLoaders(server)), ...loaders };
}
