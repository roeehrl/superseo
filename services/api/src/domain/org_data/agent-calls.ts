/**
 * What a row of the audit log does not hold of a coding agent's call: the level of its login, which never changes
 * (18b section 4.1), and how long the call took, which `mcp_calls` has. Chapter 24 section 13.
 */
import type { LoginLevel } from '@superseo/api-contract/manifest/access';
import { sql } from 'kysely';
import type { ReadContext } from '../../context.ts';

interface AgentCall {
  readonly level: LoginLevel | null;
  readonly duration_ms: number | null;
}

/**
 * The audit row is written while the call runs, and the row of the call when it is over. So the call is the one of
 * that login and operation, with that outcome, in whose time the audit row falls. Two that ran side by side cannot be
 * told apart, and then neither is named.
 */
export async function agentCallsOf(
  ctx: ReadContext,
  shown: readonly { readonly id: string; readonly at: Date; readonly caller_kind: string }[],
): Promise<(row: { readonly id: string }) => AgentCall | undefined> {
  const agents = shown.filter(({ caller_kind }) => caller_kind === 'person_agent');
  if (agents.length === 0) return () => undefined;
  // Both logs are cut by month, so the time says which months are read.
  const first = new Date(Math.min(...agents.map(({ at }) => at.getTime())));
  const { rows } = await sql<AgentCall & { id: string }>`
    select a.id, coalesce(login.level, token.level) as level, call.duration_ms
    from audit_log a
    left join mcp_logins login on login.id = a.login_id
    left join api_tokens token on a.login_id is null and token.id = a.token_id
    left join lateral (
      select case when count(*) = 1 then min(c.duration_ms) end as duration_ms
      from mcp_calls c
      where c.org_id = a.org_id and c.operation = a.operation and c.outcome = a.outcome
        and c.refusal_reason is not distinct from a.refusal_reason
        and (c.login_id = a.login_id or (a.login_id is null and c.token_id = a.token_id))
        and c.at >= a.at and c.at < a.at + interval '1 hour'
        -- The row of the call has the time of its own transaction, a moment after the call was over.
        and c.at - c.duration_ms * interval '1 millisecond' <= a.at + interval '250 milliseconds'
    ) call on true
    where a.org_id = ${ctx.orgId} and a.at >= ${first} and a.id = any (${agents.map(({ id }) => id)}::uuid[])`.execute(
    ctx.trx,
  );
  const found = new Map(rows.map(({ id, level, duration_ms }) => [id, { level, duration_ms }]));
  return ({ id }) => found.get(id);
}
