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
  type CrawledLink,
  type CrawlPageInput,
  crawlFindings,
  type Finding,
  listingFindings,
  normalizePageKey,
  pageFindings,
  readmeFindings,
  robotsFindings,
  sitemapFindings,
} from './checks.ts';

export { type CrawledLink, type CrawlPageInput, crawlFindings, normalizePageKey };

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
  const key = ({ check, evidence }: Finding) => `${check} ${normalizePageKey(evidence.address)}`;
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

export default defineAgentType({
  key: 'auditor',
  base: {
    items: [
      'Check the one surface that the job names, against the rules you are given. Look at nothing of a competitor.',
      'Code has checked what code can check. Its findings are listed: do not repeat them, and do not contradict them without evidence.',
      'Every finding has evidence a person can open: the address or the file and line, with the passage that stands there. No evidence, no finding.',
      'Name the rule by the key of its knowledge item.',
      'serious is only for what keeps the surface from being found, installed or trusted. A matter of taste is a note or nothing.',
      'Name each rule that you checked once for each page: fail or warn for a defect, pass where it holds, not_applicable where it does not concern this surface, could_not_check where you could not look. The last two say why in result_reason. An empty list says that you checked nothing beyond what code did.',
      'A surface that you cannot reach is one finding with the result could_not_check.',
      'For each defect say who can fix it: a person, a pull request, or a listing edit. A rule that holds has nothing to fix. Never change anything yourself.',
      'Where pages are built from one template and all have the defect, make one finding, name the template, and give one of the pages as its evidence.',
      'A clean surface has no defects. Never make one up to have something to say.',
    ],
    summary:
      "Checks one of the product's own surfaces against known rules and reports defects with evidence that can be opened.",
  },
  brief: z.strictObject({ source_id: idSchema, engine: auditEngineSchema }),
  job: ({ source_id, engine }) => `Audit the source ${source_id} for the surface ${engine}.`,
  async gather({ source_id, engine }, { productId }, kit) {
    const found = await examine(source_id, productId, kit);
    const assets = await assetsOn(found.source, productId, kit);
    const signals = await read(kit, 'metric.query', { product_id: productId, surface: engine, limit: 100 });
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
  phases: () => [{ task: 'auditor.check', result: 'audit' }],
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

/** Reads the surface once and holds it to every rule that needs no judgement. */
async function examine(sourceId: string, productId: string | null, kit: Kit): Promise<Examined> {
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
            ...(typeof got.data.bytes === 'number' ? { bytes: got.data.bytes } : {}),
            ...(typeof got.data.redirects === 'number' ? { redirects: got.data.redirects } : {}),
          };
    };
    const page = await fetched(address);
    const robots = await fetched(`${origin}/robots.txt`);
    const sitemap = await fetched(`${origin}/sitemap.xml`);
    if (page === null) {
      return { source, findings: [unreached(address)], outside: [], opened: [] };
    }
    const homeLinks = page.status === 200 ? extractLinks(page.block?.text ?? '', address, origin) : [];
    const crawlPages: CrawlPageInput[] = [
      {
        url: address,
        is_home: true,
        status: page.status,
        ...(page.bytes === undefined ? {} : { bytes: page.bytes }),
        ...(page.redirects === undefined ? {} : { redirects: page.redirects }),
        links: homeLinks,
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
    for (const url of queue) {
      const sub = await fetched(url);
      if (sub === null) continue;
      openedUrls.push(url);
      crawlPages.push({
        url,
        is_home: false,
        status: sub.status,
        ...(sub.bytes === undefined ? {} : { bytes: sub.bytes }),
        ...(sub.redirects === undefined ? {} : { redirects: sub.redirects }),
        links: sub.status === 200 ? extractLinks(sub.block?.text ?? '', url, origin) : [],
      });
    }
    const baseFindings = [
      ...pageFindings(page),
      ...robotsFindings(robots, origin),
      ...sitemapFindings(sitemap, origin),
    ];
    const merged = together(baseFindings, crawlFindings(crawlPages));
    return {
      source,
      findings: merged,
      outside: page.block == null ? [] : [page.block],
      opened: openedUrls,
    };
  }
  const path = source?.kind === 'repository' ? { path: 'README.md' } : {};
  const got = await read(kit, 'source.read', { source_id: sourceId, ...path });
  const block = got?.outside[0] ?? null;
  if (got === null || (block === null && source?.kind === 'repository')) {
    return { source, findings: [unreached(address)], outside: [], opened: [] };
  }
  const findings =
    source?.kind === 'repository' && block !== null
      ? readmeFindings(block)
      : listingFindings(rowOf(got.data, 'fields') ?? {}, address, got.outside);
  return { source, findings, outside: got.outside, opened: [`${sourceId} ${path.path ?? ''}`] };
}
