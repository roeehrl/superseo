/** Reads a product's links and code and proposes its profile. Chapter 22 section 4. */
import { idSchema } from '@superseo/api-contract/primitives';
import { z } from 'zod';
import { defineAgentType, quoteSchema, resultOf } from '../../define.ts';
import { knowledgeFor } from '../../knowledge.ts';
import { productTypeSchema, read, referenceOf, shareSchema, surfaceSchema } from '../shared.ts';

const profileSchema = z.strictObject({
  proposed_type: productTypeSchema,
  type_reasons: z.string(),
  /** The second likeliest type, where the sources leave it open. A question then asks which it is. */
  other_type: productTypeSchema.nullable(),
  one_line: z.string().min(1),
  description: z.string(),
  audiences: z.array(z.strictObject({ name: z.string(), description: z.string() })),
  /** Empty where no source says it. It is then a gap and a question, never a guess. */
  pricing: z.string(),
  surfaces: z.array(surfaceSchema),
  claims: z.array(
    z.strictObject({
      claim: z.string(),
      source_id: idSchema,
      /** The address, or the file and line. */
      place: z.string().min(1),
      evidence: quoteSchema,
    }),
  ),
  gaps: z.array(z.string()),
  questions: z
    .array(
      z.strictObject({
        question: z.string(),
        /** What the answer would settle. A draft is written without it while the question is open. */
        claim: z.string().min(1),
        choices: z.array(z.string()),
      }),
    )
    .max(7),
  confidence: shareSchema,
  sources_read: z.array(idSchema).min(1),
  not_read: z.array(z.strictObject({ source: z.string(), why: z.string() })),
});

export default defineAgentType({
  key: 'learner',
  base: {
    items: [
      'Read each source before you say anything about the product. In a repository read the README, the manifest, the docs folder and the entry points first, and say in not_read what you skipped.',
      'Every claim points at the place where a person can read it: an address, or a file and line, with a short quote of the passage. Leave out a claim that no source makes.',
      'Quote at most one short line of code. Never copy code into the profile.',
      'Never guess a price, a number of users or an audience. What the sources leave out is a gap, and the ones that matter most become questions.',
      'Ask at most 7 questions, and never one that a source answers. Each names the claim it would settle.',
      'Where two sources disagree, quote both in their claims and ask which holds.',
      'Where the type is not clear, name the likeliest and the second likeliest, and ask.',
      'A source that cannot be read goes in not_read with the reason. Build the profile from the rest.',
      'Return the ProfileProposal and nothing else.',
    ],
    summary:
      "Reads the product's own sources and proposes its profile, with a place for every claim and questions for what no source says.",
  },
  brief: z.strictObject({
    /** The sources to read. Empty: all of the product. */
    source_ids: z.array(idSchema).default([]),
  }),
  job: ({ source_ids }) =>
    [
      source_ids.length === 0
        ? 'Learn the product from all of its sources, which are listed below.'
        : `Learn what changed in these sources: ${source_ids.join(', ')}. Keep what the profile says of the others.`,
      'Then propose its profile.',
    ].join('\n'),
  async gather(_brief, { productId }, kit) {
    const of = { product_id: productId };
    const product = await read(kit, 'product.get', of);
    const profile = await read(kit, 'product.profile_get', of);
    const sources = await read(kit, 'source.list', of);
    return {
      reference: [
        ...referenceOf('The product', product),
        ...referenceOf("The product's sources", sources),
        ...referenceOf('The profile before this run', profile),
        ...(await knowledgeFor(kit, {
          query: 'How to tell the six product types apart',
          surface: 'knowledge',
        })),
      ],
    };
  },
  phases: ({ source_ids }) => [
    ...(source_ids.length === 0 ? [null] : source_ids).map((id) => ({
      task: 'learner.read' as const,
      start:
        id === null
          ? 'Read the sources one after the other. Write down what each says of the product, with the place.'
          : `Read the source ${id}. Write down what it says of the product, with the place.`,
    })),
    {
      task: 'learner.profile',
      tools: 'none',
      result: 'profile',
      start: 'Bring what you read together in one profile.',
    },
  ],
  results: {
    profile: resultOf({
      schema: profileSchema,
      // A profile with its claims and their places is longer than what a hand-off usually returns.
      tokens: 6_000,
      async record(profile, { productId, runId }, kit) {
        await kit.call('product.profile_save', { product_id: productId, run_id: runId, ...profile });
        if (profile.questions.length === 0) return;
        await kit.call('chat.thread_open', {
          product_id: productId,
          title: 'Questions about your product',
          subject: 'profile_questions',
          anchor: { kind: 'product', id: productId },
          body: [
            'I read your sources and wrote a profile for you to look at. These questions are still open:',
            ...profile.questions.map(({ question }, index) => `${index + 1}. ${question}`),
            'Nothing waits for the answers. Until one is there, drafts are written without the claim it is about.',
          ].join('\n'),
        });
      },
    }),
  },
});
