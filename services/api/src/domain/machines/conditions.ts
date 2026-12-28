/**
 * What a default rests on beside the record itself: whether it fits the budgets, and whether it needs a
 * connection or an account that is not there. Chapter 21 section 26 and chapter 28 section 4.
 *
 * A month's budget is what a decision has to fit. A day's budget holds the runs of the day back by itself.
 */
import { answerSampling } from '@superseo/api-contract/manifest/metrics';
import { sql } from 'kysely';
import type { InOrg } from './in-org.ts';

const microsPerCent = 10_000;

export interface Spending {
  readonly productId: string | null;
  readonly campaignId?: string | null;
  readonly costMicros?: number;
}

/** Whether every month's budget over the record still has money, and as much as this would cost. */
export async function fitsBudgets(
  at: InOrg,
  { productId, campaignId = null, costMicros = 0 }: Spending,
): Promise<boolean> {
  const { rows } = await sql<{ left: string }>`
    select b.amount_micros - (
      coalesce((
        select sum(c.cost_micros) from model_calls c
        where c.org_id = b.org_id
          and c.created_at >= date_trunc('month', app.now() at time zone o.time_zone) at time zone o.time_zone
          and (b.subject <> 'product' or c.product_id = b.product_id)
          and (b.subject <> 'campaign' or c.campaign_id = b.campaign_id)), 0)
      + case when b.subject in ('organization', 'product') then coalesce((
          select sum(s.cost_micros) from samples s
          where s.org_id = b.org_id
            and s.sampled_at >= date_trunc('month', app.now() at time zone o.time_zone) at time zone o.time_zone
            and (b.subject <> 'product' or s.product_id = b.product_id)), 0) else 0 end
    ) as left
    from budgets b join organizations o on o.id = b.org_id
    where b.org_id = ${at.orgId} and b.period = 'month' and (b.subject = 'organization'
      or (b.subject = 'product' and b.product_id = ${productId}::uuid)
      or (b.subject = 'campaign' and b.campaign_id = ${campaignId}::uuid))`.execute(at.trx);
  return rows.every((row) => Number(row.left) > 0 && Number(row.left) >= costMicros);
}

export interface CampaignPlace {
  readonly venue_id: string;
  readonly account_id?: string | null;
}

/**
 * Whether every place of a campaign can be reached with what is connected. A place that a person posts to by
 * hand needs no account of the platform, and a pull request goes through the GitHub App. Any other needs a
 * named account that is there and not paused, and whose connection works where it has one.
 */
export async function placesAreConnected(at: InOrg, places: readonly CampaignPlace[]): Promise<boolean> {
  if (places.length === 0) return true;
  const { rows } = await sql<{ ok: boolean }>`
    select not exists (
      select from jsonb_to_recordset(${JSON.stringify(places)}::jsonb) as p(venue_id uuid, account_id uuid)
      left join venues v on v.id = p.venue_id
      left join accounts a on a.org_id = ${at.orgId} and a.id = p.account_id
      left join connections c on c.org_id = a.org_id and c.id = a.connection_id
      where v.id is null
        or (p.account_id is null and v.post_route in ('api', 'browser'))
        or (v.post_route = 'pull_request' and not exists (
          select from connections g where g.org_id = ${at.orgId} and g.provider = 'github' and g.state in ('healthy', 'degraded')))
        or (p.account_id is not null and (a.id is null or a.removed_at is not null or a.paused_at is not null
          or (a.connection_id is not null and coalesce(c.state, '') not in ('healthy', 'degraded'))))
    ) as ok`.execute(at.trx);
  return rows[0]?.ok ?? false;
}

/**
 * Whether a campaign's default may rest on its audience: it is confirmed, or it is decided by default too. One
 * that a person took back, or that has to be looked at, has `wait`, and no campaign confirms it by the way.
 */
async function audienceGoesWith(at: InOrg, id: string | null): Promise<boolean> {
  if (id === null) return true;
  const audience = await at.trx
    .selectFrom('audiences')
    .select(['state', 'default_action'])
    .where('org_id', '=', at.orgId)
    .where('id', '=', id)
    .executeTakeFirst();
  return audience?.state === 'confirmed' || audience?.default_action === 'accept';
}

interface PromptSetRow {
  readonly id: string;
  readonly product_id: string;
  readonly version: number;
  readonly created_via_login_id: string | null;
  readonly created_by_agent?: boolean;
}

/**
 * The released version that this one follows with the same engines, runs and pacing, or null. A first set
 * has none, and neither has a version that a person's coding agent or script token wrote.
 */
export async function releasedBefore(
  at: InOrg,
  set: PromptSetRow,
): Promise<{ id: string; approval_id: string } | null> {
  if (set.created_via_login_id !== null || set.created_by_agent === true) return null;
  const { rows } = await sql<{ id: string; approval_id: string | null; same: boolean }>`
    select p.id, p.approval_id, (p.engines @> n.engines and p.engines <@ n.engines
      and p.api_engines @> n.api_engines and p.api_engines <@ n.api_engines
      and p.runs_per_round = n.runs_per_round and p.prompt_runs = n.prompt_runs and p.pacing = n.pacing) as same
    from prompt_sets n join prompt_sets p on p.org_id = n.org_id and p.product_id = n.product_id
      and p.setting = n.setting and p.version < n.version and p.state = 'released'
    where n.org_id = ${at.orgId} and n.id = ${set.id} order by p.version desc limit 1`.execute(at.trx);
  const before = rows[0];
  return before?.same && before.approval_id !== null
    ? { id: before.id, approval_id: before.approval_id }
    : null;
}

/** What one round of a set costs: the dearest round of the version before it, for as many prompts as this has. */
async function roundCost(at: InOrg, setId: string, beforeId: string): Promise<number> {
  const { rows } = await sql<{ cost: string }>`
    select ceil(coalesce(max(greatest(r.cost_micros, r.estimated_cost_micros)), 0)
      * greatest(1, cardinality(n.prompt_ids)::numeric / greatest(1, cardinality(p.prompt_ids)))) as cost
    from prompt_sets n join prompt_sets p on p.org_id = n.org_id and p.id = ${beforeId}
      left join sample_rounds r on r.org_id = p.org_id and r.prompt_set_id = p.id
    where n.org_id = ${at.orgId} and n.id = ${setId} group by n.prompt_ids, p.prompt_ids`.execute(at.trx);
  return Number(rows[0]?.cost ?? 0);
}

/** Whether what a default rests on holds now. It throws when it cannot be read, and then nothing is decided. */
export interface DecisionConditions {
  planItem(at: InOrg, item: PlanItemFacts): Promise<boolean>;
  campaign(at: InOrg, campaign: CampaignFacts): Promise<boolean>;
  revision(at: InOrg, revision: RevisionFacts): Promise<boolean>;
  promptSet(at: InOrg, set: PromptSetRow): Promise<boolean>;
}

export interface PlanItemFacts {
  readonly product_id: string;
  readonly campaign_id?: string | null;
  readonly cost_cents?: number | null;
  readonly is_within_budget?: boolean;
  readonly needs_new_connection: boolean;
}
export interface CampaignFacts {
  readonly id?: string | null;
  readonly product_id: string;
  /** Null for the audience itself, which rests on the budget alone. */
  readonly audience_id: string | null;
  readonly venues: readonly CampaignPlace[];
}
export interface RevisionFacts {
  readonly discards_campaign: boolean;
  readonly origin: string;
  readonly insight_ids: readonly string[];
}

export const decisionConditions: DecisionConditions = {
  async planItem(at, item) {
    if (item.needs_new_connection || item.is_within_budget === false) return false;
    return fitsBudgets(at, {
      productId: item.product_id,
      campaignId: item.campaign_id ?? null,
      costMicros: Number(item.cost_cents ?? 0) * microsPerCent,
    });
  },
  async campaign(at, campaign) {
    return (
      (await audienceGoesWith(at, campaign.audience_id)) &&
      (await placesAreConnected(at, campaign.venues)) &&
      (await fitsBudgets(at, { productId: campaign.product_id, campaignId: campaign.id ?? null }))
    );
  },
  async revision(at, { discards_campaign, origin, insight_ids }) {
    if (discards_campaign || origin !== 'platform') return false;
    if (insight_ids.length === 0) return true;
    const disputed = await at.trx
      .selectFrom('insights')
      .select('id')
      .where('org_id', '=', at.orgId)
      .where('id', 'in', [...insight_ids])
      .where('state', '=', 'disputed')
      .limit(1)
      .executeTakeFirst();
    return disputed === undefined;
  },
  async promptSet(at, set) {
    const before = await releasedBefore(at, set);
    if (before === null) return false;
    const costMicros = (await roundCost(at, set.id, before.id)) * answerSampling.rounds_per_block;
    return fitsBudgets(at, { productId: set.product_id, costMicros });
  },
};
