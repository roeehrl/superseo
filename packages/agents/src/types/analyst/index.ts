/** Turns the numbers of a reading into insights and proposed revisions. Chapter 22 section 13, chapter 15 sections 11 and 12. */
import { idSchema } from '@superseo/api-contract/primitives';
import { z } from 'zod';
import { defineAgentType, resultOf } from '../../define.ts';
import { knowledgeFor } from '../../knowledge.ts';
import { type Row, read, referenceOf, rowsOf, surfaceSchema, textOf } from '../shared.ts';
import { insightProblems, rowsForTable, saysRank, type TableRow } from './table.ts';

const insightSchema = z.strictObject({
  /** How a revision and a lesson of this run name it. */
  key: z.string().min(1),
  campaign_id: idSchema.nullable(),
  surface: surfaceSchema,
  kind: z.enum(['change', 'no_change', 'mechanism', 'test', 'missing_number']),
  /** A number stands in it as a slot, such as {now}. It never holds a digit of its own. */
  sentence: z.string().min(1),
  slots: z.array(
    z.strictObject({
      slot: z.string().regex(/^[a-z_]+$/),
      row: z.string(),
      value: z.enum(['now', 'before', 'difference']),
    }),
  ),
  /** The rows of the table that it rests on. */
  rows: z.array(z.string()),
  mechanism: z.string(),
  confidence: z.enum(['fact', 'measured', 'likely', 'possible', 'too_few_to_tell']),
  confidence_reason: z.string().min(1),
  other_explanations: z.array(z.string()),
  /** The insight of the block before that this one reopens or takes the place of. */
  replaces_id: idSchema.nullable(),
});
export type Insight = z.infer<typeof insightSchema>;
const insightsSchema = z.strictObject({ insights: z.array(insightSchema) });

const changeSchema = z.strictObject({
  what: z.string(),
  from: z.string().nullable(),
  to: z.string().nullable(),
});
const revisionSchema = z.strictObject({
  campaign_id: idSchema,
  /** The page, the listing in one language or the front page that it changes: one change for each in a block. */
  subject: z.string().min(1),
  diff: z.strictObject({
    added: z.array(changeSchema),
    removed: z.array(changeSchema),
    changed: z.array(changeSchema),
  }),
  reasoning: z.string().min(1),
  insights: z.array(z.string()).min(1),
  expected_effect: z.string().min(1),
  risk: z.string().min(1),
  /** What it changes and how that is taken back, in one plain sentence. */
  how_undone: z.string().min(1),
  discards_campaign: z.boolean(),
});
const revisionsSchema = z.strictObject({
  revisions: z.array(revisionSchema),
  lessons: z.array(
    z.strictObject({
      statement: z.string().min(1),
      change: z.string().min(1),
      insights: z.array(z.string()).min(1),
    }),
  ),
});
const mostPerCampaign = 3;

export default defineAgentType({
  key: 'analyst',
  base: {
    items: [
      'Read the table that code built. Never compute a number yourself. Put a number in a sentence only as a slot that names its row.',
      'The column change says what a difference is worth. "too few" means too_few_to_tell: count the mechanisms instead, such as whether the page was indexed or the link was used. "inside the range" is no change.',
      'fact: a mechanism check with its evidence. measured: a test read on its date, or a paired difference whose range leaves out zero. likely: the same direction in two sources that do not share a collection path, with one change on the subject. possible: one source only, or something else happened in the block. too_few_to_tell: under the floor.',
      'Never say a rank in an AI engine, a cause from timing alone, or a comparison with what a seller promises. A missing or withheld value is not zero: say which number is missing.',
      'When two sources disagree, show both and call no change real. When the window is not complete, say that it is early.',
      'Name the other explanations you weighed.',
      'A revision rests on an insight of this run, names one subject, and says plainly what it changes, what should happen, what could go wrong and how it is taken back. At most three for a campaign, and one for a page or a listing.',
      'Propose a lesson only for what should change how agents write or plan, with the insights behind it.',
      'Nothing to say is a good reading: return empty lists.',
    ],
    summary:
      'Reads a prepared table and says what may be concluded, how sure it is and which campaign should change.',
  },
  brief: z.strictObject({
    /** The reading of a closed block. Left out for a question and for the daily look. */
    reading_id: idSchema.optional(),
    campaign_id: idSchema.optional(),
    /** What a person asked, or their objection to an insight. */
    question: z.string().optional(),
    disputed_insight_id: idSchema.optional(),
    window: z.strictObject({ from: z.iso.date(), to: z.iso.date() }).optional(),
  }),
  job: ({ reading_id, question, disputed_insight_id, window }) =>
    [
      reading_id === undefined
        ? 'Read the last 28 days beside the 28 before.'
        : `Read the closed block of the reading ${reading_id}.`,
      ...(window === undefined ? [] : [`The window is ${window.from} to ${window.to}.`]),
      ...(question === undefined ? [] : [`Answer this: ${question}`]),
      ...(disputed_insight_id === undefined
        ? []
        : [`A person disputes the insight ${disputed_insight_id}. Answer the objection.`]),
    ].join('\n'),
  async gather({ campaign_id, window }, { productId, campaignId }, kit) {
    const of = productId === null ? {} : { product_id: productId };
    const span = window === undefined ? {} : { window };
    const metrics = await read(kit, 'metric.query', { ...of, ...span, compare: 'previous', limit: 100 });
    const shares = await read(kit, 'sample.share', { ...of, ...span, compare: 'previous' });
    const placements = await read(kit, 'placement.list', { ...of, limit: 100 });
    const links = await read(kit, 'link.list', { ...of, limit: 100 });
    const plan = productId === null ? null : await read(kit, 'plan.get', of);
    const campaign = campaign_id ?? campaignId;
    const held = campaign === null ? null : await read(kit, 'campaign.get', { campaign_id: campaign });
    const earlier = await read(kit, 'insight.list', { ...of, limit: 50 });
    const lessons = await read(kit, 'lesson.list', of);
    const table = rowsForTable([...rowsOf(metrics?.data), ...rowsOf(shares?.data)]);
    const rows = new Map(table.map((row) => [row.ref, row]));
    let kept: ReadonlySet<string> = new Set();
    return {
      reference: [
        { title: 'The table', text: tableText(table) },
        ...referenceOf('The placements and what was seen of them', placements),
        ...referenceOf('The tagged links', links),
        ...referenceOf('The plan and what each item said would show it worked', plan),
        ...referenceOf('The campaign', held),
        ...referenceOf('Earlier insights', earlier),
        ...referenceOf("The organization's lessons", lessons),
        ...(await knowledgeFor(kit, { query: 'How to read these numbers', surface: 'measure' })),
      ],
      check(name, value) {
        if (name === 'read') {
          const { insights } = insightsSchema.parse(value);
          const judged = insights.map((insight) => ({ insight, problems: insightProblems(insight, rows) }));
          const good = judged.filter(({ problems }) => problems.length === 0).map(({ insight }) => insight);
          kept = new Set(good.map(({ key }) => key));
          return {
            problems: judged.flatMap(({ insight, problems }) =>
              problems.map((problem) => `${insight.key}: ${problem}`),
            ),
            value: { insights: good },
          };
        }
        return checkRevisions(revisionsSchema.parse(value), kept);
      },
    };
  },
  phases: () => [
    { task: 'analyst.read', result: 'read', start: 'Say what the numbers show.' },
    {
      task: 'analyst.revise',
      tools: 'none',
      result: 'revise',
      start:
        'Now propose what should change, resting only on those insights. Return empty lists where nothing should.',
    },
  ],
  results: {
    read: resultOf({ schema: insightsSchema, tokens: 8_000 }),
    revise: resultOf({
      schema: revisionsSchema,
      tokens: 8_000,
      // The insights are saved here, because a revision and a lesson name the rows that were made of them.
      async record({ revisions, lessons }, { productId, runId, brief }, kit, all) {
        const { insights } = insightsSchema.parse(all.read);
        const reading_id = (brief as { reading_id?: string } | null)?.reading_id ?? null;
        const ids = new Map<string, string>();
        for (const { key, rows, ...insight } of insights) {
          const saved = await kit.call('insight.save', {
            product_id: productId,
            run_id: runId,
            reading_id,
            evidence: rows,
            ...insight,
          });
          const id = saved.status === 'ok' ? textOf(saved.data as Row, 'id') : null;
          if (id === null) throw new Error(`The insight ${key} was saved without an id`);
          ids.set(key, id);
        }
        const idsOf = (keys: readonly string[]) => keys.flatMap((key) => ids.get(key) ?? []);
        for (const { insights: keys, how_undone, reasoning, ...revision } of revisions) {
          await kit.call('revision.propose', {
            product_id: productId,
            run_id: runId,
            reading_id,
            insight_ids: idsOf(keys),
            reasoning: `${reasoning}\n\n${how_undone}`,
            ...revision,
          });
        }
        for (const { insights: keys, ...lesson } of lessons) {
          await kit.call('lesson.propose', {
            product_id: productId,
            run_id: runId,
            insight_ids: idsOf(keys),
            ...lesson,
          });
        }
      },
    }),
  },
});

const tableText = (table: readonly TableRow[]): string =>
  table.length === 0
    ? 'No source gave a number for this window.'
    : [
        'row | metric | now | before | difference | change | source | last day | still revised',
        ...table.map((row) =>
          [
            row.ref,
            row.metric,
            row.now ?? 'missing',
            row.before ?? 'missing',
            row.difference ?? 'missing',
            row.change,
            row.source,
            row.last_day,
            row.is_provisional ? 'yes' : 'no',
          ].join(' | '),
        ),
      ].join('\n');

/** One change for a subject, three for a campaign, and none without an insight under it. */
function checkRevisions(given: z.infer<typeof revisionsSchema>, kept: ReadonlySet<string>) {
  const problems: string[] = [];
  const subjects = new Set<string>();
  const perCampaign = new Map<string, number>();
  const revisions = given.revisions.filter((revision) => {
    const { campaign_id, subject, insights, expected_effect } = revision;
    const count = perCampaign.get(campaign_id) ?? 0;
    const wrong = insights.some((key) => !kept.has(key))
      ? 'it rests on an insight that this run does not have'
      : subjects.has(subject)
        ? 'the subject has a revision already'
        : count >= mostPerCampaign
          ? 'the campaign has three already'
          : saysRank(expected_effect)
            ? 'it promises a rank'
            : null;
    if (wrong !== null) {
      problems.push(`The revision of ${subject}: ${wrong}.`);
      return false;
    }
    subjects.add(subject);
    perCampaign.set(campaign_id, count + 1);
    return true;
  });
  const lessons = given.lessons.filter(({ statement, insights }) => {
    const isBased = insights.every((key) => kept.has(key));
    if (!isBased) problems.push(`The lesson "${statement}" rests on an insight that this run does not have.`);
    return isBased;
  });
  return { problems, value: { revisions, lessons } };
}
