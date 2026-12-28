/**
 * Settling open `mechanism_checks` rows from the signals that prove an action fired. Chapter 15 section 11.2,
 * chapter 27 `mechanism_checks`.
 *
 * `placement.live` is settled by `@superseo/api/domain/metrics/mechanism-checks` on the placement transition.
 * Every other check is settled here as soon as its job reads the signal, and overdue `unknown` checks are
 * marked checked when `due_by` passes so nothing stays unexamined forever.
 */
import type { PortCall } from '@superseo/api-contract/ports';
import { json, type Trx } from '@superseo/db';
import { sql } from 'kysely';
import { addDays, localTime } from './api.ts';

type Call = PortCall<Trx>;

const mark = async (
  call: Call,
  ids: readonly string[],
  result: 'fired' | 'did_not_fire' | 'unknown',
  evidence: Readonly<Record<string, unknown>>[],
): Promise<number> => {
  if (ids.length === 0 || call.orgId === null) return 0;
  const updated = await call.trx
    .updateTable('mechanism_checks')
    .set({ result, checked_at: call.clock.now(), evidence: json(evidence as never) })
    .where('org_id', '=', call.orgId)
    .where('id', 'in', [...ids])
    .where('result', '=', 'unknown')
    .executeTakeFirst();
  return Number(updated.numUpdatedRows);
};

/** Creates or resets `search.indexed` to `live_verified_at + 14 days` when a PR placement becomes live (09 §5.3). */
export async function ensureSearchIndexedDue(
  call: Call,
  {
    product_id,
    task_id,
    placement_id,
    live_verified_at,
  }: {
    readonly product_id: string;
    readonly task_id: string | null;
    readonly placement_id: string;
    readonly live_verified_at: Date;
  },
): Promise<void> {
  if (call.orgId === null) return;
  const org = await call.trx
    .selectFrom('organizations')
    .select('time_zone')
    .where('id', '=', call.orgId)
    .executeTakeFirst();
  const dueBy = addDays(localTime(live_verified_at, org?.time_zone ?? 'UTC').date, 14);
  const updated = await sql<{ id: string }>`
    update mechanism_checks
    set due_by = ${dueBy}::date,
        placement_id = coalesce(placement_id, ${placement_id}::uuid)
    where org_id = ${call.orgId}::uuid
      and check_key = 'search.indexed'
      and result = 'unknown'
      and (
        placement_id = ${placement_id}::uuid
        or (${task_id}::uuid is not null and task_id = ${task_id}::uuid)
      )
    returning id
  `.execute(call.trx);
  if (updated.rows.length > 0) return;
  const already = await sql<{ id: string }>`
    select id from mechanism_checks
    where org_id = ${call.orgId}::uuid
      and check_key = 'search.indexed'
      and (
        placement_id = ${placement_id}::uuid
        or (${task_id}::uuid is not null and task_id = ${task_id}::uuid)
      )
    limit 1
  `.execute(call.trx);
  if (already.rows.length > 0) return;
  await sql`
    insert into mechanism_checks (org_id, product_id, task_id, placement_id, check_key, description, due_by)
    values (${call.orgId}::uuid, ${product_id}::uuid, ${task_id}::uuid, ${placement_id}::uuid, 'search.indexed', 'It is indexed', ${dueBy}::date)
    on conflict (org_id, placement_id, check_key) where placement_id is not null do nothing
  `.execute(call.trx);
}

/**
 * `search.indexed`: settle open checks whose placement URL or pull request changed site page URLs
 * (`draft_versions.change_set` / `site_pages.repo_path`, or linked `audit_findings.page_id`) were inspected indexed.
 */
export async function settleSearchIndexed(
  call: Call,
  productId: string,
  pages: readonly { readonly url: string; readonly day: string; readonly indexed: boolean }[],
): Promise<number> {
  const indexedUrls = pages.filter((page) => page.indexed).map((page) => page.url.replace(/\/$/, ''));
  if (indexedUrls.length === 0) return 0;
  const { rows } = await sql<{ id: string; url: string }>`
    select distinct mc.id,
      coalesce(
        (
          select sp.url from draft_versions dv
          cross join lateral jsonb_array_elements(
            case when jsonb_typeof(dv.change_set) = 'array' then dv.change_set else '[]'::jsonb end
          ) as ch
          left join site_pages sp on sp.org_id = mc.org_id and sp.product_id = mc.product_id
            and sp.repo_path = ch ->> 'path'
          where dv.org_id = p.org_id and dv.id = p.draft_version_id
            and (
              (ch ->> 'url' is not null and rtrim(ch ->> 'url', '/') = any(${indexedUrls}::text[]))
              or (sp.url is not null and rtrim(sp.url, '/') = any(${indexedUrls}::text[]))
            )
          limit 1
        ),
        (
          select sp.url from audit_findings af
          join site_pages sp on sp.org_id = af.org_id and sp.id = af.page_id
          where af.org_id = mc.org_id and mc.task_id is not null and af.task_id = mc.task_id
            and rtrim(sp.url, '/') = any(${indexedUrls}::text[])
          limit 1
        ),
        p.url
      ) as url
    from mechanism_checks mc
    left join placements p on p.org_id = mc.org_id
      and (p.id = mc.placement_id or (mc.task_id is not null and p.task_id = mc.task_id))
    where mc.org_id = ${call.orgId}::uuid
      and mc.product_id = ${productId}::uuid
      and mc.check_key = 'search.indexed'
      and mc.result = 'unknown'
      and (
        (p.url is not null and rtrim(p.url, '/') = any(${indexedUrls}::text[]))
        or exists (
          select 1 from draft_versions dv
          cross join lateral jsonb_array_elements(
            case when jsonb_typeof(dv.change_set) = 'array' then dv.change_set else '[]'::jsonb end
          ) as ch
          left join site_pages sp on sp.org_id = mc.org_id and sp.product_id = mc.product_id
            and sp.repo_path = ch ->> 'path'
          where dv.org_id = p.org_id and dv.id = p.draft_version_id
            and (
              (ch ->> 'url' is not null and rtrim(ch ->> 'url', '/') = any(${indexedUrls}::text[]))
              or (sp.url is not null and rtrim(sp.url, '/') = any(${indexedUrls}::text[]))
            )
        )
        or exists (
          select 1 from audit_findings af
          join site_pages sp on sp.org_id = af.org_id and sp.id = af.page_id
          where af.org_id = mc.org_id and mc.task_id is not null and af.task_id = mc.task_id
            and rtrim(sp.url, '/') = any(${indexedUrls}::text[])
        )
      )
  `.execute(call.trx);
  let settled = 0;
  for (const row of rows) {
    settled += await mark(call, [row.id], 'fired', [{ url: row.url, indexed: true }]);
  }
  return settled;
}

/** `placement.visits`: settle open checks for placements that received visits > 0. */
export async function settlePlacementVisits(
  call: Call,
  productId: string,
  placementVisits: readonly { readonly placement_id: string; readonly day: string; readonly value: number }[],
): Promise<number> {
  const seen = placementVisits.filter((row) => row.value > 0);
  if (seen.length === 0 || call.orgId === null) return 0;
  const orgId = call.orgId;
  let settled = 0;
  for (const row of seen) {
    const found = await call.trx
      .selectFrom('mechanism_checks')
      .select('id')
      .where('org_id', '=', orgId)
      .where('product_id', '=', productId)
      .where('check_key', '=', 'placement.visits')
      .where('placement_id', '=', row.placement_id)
      .where('result', '=', 'unknown')
      .execute();
    settled += await mark(
      call,
      found.map((one) => one.id),
      'fired',
      [{ placement_id: row.placement_id, day: row.day, visits: row.value }],
    );
  }
  return settled;
}

/** `github.referrers`: settle open checks for launch tasks whose placement host appears in referrers. */
export async function settleGithubReferrers(
  call: Call,
  productId: string,
  referrers: readonly { readonly referrer: string; readonly count: number; readonly day: string }[],
): Promise<number> {
  const hosts = referrers
    .filter((row) => row.count > 0)
    .map((row) => ({ referrer: row.referrer.toLowerCase(), count: row.count, day: row.day }));
  if (hosts.length === 0) return 0;
  const { rows } = await sql<{ id: string; url: string }>`
    select distinct mc.id, p.url
    from mechanism_checks mc
    join placements p on p.org_id = mc.org_id and (p.id = mc.placement_id or (mc.task_id is not null and p.task_id = mc.task_id))
    where mc.org_id = ${call.orgId}::uuid
      and mc.product_id = ${productId}::uuid
      and mc.check_key = 'github.referrers'
      and mc.result = 'unknown'
      and p.url is not null
  `.execute(call.trx);
  let settled = 0;
  for (const row of rows) {
    if (!URL.canParse(row.url)) continue;
    const host = new URL(row.url).hostname.toLowerCase().replace(/^www\./, '');
    const hit = hosts.find(
      ({ referrer }) => referrer === host || referrer.endsWith(`.${host}`) || host.endsWith(`.${referrer}`),
    );
    if (hit === undefined) continue;
    settled += await mark(call, [row.id], 'fired', [
      { referrer: hit.referrer, count: hit.count, day: hit.day, url: row.url },
    ]);
  }
  return settled;
}

/** `store.listing_shown`: settle when a sent listing change is observed live in the store. */
export async function settleStoreListingShown(
  call: Call,
  {
    task_id,
    placement_id,
    store,
    locale,
    day,
  }: {
    readonly task_id: string | null;
    readonly placement_id: string;
    readonly store: string;
    readonly locale: string;
    readonly day: string;
  },
): Promise<number> {
  if (call.orgId === null) return 0;
  const found = await call.trx
    .selectFrom('mechanism_checks')
    .select('id')
    .where('org_id', '=', call.orgId)
    .where('check_key', '=', 'store.listing_shown')
    .where('result', '=', 'unknown')
    .where((eb) =>
      task_id === null
        ? eb('placement_id', '=', placement_id)
        : eb.or([eb('task_id', '=', task_id), eb('placement_id', '=', placement_id)]),
    )
    .execute();
  return mark(
    call,
    found.map((one) => one.id),
    'fired',
    [{ placement_id, store, locale, day }],
  );
}

/** `directory.listed`: settle when a directory/list entry is `listed`. */
export async function settleDirectoryListed(
  call: Call,
  { venue_listing_id, url }: { readonly venue_listing_id: string; readonly url: string | null },
): Promise<number> {
  const { rows } = await sql<{ id: string }>`
    select mc.id
    from mechanism_checks mc
    join tasks t on t.org_id = mc.org_id and t.id = mc.task_id
    where mc.org_id = ${call.orgId}::uuid
      and mc.check_key = 'directory.listed'
      and mc.result = 'unknown'
      and t.record_kind = 'venue_listing'
      and t.record_id = ${venue_listing_id}::uuid
  `.execute(call.trx);
  return mark(
    call,
    rows.map((one) => one.id),
    'fired',
    [{ venue_listing_id, url, state: 'listed' }],
  );
}

/** `outreach.delivered`: settle when a sequence message is sent without bouncing, or bounced. */
export async function settleOutreachDelivered(
  call: Call,
  {
    sequence_id,
    delivered,
    message_id,
  }: {
    readonly sequence_id: string;
    readonly delivered: boolean;
    readonly message_id: string;
  },
): Promise<number> {
  const { rows } = await sql<{ id: string }>`
    select mc.id
    from mechanism_checks mc
    join tasks t on t.org_id = mc.org_id and t.id = mc.task_id
    where mc.org_id = ${call.orgId}::uuid
      and mc.check_key = 'outreach.delivered'
      and mc.result = 'unknown'
      and (
        (t.record_kind = 'sequence' and t.record_id = ${sequence_id}::uuid)
        or exists (
          select 1 from sequences s
          where s.org_id = t.org_id and s.id = ${sequence_id}::uuid and s.approval_id is not null
            and exists (
              select 1 from approvals a where a.org_id = s.org_id and a.id = s.approval_id and a.task_id = t.id
            )
        )
      )
  `.execute(call.trx);
  return mark(
    call,
    rows.map((one) => one.id),
    delivered ? 'fired' : 'did_not_fire',
    [{ sequence_id, message_id, delivered }],
  );
}

/** `outreach.replied`: settle when a person replies in a thread tied to a sequence. */
export async function settleOutreachReplied(
  call: Call,
  {
    sequence_id,
    thread_id,
    message_id,
  }: {
    readonly sequence_id: string;
    readonly thread_id: string;
    readonly message_id: string;
  },
): Promise<number> {
  const { rows } = await sql<{ id: string }>`
    select mc.id
    from mechanism_checks mc
    join tasks t on t.org_id = mc.org_id and t.id = mc.task_id
    where mc.org_id = ${call.orgId}::uuid
      and mc.check_key = 'outreach.replied'
      and mc.result = 'unknown'
      and (
        (t.record_kind = 'sequence' and t.record_id = ${sequence_id}::uuid)
        or exists (
          select 1 from sequences s
          where s.org_id = t.org_id and s.id = ${sequence_id}::uuid and s.approval_id is not null
            and exists (
              select 1 from approvals a where a.org_id = s.org_id and a.id = s.approval_id and a.task_id = t.id
            )
        )
      )
  `.execute(call.trx);
  return mark(
    call,
    rows.map((one) => one.id),
    'fired',
    [{ sequence_id, thread_id, message_id }],
  );
}

/** `answers.source_names`: settle when a cited source page names the product. */
export async function settleAnswersSourceNames(
  call: Call,
  {
    product_id,
    cited_source_id,
    url,
    names_us,
  }: {
    readonly product_id: string;
    readonly cited_source_id: string;
    readonly url: string;
    readonly names_us: 'yes' | 'no' | 'unknown';
  },
): Promise<number> {
  if (names_us === 'unknown') return 0;
  const trimmed = url.replace(/\/$/, '');
  const { rows } = await sql<{ id: string }>`
    select distinct mc.id
    from mechanism_checks mc
    join placements p on p.org_id = mc.org_id and (p.id = mc.placement_id or (mc.task_id is not null and p.task_id = mc.task_id))
    where mc.org_id = ${call.orgId}::uuid
      and mc.product_id = ${product_id}::uuid
      and mc.check_key = 'answers.source_names'
      and mc.result = 'unknown'
      and rtrim(p.url, '/') = ${trimmed}
  `.execute(call.trx);
  return mark(
    call,
    rows.map((one) => one.id),
    names_us === 'yes' ? 'fired' : 'did_not_fire',
    [{ cited_source_id, url, names_us }],
  );
}

/** `answers.engine_names`: settle when an AI answer names the product on a prompt where it previously did not. */
export async function settleAnswersEngineNames(
  call: Call,
  {
    product_id,
    sample_id,
    prompt_id,
    engine,
  }: {
    readonly product_id: string;
    readonly sample_id: string;
    readonly prompt_id: string;
    readonly engine: string;
  },
): Promise<number> {
  const { rows } = await sql<{ id: string }>`
    select mc.id
    from mechanism_checks mc
    where mc.org_id = ${call.orgId}::uuid
      and mc.product_id = ${product_id}::uuid
      and mc.check_key = 'answers.engine_names'
      and mc.result = 'unknown'
      and exists (
        select 1 from samples prev
        where prev.org_id = mc.org_id
          and prev.product_id = mc.product_id
          and prev.prompt_id = ${prompt_id}::uuid
          and prev.engine = ${engine}
          and prev.id <> ${sample_id}::uuid
          and prev.named = false
          and prev.sampled_at < mc.created_at
      )
  `.execute(call.trx);
  return mark(
    call,
    rows.map((one) => one.id),
    'fired',
    [{ sample_id, prompt_id, engine, named: true }],
  );
}

/**
 * Stamps `checked_at` on overdue `unknown` checks whose `due_by` has passed in the organization's time zone,
 * without overwriting any check that already fired or did not fire.
 */
export async function sweepOverdueMechanismChecks(trx: Trx, orgId: string, now: Date): Promise<number> {
  const org = await trx
    .selectFrom('organizations')
    .select('time_zone')
    .where('id', '=', orgId)
    .executeTakeFirst();
  const today = localTime(now, org?.time_zone ?? 'UTC').date;
  const updated = await trx
    .updateTable('mechanism_checks')
    .set({ checked_at: now, evidence: json([{ reason: 'due_by_passed', checked_on: today }]) })
    .where('org_id', '=', orgId)
    .where('result', '=', 'unknown')
    .where('checked_at', 'is', null)
    .where('due_by', '<', today)
    .executeTakeFirst();
  return Number(updated.numUpdatedRows);
}
