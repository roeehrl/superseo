/**
 * Starts the Auditor on each source of a product that is audited for one engine: every 28 days, after a release and
 * after a change of a listing. Chapter 09 section 5.1, chapter 22 section 6. A person's own audit is
 * `source.audit_start`. What an Auditor returns is recorded when its run ends (../agent_reading_jobs/consumer.ts).
 *
 * A source is audited once a day at most. An audit that began before the release that asks for this one has not seen
 * it, so the work waits until the day is over, and is not left out. An audit whose run ended and whose result was not
 * recorded then is recorded first.
 */
import { normalizePageKey } from '@superseo/agents/types/auditor';
import { enginesOf, recordAuditRun, runningAudit, seenRepository } from '@superseo/api/sources';
import { RefusedError } from '@superseo/api-contract/ops';
import { auditEngineSchema } from '@superseo/api-contract/ops/main/source';
import { sql } from 'kysely';
import { z } from 'zod';
import type { CheckInput } from '../../../../packages/guardrails/src/input.ts';
import { selfBestList } from '../../../../packages/guardrails/src/rules/text.ts';
import { startInCall } from '../agent_runs/index.ts';
import type { JobContext } from '../context.ts';
import { defineJob, GiveUpError, type Later, later } from '../define.ts';
import { asksOf } from '../github_jobs/reading.ts';
import { pageAddress } from '../site_jobs/address.ts';
import { extractRenderedSnapshot } from '../site_jobs/findings.ts';
import { readCrawl } from '../site_jobs/store.ts';

const minute = 60_000;
const day = 24 * 60 * minute;

const repoFactsShape = z
  .object({
    description: z.string().nullable(),
    homepage: z.string().nullable(),
    topics: z.array(z.string()),
    social_preview: z.object({ is_custom: z.boolean() }).optional(),
  })
  .nullable();
const repoReleasesShape = z.object({
  releases: z.array(
    z.object({
      tag: z.string(),
      body: z.string().optional(),
      is_draft: z.boolean(),
      is_prerelease: z.boolean(),
      published_at: z.string().nullable(),
    }),
  ),
});
const repoIssuesShape = z.object({
  threads: z.array(z.object({ kind: z.string(), state: z.string() })),
});
const communityFlag = z.object({ is_there: z.boolean() });
const repoCommunityShape = z
  .object({
    files: z.object({
      contributing: communityFlag,
      issue_template: communityFlag,
      code_of_conduct: communityFlag,
      security_policy: communityFlag,
    }),
  })
  .nullable();

async function readRepositoryMetadata(
  ctx: JobContext,
  org_id: string,
  connection_id: string,
  repository: string,
): Promise<Record<string, unknown>> {
  const { ask } = asksOf(ctx, org_id, { provider: 'github', connection_id, keep_raw: false });
  const meta: Record<string, unknown> = {};
  const [facts, releases, firstIssues, community] = await Promise.all([
    ask('repository', { repository }, repoFactsShape).catch((error) => {
      ctx.log.info({ repository, error: String(error) }, 'Audit could not read repository metadata');
      return null;
    }),
    ask('repository_releases', { repository, cursor: null }, repoReleasesShape).catch((error) => {
      ctx.log.info({ repository, error: String(error) }, 'Audit could not read repository releases');
      return null;
    }),
    ask(
      'repository_issues',
      { repository, state: 'open', labels: ['good first issue'], cursor: null },
      repoIssuesShape,
    ).catch((error) => {
      ctx.log.info({ repository, error: String(error) }, 'Audit could not read newcomer issues');
      return null;
    }),
    ask('repository_community_profile', { repository }, repoCommunityShape).catch((error) => {
      ctx.log.info({ repository, error: String(error) }, 'Audit could not read community profile');
      return null;
    }),
  ]);
  if (facts !== null) {
    meta.description = facts.description;
    meta.homepage = facts.homepage;
    meta.topics = facts.topics;
    if (facts.social_preview !== undefined) meta.has_social_preview = facts.social_preview.is_custom;
  }
  if (releases !== null) {
    const semver = (tag: string): number[] => {
      const match = /^v?(\d+)\.(\d+)\.(\d+)/i.exec(tag.trim());
      return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : [0, 0, 0];
    };
    const published = releases.releases
      .filter((r) => !r.is_draft && !r.is_prerelease && r.published_at !== null)
      .sort((a, b) => {
        const dt = Date.parse(b.published_at ?? '') - Date.parse(a.published_at ?? '');
        if (dt !== 0 && !Number.isNaN(dt)) return dt;
        const [a0 = 0, a1 = 0, a2 = 0] = semver(a.tag);
        const [b0 = 0, b1 = 0, b2 = 0] = semver(b.tag);
        return b0 - a0 || b1 - a1 || b2 - a2;
      });
    const latest = published[0];
    if (latest !== undefined) {
      meta.last_release_tag = latest.tag;
      meta.last_release_notes = latest.body ?? '';
    }
  }
  if (firstIssues !== null) {
    meta.good_first_issues = firstIssues.threads.filter(
      (t) => t.kind === 'issue' && t.state === 'open',
    ).length;
  }
  if (community !== null) {
    const files: string[] = [];
    if (community.files.contributing.is_there) files.push('CONTRIBUTING.md');
    if (community.files.code_of_conduct.is_there) files.push('CODE_OF_CONDUCT.md');
    if (community.files.security_policy.is_there) files.push('SECURITY.md');
    if (community.files.issue_template.is_there) files.push('ISSUE_TEMPLATE');
    meta.community_files = files;
  }
  return meta;
}

export default defineJob({
  kind: 'run.audit',
  payload: z.object({ org_id: z.uuid(), product_id: z.uuid(), engine: auditEngineSchema }),
  async run(ctx, { org_id, product_id, engine }) {
    await ctx.inOrg(org_id, async (call) => {
      const { rows } = await sql<{ run_id: string }>`
        select a.run_id from audits a join runs r on r.org_id = a.org_id and r.id = a.run_id
        where a.org_id = ${org_id} and a.product_id = ${product_id} and a.engine = ${engine}
          and a.finished_at is null and r.state in ('done', 'failed', 'stopped', 'stopped_budget')
        order by a.started_at`.execute(call.trx);
      for (const { run_id } of rows) {
        if ((await recordAuditRun(call, ctx.ports.machines, run_id)) === null)
          ctx.log.error({ org_id, run_id }, 'An audit could not be recorded');
      }
    });
    const kinds = Object.keys(enginesOf).filter((kind) => enginesOf[kind]?.includes(engine));
    const isSiteEngine = engine === 'search' || engine === 'answers';
    const isRepoEngine = engine === 'oss' || engine === 'answers';
    // Fetch external GitHub metadata outside the row-locking DB transaction.
    const repoConnections = isRepoEngine
      ? await ctx.inOrg(org_id, async ({ trx }) => {
          const rows = await trx
            .selectFrom('product_sources')
            .select(['id', 'repository'])
            .where('org_id', '=', org_id)
            .where('product_id', '=', product_id)
            .where('kind', '=', 'repository')
            .where('removed_at', 'is', null)
            .execute();
          const out = new Map<string, { connection_id: string; repository: string }>();
          for (const row of rows) {
            if (row.repository === null) continue;
            const seen = await seenRepository(trx, org_id, row.repository);
            if (seen !== null) out.set(row.id, seen);
          }
          return out;
        })
      : new Map<string, { connection_id: string; repository: string }>();
    const repoMetaBySource = new Map<string, Record<string, unknown>>();
    for (const [sourceId, { connection_id, repository }] of repoConnections) {
      const meta = await readRepositoryMetadata(ctx, org_id, connection_id, repository);
      if (Object.keys(meta).length > 0) repoMetaBySource.set(sourceId, meta);
    }

    try {
      // All of them start or none does: a second try would take the audits of the first for those of somebody else.
      return await ctx.inOrg(org_id, async (call): Promise<Later | undefined> => {
        const { trx, clock } = call;
        const now = clock.now();
        const sources = await trx
          .selectFrom('product_sources as s')
          .innerJoin('products as p', (join) =>
            join.onRef('p.org_id', '=', 's.org_id').onRef('p.id', '=', 's.product_id'),
          )
          .select(['s.id', 's.kind', 's.url', 's.indexnow_key'])
          .where('s.org_id', '=', org_id)
          .where('s.product_id', '=', product_id)
          .where('s.kind', 'in', kinds)
          .where('s.removed_at', 'is', null)
          .where('p.state', 'not in', ['registered', 'archived'])
          .orderBy('s.created_at')
          .orderBy('s.id')
          .forUpdate('s')
          .execute();
        const keyOf = (sourceId: string) => `${ctx.kind}:${sourceId}:${engine}:${ctx.jobId}`;
        let free = 0;
        for (const { id } of sources) {
          const { rows } = await sql<{ is_own: boolean; at: Date }>`
            select r.trigger_detail ->> 'key' is not distinct from ${keyOf(id)} as is_own, a.started_at as at
            from audits a left join runs r on r.org_id = a.org_id and r.id = a.run_id
            where a.org_id = ${org_id} and a.source_id = ${id} and a.engine = ${engine}
            order by a.started_at desc limit 1`.execute(trx);
          const [last] = rows;
          if (last?.is_own) return undefined;
          if (last !== undefined) free = Math.max(free, last.at.getTime() + day);
          // One that the supervisor started has its row only when it ends.
          if ((await runningAudit(trx, org_id, id, engine)) !== undefined) {
            free = Math.max(free, now.getTime() + 30 * minute);
          }
        }
        if (free > now.getTime()) return later(new Date(free), 'It was audited within the last day');
        const sitePages = isSiteEngine
          ? await trx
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
              .where('org_id', '=', org_id)
              .where('product_id', '=', product_id)
              .where('state', '!=', 'retired')
              .execute()
          : [];
        const bingIndexedByUrl = new Map<string, boolean>();
        if (isSiteEngine) {
          const bingSources = await trx
            .selectFrom('metric_sources')
            .select('settings')
            .where('org_id', '=', org_id)
            .where('product_id', '=', product_id)
            .where('source', '=', 'bing_webmaster')
            .execute();
          for (const ms of bingSources) {
            const index = (ms.settings as Record<string, unknown> | null)?.index;
            if (!Array.isArray(index)) continue;
            for (const entry of index) {
              const item = entry as { url?: unknown; has_page?: unknown };
              if (typeof item.url === 'string' && typeof item.has_page === 'boolean') {
                bingIndexedByUrl.set(normalizePageKey(item.url), item.has_page);
              }
            }
          }
        }
        const nameInput = isSiteEngine
          ? await (async () => {
              const product = await trx
                .selectFrom('products')
                .select('name')
                .where('org_id', '=', org_id)
                .where('id', '=', product_id)
                .executeTakeFirst();
              if (product === undefined || product.name.trim() === '') return null;
              const knownRows = await trx
                .selectFrom('named_products')
                .select(['name', 'aliases', 'is_ours', 'is_competitor'])
                .where('org_id', '=', org_id)
                .execute();
              return {
                product: { name: product.name },
                names: {
                  own: [product.name],
                  known: knownRows.map((row) => ({
                    name: row.name,
                    aliases: Array.isArray(row.aliases) ? row.aliases : [],
                    is_ours: row.is_ours,
                    is_competitor: row.is_competitor,
                  })),
                },
              } as unknown as CheckInput;
            })()
          : null;
        const answersListingFlags: Record<string, boolean> = {};
        if (engine === 'answers') {
          const { rows: listings } = await sql<{
            kind: string;
            state: string;
            directory_kind: string | null;
            venue_name: string;
          }>`
            select vl.kind, vl.state, v.directory_kind, v.name as venue_name
            from venue_listings vl
            join venues v on v.id = vl.venue_id
            where vl.org_id = ${org_id} and vl.product_id = ${product_id}`.execute(trx);
          const flagFor = (matches: (row: (typeof listings)[number]) => boolean, key: string) => {
            const matched = listings.filter(matches);
            if (matched.length > 0) answersListingFlags[key] = matched.some((row) => row.state === 'listed');
          };
          flagFor((row) => row.kind === 'curated_list' || row.kind === 'awesome_list', 'curated_listed');
          flagFor(
            (row) =>
              row.kind === 'mcp_registry' ||
              row.directory_kind === 'assistant_directory' ||
              /\bmcp\b/i.test(row.venue_name),
            'mcp_listed',
          );
          flagFor(
            (row) =>
              row.kind === 'registry' ||
              row.kind === 'package_registry' ||
              row.directory_kind === 'marketplace' ||
              row.directory_kind === 'software_directory',
            'registries_listed',
          );
        }
        const liveInstallPaths = isRepoEngine
          ? Number(
              (
                await trx
                  .selectFrom('install_paths')
                  .select((eb) => eb.fn.countAll<string>().as('n'))
                  .where('org_id', '=', org_id)
                  .where('product_id', '=', product_id)
                  .where('state', '=', 'live')
                  .executeTakeFirstOrThrow()
              ).n,
            )
          : null;

        for (const { id, kind: sourceKind, url: sourceUrl, indexnow_key } of sources) {
          let suppliedPages: Record<string, unknown>[] = [];
          let docsNoScriptOk: boolean | undefined;
          if (isSiteEngine && sourceKind === 'site') {
            const crawl = await readCrawl(ctx.ports.files, org_id, id);
            const homeAddr = sourceUrl === null ? null : pageAddress(sourceUrl);
            const homeKey = homeAddr === null ? null : normalizePageKey(homeAddr);
            if (crawl !== null && crawl.pages.size > 0) {
              const renderedByUrl = new Map(crawl.rendered.map((item) => [normalizePageKey(item.url), item]));
              const renderedDocsChecks: boolean[] = [];
              suppliedPages = [...crawl.pages.values()].map((page) => {
                const key = normalizePageKey(page.url);
                const dbPage = sitePages.find((sp) => normalizePageKey(sp.url) === key);
                const markup = page.status === 200 ? page.markup : null;
                const rendered = renderedByUrl.get(key);
                const parsedRendered = rendered?.text == null ? null : extractRenderedSnapshot(rendered.text);
                const renderedLength = parsedRendered?.visibleTextLength ?? rendered?.characters ?? null;
                if (markup !== null && renderedLength !== null) {
                  const ok = !(
                    renderedLength >= 200 &&
                    (markup.characters < 200 || markup.characters * 2 < renderedLength)
                  );
                  renderedDocsChecks.push(ok);
                }
                const bingIndexed = bingIndexedByUrl.get(key);
                const selfRanked =
                  markup !== null && nameInput !== null
                    ? selfBestList(nameInput, [
                        ...(markup.title ? [{ field: 'title', text: markup.title }] : []),
                        { field: 'body', text: markup.list_text ?? markup.headings.join('\n') },
                      ]).length > 0
                    : undefined;
                return {
                  url: page.url,
                  status: page.status,
                  bytes: page.bytes,
                  redirects: page.redirects,
                  is_home: homeKey !== null && key === homeKey,
                  ...(markup === null
                    ? {}
                    : {
                        links: markup.links.map(({ url, text }) => ({ url, text })),
                        raw_text_length: markup.characters,
                        ...(renderedLength === null ? {} : { rendered_text_length: renderedLength }),
                        raw_title: markup.title,
                        ...(parsedRendered?.title == null ? {} : { rendered_title: parsedRendered.title }),
                        raw_canonical: markup.raw_canonicals?.[0] ?? markup.canonicals[0] ?? null,
                        raw_json_ld_count: markup.structured_data.filter((item) => item.form === 'json_ld')
                          .length,
                        title: markup.title,
                        html_lang: markup.language,
                        canonical_url: dbPage?.canonical_url ?? markup.canonicals[0] ?? null,
                        hreflangs: markup.hreflang.map(({ language, url }) => ({ lang: language, url })),
                        content_hash: markup.content_hash,
                        previous_content_hash: page.previous_content_hash ?? null,
                        lastmod_declared: page.lastmod,
                        previous_lastmod_declared: page.previous_lastmod ?? null,
                        ...(markup.list_text === undefined
                          ? {}
                          : { content_text: markup.list_text, raw_visible_text: markup.list_text }),
                        ...(selfRanked === undefined ? {} : { self_ranked: selfRanked }),
                      }),
                  ...(rendered?.text == null
                    ? {}
                    : { rendered_visible_text: rendered.text.slice(0, 12_000) }),
                  ...(bingIndexed === undefined ? {} : { bing_indexed: bingIndexed }),
                  ...(dbPage === undefined
                    ? {}
                    : {
                        google_canonical_url: dbPage.google_canonical_url,
                        index_state: dbPage.index_state,
                        is_tool: dbPage.kind === 'tool',
                      }),
                };
              });
              if (engine === 'answers' && renderedDocsChecks.length > 0) {
                docsNoScriptOk = renderedDocsChecks.every(Boolean);
              }
            } else if (sitePages.length > 0) {
              suppliedPages = sitePages.map((sp) => {
                const bingIndexed = bingIndexedByUrl.get(normalizePageKey(sp.url));
                return {
                  url: sp.url,
                  is_home: homeKey !== null && normalizePageKey(sp.url) === homeKey,
                  title: sp.title,
                  html_lang: sp.language,
                  canonical_url: sp.canonical_url,
                  google_canonical_url: sp.google_canonical_url,
                  index_state: sp.index_state,
                  ...(bingIndexed === undefined ? {} : { bing_indexed: bingIndexed }),
                  content_hash: sp.content_hash,
                  lastmod_declared: sp.lastmod_declared?.toISOString() ?? null,
                  is_tool: sp.kind === 'tool',
                };
              });
            }
          }
          const baseRepoMeta =
            isRepoEngine && sourceKind === 'repository' ? repoMetaBySource.get(id) : undefined;
          const repositoryMetadata =
            isRepoEngine && sourceKind === 'repository'
              ? {
                  ...(baseRepoMeta ?? {}),
                  ...(liveInstallPaths !== null && liveInstallPaths > 0
                    ? { install_paths_count: liveInstallPaths }
                    : {}),
                }
              : undefined;
          const brief = {
            source_id: id,
            engine,
            ...(suppliedPages.length > 0 ? { pages: suppliedPages } : {}),
            ...(engine === 'search' && indexnow_key !== null ? { indexnow_key } : {}),
            ...(engine === 'answers' ? answersListingFlags : {}),
            ...(docsNoScriptOk === undefined ? {} : { docs_no_script_ok: docsNoScriptOk }),
            ...(repositoryMetadata !== undefined && Object.keys(repositoryMetadata).length > 0
              ? { repository_metadata: repositoryMetadata }
              : {}),
          };
          const { run_id } = await startInCall(call, ctx.agents, {
            agent_type: 'auditor',
            brief,
            product_id,
            trigger: 'schedule',
            key: keyOf(id),
          });
          await trx
            .insertInto('audits')
            .values({ org_id, product_id, source_id: id, engine, run_id, started_at: now })
            .execute();
        }
        return undefined;
      });
    } catch (error) {
      if (!(error instanceof RefusedError)) throw error;
      const { reason } = error.refusal;
      const at = ctx.clock.now().getTime();
      if (reason === 'switch') return later(new Date(at + 10 * minute), error.message);
      // The next audit by the schedule is four weeks away, and the budget has room again before that.
      if (reason === 'budget') return later(new Date(at + day), error.message);
      throw new GiveUpError(error.message);
    }
  },
});
