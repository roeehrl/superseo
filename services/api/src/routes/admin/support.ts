import type { MainRole } from '@superseo/api-contract/manifest/access';
import { refuse } from '@superseo/api-contract/ops';
import contracts from '@superseo/api-contract/ops/admin/support';
import { sql } from 'kysely';
import { enableViewAsWriting, startViewAs, type ViewAsSession, viewAsLastsMs } from '../../auth/view-as.ts';
import type { ReadContext } from '../../context.ts';
import { adminRoutes } from '../../declare.ts';
import { checkCanStart, endSession, showSessions } from '../../domain/access/view_as.ts';
import { isAfter, readCursor, toPage } from '../../page.ts';

interface Wanted {
  readonly role?: MainRole | undefined;
  readonly membership_id?: string | undefined;
}

/** Whose view it is, before it starts: a member with their role today, or a role alone. */
async function viewOf(ctx: ReadContext, { role, membership_id }: Wanted) {
  if (membership_id === undefined) return { role: role ?? 'viewer', name: null };
  if (role !== undefined) {
    throw refuse.invalid('role', 'Give a role or a member. A member is seen with the role they have.');
  }
  const { rows } = await sql<{ role: MainRole; name: string }>`
    select role, coalesce(nullif(name, ''), email::text) as name
    from app.people_of_org() where membership_id = ${membership_id} and state = 'active'`.execute(ctx.trx);
  const [member] = rows;
  if (member === undefined) throw refuse.notFound('member');
  return member;
}

const seenBy = ({ scopeOrgIds }: ReadContext) =>
  scopeOrgIds === null ? sql<boolean>`true` : sql<boolean>`org_id = any (${[...scopeOrgIds]}::uuid[])`;

async function shownOne(ctx: ReadContext, session: ViewAsSession) {
  const [shown] = await showSessions(ctx, [session]);
  if (shown === undefined) throw new Error('A session that was just changed cannot be shown');
  return shown;
}

export default adminRoutes(contracts, {
  'support.view_as_list': {
    async run(ctx, input) {
      const { cursor, limit, filter, session_id } = input;
      // From inside a session, those of its own organization alone: the others name other customers.
      const seen = seenBy(ctx);
      let query = ctx.trx
        .selectFrom('support_sessions')
        .selectAll()
        .where(seen)
        .where(isAfter('started_at', 'id', readCursor(cursor)));
      if (session_id !== undefined) query = query.where('id', '=', session_id);
      if (filter !== 'all') {
        query = query.where('write_enabled_at', filter === 'read_only' ? 'is' : 'is not', null);
      }
      const rows = await query
        .orderBy('started_at', 'desc')
        .orderBy('id', 'desc')
        .limit(limit + 1)
        .execute();
      const { items, next_cursor } = toPage(
        rows,
        limit,
        (row) => [row.started_at, row.id],
        (row) => row,
      );
      const page = { items: await showSessions(ctx, items), next_cursor };
      if (cursor !== undefined) return { ...page, open: [], counts: null };

      const open = await ctx.trx
        .selectFrom('support_sessions')
        .selectAll()
        .where(seen)
        .where('ended_at', 'is', null)
        .where('ends_at', '>', ctx.now)
        .orderBy('started_at', 'desc')
        .execute();
      const { all, with_writes } = await ctx.trx
        .selectFrom('support_sessions')
        .select([sql<string>`count(*)`.as('all'), sql<string>`count(write_enabled_at)`.as('with_writes')])
        .where(seen)
        .executeTakeFirstOrThrow();
      return {
        ...page,
        open: await showSessions(ctx, open),
        counts: {
          all: Number(all),
          read_only: Number(all) - Number(with_writes),
          with_writes: Number(with_writes),
        },
      };
    },
  },

  'support.view_as_start': {
    async would(ctx, input) {
      const { role, name } = await viewOf(ctx, input);
      await checkCanStart(ctx);
      const organization = await ctx.trx
        .selectFrom('organizations')
        .select('name')
        .where('id', '=', ctx.orgId)
        .executeTakeFirstOrThrow();
      const as = name === null ? `the role ${role}` : `${name}, with the role ${role}`;
      return {
        what:
          `Opens ${organization.name} as ${as}, for ${viewAsLastsMs / 60_000} minutes and to read only. ` +
          'The organization reads in its own access log who looked, when, for how long and this reason, word for word.',
        cost_micros: 0,
      };
    },
    async run(ctx, input) {
      const { role } = await viewOf(ctx, input);
      const session = await startViewAs(ctx, {
        reason: input.reason,
        readsAsRole: role,
        readsAsMembershipId: input.membership_id ?? null,
      });
      ctx.record({ kind: 'support_session', id: session.id, name: session.org_name });
      ctx.audit({
        reason: session.reason,
        details: {
          reads_as_role: session.reads_as_role,
          reads_as_membership_id: session.reads_as_membership_id,
          ends_at: session.ends_at.toISOString(),
        },
      });
      return shownOne(ctx, session);
    },
  },

  'support.view_as_write_enable': {
    async run(ctx, { session_id, reason }) {
      const session = await enableViewAsWriting(ctx, { id: session_id, reason });
      ctx.record({ kind: 'support_session', id: session.id, name: session.org_name });
      ctx.audit({ reason });
      return shownOne(ctx, session);
    },
  },

  'support.view_as_end': {
    async run(ctx, { session_id }) {
      const session = await endSession(ctx, session_id);
      ctx.record({ kind: 'support_session', id: session.id, name: session.org_name });
      const shown = await shownOne(ctx, session);
      ctx.audit({ details: { duration_seconds: shown.duration_seconds } });
      return shown;
    },
  },
});
