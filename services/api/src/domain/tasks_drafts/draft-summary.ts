/** How the drafts of one role fared over a period, and what stopped them. Chapter 18b, `Instructions`. */
import { type AgentTypeKey, agentTypeKeys } from '@superseo/api-contract/manifest/agents';
import { type GuardrailCheckKey, guardrailChecks } from '@superseo/api-contract/manifest/guardrails';
import type { InputOf } from '@superseo/api-contract/ops';
import type contracts from '@superseo/api-contract/ops/main/draft';
import { sql } from 'kysely';
import type { ReadContext } from '../../context.ts';
import { mustBeThere } from '../../named.ts';
import { zoneOf } from '../release/slots.ts';
import { addDays, localTime, momentOf } from '../release/zone.ts';

export type SummaryInput = InputOf<(typeof contracts)['operations']['draft.summary']>;

const roleOf = (role: string | undefined): AgentTypeKey | null =>
  agentTypeKeys.find((key) => key === role) ?? null;

export async function summarizeDrafts(ctx: ReadContext, input: SummaryInput) {
  await mustBeThere(ctx, input);
  const zone = await zoneOf(ctx.trx, ctx.orgId);
  const to = localTime(ctx.now, zone).date;
  const from = addDays(to, 1 - input.days);
  const since = momentOf({ date: from, minutes: 0 }, zone);
  const role = roleOf(input.role);
  const productId = input.product_id ?? ctx.productId;

  // The first version says whose draft it is. A person who edits it later does not take it over.
  const begun = sql`
    select d.id from drafts d
    join draft_versions first on first.org_id = d.org_id and first.draft_id = d.id and first.version = 1
    where d.org_id = ${ctx.orgId} and d.created_at >= ${since} and first.author_kind = 'platform_agent'
      and (${role}::text is null or first.author_agent_type = ${role})
      and (${productId}::uuid is null or d.product_id = ${productId})`;
  const { rows: fared } = await sql<{
    drafts: number;
    approved_as_written: number;
    edited: number;
    sent_back: number;
    released_under_standing: number;
    read: number;
    stopped: number;
  }>`
    with begun as (${begun}),
    asked as (
      select v.draft_id, v.author_kind, a.* from begun
      join draft_versions v on v.org_id = ${ctx.orgId} and v.draft_id = begun.id
      join approvals a on a.org_id = v.org_id and a.draft_version_id = v.id)
    select (select count(*) from begun)::integer as drafts,
      count(distinct draft_id) filter (
        where kind <> 'standing' and state in ('approved', 'used') and decided_by is not null
          and author_kind = 'platform_agent')::integer as approved_as_written,
      count(distinct draft_id) filter (
        where kind <> 'standing' and state in ('approved', 'used') and decided_by is not null
          and author_kind <> 'platform_agent')::integer as edited,
      count(distinct draft_id) filter (where state = 'sent_back')::integer as sent_back,
      count(distinct draft_id) filter (
        where kind = 'standing' and state in ('approved', 'used'))::integer as released_under_standing,
      count(distinct draft_id) filter (where second_reader in ('agreed', 'disagreed'))::integer as read,
      count(distinct draft_id) filter (where second_reader = 'disagreed')::integer as stopped
    from asked`.execute(ctx.trx);
  // One that a person accepted, or that passed when it was run again, had stopped the draft too, until then.
  const { rows: stops } = await sql<{ check_key: GuardrailCheckKey; stopped: number }>`
    with begun as (${begun})
    select c.check_key, count(distinct v.draft_id)::integer as stopped from begun
    join draft_versions v on v.org_id = ${ctx.orgId} and v.draft_id = begun.id
    join guardrail_checks c on c.org_id = v.org_id and c.draft_version_id = v.id
    where v.author_kind = 'platform_agent' and c.first_failed_at is not null
    group by c.check_key`.execute(ctx.trx);
  const counted = new Map(stops.map(({ check_key, stopped }) => [check_key, stopped]));
  const [counts] = fared;
  if (counts === undefined) throw new Error('The counts of the drafts came without a row');
  const { read, stopped, ...outcomes } = counts;
  return {
    role,
    from,
    to,
    ...outcomes,
    checks: guardrailChecks.map(({ key, number, name }) => ({
      key,
      number,
      name,
      stopped: counted.get(key) ?? 0,
    })),
    second_reader: { read, stopped },
  };
}
