/** Checks one of the product's own surfaces. Chapter 22 section 6, chapter 09 section 5.1. */
import { idSchema } from '@superseo/api-contract/primitives';
import { z } from 'zod';
import { defineAgentType, type OutsideBlock, quoteSchema, resultOf } from '../../define.ts';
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

const engineSchema = z.enum(['search', 'answers', 'oss', 'stores']);

export const findingSchema = z.strictObject({
  /** The key of the knowledge item that states the rule. */
  check: z.string().min(1),
  result: z.enum(['fail', 'warn', 'could_not_check']),
  severity: z.enum(['serious', 'minor', 'note']),
  what: z.string().min(1),
  /** The address or the file and line, and what stands there. */
  evidence: z.strictObject({
    address: z.string().min(1),
    passage: quoteSchema.nullable(),
    screenshot_file_id: idSchema.nullable(),
  }),
  fix: z.enum(['person', 'pull_request', 'listing_edit']),
});
const auditSchema = z.strictObject({ findings: z.array(findingSchema) });

/** A finding that code and the model both made is one finding, and code's words stand. */
const together = (byCode: readonly Finding[], more: readonly Finding[]): Finding[] => {
  const key = ({ check, evidence }: Finding) => `${check} ${evidence.address}`;
  const known = new Set(byCode.map(key));
  return [...byCode, ...more.filter((finding) => !known.has(key(finding)))];
};

export default defineAgentType({
  key: 'auditor',
  base: {
    items: [
      'Check the one surface that the job names, against the rules you are given. Look at nothing of a competitor.',
      'Code has checked what code can check. Its findings are listed: do not repeat them, and do not contradict them without evidence.',
      'Every finding has evidence a person can open: the address or the file and line, with the passage that stands there. No evidence, no finding.',
      'Name the rule by the key of its knowledge item.',
      'serious is only for what keeps the surface from being found, installed or trusted. A matter of taste is a note or nothing.',
      'A surface that you cannot reach is one finding with the result could_not_check.',
      'For each finding say who can fix it: a person, a pull request, or a listing edit. Never change anything yourself.',
      'A clean surface has no findings. Say so with an empty list.',
    ],
    summary:
      "Checks one of the product's own surfaces against known rules and reports defects with evidence that can be opened.",
  },
  brief: z.strictObject({ source_id: idSchema, engine: engineSchema }),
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
        { title: 'What code found', text: listed.length === 0 ? 'Nothing.' : listed.join('\n') },
        ...referenceOf('What search engines and stores report', signals),
        ...rules,
      ],
      outside: found.outside,
      // The checks of code stand also where the model gives nothing.
      withoutModel: { audit: { findings: found.findings } },
      check: (_name, value) => {
        const { findings } = auditSchema.parse(value);
        return { problems: [], value: { findings: together(found.findings, findings) } };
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
}

/** Reads the surface once and holds it to every rule that needs no judgement. */
async function examine(sourceId: string, productId: string | null, kit: Kit): Promise<Examined> {
  const sources = await read(kit, 'source.list', { product_id: productId });
  const source = rowsOf(sources?.data).find(({ id }) => id === sourceId) ?? null;
  const unreached = (address: string): Finding => ({
    check: 'reachable',
    result: 'could_not_check',
    severity: 'serious',
    what: 'The surface could not be read.',
    evidence: { address, passage: null, screenshot_file_id: null },
    fix: 'person',
  });
  const address = textOf(source, 'url') ?? textOf(source, 'repository') ?? `source ${sourceId}`;
  if (source?.kind === 'site') {
    const origin = URL.canParse(address) ? new URL(address).origin : null;
    if (origin === null) return { source, findings: [unreached(address)], outside: [] };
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
    };
  }
  const path = source?.kind === 'repository' ? { path: 'README.md' } : {};
  const got = await read(kit, 'source.read', { source_id: sourceId, ...path });
  const block = got?.outside[0] ?? null;
  if (got === null || (block === null && source?.kind === 'repository')) {
    return { source, findings: [unreached(address)], outside: [] };
  }
  const findings =
    source?.kind === 'repository' && block !== null
      ? readmeFindings(block)
      : listingFindings(rowOf(got.data, 'fields') ?? {}, address, block);
  return { source, findings, outside: got.outside };
}
