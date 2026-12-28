/**
 * The records that the filters of a list name. One that is not there, or that another organization has, is
 * refused: an empty page would say that nothing is there, and it would say so of a mistyped id too. One of
 * another product is out of scope for an agent of one product. Chapter 26 section 5.
 */
import { refuse } from '@superseo/api-contract/ops';
import { sql } from 'kysely';
import type { ReadContext } from './context.ts';

interface Named {
  readonly table: string;
  /** What the refusal calls it. The name of the field without its `_id`, when it is left out. */
  readonly what?: string;
  /** Every organization has it. Any other table has an `org_id`. */
  readonly ofPlatform?: true;
  /** It works for a product, or for the whole organization. */
  readonly ofProduct?: true;
}

const fields = {
  account_id: { table: 'accounts' },
  agent_id: { table: 'agents', ofProduct: true },
  audience_id: { table: 'audiences', ofProduct: true },
  campaign_id: { table: 'campaigns', ofProduct: true },
  cited_source_id: { table: 'cited_sources', what: 'source', ofProduct: true },
  draft_id: { table: 'drafts', ofProduct: true },
  insight_id: { table: 'insights', ofProduct: true },
  login_id: { table: 'mcp_logins', what: 'login' },
  mailbox_id: { table: 'mailboxes' },
  membership_id: { table: 'memberships', what: 'member' },
  named_product_id: { table: 'named_products', ofProduct: true },
  notification_id: { table: 'notifications', ofProduct: true },
  owner_id: { table: 'memberships', what: 'member' },
  owner_member_id: { table: 'memberships', what: 'member' },
  parent_run_id: { table: 'runs', what: 'run', ofProduct: true },
  placement_id: { table: 'placements', ofProduct: true },
  plan_item_id: { table: 'plan_items', ofProduct: true },
  product_id: { table: 'products' },
  product_source_id: { table: 'product_sources', what: 'source', ofProduct: true },
  prompt_id: { table: 'prompts', ofProduct: true },
  query_group_id: { table: 'query_groups', ofProduct: true },
  reading_id: { table: 'readings', ofProduct: true },
  round_id: { table: 'sample_rounds', what: 'round', ofProduct: true },
  run_id: { table: 'runs', ofProduct: true },
  runner_id: { table: 'runners' },
  schedule_id: { table: 'export_schedules', what: 'schedule' },
  sequence_id: { table: 'sequences', ofProduct: true },
  session_id: { table: 'browser_sessions', what: 'session', ofProduct: true },
  standing_approval_id: { table: 'standing_approvals', ofProduct: true },
  support_session_id: { table: 'support_sessions' },
  task_id: { table: 'tasks', ofProduct: true },
  token_id: { table: 'api_tokens', what: 'token' },
  tracked_query_id: { table: 'tracked_queries', ofProduct: true },
  venue_id: { table: 'venues', what: 'place', ofPlatform: true },
} as const satisfies Readonly<Record<string, Named>>;

export type NamedField = keyof typeof fields;

/** Checks each of these fields that is given. A list is given its whole input. */
export async function mustBeThere(
  ctx: ReadContext,
  given: { readonly [Field in NamedField]?: string | null | undefined },
): Promise<void> {
  for (const [field, named] of Object.entries(fields) as [NamedField, Named][]) {
    const id = given[field];
    if (id === undefined || id === null) continue;
    const { rows } = await sql<{ product_id: string | null }>`
      select ${named.ofProduct ? sql.ref('product_id') : sql`null`} as product_id from ${sql.table(named.table)}
      where id = ${id} and ${named.ofPlatform ? sql`true` : sql`org_id = ${ctx.orgId}`}`.execute(ctx.trx);
    const [row] = rows;
    if (row === undefined)
      throw refuse.notFound(named.what ?? field.replace(/_id$/, '').replaceAll('_', ' '));
    ctx.inScope(field === 'product_id' ? id : row.product_id);
  }
}
