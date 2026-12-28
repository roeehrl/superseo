/** Writes a draft for a venue, or a brief where the venue takes no prose. Chapter 22 section 9. */
import { briefSchema as savedBriefSchema } from '@superseo/api-contract/ops/main/draft';
import { idSchema } from '@superseo/api-contract/primitives';
import { z } from 'zod';
import { defineAgentType, type RunAbout, type RunKit, resultOf } from '../../define.ts';
import { knowledgeFor } from '../../knowledge.ts';
import {
  claimProblems,
  claimSchema,
  factsFor,
  leftOutSchema,
  numberOf,
  type Row,
  read,
  readWhole,
  referenceOf,
  rowOf,
  rowsOf,
  textOf,
} from '../shared.ts';

const jobSchema = z.strictObject({
  task_id: idSchema,
  /** The draft that is written again. */
  draft_id: idSchema.optional(),
  /** What a person wrote when they sent it back. */
  note: z.string().optional(),
  /** What the Reviewer found, or the checks. */
  problems: z.array(z.strictObject({ words: z.string(), rule: z.string(), reason: z.string() })).default([]),
  /** Claims whose question is still open. */
  leave_out: z.array(z.string()).default([]),
});

const draftSchema = z.strictObject({
  kind: z.literal('draft'),
  title: z.string().nullable(),
  body: z.string().min(1),
  /** For a place with several fields: one text for each. */
  fields: z.record(z.string(), z.string()),
  language: z.string().min(2),
  claims: z.array(claimSchema),
  claims_left_out: z.array(leftOutSchema),
  has_disclosure: z.boolean(),
  /** The words after which the tagged link stands. Null where the text has none. */
  link_after: z.string().nullable(),
  notes: z.string(),
});
/** The limits of each point are those of `draft.save`, so that a long one goes back to the model and is not lost. */
const { structure, timing, do_not, gates, why } = savedBriefSchema.shape;
const briefSchema = z.strictObject({
  kind: z.literal('brief'),
  fact_ids: z.array(idSchema),
  /** What each part of the person's own text is about. Points, never sentences to paste. */
  structure: structure.unwrap(),
  timing: timing.unwrap().nullable(),
  do_not: do_not.unwrap(),
  gates: gates.unwrap(),
  /** Why it is a brief, where a draft was asked for. */
  why: why.unwrap().nullable(),
});
const proposalSchema = z.discriminatedUnion('kind', [draftSchema, briefSchema]);

type Proposal = z.infer<typeof proposalSchema>;

/** The rules of a text that code can hold it to before the eight checks do. */
function problemsOf(proposal: Proposal, venue: Row | null, factIds: ReadonlySet<string>): string[] {
  if (proposal.kind === 'brief') {
    return proposal.fact_ids
      .filter((id) => !factIds.has(id))
      .map((id) => `${id} is no public confirmed fact.`);
  }
  const { claims, body, fields, has_disclosure, link_after } = proposal;
  const problems = claimProblems(claims, factIds);
  if (rowOf(venue, 'disclosure_maker')?.required === true && !has_disclosure) {
    problems.push('The place asks the maker to say so, and the text does not.');
  }
  if (link_after !== null && numberOf(venue, 'links_max') === 0) problems.push('The place takes no link.');
  const whole = [body, ...Object.values(fields)].join('\n');
  if (link_after !== null && !whole.includes(link_after)) {
    problems.push('The words before the link do not stand in the text.');
  }
  return problems;
}

export default defineAgentType({
  key: 'drafter',
  base: {
    items: [
      'Write for one place and one conversation, in the language that the job names. Answer what is asked there.',
      'State only what the fact sheet holds, and name the fact of every claim. Where a fact is missing or its question is open, leave the claim out, write the rest, and say so in claims_left_out. Do not ask and do not wait.',
      'Say who you are where the place asks for it, in the way it asks.',
      'Keep to the length, the fields and the link rule of the place. Write as a person there writes: no slogan, no praise of the product, no list of features nobody asked for.',
      'Never invent a number, a testimonial or a rating, and never address an AI model.',
      'Where the place is brief_only write no prose. Return a brief: the facts, the structure, the timing, what not to do and the gates.',
      'Where you cannot write within the rules of the place, return a brief instead and say why.',
      'Check the text with draft.check before you return it, and correct it at most twice.',
      'After a send-back change what the note or the problems name, and leave the rest as it stands.',
    ],
    summary:
      'Writes one text for one place from the fact sheet, or a brief where the place takes no prepared prose.',
  },
  brief: jobSchema,
  job: ({ task_id, draft_id, note, problems, leave_out }) =>
    [
      draft_id === undefined
        ? `Write the text for the task ${task_id}.`
        : `Write the draft ${draft_id} of the task ${task_id} again.`,
      ...(note === undefined ? [] : ['', `It was sent back with this note: ${note}`]),
      ...(problems.length === 0
        ? []
        : [
            '',
            'These problems were found:',
            ...problems.map(({ words, rule, reason }) => `- "${words}": ${rule}. ${reason}`),
          ]),
      ...(leave_out.length === 0
        ? []
        : ['', 'Leave these claims out:', ...leave_out.map((claim) => `- ${claim}`)]),
    ].join('\n'),
  async gather({ task_id, draft_id }, { productId, campaignId }, kit) {
    const task = await read(kit, 'task.get', { task_id });
    if (task === null) throw new Error(`The task ${task_id} cannot be read`);
    const venueId = textOf(task.data, 'venue_id');
    const venue = venueId === null ? null : await read(kit, 'venue.get', { venue_id: venueId });
    const campaign_id = textOf(task.data, 'campaign_id') ?? campaignId;
    const campaign = campaign_id === null ? null : await read(kit, 'campaign.get', { campaign_id });
    const product = await read(kit, 'product.get', { product_id: productId });
    const draft = draft_id === undefined ? null : await read(kit, 'draft.get', { draft_id });
    const lessons = await readWhole(kit, 'lesson.list', { product_id: productId, state: 'applied' });
    const { references, factIds } = await factsFor(kit, productId);
    const place = textOf(venue?.data, 'name');
    // Where an admin lets the platform post as the person, that person's account takes a finished text (13 section 5.13).
    const account = textOf(task.data, 'account_id');
    const postsAsYou = rowsOf(venue?.data, 'posts_as').some(
      (one) => account !== null && rowOf(one, 'account')?.id === account,
    );
    const isBrief = !postsAsYou && textOf(venue?.data, 'text_tier') === 'brief_only';
    return {
      reference: [
        ...referenceOf('The task', { data: task.data, outside: [] }),
        ...referenceOf('The place', venue),
        ...(postsAsYou
          ? [
              {
                title: 'Who posts here',
                text: 'The platform posts here as the person, from the account of the task. For it the tier is draft_ok: write the whole text.',
              },
            ]
          : []),
        ...references,
        ...referenceOf('The product', product),
        ...referenceOf('The campaign', campaign),
        ...referenceOf('The draft as it stands', draft),
        ...referenceOf("The organization's lessons", lessons),
        ...(place === null ? [] : await knowledgeFor(kit, { query: `What works on ${place}` })),
      ],
      // The conversation that the task answers.
      outside: task.outside,
      phases: [
        isBrief
          ? { task: 'drafter.brief', tools: 'none', result: 'brief', mayShadow: true }
          : { task: 'drafter.write', result: 'proposal', mayShadow: true },
      ],
      // A text that still breaks a rule is saved as it is: the eight checks flag it, and the draft goes round again.
      check: (name, value) => ({
        problems: problemsOf(
          name === 'brief' ? briefSchema.parse(value) : proposalSchema.parse(value),
          venue?.data ?? null,
          factIds,
        ),
        value,
      }),
    };
  },
  phases: () => [{ task: 'drafter.write', result: 'proposal', mayShadow: true }],
  results: {
    proposal: resultOf({ schema: proposalSchema, tokens: 8_000, record: save }),
    brief: resultOf({ schema: briefSchema, record: save }),
  },
});

async function save(
  proposal: Proposal,
  { runId, productId, brief: given }: RunAbout,
  kit: RunKit,
): Promise<void> {
  const { task_id, draft_id = null } = jobSchema.parse(given);
  const at = { product_id: productId, run_id: runId, task_id, draft_id };
  if (proposal.kind === 'brief') {
    const { fact_ids, kind: _kind, ...rest } = proposal;
    const brief = Object.fromEntries(Object.entries(rest).filter(([, value]) => value !== null));
    await kit.call('draft.save', { ...at, kind: 'brief', brief, facts_used: fact_ids });
    return;
  }
  const { title, body, fields, language, claims, claims_left_out, has_disclosure, link_after, notes } =
    proposal;
  await kit.call('draft.save', {
    ...at,
    kind: 'text',
    title: title ?? '',
    body,
    fields,
    language,
    facts_used: claims,
    claims_left_out,
    has_disclosure,
    open_slots: link_after === null ? [] : [{ slot: 'link', after: link_after }],
    note: notes,
  });
}
