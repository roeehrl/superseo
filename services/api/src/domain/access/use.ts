/** How often an operation was called, and by whom. Chapter 24 section 13 says what is kept of which call. */
import type { Effect } from '@superseo/api-contract/registry';
import { sql } from 'kysely';
import type { ReadContext } from '../../context.ts';
import type { CallerKind } from '../org_data/logged.ts';

const days = 28;

/**
 * A change is a row of the audit log, whoever made it. A read is not: that of a coding agent is a row of the calls, and
 * that of an agent of the platform a step of its run. A read of a person in the page is kept nowhere.
 */
export async function useOf(ctx: ReadContext, { name, effect }: { name: string; effect: Effect }) {
  const since = new Date(ctx.now.getTime() - days * 86_400_000);
  const { orgId, trx } = ctx;
  const { rows } = await (effect === 'READ'
    ? sql<{ kind: CallerKind; count: number }>`
          select 'person_agent' as kind, count(*)::integer as count from mcp_calls
          where org_id = ${orgId} and operation = ${name} and at >= ${since}
          union all
          select 'platform_agent', count(*)::integer from run_steps
          where org_id = ${orgId} and kind = 'tool_call' and operation = ${name} and created_at >= ${since}`
    : sql<{ kind: CallerKind; count: number }>`
          select caller_kind as kind, count(*)::integer as count from audit_log
          where org_id = ${orgId} and operation = ${name} and at >= ${since}
          group by caller_kind`
  ).execute(trx);
  const by_caller = rows
    .filter(({ count }) => count > 0)
    .sort((one, other) => other.count - one.count || one.kind.localeCompare(other.kind));
  return {
    since,
    total: by_caller.reduce((sum, { count }) => sum + count, 0),
    by_caller,
    counts_people: effect !== 'READ',
  };
}
