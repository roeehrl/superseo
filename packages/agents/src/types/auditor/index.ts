/** Checks one of the product's own surfaces. Chapter 22 section 6, chapter 09 section 5.1. */
import {
  auditEngineSchema,
  findingFixSchema,
  findingResultSchema,
} from '@superseo/api-contract/ops/main/source';
import { idSchema } from '@superseo/api-contract/primitives';
import { z } from 'zod';
import { type Called, defineAgentType, type OutsideBlock, quoteSchema, resultOf } from '../../define.ts';
import { knowledgeFor } from '../../knowledge.ts';
import { type Row, read, referenceOf, rowOf, rowsOf, textOf } from '../shared.ts';
import {
  type Finding,
  listingFindings,
  pageFindings,
  readmeFindings,
  robotsFindings,
  sitemapFindings,
} from './checks.ts';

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
  const key = ({ check, evidence }: Finding) => `${check} ${evidence.address}`;
  const mine = new Map(byCode.map((finding) => [key(finding), finding]));
  const added = more.filter((finding) => {
    const known = mine.get(key(finding));
    return known === undefined || (known.result === 'pass' && isFailed(finding));
  });
  const over = new Set(added.map(key));
  return [...byCode.filter((finding) => !over.has(key(finding))), ...added];
};

/** What does not hold in the findings of a model, whatever they say. */
const problemsOf = (findings: readonly Finding[]): string[] =>
  findings.flatMap(({ check, result, result_reason, evidence, fix }) => {
    const at = `${check} at ${evidence.address}`;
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
        ...rules,
      ],
      outside: found.outside,
      // The checks of code stand also where the model gives nothing.
      withoutModel: { audit: { findings: found.findings, pages_read: found.opened.length } },
      check: (_name, value, _read, called) => {
        const { findings } = auditSchema.parse(value);
        return {
          problems: problemsOf(findings),
          value: {
            findings: together(found.findings, findings).map((finding) =>
              finding.result === 'could_not_check' || finding.result === 'not_applicable'
                ? { ...finding, result_reason: finding.result_reason ?? finding.what }
                : finding,
            ),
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

/** Reads the surface once and holds it to every rule that needs no judgement. */
async function examine(sourceId: string, productId: string | null, kit: Kit): Promise<Examined> {
  const sources = await read(kit, 'source.list', { product_id: productId });
  const source = rowsOf(sources?.data).find(({ id }) => id === sourceId) ?? null;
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
        : { url, status: Number(got.data.status ?? 200), block: got.outside[0] ?? null };
    };
    const page = await fetched(address);
    const robots = await fetched(`${origin}/robots.txt`);
    const sitemap = await fetched(`${origin}/sitemap.xml`);
    return {
      source,
      findings:
        page === null
          ? [unreached(address)]
          : [...pageFindings(page), ...robotsFindings(robots, origin), ...sitemapFindings(sitemap, origin)],
      outside: page?.block == null ? [] : [page.block],
      opened: page === null ? [] : [address],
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
