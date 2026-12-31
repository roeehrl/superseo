/** Checks one of the product's own surfaces. Chapter 22 section 6, chapter 09 section 5.1. */
import {
  auditEngineSchema,
  findingFixSchema,
  findingResultSchema,
} from '@superseo/api-contract/ops/main/source';
import { idSchema } from '@superseo/api-contract/primitives';
import { z } from 'zod';
import {
  type Called,
  defineAgentType,
  type OutsideBlock,
  quoteSchema,
  type Reference,
  resultOf,
} from '../../define.ts';
import { knowledgeFor } from '../../knowledge.ts';
import { type Row, read, readAll, referenceOf, rowOf, textOf } from '../shared.ts';
import {
  answerRobotsFindings,
  answersFindings,
  type CrawledLink,
  type CrawlPageInput,
  crawlFindings,
  extractHtmlSeoSignals,
  extractVisibleText,
  type Finding,
  indexNowFindings,
  isIndexedState,
  listingFindings,
  manualActionFindings,
  normalizePageKey,
  pageFindings,
  repositoryFindings,
  robotsFindings,
  siteIdentityFindings,
  sitemapFindings,
  vitalsFindings,
} from './checks.ts';

export {
  type CrawledLink,
  type CrawlPageInput,
  crawlFindings,
  extractHtmlSeoSignals,
  isIndexedState,
  normalizePageKey,
};

export const findingSchema = z.strictObject({
  /** The key of the knowledge item that states the rule. */
  check: z.string().min(1),
  result: findingResultSchema,
  /** Why it could not be checked, or why the rule does not concern this surface. Null for the other results. */
  result_reason: z.string().min(1).nullable(),
  severity: z.enum(['serious', 'minor', 'note']),
  what: z.string().min(1),
  /** The address or the file and line, and what stands there. */
  evidence: z.strictObject({
    address: z.string().min(1),
    passage: quoteSchema.nullable(),
    screenshot_file_id: idSchema.nullable(),
  }),
  /** The file or template that all the pages with this defect are built from. One fix there is one pull request. */
  template: z.string().min(1).nullable(),
  /** Null where nothing is left to do. */
  fix: findingFixSchema.nullable(),
  /** The image or video of ours that shows a screen as it was before a release. Only from the list that was given. */
  asset_id: idSchema.optional(),
});
const auditSchema = z.strictObject({
  findings: z.array(findingSchema),
  /** The pages, files and listings that were opened. Code counts them, whatever a model says. */
  pages_read: z.int().nonnegative().optional(),
});

const isFailed = ({ result }: Finding) => result === 'fail' || result === 'warn';

/**
 * A rule that code and the model both held to one address is one finding, and code's words stand. A pass of code
 * gives way to a defect: code looks for one title, and only a reader sees that it says nothing.
 */
const together = (byCode: readonly Finding[], more: readonly Finding[]): Finding[] => {
  const key = ({ check, evidence, template }: Finding) =>
    `${check} ${template?.startsWith('robots:') ? template : normalizePageKey(evidence.address)}`;
  const mine = new Map(byCode.map((finding) => [key(finding), finding]));
  const added = more.filter((finding) => {
    const known = mine.get(key(finding));
    return known === undefined || (known.result === 'pass' && isFailed(finding));
  });
  const over = new Set(added.map(key));
  return [...byCode.filter((finding) => !over.has(key(finding))), ...added];
};

/** What does not hold in the findings of a model, whatever they say. */
const problemsOf = (findings: readonly Finding[], assets: ReadonlySet<string>): string[] =>
  findings.flatMap(({ check, result, result_reason, evidence, fix, asset_id }) => {
    const at = `${check} at ${evidence.address}`;
    if (asset_id !== undefined && !assets.has(asset_id)) return [`${at} names an asset that is not listed.`];
    if ((result === 'could_not_check' || result === 'not_applicable') && result_reason === null)
      return [`${at} is ${result} and gives no result_reason.`];
    return (result === 'fail' || result === 'warn') && fix === null
      ? [`${at} does not say who can fix it.`]
      : [];
  });

/** The addresses that the tools of the run opened, beside those that code opened. */
const opened = (called: readonly Called[], sourceId: string): string[] =>
  called.flatMap(({ operation, input }) => {
    if (operation === 'source.read') return [`${input.source_id ?? sourceId} ${input.path ?? ''}`];
    return ['browser.fetch', 'browser.read'].includes(operation) && typeof input.url === 'string'
      ? [input.url]
      : [];
  });

const crawlPageBriefSchema = z.strictObject({
  url: z.string().min(1),
  status: z.int().nullable().optional(),
  bytes: z.int().nonnegative().optional(),
  redirects: z.int().nonnegative().optional(),
  is_home: z.boolean().optional(),
  links: z.array(z.strictObject({ url: z.string(), text: z.string() })).optional(),
  raw_text_length: z.int().nonnegative().optional(),
  rendered_text_length: z.int().nonnegative().nullable().optional(),
  raw_visible_text: z.string().nullable().optional(),
  rendered_visible_text: z.string().nullable().optional(),
  raw_title: z.string().nullable().optional(),
  rendered_title: z.string().nullable().optional(),
  raw_canonical: z.string().nullable().optional(),
  rendered_canonical: z.string().nullable().optional(),
  raw_json_ld_count: z.int().nonnegative().nullable().optional(),
  rendered_json_ld_count: z.int().nonnegative().nullable().optional(),
  title: z.string().nullable().optional(),
  html_lang: z.string().nullable().optional(),
  canonical_url: z.string().nullable().optional(),
  google_canonical_url: z.string().nullable().optional(),
  index_state: z.string().nullable().optional(),
  bing_indexed: z.boolean().nullable().optional(),
  hreflangs: z.array(z.strictObject({ lang: z.string(), url: z.string() })).optional(),
  content_hash: z.string().nullable().optional(),
  previous_content_hash: z.string().nullable().optional(),
  lastmod_declared: z.string().nullable().optional(),
  previous_lastmod_declared: z.string().nullable().optional(),
  is_tool: z.boolean().optional(),
  tool_result: findingResultSchema.nullable().optional(),
  self_ranked: z.boolean().optional(),
  content_text: z.string().nullable().optional(),
});

const repositoryMetadataBriefSchema = z.strictObject({
  description: z.string().nullable().optional(),
  homepage: z.string().nullable().optional(),
  topics: z.array(z.string()).optional(),
  has_social_preview: z.boolean().nullable().optional(),
  social_preview_width: z.int().positive().nullable().optional(),
  social_preview_height: z.int().positive().nullable().optional(),
  social_preview_bytes: z.int().nonnegative().nullable().optional(),
  last_release_tag: z.string().nullable().optional(),
  last_release_notes: z.string().nullable().optional(),
  release_dates: z.array(z.string()).optional(),
  good_first_issues: z.int().nonnegative().nullable().optional(),
  good_first_issue_details: z
    .array(
      z.strictObject({
        updated_at: z.string().nullable().optional(),
        is_small: z.boolean().nullable().optional(),
      }),
    )
    .optional(),
  install_paths_count: z.int().nonnegative().nullable().optional(),
  supported_systems: z.array(z.string()).optional(),
  tested_install_systems: z.array(z.string()).optional(),
  today: z.iso.date().nullable().optional(),
  readme_path: z.string().min(1).optional(),
  licence_path: z.string().min(1).optional(),
  community_files: z.array(z.string()).optional(),
});

const manualActionsBriefSchema = z.strictObject({
  manual_actions: z.array(z.string()).default([]),
  security_issues: z.array(z.string()).default([]),
});

const auditorBriefInputsSchema = z.strictObject({
  docs_no_script_ok: z.boolean().nullable().optional(),
  docs_markdown_ok: z.boolean().nullable().optional(),
  llms_txt_text: z.string().nullable().optional(),
  has_cli: z.boolean().nullable().optional(),
  has_mcp_server: z.boolean().nullable().optional(),
  registries_listed: z.boolean().nullable().optional(),
  curated_listed: z.boolean().nullable().optional(),
  mcp_listed: z.boolean().nullable().optional(),
  mcp_tools_valid: z.strictObject({ ok: z.boolean(), reason: z.string() }).nullable().optional(),
  manual_actions: manualActionsBriefSchema.nullable().optional(),
  repository_metadata: repositoryMetadataBriefSchema.optional(),
});
type AuditorBriefInputs = z.infer<typeof auditorBriefInputsSchema>;

/** Derives `docs_no_script` from pre-collected crawl pages, preferring `/docs` routes when present. */
function docsNoScriptFromPages(pages: readonly CrawlPageInput[]): boolean | null {
  const withDiff = pages.filter((page) => {
    const rawLen =
      page.raw_visible_text != null ? extractVisibleText(page.raw_visible_text).length : page.raw_text_length;
    const renderedLen =
      page.rendered_visible_text != null
        ? extractVisibleText(page.rendered_visible_text).length
        : page.rendered_text_length;
    return rawLen !== undefined && renderedLen != null;
  });
  if (withDiff.length === 0) return null;
  const docsPages = withDiff.filter((page) => /\/docs(?:\/|$)/i.test(page.url));
  const pool = docsPages.length > 0 ? docsPages : withDiff;
  return pool.every((page) => {
    const rawLen =
      page.raw_visible_text != null
        ? extractVisibleText(page.raw_visible_text).length
        : (page.raw_text_length ?? 0);
    const renderedLen =
      page.rendered_visible_text != null
        ? extractVisibleText(page.rendered_visible_text).length
        : (page.rendered_text_length ?? 0);
    return !(renderedLen >= 200 && (rawLen < 200 || rawLen * 2 < renderedLen));
  });
}

export default defineAgentType({
  key: 'auditor',
  base: {
    items: [
      'Check the one surface that the job names, against the rules you are given. Look at nothing of a competitor.',
      'Code has run low-level checks, listed under "What code checked". Where code passed every check and the surface breaks no rule, do not repeat code\'s passes. Where code reports a raw failure (such as a link answering 404) without the knowledge rule key, or passed only syntax (such as a valid canonical URL, readable JSON-LD markup, or a present title) while the content breaks a named rule (for example oss.links, base.store_links, base.canonical pointing to another page or host, base.rating_markup whose rating is not visibly shown on the page, or base.prerendered where the body is only an empty script container such as <div id="root"></div>), report that defect under the knowledge item\'s key.',
      'Every finding has evidence a person can open: the address or the file and line, with the exact offending tag, URL, JSON-LD snippet or passage copied verbatim from the source in evidence.passage (for example the broken URL, the <link rel="canonical"> tag, the rating markup snippet, or the empty mount element). No evidence, no finding.',
      'Name the rule by the key of its knowledge item.',
      'serious is only for what keeps the surface from being found, installed or trusted. A matter of taste is a note or nothing.',
      'Name each rule that you checked once for each page: fail or warn for a defect, pass where it holds, not_applicable where it does not concern this surface, could_not_check where you could not look. The last two say why in result_reason. An empty list says that you checked nothing beyond what code did.',
      'A surface that you cannot reach is one finding with the result could_not_check.',
      'For each defect say who can fix it: a person, a pull request, or a listing edit. A rule that holds has nothing to fix. Never change anything yourself.',
      'Where pages are built from one template and all have the defect, make one finding, name the template, and give one of the pages as its evidence.',
      'A clean surface has no defects. Never make one up to have something to say.',
      'When calling metric.query, pass exact metric keys (for example search.clicks, search.impressions, search.indexed_pages) and never wildcard patterns like search.*.',
    ],
    summary:
      "Checks one of the product's own surfaces against known rules and reports defects with evidence that can be opened.",
  },
  brief: z.strictObject({
    source_id: idSchema,
    engine: auditEngineSchema,
    /** Pre-collected crawl/site_pages inventory passed by the caller so all crawled pages are covered. */
    pages: z.array(crawlPageBriefSchema).optional(),
    indexnow_key: z.string().nullable().optional(),
    ...auditorBriefInputsSchema.shape,
  }),
  job: ({ source_id, engine }) => `Audit the source ${source_id} for the surface ${engine}.`,
  async gather(
    {
      source_id,
      engine,
      pages: suppliedPages,
      indexnow_key,
      docs_no_script_ok,
      docs_markdown_ok,
      llms_txt_text,
      has_cli,
      has_mcp_server,
      registries_listed,
      curated_listed,
      mcp_listed,
      mcp_tools_valid,
      manual_actions,
      repository_metadata,
    },
    { productId },
    kit,
  ) {
    const signals = await read(kit, 'metric.query', { product_id: productId, surface: engine, limit: 100 });
    const signalRows = Array.isArray(signals?.data.items) ? (signals.data.items as Row[]) : [];
    const inputs: AuditorBriefInputs = {
      docs_no_script_ok,
      docs_markdown_ok,
      llms_txt_text,
      has_cli,
      has_mcp_server,
      registries_listed,
      curated_listed,
      mcp_listed,
      mcp_tools_valid,
      manual_actions,
      repository_metadata,
    };
    const found = await examine(
      source_id,
      productId,
      engine,
      kit,
      signalRows,
      suppliedPages,
      indexnow_key,
      inputs,
    );
    const assets = await assetsOn(found.source, productId, kit);
    const rules = await knowledgeFor(kit, { query: `What a ${engine} audit checks`, surface: engine });
    const listed = found.findings.map(
      ({ check, result, what, evidence }) => `- ${check}: ${result}. ${what} (${evidence.address})`,
    );
    return {
      reference: [
        ...referenceOf('The surface', found.source),
        { title: 'What code checked', text: listed.join('\n') },
        ...referenceOf('What search engines and stores report', signals),
        ...assets.reference,
        ...rules,
      ],
      outside: found.outside,
      // The checks of code stand also where the model gives nothing.
      withoutModel: { audit: { findings: found.findings, pages_read: found.opened.length } },
      check: (_name, value, _read, called) => {
        const { findings } = auditSchema.parse(value);
        return {
          problems: problemsOf(findings, assets.ids),
          value: {
            findings: together(found.findings, findings).map(({ asset_id, ...finding }) => {
              const kept = asset_id !== undefined && assets.ids.has(asset_id) ? { asset_id } : {};
              return finding.result === 'could_not_check' || finding.result === 'not_applicable'
                ? { ...finding, ...kept, result_reason: finding.result_reason ?? finding.what }
                : { ...finding, ...kept };
            }),
            pages_read: new Set([...found.opened, ...opened(called, source_id)]).size,
          },
        };
      },
    };
  },
  phases: () => [{ task: 'auditor.check', result: 'audit', mayShadow: true }],
  results: { audit: resultOf({ schema: auditSchema, tokens: 6_000 }) },
});

type Kit = Parameters<typeof read>[0];
interface Examined {
  readonly source: Row | null;
  readonly findings: readonly Finding[];
  readonly outside: readonly OutsideBlock[];
  /** The addresses that were read. */
  readonly opened: readonly string[];
}

/**
 * The images and videos of ours on this surface: those of the store of a listing, and elsewhere those that belong to
 * no store. A release that changed what one of them shows makes it out of date (11 section 5.5).
 */
async function assetsOn(
  source: Row | null,
  productId: string | null,
  kit: Kit,
): Promise<{ readonly ids: ReadonlySet<string>; readonly reference: readonly Reference[] }> {
  if (source === null || productId === null) return { ids: new Set(), reference: [] };
  const assets = await readAll(kit, 'asset.list', {
    product_id: productId,
    state: 'current',
    store: source.kind === 'store_listing' ? (textOf(source, 'store') ?? 'none') : 'none',
  });
  const lines = assets.flatMap((asset) => {
    const id = textOf(asset, 'id');
    if (id === null) return [];
    const version = textOf(asset, 'shows_version');
    const said = [textOf(asset, 'kind'), textOf(asset, 'locale'), textOf(asset, 'name')].filter(Boolean);
    return [{ id, line: `- ${id}: ${said.join(', ')}. ${shownVersion(version)}` }];
  });
  if (lines.length === 0) return { ids: new Set(), reference: [] };
  return {
    ids: new Set(lines.map(({ id }) => id)),
    reference: [
      {
        title: 'Our own images and videos here',
        text: [
          'Where a release after the version of one changed a screen that it shows, make a finding with the check assets_current, and name the asset in asset_id. Its evidence is the passage about that change.',
          ...lines.map(({ line }) => line),
        ].join('\n'),
      },
    ],
  };
}
const shownVersion = (version: string | null): string =>
  version === null ? 'Its version is not known.' : `It shows version ${version}.`;

/** The maximum number of pages fetched during deterministic crawl checks (including the home page). */
const maxCrawlPages = 20;
const nonPagePath =
  /\.(?:pdf|png|jpe?g|gif|webp|svg|ico|css|js|mjs|json|xml|zip|gz|tar|mp4|webm|mp3|woff2?|ttf|eot|csv)$/i;

const readAttr = (tag: string, name: string): string =>
  new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i')
    .exec(tag)
    ?.slice(1)
    .find((value) => value !== undefined) ?? '';

const stripTags = (html: string): string =>
  html
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const normalizePageUrl = (raw: string, base: string, origin: string): string | null => {
  const trimmed = raw.trim();
  if (trimmed === '' || trimmed.startsWith('#') || /^(?:mailto|javascript|tel|data):/i.test(trimmed)) {
    return null;
  }
  if (!URL.canParse(trimmed, base)) return null;
  const parsed = new URL(trimmed, base);
  if (parsed.origin !== origin || (parsed.protocol !== 'http:' && parsed.protocol !== 'https:')) return null;
  if (nonPagePath.test(parsed.pathname)) return null;
  parsed.hash = '';
  return parsed.href;
};

/** Linear scan of `<a href="...">` tags so untrusted HTML cannot trigger catastrophic backtracking. */
function extractLinks(html: string, base: string, origin: string): CrawledLink[] {
  const lower = html.toLowerCase();
  const links: CrawledLink[] = [];
  let at = 0;
  while (links.length < 500) {
    const start = lower.indexOf('<a', at);
    if (start === -1) break;
    const next = lower[start + 2];
    if (next !== undefined && !/[\s>]/.test(next)) {
      at = start + 2;
      continue;
    }
    const openEnd = html.indexOf('>', start + 2);
    if (openEnd === -1) break;
    const closeStart = lower.indexOf('</a>', openEnd + 1);
    const openTag = html.slice(start, openEnd + 1);
    const href = readAttr(openTag, 'href');
    const url = normalizePageUrl(href, base, origin);
    const inner = closeStart === -1 ? '' : html.slice(openEnd + 1, closeStart);
    if (url !== null) links.push({ url, text: stripTags(inner).slice(0, 200) });
    at = closeStart === -1 ? openEnd + 1 : closeStart + 4;
  }
  return links;
}

function extractSitemapUrls(xml: string, origin: string): string[] {
  if (!/<urlset\b/i.test(xml)) return [];
  const urls: string[] = [];
  const lower = xml.toLowerCase();
  let at = 0;
  while (urls.length < 100) {
    const start = lower.indexOf('<loc>', at);
    if (start === -1) break;
    const end = lower.indexOf('</loc>', start + 5);
    if (end === -1) break;
    const url = normalizePageUrl(xml.slice(start + 5, end), `${origin}/`, origin);
    if (url !== null) urls.push(url);
    at = end + 6;
  }
  return urls;
}

/** Reads the surface once and holds it to every rule that needs no judgement for the requested engine. */
async function examine(
  sourceId: string,
  productId: string | null,
  engine: z.infer<typeof auditEngineSchema>,
  kit: Kit,
  signalRows: readonly Row[],
  suppliedPages?: readonly CrawlPageInput[],
  indexNowKey?: string | null,
  inputs: AuditorBriefInputs = {},
): Promise<Examined> {
  const sources = await readAll(kit, 'source.list', { product_id: productId });
  const source = sources.find(({ id }) => id === sourceId) ?? null;
  const unreached = (address: string): Finding => ({
    check: 'reachable',
    result: 'could_not_check',
    result_reason: 'The surface could not be read.',
    severity: 'serious',
    what: 'The surface could not be read.',
    evidence: { address, passage: null, screenshot_file_id: null },
    template: null,
    fix: 'person',
  });
  const sharedAnswersInputs = {
    registriesListed: inputs.registries_listed ?? null,
    curatedListed: inputs.curated_listed ?? null,
    mcpListed: inputs.mcp_listed ?? null,
    mcpToolsValid: inputs.mcp_tools_valid ?? null,
    trialSignals: signalRows,
  };
  const address = textOf(source, 'url') ?? textOf(source, 'repository') ?? `source ${sourceId}`;
  if (source?.kind === 'site') {
    const origin = URL.canParse(address) ? new URL(address).origin : null;
    if (origin === null) return { source, findings: [unreached(address)], outside: [], opened: [] };
    const fetched = async (url: string) => {
      const got = await read(kit, 'browser.fetch', { url, raw: true });
      return got === null
        ? null
        : {
            url,
            status: Number(got.data.status ?? 200),
            block: got.outside[0] ?? null,
            ...(typeof got.data.content_type === 'string' ? { content_type: got.data.content_type } : {}),
            ...(typeof got.data.bytes === 'number' ? { bytes: got.data.bytes } : {}),
            ...(typeof got.data.redirects === 'number' ? { redirects: got.data.redirects } : {}),
          };
    };
    const markdownOkFor = async (candidateBase: string): Promise<boolean | null> => {
      const trimmed = candidateBase.replace(/\/+$/, '');
      const urls = [trimmed === '' ? `${origin}/index.md` : `${trimmed}.md`, `${trimmed}/index.md`];
      let sawAnswer = false;
      for (const url of [...new Set(urls)]) {
        const res = await fetched(url);
        if (res === null) continue;
        sawAnswer = true;
        if (res.status === 200) return true;
      }
      return sawAnswer ? false : null;
    };
    // When pre-collected site_pages / readCrawl inventory is supplied, audit all of it without re-fetching max 20 pages,
    // while still checking site-level endpoints (robots, sitemap, indexnow, home pageFindings, site_identity).
    if (suppliedPages !== undefined && suppliedPages.length > 0) {
      if (engine === 'answers') {
        const robots = await fetched(`${origin}/robots.txt`);
        const llms = inputs.llms_txt_text === undefined ? await fetched(`${origin}/llms.txt`) : null;
        const docsPage = suppliedPages.find((one) => /\/docs(?:\/|$)/i.test(one.url))?.url ?? address;
        const docsMarkdownOk =
          inputs.docs_markdown_ok !== undefined ? inputs.docs_markdown_ok : await markdownOkFor(docsPage);
        const publicText = suppliedPages
          .map((page) => page.raw_visible_text ?? page.content_text ?? '')
          .filter((text) => text.trim() !== '')
          .join('\n');
        const base = [
          ...(robots === null ? [] : answerRobotsFindings(robots, origin)),
          ...answersFindings({
            address,
            docsNoScriptOk: inputs.docs_no_script_ok ?? docsNoScriptFromPages(suppliedPages),
            docsMarkdownOk,
            llmsTxtText:
              inputs.llms_txt_text !== undefined
                ? inputs.llms_txt_text
                : llms?.status === 200
                  ? (llms.block?.text ?? '')
                  : null,
            ...(publicText === '' ? {} : { publicText }),
            ...(inputs.has_cli == null ? {} : { hasCli: inputs.has_cli }),
            ...(inputs.has_mcp_server == null ? {} : { hasMcpServer: inputs.has_mcp_server }),
            ...sharedAnswersInputs,
          }),
        ];
        return {
          source,
          findings: base,
          outside: [],
          opened: suppliedPages.map((page) => page.url),
        };
      }
      const page = await fetched(address);
      const robots = await fetched(`${origin}/robots.txt`);
      const sitemap = await fetched(`${origin}/sitemap.xml`);
      const aboutUrl = suppliedPages.find((one) => /\/about\/?$/i.test(one.url))?.url ?? null;
      const aboutPage = aboutUrl !== null ? await fetched(aboutUrl) : null;
      const indexNowCheck = indexNowKey ? await fetched(`${origin}/${indexNowKey}.txt`) : null;
      const homeHtml = page?.block?.text ?? '';
      const baseFindings = [
        ...(page === null ? [] : pageFindings(page)),
        ...(robots === null && page === null ? [] : robotsFindings(robots, origin)),
        ...(sitemap === null && page === null ? [] : sitemapFindings(sitemap, origin)),
        ...(indexNowKey ? indexNowFindings(indexNowCheck, origin, indexNowKey) : []),
        ...vitalsFindings(signalRows, origin),
        ...manualActionFindings(signalRows, origin, inputs.manual_actions),
        ...(page === null ? [] : siteIdentityFindings(homeHtml, aboutPage?.block?.text ?? null, origin)),
      ];
      const merged = together(baseFindings, crawlFindings(suppliedPages));
      const extraOpened = [
        ...(page === null ? [] : [address]),
        ...(aboutUrl !== null && aboutPage !== null ? [aboutUrl] : []),
      ];
      return {
        source,
        findings: merged,
        outside: page?.block == null ? [] : [page.block],
        opened: [...new Set([...suppliedPages.map((one) => one.url), ...extraOpened])],
      };
    }
    const page = await fetched(address);
    const robots = await fetched(`${origin}/robots.txt`);
    const sitemap = await fetched(`${origin}/sitemap.xml`);
    if (page === null) {
      return { source, findings: [unreached(address)], outside: [], opened: [] };
    }
    const homeHtml = page.block?.text ?? '';
    if (engine === 'answers') {
      const llms = inputs.llms_txt_text === undefined ? await fetched(`${origin}/llms.txt`) : null;
      const docsMarkdownOk =
        inputs.docs_markdown_ok !== undefined ? inputs.docs_markdown_ok : await markdownOkFor(address);
      const base = [
        ...answerRobotsFindings(robots, origin),
        ...answersFindings({
          address,
          docsNoScriptOk: inputs.docs_no_script_ok ?? null,
          docsMarkdownOk,
          llmsTxtText:
            inputs.llms_txt_text !== undefined
              ? inputs.llms_txt_text
              : llms?.status === 200
                ? (llms.block?.text ?? '')
                : null,
          publicText: homeHtml,
          ...(inputs.has_cli == null ? {} : { hasCli: inputs.has_cli }),
          ...(inputs.has_mcp_server == null ? {} : { hasMcpServer: inputs.has_mcp_server }),
          ...sharedAnswersInputs,
        }),
      ];
      return {
        source,
        findings: base,
        outside: page.block == null ? [] : [page.block],
        opened: [address],
      };
    }
    const homeSignals = extractHtmlSeoSignals(homeHtml, address);
    const homeLinks = page.status === 200 ? extractLinks(homeHtml, address, origin) : [];
    const crawlPages: CrawlPageInput[] = [
      {
        url: address,
        is_home: true,
        status: page.status,
        ...(page.bytes === undefined ? {} : { bytes: page.bytes }),
        ...(page.redirects === undefined ? {} : { redirects: page.redirects }),
        links: homeLinks,
        title: homeSignals.title,
        html_lang: homeSignals.htmlLang,
        canonical_url: homeSignals.canonical,
        hreflangs: homeSignals.hreflangs,
        content_text: homeSignals.visibleText,
      },
    ];
    const openedUrls: string[] = [address];
    const seen = new Set<string>([normalizePageKey(address)]);
    const queue: string[] = [];
    const enqueue = (url: string) => {
      const key = normalizePageKey(url);
      if (seen.has(key) || queue.length >= maxCrawlPages - 1) return;
      seen.add(key);
      queue.push(url);
    };
    for (const link of homeLinks) enqueue(link.url);
    if (sitemap?.status === 200) {
      for (const url of extractSitemapUrls(sitemap.block?.text ?? '', origin)) enqueue(url);
    }
    let aboutHtml: string | null = null;
    for (const url of queue) {
      const sub = await fetched(url);
      if (sub === null) continue;
      openedUrls.push(url);
      const subHtml = sub.status === 200 ? (sub.block?.text ?? '') : '';
      if (aboutHtml === null && /\/about\/?$/i.test(url)) aboutHtml = subHtml;
      const subSignals = extractHtmlSeoSignals(subHtml, url);
      crawlPages.push({
        url,
        is_home: false,
        status: sub.status,
        ...(sub.bytes === undefined ? {} : { bytes: sub.bytes }),
        ...(sub.redirects === undefined ? {} : { redirects: sub.redirects }),
        links: sub.status === 200 ? extractLinks(subHtml, url, origin) : [],
        title: subSignals.title,
        html_lang: subSignals.htmlLang,
        canonical_url: subSignals.canonical,
        hreflangs: subSignals.hreflangs,
        content_text: subSignals.visibleText,
      });
    }
    const indexNowCheck = indexNowKey ? await fetched(`${origin}/${indexNowKey}.txt`) : null;
    const baseFindings = [
      ...pageFindings(page),
      ...robotsFindings(robots, origin),
      ...sitemapFindings(sitemap, origin),
      ...(indexNowKey ? indexNowFindings(indexNowCheck, origin, indexNowKey) : []),
      ...vitalsFindings(signalRows, origin),
      ...manualActionFindings(signalRows, origin, inputs.manual_actions),
      ...siteIdentityFindings(homeHtml, aboutHtml, origin),
    ];
    const merged = together(baseFindings, crawlFindings(crawlPages));
    return {
      source,
      findings: merged,
      outside: page.block == null ? [] : [page.block],
      opened: openedUrls,
    };
  }
  const repoMeta = inputs.repository_metadata;
  let readmePath = repoMeta?.readme_path ?? 'README.md';
  let got =
    source?.kind === 'repository'
      ? await read(kit, 'source.read', { source_id: sourceId, path: readmePath })
      : await read(kit, 'source.read', { source_id: sourceId });
  if (source?.kind === 'repository' && (got === null || got.outside[0] == null)) {
    for (const candidate of ['README.md', 'README.rst', 'README', 'readme.md']) {
      if (candidate === readmePath) continue;
      const attempt = await read(kit, 'source.read', { source_id: sourceId, path: candidate });
      if (attempt?.outside[0] != null) {
        got = attempt;
        readmePath = candidate;
        break;
      }
    }
  }
  const block = got?.outside[0] ?? null;
  if (got === null || (block === null && source?.kind === 'repository')) {
    return { source, findings: [unreached(address)], outside: [], opened: [] };
  }
  if (source?.kind === 'repository' && block !== null) {
    const readFile = async (file: string): Promise<string | null> => {
      const result = await read(kit, 'source.read', { source_id: sourceId, path: file });
      return result?.outside[0]?.text ?? null;
    };
    const readFirst = async (candidates: readonly string[]): Promise<string | null> => {
      for (const candidate of candidates) {
        const text = await readFile(candidate);
        if (text !== null) return text;
      }
      return null;
    };
    const licenceCandidates = [
      ...(repoMeta?.licence_path === undefined ? [] : [repoMeta.licence_path]),
      'LICENSE',
      'LICENSE.md',
      'LICENSE.txt',
      'LICENCE',
      'COPYING',
      'UNLICENSE',
    ];
    const issueTemplateCandidates = [
      '.github/ISSUE_TEMPLATE/bug_report.yml',
      '.github/ISSUE_TEMPLATE/bug_report.md',
      '.github/ISSUE_TEMPLATE/config.yml',
      '.github/ISSUE_TEMPLATE.md',
    ];
    const [
      changelog,
      licence,
      packageJson,
      pyproject,
      cargoToml,
      contributing,
      conduct,
      security,
      template,
      repoLlmsTxt,
    ] = await Promise.all([
      readFile('CHANGELOG.md'),
      readFirst([...new Set(licenceCandidates)]),
      readFile('package.json'),
      readFile('pyproject.toml'),
      readFile('Cargo.toml'),
      readFile('CONTRIBUTING.md'),
      readFile('CODE_OF_CONDUCT.md'),
      readFile('SECURITY.md'),
      readFirst(issueTemplateCandidates),
      engine === 'answers' && inputs.llms_txt_text === undefined
        ? readFirst(['llms.txt', 'docs/llms.txt', 'public/llms.txt'])
        : Promise.resolve(null),
    ]);
    const manifestText = packageJson ?? pyproject ?? cargoToml;
    const communityFiles = [
      ...new Set([
        ...(repoMeta?.community_files ?? []),
        ...(contributing !== null ? ['CONTRIBUTING.md'] : []),
        ...(conduct !== null ? ['CODE_OF_CONDUCT.md'] : []),
        ...(security !== null ? ['SECURITY.md'] : []),
        ...(template !== null ? ['ISSUE_TEMPLATE'] : []),
      ]),
    ];
    const hasMcpServer =
      inputs.has_mcp_server ??
      (/\bmcp\b|model-context-protocol/i.test(block.text) || /\bmcp\b/i.test(manifestText ?? ''));
    const hasCli =
      inputs.has_cli ??
      (Boolean(manifestText && /"bin"\s*:/.test(manifestText)) || /\bcli\b|command-line/i.test(block.text));
    const findings =
      engine === 'answers'
        ? answersFindings({
            address,
            docsNoScriptOk: inputs.docs_no_script_ok ?? null,
            docsMarkdownOk: inputs.docs_markdown_ok ?? null,
            llmsTxtText: inputs.llms_txt_text !== undefined ? inputs.llms_txt_text : repoLlmsTxt,
            readme: block,
            changelog,
            manifestText,
            publicText: block.text,
            hasMcpServer,
            hasCli,
            ...sharedAnswersInputs,
          })
        : repositoryFindings({
            address,
            readme: block,
            changelog,
            licence,
            manifestText,
            communityFiles,
            ...(repoMeta === undefined
              ? {}
              : {
                  metadata: {
                    ...(repoMeta.description === undefined ? {} : { description: repoMeta.description }),
                    ...(repoMeta.homepage === undefined ? {} : { homepage: repoMeta.homepage }),
                    ...(repoMeta.topics === undefined ? {} : { topics: repoMeta.topics }),
                    ...(repoMeta.has_social_preview === undefined
                      ? {}
                      : { has_social_preview: repoMeta.has_social_preview }),
                    ...(repoMeta.social_preview_width === undefined
                      ? {}
                      : { social_preview_width: repoMeta.social_preview_width }),
                    ...(repoMeta.social_preview_height === undefined
                      ? {}
                      : { social_preview_height: repoMeta.social_preview_height }),
                    ...(repoMeta.social_preview_bytes === undefined
                      ? {}
                      : { social_preview_bytes: repoMeta.social_preview_bytes }),
                    ...(repoMeta.last_release_tag === undefined
                      ? {}
                      : { last_release_tag: repoMeta.last_release_tag }),
                    ...(repoMeta.last_release_notes === undefined
                      ? {}
                      : { last_release_notes: repoMeta.last_release_notes }),
                    ...(repoMeta.release_dates === undefined
                      ? {}
                      : { release_dates: repoMeta.release_dates }),
                    ...(repoMeta.good_first_issues === undefined
                      ? {}
                      : { good_first_issues: repoMeta.good_first_issues }),
                    ...(repoMeta.good_first_issue_details === undefined
                      ? {}
                      : { good_first_issue_details: repoMeta.good_first_issue_details }),
                    ...(repoMeta.install_paths_count === undefined
                      ? {}
                      : { install_paths_count: repoMeta.install_paths_count }),
                    ...(repoMeta.supported_systems === undefined
                      ? {}
                      : { supported_systems: repoMeta.supported_systems }),
                    ...(repoMeta.tested_install_systems === undefined
                      ? {}
                      : { tested_install_systems: repoMeta.tested_install_systems }),
                    ...(repoMeta.today === undefined ? {} : { today: repoMeta.today }),
                  },
                }),
          });
    return { source, findings, outside: got.outside, opened: [`${sourceId} ${readmePath}`] };
  }
  const findings = listingFindings(rowOf(got.data, 'fields') ?? {}, address, got.outside);
  return { source, findings, outside: got.outside, opened: [`${sourceId} `] };
}
