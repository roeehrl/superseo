import type { MainRole } from '@superseo/api-contract/manifest/access';
import { RefusedError } from '@superseo/api-contract/ops';
import browserContracts from '@superseo/api-contract/ops/main/browser';
import contracts from '@superseo/api-contract/ops/main/mcp';
import type { ReadContext } from '../../context.ts';
import { mainRoutes } from '../../declare.ts';
import { buildOf } from '../../domain/access/build.ts';
import { callsByEffect, callsByHour, countCalls, listCalls } from '../../domain/access/calls.ts';
import { listClients } from '../../domain/access/clients.ts';
import { whoseOf } from '../../domain/access/filters.ts';
import { listLogins, nameLogin, nameRequest } from '../../domain/access/logins.ts';
import { listOperations, mayCall, operationOf } from '../../domain/access/registry.ts';
import { listTokens } from '../../domain/access/tokens.ts';
import { useOf } from '../../domain/access/use.ts';
import { callerParts } from '../../domain/access/whoami.ts';
import { isReleased, prepareWrite } from '../../domain/browser/writing.ts';
import { mustBeThere } from '../../named.ts';
import {
  approveLogin,
  createScriptToken,
  endLogin,
  refuseLogin,
  revokeScriptToken,
} from '../../oauth/index.ts';

export default mainRoutes(contracts, {
  'mcp.whoami': {
    async run(ctx) {
      const { caller } = ctx;
      if (caller.kind === 'support') throw new Error('"View as" has no session on the main server');
      const organization = await ctx.trx
        .selectFrom('organizations')
        .select(['id', 'name'])
        .where('id', '=', ctx.orgId)
        .executeTakeFirstOrThrow();
      return {
        kind: caller.kind,
        ...(await callerParts(ctx)),
        organization,
        role: 'role' in caller ? (caller.role as MainRole | null) : null,
        agent:
          caller.kind === 'platform_agent'
            ? { type: caller.agentType, run_id: caller.runId, product_id: caller.productId }
            : null,
      };
    },
  },
  'mcp.operation_list': {
    async run(ctx, input) {
      const page = listOperations('main', ctx.caller, input);
      return input.cursor === undefined ? { ...page, build: await buildOf(ctx) } : page;
    },
  },
  'mcp.operation_get': {
    async run(ctx, input) {
      const line = await operationOf('main', ctx.caller, input.name);
      const release_now =
        input.input === undefined || line.release !== 'by_state'
          ? undefined
          : await releaseNowOf(ctx, line.name, input.input);
      const base = release_now === undefined ? line : { ...line, release_now };
      return mayCall('main', ctx.caller, 'org.audit_list')
        ? { ...base, calls: await useOf(ctx, line) }
        : base;
    },
  },
  'mcp.client_list': { run: listClients },
  'mcp.login_list': {
    async run(ctx, input) {
      const identity_id = whoseOf(ctx, input.identity_id);
      await mustBeThere(ctx, { login_id: input.login_id });
      const { items, next_cursor } = await listLogins(ctx, {
        ...input,
        server: 'main',
        org_id: ctx.orgId,
        identity_id,
      });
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
  'mcp.call_list': {
    async run(ctx, input) {
      const { cursor, limit, ...asked } = input;
      await mustBeThere(ctx, { login_id: asked.login_id, token_id: asked.token_id });
      const filter = {
        ...asked,
        server: 'main' as const,
        org_id: ctx.orgId,
        identity_id: whoseOf(ctx, asked.identity_id),
      };
      const { items, next_cursor } = await listCalls(ctx, { ...filter, cursor, limit });
      const page = { items: items.map(({ call }) => call), next_cursor };
      if (cursor !== undefined) return { ...page, counts: null, hours: [] };
      return {
        ...page,
        counts: { ...(await countCalls(ctx, filter)), by_effect: await callsByEffect(ctx, filter) },
        hours: await callsByHour(ctx, filter),
      };
    },
  },
  'mcp.token_list': { run: listTokens },
  'mcp.token_create': { run: createScriptToken },
  'mcp.token_revoke': { run: revokeScriptToken },
});

async function releaseNowOf(
  ctx: ReadContext,
  name: string,
  rawInput: Record<string, unknown>,
): Promise<'confirm' | 'person' | null> {
  if (name !== 'browser.act') return null;
  const parsed = browserContracts.operations['browser.act'].input.safeParse(rawInput);
  if (!parsed.success) return null;
  try {
    const prepared = await prepareWrite(ctx, parsed.data);
    return isReleased(prepared) || !prepared.signed_in ? 'confirm' : 'person';
  } catch (error) {
    if (error instanceof RefusedError) return null;
    throw error;
  }
}
