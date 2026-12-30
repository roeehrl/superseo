/** Audits and their findings. Chapter 09 section 5.1, chapter 21 section 25. */
import { startRun } from '@superseo/agents/runs';
import { agentType } from '@superseo/api-contract/manifest/agents';
import { refuse } from '@superseo/api-contract/ops';
import contracts, { type AuditEngine } from '@superseo/api-contract/ops/main/source';
import type { ReadContext } from '../../../context.ts';
import { mainPart } from '../../../declare.ts';
import { budgetItWouldGet, startedBy } from '../../../domain/runs/engine.ts';
import { feltSpeed } from '../../../domain/sources/felt-speed.ts';
import {
  dataOf,
  enginesOf,
  everFailed,
  everFailedInSql,
  type Finding,
  findingsOf,
  findSource,
  hasSourceInSql,
  mustBeThere,
  runningAudit,
  type SitePage,
  type Source,
  showAudit,
  showFindings,
  showProduct,
  workOn,
} from '../../../domain/sources/index.ts';
import { isAfter, readCursor, toPage } from '../../../page.ts';

/** How many findings come with their audit. */
const mostFindings = 100;
/** How many of the last audits an estimate looks at. */
const lastAudits = 5;

/** The middle of what the last whole audits cost, or else the most that one may cost. */
async function estimate(ctx: ReadContext, productId: string, engine: AuditEngine | undefined) {
  const rows = await ctx.trx
    .selectFrom('audits as a')
    .innerJoin('runs as r', (join) => join.onRef('r.id', '=', 'a.run_id').onRef('r.org_id', '=', 'a.org_id'))
    .select('r.spent_micros')
    .where('a.org_id', '=', ctx.orgId)
    .where('a.product_id', '=', productId)
    .where('a.finished_at', 'is not', null)
    .where('a.stopped_reason', 'is', null)
    .$if(engine !== undefined, (query) => query.where('a.engine', '=', engine ?? ''))
    .orderBy('a.started_at', 'desc')
    .orderBy('a.id', 'desc')
    .limit(lastAudits)
    .execute();
  const costs = rows.map((row) => Number(row.spent_micros)).sort((a, b) => a - b);
  const middle = costs[Math.floor(costs.length / 2)];
  return {
    cost_micros: middle ?? agentType('auditor').budget.budget_micros,
    from_audits: costs.length,
  };
}

async function findFinding(ctx: ReadContext, id: string, lock = false): Promise<Finding> {
  let query = ctx.trx
    .selectFrom('audit_findings')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id);
  if (lock) query = query.forUpdate();
  const finding = await query.executeTakeFirst();
  if (finding === undefined) throw refuse.notFound('finding');
  ctx.inScope(finding.product_id);
  return finding;
}

async function checkPage(ctx: ReadContext, id: string): Promise<Pick<SitePage, 'id'>> {
  const page = await ctx.trx
    .selectFrom('site_pages')
    .select(['id', 'product_id'])
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .executeTakeFirst();
  if (page === undefined) throw refuse.notFound('page');
  ctx.inScope(page.product_id);
  return page;
}

const words: Readonly<Record<AuditEngine, string>> = {
  search: 'search',
  answers: 'AI answers',
  oss: 'open source',
  stores: 'stores',
};

/** Normalizes a page URL for matching stored site pages to the source URL. */
function pageKey(raw: string): string {
  if (!URL.canParse(raw)) return raw.trim().toLowerCase().replace(/\/+$/, '');
  const parsed = new URL(raw);
  const path = parsed.pathname.replace(/\/+$/, '') || '/';
  return `${parsed.origin.toLowerCase()}${path.toLowerCase()}`;
}

/** Reads optional repository metadata keys persisted on `product_sources.learned` or snapshots. */
async function repositoryMetadataOf(ctx: ReadContext, source: Pick<Source, 'id' | 'product_id' | 'learned'>) {
  const learned = (source.learned ?? {}) as Record<string, unknown>;
  const installRow = await ctx.trx
    .selectFrom('install_paths')
    .select((eb) => eb.fn.countAll<string>().as('count'))
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', source.product_id)
    .where('install_line', '!=', '')
    .executeTakeFirst();
  const releaseRows = await ctx.trx
    .selectFrom('metric_snapshots')
    .select(['day', 'dimensions'])
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', source.product_id)
    .where('metric_key', '=', 'github.release_downloads')
    .orderBy('day', 'desc')
    .limit(50)
    .execute();
  const latestDay = releaseRows[0]?.day ?? null;
  const semverOf = (tag: string): [number, number, number] => {
    const match = /^v?(\d+)\.(\d+)\.(\d+)/i.exec(tag.trim());
    return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : [0, 0, 0];
  };
  const newestSnapshotTag =
    latestDay === null
      ? undefined
      : releaseRows
          .filter((row) => String(row.day) === String(latestDay))
          .map((row) => (row.dimensions ?? {}) as Record<string, unknown>)
          .filter(
            (dims) => dims.draft !== true && dims.prerelease !== true && typeof dims.release === 'string',
          )
          .map((dims) => dims.release as string)
          .sort((a, b) => {
            const [a0, a1, a2] = semverOf(a);
            const [b0, b1, b2] = semverOf(b);
            return b0 - a0 || b1 - a1 || b2 - a2 || b.localeCompare(a);
          })[0];
  const releaseTag =
    typeof learned.last_release_tag === 'string' ? learned.last_release_tag : newestSnapshotTag;
  const topics = Array.isArray(learned.topics)
    ? learned.topics.filter((one): one is string => typeof one === 'string')
    : undefined;
  const communityFiles = Array.isArray(learned.community_files)
    ? learned.community_files.filter((one): one is string => typeof one === 'string')
    : undefined;
  const metadata = {
    install_paths_count: Number(installRow?.count ?? 0),
    ...(typeof learned.description === 'string' || learned.description === null
      ? { description: learned.description }
      : {}),
    ...(typeof learned.homepage === 'string' || learned.homepage === null
      ? { homepage: learned.homepage }
      : {}),
    ...(topics === undefined ? {} : { topics }),
    ...(typeof learned.has_social_preview === 'boolean' || learned.has_social_preview === null
      ? { has_social_preview: learned.has_social_preview }
      : {}),
    ...(releaseTag === undefined ? {} : { last_release_tag: releaseTag }),
    ...(typeof learned.last_release_notes === 'string' || learned.last_release_notes === null
      ? { last_release_notes: learned.last_release_notes }
      : {}),
    ...(typeof learned.good_first_issues === 'number' || learned.good_first_issues === null
      ? { good_first_issues: learned.good_first_issues }
      : {}),
    ...(typeof learned.readme_path === 'string' && learned.readme_path.length > 0
      ? { readme_path: learned.readme_path }
      : {}),
    ...(typeof learned.licence_path === 'string' && learned.licence_path.length > 0
      ? { licence_path: learned.licence_path }
      : {}),
    ...(communityFiles === undefined ? {} : { community_files: communityFiles }),
  };
  return metadata;
}

/** Supplies stored site_pages, venue_listings booleans, and repository metadata matching the Auditor brief schema. */
async function auditBrief(
  ctx: ReadContext,
  source: Pick<Source, 'id' | 'product_id' | 'kind' | 'url' | 'indexnow_key' | 'learned'>,
  engine: AuditEngine | undefined,
) {
  const base: Record<string, unknown> = { source_id: source.id, engine };
  if (source.kind === 'site' && (engine === 'search' || engine === 'answers')) {
    const stored = await ctx.trx
      .selectFrom('site_pages')
      .select([
        'url',
        'title',
        'kind',
        'language',
        'canonical_url',
        'google_canonical_url',
        'index_state',
        'content_hash',
        'lastmod_declared',
      ])
      .where('org_id', '=', ctx.orgId)
      .where('product_id', '=', source.product_id)
      .where('source_id', '=', source.id)
      .where('state', '!=', 'retired')
      .orderBy('url')
      .execute();
    const homeKey = source.url === null ? null : pageKey(source.url);
    const pages = stored.map((page) => ({
      url: page.url,
      is_home: homeKey !== null && pageKey(page.url) === homeKey,
      title: page.title === '' ? null : page.title,
      html_lang: page.language,
      canonical_url: page.canonical_url,
      google_canonical_url: page.google_canonical_url,
      index_state: page.index_state,
      content_hash: page.content_hash,
      lastmod_declared: page.lastmod_declared?.toISOString() ?? null,
      is_tool: page.kind === 'tool',
    }));
    if (pages.length > 0) base.pages = pages;
    if (engine === 'search') base.indexnow_key = source.indexnow_key;
  }
  if (engine === 'answers') {
    const listings = await ctx.trx
      .selectFrom('venue_listings as vl')
      .innerJoin('venues as v', 'v.id', 'vl.venue_id')
      .select(['vl.kind', 'vl.state', 'v.network'])
      .where('vl.org_id', '=', ctx.orgId)
      .where('vl.product_id', '=', source.product_id)
      .execute();
    const registries = listings.filter(({ kind }) => kind === 'registry');
    const curated = listings.filter(({ kind }) => kind === 'curated_list');
    const mcp = listings.filter(({ network }) => network === 'mcp_registry');
    if (registries.length > 0) base.registries_listed = registries.some(({ state }) => state === 'listed');
    if (curated.length > 0) base.curated_listed = curated.some(({ state }) => state === 'listed');
    if (mcp.length > 0) base.mcp_listed = mcp.some(({ state }) => state === 'listed');
  }
  if (source.kind === 'repository' && (engine === 'oss' || engine === 'answers')) {
    base.repository_metadata = await repositoryMetadataOf(ctx, source);
  }
  return base;
}

export default mainPart(contracts, {
  'source.audit_start': {
    async acts_on(ctx, input) {
      const source = await findSource(ctx, input.source_id);
      const engine = input.engine ?? enginesOf[source.kind]?.[0];
      const brief = await auditBrief(ctx, source, engine);
      return {
        product_id: source.product_id,
        record: { kind: 'product_source', id: source.id },
        cost_micros: await budgetItWouldGet(ctx, (port, deps) =>
          startRun(port, deps, {
            orgId: ctx.orgId,
            agent: { type: 'auditor' },
            productId: source.product_id,
            campaignId: null,
            parentRunId: null,
            trigger: ctx.caller.kind === 'platform_agent' ? 'parent' : 'person',
            brief,
            mode: null,
            becomes: null,
            venueId: null,
            budgetMicros: null,
            startedBy: startedBy(ctx),
            traceContext: ctx.traceContext ?? null,
          }),
        ),
      };
    },
    async run(ctx, input) {
      // The lock makes the second of two that come at once see the audit of the first.
      const source = await findSource(ctx, input.source_id, true);
      mustBeThere(source);
      await workOn(ctx, source.product_id);
      if (source.kind === 'documents') {
        throw refuse.invalid(
          'source_id',
          'Documents are read for facts and not audited. Give a site, a repository or a listing.',
        );
      }
      const engines = enginesOf[source.kind] ?? [];
      const engine = input.engine ?? engines[0];
      if (engine === undefined || !engines.includes(engine)) {
        throw refuse.invalid(
          'engine',
          `This source is audited for ${engines.map((one) => `${one} (${words[one]})`).join(' or ')}.`,
        );
      }
      const running = await runningAudit(ctx.trx, ctx.orgId, source.id, engine);
      if (running !== undefined) {
        throw running.audit_id === null
          ? refuse.state('running', `The run ${running.run_id} audits this now.`, 'run.get')
          : refuse.state('running', `The audit ${running.audit_id} looks at this now.`, 'source.audit_get');
      }
      const started = await ctx.call('run.start', {
        agent_type: 'auditor',
        product_id: source.product_id,
        brief: await auditBrief(ctx, source, engine),
      });
      // What makes a start wait makes this wait too, before it runs. So this is the trial of the pipeline before it
      // asks a person: nothing refused, all is undone, and nobody reads the answer.
      if (started.status === 'pending_approval') return { audit_id: '', run_id: '', engine };
      const run = dataOf(started);
      const audit = await ctx.trx
        .insertInto('audits')
        .values({
          org_id: ctx.orgId,
          product_id: source.product_id,
          source_id: source.id,
          engine,
          run_id: run.run_id,
          started_at: ctx.now,
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      ctx.record({ kind: 'audit', id: audit.id, product_id: source.product_id });
      ctx.audit({ details: { run_id: run.run_id, source_id: source.id, engine } });
      return { audit_id: audit.id, run_id: run.run_id, engine };
    },
  },

  'source.audit_get': {
    async run(ctx, input) {
      const { audit_id: id, product_id: productId, source_id: sourceId, engine } = input;
      if (id === undefined && productId === undefined && sourceId === undefined) {
        throw refuse.invalid('audit_id', 'Give audit_id, or product_id or source_id for the newest one.');
      }
      if (productId !== undefined) await showProduct(ctx, productId);
      const source = sourceId === undefined ? undefined : await findSource(ctx, sourceId);
      const audit = await ctx.trx
        .selectFrom('audits')
        .selectAll()
        .where('org_id', '=', ctx.orgId)
        .$if(id !== undefined, (query) => query.where('id', '=', id ?? ''))
        .$if(id === undefined && productId !== undefined, (query) =>
          query.where('product_id', '=', productId ?? ''),
        )
        .$if(id === undefined && sourceId !== undefined, (query) =>
          query.where('source_id', '=', sourceId ?? null),
        )
        .$if(id === undefined && engine !== undefined, (query) => query.where('engine', '=', engine ?? ''))
        .orderBy('started_at', 'desc')
        .orderBy('id', 'desc')
        .executeTakeFirst();
      if (id !== undefined && audit === undefined) throw refuse.notFound('audit');
      if (audit !== undefined) ctx.inScope(audit.product_id);
      const ofProduct = audit?.product_id ?? source?.product_id ?? productId ?? '';
      await showProduct(ctx, ofProduct);
      const findings = audit === undefined ? [] : await findingsOf(ctx.trx, ctx.orgId, audit);
      return {
        audit: audit === undefined ? null : await showAudit(ctx, audit, findings),
        findings: await showFindings(ctx, findings.slice(0, mostFindings)),
        findings_total: findings.length,
        estimate: await estimate(ctx, ofProduct, (audit?.engine as AuditEngine | undefined) ?? engine),
        speed: (audit?.engine ?? engine ?? 'search') === 'search' ? await feltSpeed(ctx, ofProduct) : [],
      };
    },
  },

  'source.finding_list': {
    async run(ctx, input) {
      const { product_id: productId, source_id: sourceId, page_id: pageId, engine } = input;
      const { checks, states, results } = input;
      if (productId !== undefined) await showProduct(ctx, productId);
      if (sourceId !== undefined) await findSource(ctx, sourceId);
      if (pageId !== undefined) await checkPage(ctx, pageId);
      const rows = await ctx.trx
        .selectFrom('audit_findings as f')
        .selectAll('f')
        .where('f.org_id', '=', ctx.orgId)
        .where(isAfter('f.created_at', 'f.id', readCursor(input.cursor)))
        .$if(productId !== undefined, (query) => query.where('f.product_id', '=', productId ?? ''))
        .$if(sourceId !== undefined, (query) =>
          query.where((eb) =>
            eb.exists(
              eb
                .selectFrom('audits as a')
                .select('a.id')
                .whereRef('a.org_id', '=', 'f.org_id')
                .whereRef('a.id', '=', 'f.audit_id')
                .where('a.source_id', '=', sourceId ?? null),
            ),
          ),
        )
        .$if(engine !== undefined, (query) => query.where('f.engine', '=', engine ?? ''))
        .$if(checks !== undefined, (query) => query.where('f.check', 'in', checks ?? []))
        .$if(pageId !== undefined, (query) => query.where('f.page_id', '=', pageId ?? null))
        .$if(states !== undefined, (query) => query.where('f.state', 'in', states ?? []))
        .$if(results !== undefined, (query) => query.where('f.result', 'in', results ?? []))
        .$if(results === undefined || states !== undefined, (query) => query.where(everFailedInSql('f')))
        .$if(sourceId === undefined, (query) => query.where(hasSourceInSql('f')))
        .orderBy('f.created_at', 'desc')
        .orderBy('f.id', 'desc')
        .limit(input.limit + 1)
        .execute();
      const page = toPage(
        rows,
        input.limit,
        (row) => [row.created_at, row.id],
        (row) => row,
      );
      return { ...page, items: await showFindings(ctx, page.items) };
    },
  },

  'source.finding_update': {
    async run(ctx, input) {
      const finding = await findFinding(ctx, input.finding_id, true);
      const isDismissal = input.action === 'dismiss';
      await workOn(ctx, finding.product_id);
      if (isDismissal && !everFailed(finding)) {
        throw refuse.state(
          finding.result === 'could_not_check' ? 'not checked yet' : 'passed',
          'There is nothing to dismiss.',
          'source.finding_list',
        );
      }
      // Open means that the check does not pass, and nobody says that of one that passed (21 section 25).
      if (!isDismissal && (finding.result === 'pass' || finding.result === 'not_applicable')) {
        throw refuse.state(
          finding.state,
          'The last audit passed it, so there is nothing to open again. An audit opens it when it fails again.',
          'source.audit_start',
        );
      }
      await ctx.transition({
        table: 'audit_findings',
        id: finding.id,
        from: isDismissal ? ['open', 'task_queued'] : ['dismissed'],
        to: isDismissal ? 'dismissed' : 'open',
        set: isDismissal
          ? { dismissed_reason: input.reason }
          : {
              dismissed_reason: null,
              dismissed_at: null,
              dismissed_by: null,
              dismissed_via_login_id: null,
            },
      });
      ctx.record({
        kind: 'audit_finding',
        id: finding.id,
        name: finding.check,
        product_id: finding.product_id,
      });
      ctx.audit({ reason: input.reason, details: { action: input.action } });
      const [shown] = await showFindings(ctx, [await findFinding(ctx, finding.id)]);
      if (shown === undefined) throw refuse.notFound('finding');
      return shown;
    },
  },
});
