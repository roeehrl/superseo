/**
 * Mechanism checks: what proves an action fired, and by when. Chapter 15 section 11.2, chapter 27 `mechanism_checks`.
 *
 * Rows are created when a task is queued or a placement is recorded, using the manifest in
 * `@superseo/api-contract/manifest/metrics` (`mechanisms`). `placement.live` is settled here when a placement moves
 * to `live` or `removed`. The other checks (`search.indexed`, `placement.visits`, `store.listing_shown`,
 * `directory.listed`, `outreach.delivered`, `outreach.replied`, `answers.source_names`, `answers.engine_names`,
 * `github.referrers`) are settled by the worker jobs that read those signals.
 */
import type { PortCall } from '@superseo/api-contract/ports';
import { json, type Trx } from '@superseo/db';
import { sql } from 'kysely';
import { addDays, localTime } from '../release/zone.ts';

export interface MechanismCheckSpec {
  readonly check_key: string;
  readonly description: string;
  readonly due_days: number;
  readonly uses_lead_time?: boolean;
}

const pagePublishedKinds = new Set([
  'search.page_new',
  'search.guide_new',
  'search.comparison_page',
  'search.free_tool',
  'search.page_set_pilot',
  'search.page_set_expand',
  'search.page_refresh',
  'search.page_merge',
  'search.section_prune',
  'search.page_translate',
  'search.data_study',
  'answers.facts_page',
  'answers.agent_docs_fix',
  'oss.docs_page',
]);

const postOrAnswerKinds = new Set([
  'communities.community_post',
  'communities.community_reply',
  'communities.thread_reply',
  'communities.take_part',
  'oss.issue_reply',
]);

const listingChangedKinds = new Set(['stores.listing_change', 'stores.listing_locale', 'stores.custom_page']);

const directoryOrListKinds = new Set([
  'communities.directory_submission',
  'answers.agent_directory_submission',
  'oss.list_submission',
  'oss.registry_listing',
  'stores.marketplace_entry',
]);

const citedSourceKinds = new Set([
  'answers.listing_fix',
  'answers.author_ask',
  'answers.review_request',
  'answers.description_fix',
  'search.mention_reclaim',
  'search.journalist_request',
]);

const defaultLeadDays = 14;

/** The checks of chapter 15 section 11.2 for one task kind. Empty for tasks that do not have one. */
export function checksForTaskKind(kind: string, venueLeadDays: number | null): MechanismCheckSpec[] {
  if (pagePublishedKinds.has(kind)) {
    return [{ check_key: 'search.indexed', description: 'It is indexed', due_days: 14 }];
  }
  if (postOrAnswerKinds.has(kind)) {
    return [
      { check_key: 'placement.live', description: 'It is live', due_days: 2 },
      { check_key: 'placement.visits', description: 'Its link was used at least once', due_days: 14 },
    ];
  }
  if (listingChangedKinds.has(kind)) {
    return [{ check_key: 'store.listing_shown', description: 'The store shows the new text', due_days: 3 }];
  }
  if (directoryOrListKinds.has(kind)) {
    return [
      {
        check_key: 'directory.listed',
        description: 'It is listed, or the pull request is merged',
        due_days: venueLeadDays ?? defaultLeadDays,
        uses_lead_time: true,
      },
    ];
  }
  if (kind === 'outreach.release') {
    return [
      { check_key: 'outreach.delivered', description: 'Delivered without bouncing', due_days: 14 },
      { check_key: 'outreach.replied', description: 'A person replied', due_days: 14 },
    ];
  }
  if (citedSourceKinds.has(kind)) {
    return [
      { check_key: 'answers.source_names', description: 'The page names the product', due_days: 28 },
      {
        check_key: 'answers.engine_names',
        description: 'AI engines name the product on a prompt where they did not',
        due_days: 28,
      },
    ];
  }
  if (kind === 'communities.launch_post') {
    return [
      { check_key: 'placement.live', description: 'The thread is live', due_days: 2 },
      {
        check_key: 'github.referrers',
        description: "The repository's referrers show it",
        due_days: 2,
      },
    ];
  }
  return [];
}

const placementChecks: readonly MechanismCheckSpec[] = [
  { check_key: 'placement.live', description: 'It is live', due_days: 2 },
  { check_key: 'placement.visits', description: 'Its link was used at least once', due_days: 14 },
];

const stringOrNull = (value: unknown): string | null => (typeof value === 'string' ? value : null);
const dateOrNull = (value: unknown): Date | null => (value instanceof Date ? value : null);

async function orgTimeZone(trx: Trx, orgId: string): Promise<string> {
  const row = await trx
    .selectFrom('organizations')
    .select('time_zone')
    .where('id', '=', orgId)
    .executeTakeFirst();
  return row?.time_zone ?? 'UTC';
}

/** Creates the mechanism checks for a newly created task. Idempotent against the partial unique index. */
export async function addTaskMechanismChecks(
  call: PortCall<Trx>,
  row: Readonly<Record<string, unknown>>,
): Promise<void> {
  const { orgId } = call;
  if (orgId === null) return;
  const id = stringOrNull(row.id);
  const productId = stringOrNull(row.product_id);
  const kind = stringOrNull(row.kind);
  if (id === null || productId === null || kind === null) return;
  const initialSpecs = checksForTaskKind(kind, null);
  if (initialSpecs.length === 0) return;
  const planItemId = stringOrNull(row.plan_item_id);
  let venueLeadDays: number | null = null;
  if (planItemId !== null && initialSpecs.some((spec) => spec.uses_lead_time)) {
    const item = await call.trx
      .selectFrom('plan_items')
      .select('lead_time_days')
      .where('org_id', '=', orgId)
      .where('id', '=', planItemId)
      .executeTakeFirst();
    venueLeadDays = item?.lead_time_days ?? null;
  }
  const specs = venueLeadDays === null ? initialSpecs : checksForTaskKind(kind, venueLeadDays);
  const dueDate =
    stringOrNull(row.due_date) ?? localTime(call.clock.now(), await orgTimeZone(call.trx, orgId)).date;
  for (const spec of specs) {
    const dueBy = addDays(dueDate, spec.due_days);
    await sql`
      insert into mechanism_checks (org_id, product_id, task_id, placement_id, check_key, description, due_by)
      values (${orgId}::uuid, ${productId}::uuid, ${id}::uuid, null, ${spec.check_key}, ${spec.description}, ${dueBy}::date)
      on conflict (org_id, task_id, check_key) where task_id is not null and placement_id is null do nothing
    `.execute(call.trx);
  }
}

/**
 * Creates the mechanism checks for a newly recorded placement, attaching `placement_id` to matching checks that
 * were already queued for the task instead of duplicating them.
 */
export async function addPlacementMechanismChecks(
  call: PortCall<Trx>,
  row: Readonly<Record<string, unknown>>,
): Promise<void> {
  const { orgId } = call;
  if (orgId === null) return;
  const id = stringOrNull(row.id);
  const productId = stringOrNull(row.product_id);
  if (id === null || productId === null) return;
  const taskId = stringOrNull(row.task_id);
  const postedAt = dateOrNull(row.posted_at) ?? call.clock.now();
  const baseDay = localTime(postedAt, await orgTimeZone(call.trx, orgId)).date;
  for (const spec of placementChecks) {
    const dueBy = addDays(baseDay, spec.due_days);
    if (taskId !== null) {
      const attached = await sql<{ id: string }>`
        update mechanism_checks
        set placement_id = ${id}::uuid, due_by = ${dueBy}::date
        where org_id = ${orgId}::uuid and task_id = ${taskId}::uuid and placement_id is null
          and check_key = ${spec.check_key}
          and not exists (
            select from mechanism_checks existing
            where existing.org_id = ${orgId}::uuid and existing.placement_id = ${id}::uuid
              and existing.check_key = ${spec.check_key}
          )
        returning id
      `.execute(call.trx);
      if (attached.rows.length > 0) continue;
    }
    await sql`
      insert into mechanism_checks (org_id, product_id, task_id, placement_id, check_key, description, due_by)
      values (${orgId}::uuid, ${productId}::uuid, ${taskId}::uuid, ${id}::uuid, ${spec.check_key}, ${spec.description}, ${dueBy}::date)
      on conflict (org_id, placement_id, check_key) where placement_id is not null do nothing
    `.execute(call.trx);
  }
}

/** Settles `placement.live` when a placement transitions to `live` or `removed`. */
export async function settlePlacementMechanismChecks(
  call: PortCall<Trx>,
  change: {
    readonly table: string;
    readonly from: string;
    readonly to: string;
    readonly row: Readonly<Record<string, unknown>>;
  },
): Promise<void> {
  const { orgId } = call;
  if (orgId === null || change.table !== 'placements') return;
  if (change.to !== 'live' && change.to !== 'removed') return;
  const id = stringOrNull(change.row.id);
  if (id === null) return;
  const result = change.to === 'live' ? 'fired' : 'did_not_fire';
  const evidence = json([{ placement_id: id, url: stringOrNull(change.row.url), state: change.to }]);
  await call.trx
    .updateTable('mechanism_checks')
    .set({ result, checked_at: call.clock.now(), evidence })
    .where('org_id', '=', orgId)
    .where('placement_id', '=', id)
    .where('check_key', '=', 'placement.live')
    .where('result', '=', 'unknown')
    .execute();
}
