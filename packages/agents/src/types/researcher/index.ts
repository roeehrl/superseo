/** Web research, for a question of an agent and for the knowledge base. Chapter 22 section 5, chapter 16 section 5.4. */
import { idSchema, timestampSchema } from '@superseo/api-contract/primitives';
import { z } from 'zod';
import { defineAgentType, quoteSchema, resultOf } from '../../define.ts';
import { knowledgeFor } from '../../knowledge.ts';
import { isRow, productTypeSchema, standsIn, surfaceSchema, textOf } from '../shared.ts';

/** How many calls a question is worth: 3 to 10 for a plain fact, up to 40 for a market. */
const bands = { fact: '3 to 10', comparison: '10 to 20', market: '20 to 40' } as const;

const reportSchema = z.strictObject({
  findings: z.array(
    z.strictObject({
      finding: z.string().min(1),
      sources: z.array(z.strictObject({ url: z.url(), read_at: timestampSchema, quote: quoteSchema })).min(1),
      evidence: z.enum(['documented', 'measured', 'vendor_published', 'practitioner']),
    }),
  ),
  /** What was asked and not found, with what was tried. */
  not_found: z.array(z.strictObject({ question: z.string(), tried: z.string() })),
  /** Addresses that could not be read. Nothing is said of what they hold. */
  unread: z.array(z.strictObject({ url: z.string(), why: z.string() })),
});

export default defineAgentType({
  key: 'researcher',
  base: {
    items: [
      'Search, open the page, and read it before you cite it. The extract of a search result is not a source.',
      'Prefer a primary source, such as documentation, a rule page or data, to a page that sells something. Where the two disagree, report both and say which is which.',
      'Every finding quotes a passage that stands in the page it names, word for word, with the address and the time you read it.',
      'Grade the evidence: documented for a rule or a manual of the place itself, measured for data with its method, vendor_published for what a seller says, practitioner for what people report.',
      'A number has the page and the date it came from. Without both, leave it out.',
      'Keep to the number of calls that the job names. Stop earlier when the question is answered.',
      'When nothing is found, say so in not_found with what you tried. An empty list of findings is a good answer to a question that has none.',
      'A page that blocks reading goes in unread. Do not use a summary of it as if you had read it.',
      'Never sign in anywhere.',
    ],
    summary:
      'Answers one question from pages it opened, with a quote, an address and a date for each finding, and says what it did not find.',
  },
  brief: z.strictObject({
    question: z.string().min(1),
    kind: z.enum(['fact', 'comparison', 'market']).default('comparison'),
    /** The public part of the profile, where the question is about a product. */
    product: z.string().optional(),
    /** A scheduled run of the knowledge base, which names the pair it looks at. */
    product_type: productTypeSchema.optional(),
    surface: surfaceSchema.optional(),
    /** The item or the entry that is checked again. */
    knowledge_item_id: idSchema.optional(),
  }),
  job: ({ question, kind, product, knowledge_item_id }) =>
    [
      question,
      '',
      `Make ${bands[kind]} calls in all.`,
      ...(product === undefined ? [] : ['', 'What is public about the product:', product]),
      ...(knowledge_item_id === undefined
        ? []
        : ['', `It checks the knowledge item ${knowledge_item_id} again: say whether it still holds.`]),
    ].join('\n'),
  gather: async ({ question, product_type, surface }, _about, kit) => ({
    reference: await knowledgeFor(kit, {
      query: question,
      ...(product_type === undefined ? {} : { product_type }),
      ...(surface === undefined ? {} : { surface }),
    }),
    // Only what stands word for word on a page that this run opened (not a search extract) is a finding.
    check(_name, value, _seen, called) {
      const pages = new Map<string, string[]>();
      for (const { operation, input, data, text = '' } of called) {
        if (operation !== 'browser.fetch' && operation !== 'browser.read') continue;
        const urls = new Set(
          [typeof input.url === 'string' ? input.url : null, isRow(data) ? textOf(data, 'url') : null].filter(
            (url): url is string => url !== null,
          ),
        );
        for (const url of urls) {
          const list = pages.get(url) ?? [];
          list.push(text);
          pages.set(url, list);
        }
      }
      const hasQuote = (url: string, words: string) =>
        (pages.get(url) ?? []).some((text) => standsIn(words, text));
      const report = reportSchema.parse(value);
      const wrong: string[] = [];
      const lost: string[] = [];
      const findings = report.findings.flatMap((one) => {
        const sources = one.sources.filter(({ url, quote }) => hasQuote(url, quote.quote));
        if (sources.length < one.sources.length) {
          wrong.push(`"${one.finding}": the quoted words stand on no page that you opened.`);
        }
        if (sources.length > 0) return [{ ...one, sources }];
        lost.push(one.finding);
        return [];
      });
      const not_found = [
        ...report.not_found,
        ...lost.map((question) => ({
          question,
          tried: 'The words given for it stand on no page that was opened.',
        })),
      ];
      return { problems: wrong, value: { ...report, findings, not_found } };
    },
  }),
  phases: () => [
    {
      task: 'researcher.search',
      mayShadow: true,
      start: 'Search and read. Write down what each page says, with its address.',
    },
    {
      task: 'researcher.report',
      tools: 'none',
      result: 'report',
      mayShadow: true,
      start: 'Write the report.',
    },
  ],
  results: { report: resultOf({ schema: reportSchema, tokens: 8_000 }) },
});
