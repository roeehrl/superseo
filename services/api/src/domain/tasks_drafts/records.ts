/** The records that a task, a gate or the evidence of a plan item may be about, and whether one is there for its product. Chapter 21 section 4. */
import { refuse } from '@superseo/api-contract/ops';
import type { EvidenceRecordKind } from '@superseo/api-contract/ops/main/plan';
import type { RecordRef } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { sql } from 'kysely';

export interface RecordDesk {
  readonly trx: Trx;
  readonly orgId: string;
}

type Tables<Value> = Partial<Readonly<Record<EvidenceRecordKind, Value>>>;

/** Those with a product of their own. An empty one is a record of the whole organization, and fits each. */
const ofProduct = {
  approval: 'approvals',
  asset: 'assets',
  audience: 'audiences',
  audit: 'audits',
  audit_finding: 'audit_findings',
  browser_session: 'browser_sessions',
  budget: 'budgets',
  campaign: 'campaigns',
  capture_script: 'capture_scripts',
  draft: 'drafts',
  fact: 'facts',
  insight: 'insights',
  install_path: 'install_paths',
  lead: 'leads',
  link: 'links',
  metric_source: 'metric_sources',
  opportunity: 'opportunities',
  org_lesson: 'org_lessons',
  page_set: 'page_sets',
  placement: 'placements',
  plan: 'plans',
  plan_item: 'plan_items',
  product_source: 'product_sources',
  prompt_set: 'prompt_sets',
  reading: 'readings',
  revision: 'revisions',
  run: 'runs',
  sample_round: 'sample_rounds',
  sequence: 'sequences',
  site_page: 'site_pages',
  standing_approval: 'standing_approvals',
  store_experiment: 'store_experiments',
  store_listing: 'store_listings',
  store_review: 'store_reviews',
  task: 'tasks',
  tracked_query: 'tracked_queries',
  venue_listing: 'venue_listings',
} as const satisfies Tables<string>;

/** Those whose product stands on another record: its table, and the column that names it. */
const throughAnother = {
  handoff: { table: 'handoffs', by: 'session_id', parent: 'browser_sessions' },
  lead_person: { table: 'lead_people', by: 'lead_id', parent: 'leads' },
  mail_thread: { table: 'mail_threads', by: 'lead_id', parent: 'leads' },
} as const satisfies Tables<{ table: string; by: string; parent: string }>;

/** Those that every product of the organization shares. */
const ofOrganization = {
  account: 'accounts',
  browser_profile: 'browser_profiles',
  connection: 'connections',
  mailbox: 'mailboxes',
} as const satisfies Tables<string>;

/** Those of the platform, which every organization reads. */
const ofPlatform = { venue: 'venues' } as const satisfies Tables<string>;

/** Each kind that evidence may name is in one of the lists above, or it is the product itself. */
type Unlisted = Exclude<
  EvidenceRecordKind,
  | keyof typeof ofProduct
  | keyof typeof throughAnother
  | keyof typeof ofOrganization
  | keyof typeof ofPlatform
  | 'product'
>;
const at = <Value>(
  list: Readonly<Record<string, Value>> & ([Unlisted] extends [never] ? unknown : never),
  kind: string,
): Value | undefined => (Object.hasOwn(list, kind) ? list[kind] : undefined);

function lookFor({ orgId }: RecordDesk, { kind, id }: RecordRef, productId: string) {
  const own = at(ofProduct, kind);
  if (own !== undefined)
    return sql`select from ${sql.table(own)} where org_id = ${orgId} and id = ${id}
      and (product_id is null or product_id = ${productId})`;
  const linked = at(throughAnother, kind);
  if (linked !== undefined)
    return sql`select from ${sql.table(linked.table)} as it
      join ${sql.table(linked.parent)} as parent
        on parent.org_id = it.org_id and parent.id = ${sql.ref(`it.${linked.by}`)}
      where it.org_id = ${orgId} and it.id = ${id}
        and (parent.product_id is null or parent.product_id = ${productId})`;
  const shared = at(ofOrganization, kind);
  if (shared !== undefined)
    return sql`select from ${sql.table(shared)} where org_id = ${orgId} and id = ${id}`;
  if (kind === 'product')
    return sql`select from products where org_id = ${orgId} and id = ${id} and id = ${productId}`;
  const platform = at(ofPlatform, kind);
  return platform === undefined ? null : sql`select from ${sql.table(platform)} where id = ${id}`;
}

/** A record of another product or of another organization is not there. */
export async function assertRecord(desk: RecordDesk, record: RecordRef, productId: string): Promise<void> {
  const look = lookFor(desk, record, productId);
  if (look === null)
    throw refuse.invalid('record', `Nothing here is about a record of the kind ${record.kind}.`);
  const { rows } = await look.execute(desk.trx);
  if (rows.length === 0) throw refuse.notFound(record.kind.replaceAll('_', ' '));
}
