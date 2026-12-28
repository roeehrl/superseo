/**
 * Runs deterministic `crawlFindings` over the finished crawl inventory read with `readCrawl`, summarizes health
 * counts, and keeps the resulting findings in `audits` and `audit_findings` (chapter 09 section 5.1).
 */
import { type CrawlPageInput, crawlFindings, normalizePageKey } from '@superseo/agents/types/auditor';
import { actOf, follow } from '@superseo/api/domain/release/desk';
import { everFailed } from '@superseo/api/domain/sources/audits';
import type { PlatformAgentCaller, PortCall } from '@superseo/api-contract/ports';
import { json, type Trx } from '@superseo/db';
import type { JobContext } from '../context.ts';
import { pageAddress } from './address.ts';
import type { SiteSource } from './crawl.ts';
import { type Crawl, type CrawledPage, type CrawlSummary, readCrawl } from './store.ts';

const isFailed = (result: string): boolean => result === 'fail' || result === 'warn';
const resultOrder = ['fail', 'warn', 'could_not_check', 'pass', 'not_applicable'];
const crawlChecks = new Set(['size', 'redirects', 'server_rendered', 'internal_links', 'dates_honest']);

const findingKey = (check: string, pageId: string | null, template: string | null): string =>
  JSON.stringify([
    check,
    pageId,
    pageId === null && template !== null ? normalizePageKey(template) : template,
  ]);

export interface RecordCrawlFindingsOptions {
  /** Only a completed whole crawl may close stale open findings for vanished or non-200 pages. */
  readonly isWhole?: boolean;
  /** Identifies this crawl's own `audits` row so historical audit snapshots are never mutated. */
  readonly auditStartedAt?: Date;
}

/** Converts a stored `Crawl` into `CrawlPageInput[]` for `crawlFindings`. */
export function toCrawlInputs(crawl: Crawl, homeUrl: string): CrawlPageInput[] {
  const home = pageAddress(homeUrl);
  const homeKey = home === null ? null : normalizePageKey(home);
  const renderedByUrl = new Map<string, number>();
  for (const rendered of crawl.rendered) {
    if (rendered.characters !== null) {
      renderedByUrl.set(normalizePageKey(rendered.url), rendered.characters);
    }
  }
  const inputs: CrawlPageInput[] = [];
  for (const page of crawl.pages.values()) {
    const key = normalizePageKey(page.url);
    const is_home = homeKey !== null && key === homeKey;
    const base: CrawlPageInput = {
      url: page.url,
      status: page.status,
      is_home,
      ...(page.status === null ? {} : { bytes: page.bytes, redirects: page.redirects }),
    };
    if (page.status === 200 && page.markup !== null) {
      inputs.push({
        ...base,
        links: page.markup.links.map(({ url, text }) => ({ url, text })),
        raw_text_length: page.markup.characters,
        rendered_text_length: renderedByUrl.get(key) ?? null,
        content_hash: page.markup.content_hash,
        previous_content_hash: page.previous_content_hash ?? null,
        lastmod_declared: page.lastmod,
        previous_lastmod_declared: page.previous_lastmod ?? null,
      });
    } else {
      inputs.push(base);
    }
  }
  return inputs;
}

function summarize(pages: number, findings: ReturnType<typeof crawlFindings>): CrawlSummary {
  const count = (check: string) =>
    findings.filter((finding) => finding.check === check && isFailed(finding.result)).length;
  return {
    pages,
    size: count('size'),
    redirects: count('redirects'),
    server_rendered: count('server_rendered'),
    internal_links: count('internal_links'),
    dates_honest: count('dates_honest'),
  };
}

/** Finds or creates the crawl's own `audits` row (`run_id is null` and matching `started_at`). */
async function auditFor(
  { trx, ids, clock }: PortCall<Trx>,
  { org_id, product_id, source_id }: SiteSource,
  auditStartedAt: Date,
): Promise<string> {
  const own = await trx
    .selectFrom('audits')
    .select('id')
    .where('org_id', '=', org_id)
    .where('product_id', '=', product_id)
    .where('source_id', '=', source_id)
    .where('engine', '=', 'search')
    .where('run_id', 'is', null)
    .where('started_at', '=', auditStartedAt)
    .orderBy('id')
    .limit(1)
    .executeTakeFirst();
  if (own !== undefined) return own.id;
  const id = ids.next();
  const now = clock.now();
  await trx
    .insertInto('audits')
    .values({
      id,
      org_id,
      product_id,
      source_id,
      engine: 'search',
      run_id: null,
      started_at: auditStartedAt,
      finished_at: now,
    })
    .execute();
  return id;
}

async function upsertAuditResults(
  trx: Trx,
  orgId: string,
  auditId: string,
  updates: ReadonlyMap<string, string>,
): Promise<void> {
  if (updates.size === 0) return;
  const row = await trx
    .selectFrom('audits')
    .select('results')
    .where('org_id', '=', orgId)
    .where('id', '=', auditId)
    .forUpdate()
    .executeTakeFirstOrThrow();
  const kept = (Array.isArray(row.results) ? row.results : []).filter((entry) => {
    const id = (entry as { finding_id?: unknown } | null)?.finding_id;
    return typeof id !== 'string' || !updates.has(id);
  });
  const next = [...kept, ...[...updates].map(([finding_id, result]) => ({ finding_id, result }))];
  await trx
    .updateTable('audits')
    .set({ results: json(next) })
    .where('org_id', '=', orgId)
    .where('id', '=', auditId)
    .execute();
}

/** Keeps the worst result when two crawled variants normalize to the same canonical page key. */
function worseFinding(
  a: ReturnType<typeof crawlFindings>[number],
  b: ReturnType<typeof crawlFindings>[number],
): ReturnType<typeof crawlFindings>[number] {
  const [first, second] = resultOrder.indexOf(b.result) < resultOrder.indexOf(a.result) ? [b, a] : [a, b];
  const same =
    first.what.includes(second.what) || second.result === 'pass' || second.result === 'not_applicable';
  return {
    ...first,
    severity: [first.severity, second.severity].includes('serious') ? 'serious' : first.severity,
    what: same ? first.what : `${first.what} ${second.what}`,
  };
}

/**
 * Reads the finished crawl from storage, evaluates `crawlFindings`, persists defect/fix state into
 * `audit_findings`, and returns the crawl health summary.
 */
export async function recordCrawlFindings(
  ctx: JobContext,
  source: SiteSource,
  options: RecordCrawlFindingsOptions = {},
): Promise<CrawlSummary | null> {
  const crawl = await readCrawl(ctx.ports.files, source.org_id, source.source_id);
  if (crawl === null) return null;
  const inputs = toCrawlInputs(crawl, source.url);
  const findings = crawlFindings(inputs);
  const summary = summarize(inputs.length, findings);

  const crawledByKey = new Map<string, CrawledPage>();
  for (const page of crawl.pages.values()) {
    const key = normalizePageKey(page.url);
    const prev = crawledByKey.get(key);
    if (prev === undefined || (prev.status !== 200 && page.status === 200)) {
      crawledByKey.set(key, page);
    }
  }
  const home = pageAddress(source.url);
  const homePage = home === null ? undefined : crawledByKey.get(normalizePageKey(home));
  const homeReached =
    homePage === undefined || (homePage.fault === null && homePage.status !== null && homePage.status < 500);
  const anyReached = [...crawledByKey.values()].some((page) => page.status !== null && page.fault === null);
  const canCloseStale =
    (options.isWhole ?? false) && !crawl.is_cut && inputs.length > 0 && homeReached && anyReached;

  if (findings.length === 0 && !canCloseStale) return summary;

  const auditStartedAt = options.auditStartedAt ?? new Date(crawl.started_at);

  await ctx.inOrg(source.org_id, async (call) => {
    const { trx } = call;
    const { org_id, product_id, source_id } = source;
    const now = call.clock.now();
    await trx
      .selectFrom('product_sources')
      .select('id')
      .where('org_id', '=', org_id)
      .where('id', '=', source_id)
      .forUpdate()
      .execute();

    const sitePages = await trx
      .selectFrom('site_pages')
      .select(['id', 'url', 'state'])
      .where('org_id', '=', org_id)
      .where('product_id', '=', product_id)
      .execute();
    const pageByUrl = new Map<string, string>();
    for (const row of sitePages) {
      const key = normalizePageKey(row.url);
      if (!pageByUrl.has(key) || row.state !== 'retired') pageByUrl.set(key, row.id);
    }
    const pageUrlById = new Map(sitePages.map((row) => [row.id, row.url]));

    const existingRows = await trx
      .selectFrom('audit_findings as f')
      .innerJoin('audits as a', (join) =>
        join.onRef('a.org_id', '=', 'f.org_id').onRef('a.id', '=', 'f.audit_id'),
      )
      .selectAll('f')
      .where('f.org_id', '=', org_id)
      .where('f.product_id', '=', product_id)
      .where('a.source_id', '=', source_id)
      .where('f.engine', '=', 'search')
      .orderBy('a.started_at', 'desc')
      .orderBy('f.id')
      .execute();
    const byKey = new Map<string, (typeof existingRows)[number]>();
    for (const row of existingRows) {
      const key = findingKey(row.check, row.page_id, row.template);
      if (!byKey.has(key)) byKey.set(key, row);
    }

    const deduped = new Map<string, ReturnType<typeof crawlFindings>[number]>();
    for (const found of findings) {
      const address = found.evidence.address;
      const page_id = pageByUrl.get(normalizePageKey(address)) ?? null;
      const template = page_id === null ? address : null;
      const key = findingKey(found.check, page_id, template);
      const prev = deduped.get(key);
      deduped.set(key, prev === undefined ? found : worseFinding(prev, found));
    }

    const act = actOf(call);
    const ownResultUpdates = new Map<string, string>();
    let ownAuditId: string | null = null;
    const getAuditId = async () => {
      ownAuditId ??= await auditFor(call, source, auditStartedAt);
      return ownAuditId;
    };
    const supervisorCall = (auditId: string): PortCall<Trx> => {
      const caller: PlatformAgentCaller = {
        kind: 'platform_agent',
        server: 'main',
        channel: null,
        orgId: org_id,
        agentType: 'supervisor',
        runId: auditId,
        productId: product_id,
        operations: new Set(),
      };
      return { ...call, caller, operation: 'source.audit_start' };
    };
    const handledIds = new Set<string>();

    for (const found of deduped.values()) {
      const address = found.evidence.address;
      const page_id = pageByUrl.get(normalizePageKey(address)) ?? null;
      const template = page_id === null ? address : null;
      const primaryKey = findingKey(found.check, page_id, template);
      const fallbackKey = findingKey(found.check, null, address);
      const before = byKey.get(primaryKey) ?? byKey.get(fallbackKey);
      const values = {
        page_id,
        template,
        result: found.result,
        result_reason: found.result_reason,
        severity: found.severity,
        evidence: json({
          address,
          what: found.what,
          passage: found.evidence.passage,
          screenshot_file_id: found.evidence.screenshot_file_id,
        }),
        fix: found.fix,
      };
      if (before === undefined) {
        // Avoid creating pass-only audit rows when no prior finding exists.
        if (!isFailed(found.result)) continue;
        const id = call.ids.next();
        const audit_id = await getAuditId();
        await trx
          .insertInto('audit_findings')
          .values({
            id,
            org_id,
            product_id,
            audit_id,
            engine: 'search',
            check: found.check,
            first_failed_at: now,
            ...values,
          })
          .execute();
        await ctx.ports.machines.created(supervisorCall(audit_id), {
          table: 'audit_findings',
          id,
          state: 'open',
          product_id,
        });
        ownResultUpdates.set(id, found.result);
        handledIds.add(id);
        continue;
      }

      handledIds.add(before.id);
      const audit_id = await getAuditId();
      await trx
        .updateTable('audit_findings')
        .set({
          audit_id,
          ...values,
          ...(isFailed(found.result) ? { first_failed_at: before.first_failed_at ?? now } : {}),
        })
        .where('org_id', '=', org_id)
        .where('id', '=', before.id)
        .execute();
      ownResultUpdates.set(before.id, found.result);
      if (isFailed(found.result)) {
        await follow(act, 'audit_findings', before.id, { from: ['fixed'], to: 'open' });
      } else if (found.result === 'pass' && everFailed(before)) {
        await follow(act, 'audit_findings', before.id, { from: ['open', 'task_queued'], to: 'fixed' });
      }
    }

    if (canCloseStale) {
      for (const row of existingRows) {
        if (handledIds.has(row.id) || !crawlChecks.has(row.check) || !everFailed(row)) continue;
        if (row.state !== 'open' && row.state !== 'task_queued') continue;
        const rawAddress = row.page_id !== null ? pageUrlById.get(row.page_id) : row.template;
        if (rawAddress == null || !URL.canParse(rawAddress)) continue;
        const crawled = crawledByKey.get(normalizePageKey(rawAddress));
        const reason =
          crawled === undefined
            ? 'The page is no longer in the crawl.'
            : crawled.status !== null && crawled.status !== 200
              ? `The page answers ${crawled.status}.`
              : null;
        if (reason === null) continue;
        const audit_id = await getAuditId();
        await trx
          .updateTable('audit_findings')
          .set({ audit_id, result: 'not_applicable', result_reason: reason })
          .where('org_id', '=', org_id)
          .where('id', '=', row.id)
          .execute();
        ownResultUpdates.set(row.id, 'not_applicable');
        await follow(act, 'audit_findings', row.id, { from: ['open', 'task_queued'], to: 'fixed' });
      }
    }

    if (ownAuditId !== null) {
      await upsertAuditResults(trx, org_id, ownAuditId, ownResultUpdates);
    }
  });

  return summary;
}
