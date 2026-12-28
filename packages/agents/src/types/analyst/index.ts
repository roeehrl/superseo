/** Turns the numbers of a reading into insights and proposed revisions. Chapter 22 section 13, chapter 15 sections 11 and 12. */
import { engineKeySchema } from '@superseo/api-contract/manifest/task-kinds';
import { idSchema } from '@superseo/api-contract/primitives';
import { z } from 'zod';
import { defineAgentType, resultOf } from '../../define.ts';
import { knowledgeFor } from '../../knowledge.ts';
import { type Row, read, readAll, referenceOf, rowOf, rowsOf, textOf } from '../shared.ts';
import { insightProblems, rowNames, rowsForTable, rowsOfSeen, saysRank, type TableRow } from './table.ts';

const words = z.string().trim().min(1).max(1_000);

const insightSchema = z.strictObject({
  /** How a revision and a lesson of this run name it. */
  key: z.string().min(1),
  campaign_id: idSchema.nullable(),
  surface: engineKeySchema,
  kind: z.enum([
    'change',
    'no_change',
    'mechanism',
    'test',
    'missing_number',
    'answer_gap',
    'answer_moved',
    'described_wrong',
    'source_lost',
    'engine_changed',
  ]),
  /** A number stands in it as a slot, such as {now}. No text of an insight holds a digit of its own. */
  sentence: words,
  /** The slots of the sentence, the mechanism, the reason and the other explanations. */
  slots: z
    .array(
      z.strictObject({
        slot: z.string().regex(/^[a-z_]+$/),
        row: z.string(),
        value: z.enum(['now', 'before', 'difference']),
      }),
    )
    .max(20),
  /** The rows of the table that it rests on. Code puts the stored evidence in the place of each name. */
  rows: z.array(z.string()).max(30),
  mechanism: z.string().trim().max(1_000),
  confidence: z.enum(['fact', 'measured', 'likely', 'possible', 'too_few_to_tell']),
  confidence_reason: words,
  other_explanations: z.array(words).max(20),
  /** The insight of the block before that this one reopens or takes the place of. */
  replaces_id: idSchema.nullable(),
  /** The insight that a person disputes holds, and this is it again with an answer to the objection. */
  answers_objection: z.boolean(),
  /** It is the check of what an applied lesson predicted, at the reading of a block. */
  checks_lesson: z.strictObject({ lesson_id: idSchema, held: z.boolean() }).nullable().default(null),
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
      /** What the next readings should show if it is right. */
      prediction: z.string().trim().min(3).max(600).nullable().default(null),
      insights: z.array(z.string()).min(1),
    }),
  ),
});
const mostPerCampaign = 3;
/** So many values of the numbers fill the table. */
const mostValues = 500;

/** What was looked at in the window and is no number. Who starts the run reads it, since this type holds no list of it. */
const seenSchema = z
  .array(z.strictObject({ id: idSchema, what: words, result: words, on: z.iso.date() }))
  .max(50)
  .optional();

const briefSchema = z.strictObject({
  /** The reading of a closed block. Left out for a question and for the daily look. */
  reading_id: idSchema.optional(),
  campaign_id: idSchema.optional(),
  /** What a person asked, or their objection to an insight. */
  question: z.string().optional(),
  disputed_insight_id: idSchema.optional(),
  window: z.strictObject({ from: z.iso.date(), to: z.iso.date() }).optional(),
  /** The mechanism checks that fell due in the window and were looked at. */
  checks: seenSchema,
  /** The listing tests whose day to be read has come. */
  tests: seenSchema,
});

export default defineAgentType({
  key: 'analyst',
  base: {
    items: [
      'Read the table that code built. Never compute a number yourself. Put a number in a text only as a slot that names its row, also in the mechanism, the reason and the other explanations.',
      'The column change says what a difference is worth. "too few" means too_few_to_tell: count the mechanisms instead, such as whether the page was indexed or the link was used. "inside the range" is no change.',
      'fact: a mechanism check with its evidence, or a row that says yes or no. measured: a test read on its date, or a paired difference whose range leaves out zero. likely: the same direction in two sources that do not share a collection path, with one change on the subject. possible: one source only, or something else happened in the block. too_few_to_tell: under the floor.',
      'Never say a rank in an AI engine, a cause from timing alone, or a comparison with what a seller promises. A missing or withheld value is not zero: say which number is missing.',
      'When two sources disagree, show both and call no change real. When the window is not complete, say that it is early.',
      'Name the other explanations you weighed.',
      'A revision rests on an insight of this run, names one subject, and says plainly what it changes, what should happen, what could go wrong and how it is taken back. At most three for a campaign, and one for a page or a listing.',
      'Propose a lesson only for what should change how agents write or plan, with the insights behind it, and say what the next readings should show if it is right.',
      'At the reading of a block, check the prediction of each applied lesson that you are given: write one insight with checks_lesson, and say whether it held, resting on the rows that show it. Where the rows are too few to say, leave it for the next reading.',
      'Where a person disputes an insight, weigh the objection against the evidence. If the insight holds, write it again with answers_objection and answer the objection in the reason. If it does not, write what holds in its place and name it in replaces_id.',
      'Nothing to say is a good reading: return empty lists.',
    ],
    summary:
      'Reads a prepared table and says what may be concluded, how sure it is and which campaign should change.',
  },
  brief: briefSchema,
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
  async gather(brief, about, kit) {
    const { campaign_id, window, checks = [], tests = [], disputed_insight_id, reading_id } = brief;
    const { productId, campaignId } = about;
    const of = productId === null ? {} : { product_id: productId };
    const span = window === undefined ? {} : { window: `${window.from}_${window.to}` };
    const metrics = await readAll(kit, 'metric.query', { ...of, ...span, compare: 'previous' }, mostValues);
    const shares = await read(kit, 'sample.share', { ...of, ...span, compare: 'previous' });
    const placements = await read(kit, 'placement.list', { ...of, limit: 100 });
    const links = await read(kit, 'link.list', { ...of, limit: 100 });
    const plan = productId === null ? null : await read(kit, 'plan.get', of);
    const campaign = campaign_id ?? campaignId;
    const held = campaign === null ? null : await read(kit, 'campaign.get', { campaign_id: campaign });
    const earlier = await read(kit, 'insight.list', { ...of, limit: 50 });
    const disputed =
      disputed_insight_id === undefined
        ? undefined
        : (await readAll(kit, 'insight.list', { ...of, states: ['disputed'] })).find(
            ({ id }) => id === disputed_insight_id,
          );
    const lessons = await read(kit, 'lesson.list', of);
    // What an applied lesson predicted is checked at the reading of a block, and at no other look (16 section 7.3).
    const predictions =
      reading_id === undefined
        ? []
        : (await readAll(kit, 'lesson.list', { ...of, state: 'applied' })).flatMap((lesson) => {
            const id = textOf(lesson, 'id');
            const text = textOf(rowOf(lesson, 'prediction'), 'text');
            return id === null || text === null
              ? []
              : [{ id, lesson: textOf(lesson, 'statement') ?? '', predicts: text }];
          });
    const toCheck = new Set(predictions.map(({ id }) => id));
    const table = [
      ...rowsForTable([...metrics, ...rowsOf(shares?.data)]),
      ...rowsOfSeen('check', checks),
      ...rowsOfSeen('experiment', tests),
    ];
    const rows = new Map(table.map((row) => [row.ref, row]));
    let kept: ReadonlySet<string> = new Set();
    return {
      reference: [
        { title: 'The table', text: tableText(table) },
        ...referenceOf('The insight that a person disputes, with their objection', disputed),
        ...referenceOf('The placements and what was seen of them', placements),
        ...referenceOf('The tagged links', links),
        ...referenceOf('The plan and what each item said would show it worked', plan),
        ...referenceOf('The campaign', held),
        ...referenceOf('Earlier insights', earlier),
        ...referenceOf("The organization's lessons", lessons),
        ...(predictions.length === 0
          ? []
          : referenceOf('What the applied lessons predicted, to be checked at this reading', {
              predictions,
            })),
        ...(await knowledgeFor(kit, { query: 'How to read these numbers', surface: 'measure' })),
      ],
      check(name, value) {
        if (name === 'read') {
          const { insights } = insightsSchema.parse(value);
          const judged = insights.map((insight) => ({ insight, problems: insightProblems(insight, rows) }));
          const answered = judged.filter(
            ({ insight }) =>
              insight.answers_objection ||
              (disputed_insight_id !== undefined && insight.replaces_id === disputed_insight_id),
          );
          if (disputed_insight_id === undefined) {
            for (const { problems } of answered) problems.push('nobody disputes an insight here');
          }
          for (const { problems } of answered.slice(1)) problems.push('the objection is answered already');
          for (const { insight, problems } of answered) {
            if (insight.answers_objection && insight.replaces_id !== null)
              problems.push('an insight is kept or replaced, and not both');
          }
          const checked = new Set<string>();
          for (const { insight, problems } of judged) {
            const { checks_lesson, confidence, kind } = insight;
            if (checks_lesson === null) continue;
            const { lesson_id } = checks_lesson;
            if (!toCheck.has(lesson_id)) problems.push('no lesson of this name is to be checked here');
            else if (checked.has(lesson_id)) problems.push('the lesson is checked already');
            else if (confidence === 'too_few_to_tell' || kind === 'missing_number')
              problems.push('too few numbers say nothing about a lesson. Leave checks_lesson out');
            checked.add(lesson_id);
          }
          const good = judged.filter(({ problems }) => problems.length === 0).map(({ insight }) => insight);
          kept = new Set(good.map(({ key }) => key));
          return {
            problems: [
              ...judged.flatMap(({ insight, problems }) =>
                problems.map((problem) => `${insight.key}: ${problem}`),
              ),
              ...(disputed_insight_id !== undefined && answered.length === 0
                ? ['The objection is not answered. Write the insight again, or what holds in its place.']
                : []),
            ],
            // The table ends with the run, so what is kept names the stored evidence in place of a row.
            value: {
              insights: good.map((insight) => ({
                ...insight,
                rows: rowNames(insight).map((ref) => rows.get(ref)?.evidence ?? ref),
                slots: insight.slots.map((slot) => ({
                  ...slot,
                  row: rows.get(slot.row)?.evidence ?? slot.row,
                })),
              })),
            },
          };
        }
        return checkRevisions(revisionsSchema.parse(value), kept);
      },
    };
  },
  phases: () => [
    { task: 'analyst.read', result: 'read', start: 'Say what the numbers show.', mayShadow: true },
    {
      task: 'analyst.revise',
      tools: 'none',
      result: 'revise',
      mayShadow: true,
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
        // A cross-product run returns to the Orchestrator, which holds no write for insights, revisions or lessons.
        if (productId === null) return;
        const { insights } = insightsSchema.parse(all.read);
        const { reading_id = null, disputed_insight_id } = brief as z.infer<typeof briefSchema>;
        const ids = new Map<string, string>();
        for (const { key, rows, slots, answers_objection, ...insight } of insights) {
          // One whose confidence is above what the evidence allows is refused. The others are kept.
          const saved = await kit.call(
            'insight.save',
            {
              product_id: productId,
              run_id: runId,
              reading_id,
              evidence: rows,
              slots: slots.map(({ row, ...slot }) => ({ ...slot, lineage: row })),
              ...(answers_objection ? { answers_id: disputed_insight_id } : {}),
              ...insight,
            },
            { mayRefuse: true },
          );
          const id = saved.status === 'ok' ? textOf(saved.data as Row, 'id') : null;
          if (id !== null) ids.set(key, id);
        }
        const idsOf = (keys: readonly string[]) => keys.flatMap((key) => ids.get(key) ?? []);
        const isBased = ({ insights: keys }: { insights: readonly string[] }) =>
          keys.every((key) => ids.has(key));
        for (const { insights: keys, how_undone, reasoning, ...revision } of revisions.filter(isBased)) {
          await kit.call(
            'revision.propose',
            {
              product_id: productId,
              run_id: runId,
              reading_id,
              insight_ids: idsOf(keys),
              reasoning: `${reasoning}\n\n${how_undone}`,
              ...revision,
            },
            { mayRefuse: true },
          );
        }
        for (const { insights: keys, prediction, ...lesson } of lessons.filter(isBased)) {
          await kit.call('lesson.propose', {
            product_id: productId,
            run_id: runId,
            insight_ids: idsOf(keys),
            ...(prediction === null ? {} : { prediction }),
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
        'row | metric | now | before | difference | counts | range | change | source | last day | fetched | still revised | note',
        ...table.map((row) =>
          [
            row.ref,
            row.metric,
            row.now ?? (row.kind === 'value' ? 'missing' : ''),
            row.before ?? (row.kind === 'value' ? 'missing' : ''),
            row.difference ?? (row.kind === 'value' ? 'missing' : ''),
            row.counts,
            row.range,
            row.change,
            row.source,
            row.last_day,
            row.fetched_at,
            row.is_provisional ? 'yes' : 'no',
            row.note,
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
