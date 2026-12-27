import type { AdminRole, MainRole } from '@superseo/api-contract/manifest/access';
import contracts from '@superseo/api-contract/ops/admin/mcp';
import type { ReadContext } from '../../context.ts';
import { adminRoutes } from '../../declare.ts';
import { listLogins, nameLogin, nameRequest } from '../../domain/access/logins.ts';
import { listOperations, operationOf } from '../../domain/access/registry.ts';
import { callerParts } from '../../domain/access/whoami.ts';
import { approveLogin, endLogin, refuseLogin } from '../../oauth/index.ts';

/** The organizations of a scoped admin, by name. */
async function scopeOf({ trx, scopeOrgIds }: ReadContext) {
  if (scopeOrgIds === null) return null;
  if (scopeOrgIds.length === 0) return [];
  return trx
    .selectFrom('organizations')
    .select(['id', 'name'])
    .where('id', 'in', scopeOrgIds)
    .orderBy('name')
    .execute();
}

async function viewAsOf({ trx, caller }: ReadContext) {
  if (caller.kind !== 'support') return null;
  const session = await trx
    .selectFrom('support_sessions')
    .select(['id', 'org_name', 'reads_as_role', 'ends_at'])
    .where('id', '=', caller.supportSessionId)
    .executeTakeFirstOrThrow();
  return {
    session_id: session.id,
    organization: { id: caller.orgId, name: session.org_name },
    reads_as_role: session.reads_as_role as MainRole,
    may_write: caller.mayWrite,
    ends_at: session.ends_at,
  };
}

export default adminRoutes(contracts, {
  'mcp.whoami': {
    async run(ctx) {
      const { caller } = ctx;
      if (caller.kind === 'platform_agent') throw new Error('No agent of the platform calls this server');
      return {
        kind: caller.kind,
        ...(await callerParts(ctx)),
        role: 'role' in caller ? (caller.role as AdminRole | null) : null,
        scope: await scopeOf(ctx),
        view_as: await viewAsOf(ctx),
      };
    },
  },
  'mcp.operation_list': { run: (ctx, input) => listOperations('admin', ctx.caller, input) },
  'mcp.operation_get': {
    async run(ctx, input) {
      const line = await operationOf('admin', ctx.caller, input.name);
      return input.input === undefined ? line : { ...line, release_now: null };
    },
  },
  'mcp.login_list': {
    async run(ctx, input) {
      const { identity_id } = ctx.who;
      // A job of the platform holds no login.
      if (identity_id === null) return { items: [], next_cursor: null };
      const { items, next_cursor } = await listLogins(ctx, { ...input, server: 'admin', identity_id });
      return { items: items.map(({ login }) => login), next_cursor };
    },
  },
  'mcp.login_approve': {
    async run(ctx, input) {
      await nameRequest(ctx, input.login_id);
      return approveLogin(ctx, input);
    },
  },
  'mcp.login_refuse': {
    async run(ctx, input) {
      await nameRequest(ctx, input.login_id);
      return refuseLogin(ctx, input);
    },
  },
  'mcp.login_end': {
    async run(ctx, input) {
      await nameLogin(ctx, input.login_id);
      return endLogin(ctx, input);
    },
  },
});
