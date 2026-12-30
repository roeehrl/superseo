/** Reads a product's links and code and proposes its profile. Chapter 22 section 4. */
import { idSchema } from '@superseo/api-contract/primitives';
import { z } from 'zod';
import { defineAgentType, quoteSchema, resultOf } from '../../define.ts';
import { knowledgeFor } from '../../knowledge.ts';
import {
  productTypeSchema,
  read,
  readWhole,
  referenceOf,
  shareSchema,
  surfaceSchema,
  textOf,
} from '../shared.ts';

/** Where the words were read. Empty: they rest on what the person told, or on no single place. */
const writtenFromSchema = z
  .array(
    z.strictObject({
      source_id: idSchema,
      /** The address, or the file and line. */
      place: z.string().trim().min(1).max(2_000),
    }),
  )
  .max(20);

/** Trait vocabulary from docs/design/08-playbooks.md section 1. */
export const productTraitSchema = z.enum([
  'free',
  'freemium',
  'paid',
  'ios',
  'android',
  'mac',
  'windows',
  'web',
  'store',
  'direct_download',
  'package_manager',
  'self_hosted',
  'open_licence',
  'source_available',
  'closed',
  'has_site',
  'audio_plugin',
  'agent_tool',
  'one_profession',
  'hr_buyer',
  'via_partners',
  'launched',
]);

const profileSchema = z.strictObject({
  proposed_type: productTypeSchema,
  type_reasons: z.string(),
  /** The second likeliest type, where the sources leave it open. A question then asks which it is. */
  other_type: productTypeSchema.nullable(),
  one_line: z.string().trim().min(1).max(500),
  one_line_from: writtenFromSchema,
  description: z.string(),
  description_from: writtenFromSchema,
  audiences: z.array(
    z.strictObject({ name: z.string(), description: z.string(), written_from: writtenFromSchema }),
  ),
  /** Empty where no source says it. It is then a gap and a question, never a guess. */
  pricing: z.string(),
  surfaces: z.array(surfaceSchema),
  /** Traits supported by the sources, using the section 1 playbook vocabulary. */
  traits: z.array(productTraitSchema).default([]),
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
      'Read each source thoroughly before you say anything about the product. In a repository, inspect the GitHub metadata, releases, release-parity check, and repository file list returned with README.md, and read the manifest (such as Package.swift, package.json, pyproject.toml, Cargo.toml, go.mod), the markdown files in docs/, the latest release notes, and key entry points or feature files (such as CLI or MCP tool definitions). On a site source, inspect the same-host links returned with the page and read product-relevant subpages on that host — including practical guides or articles for the product, docs, pricing, FAQ, privacy/security policy, and integrated companion or sibling app pages mentioned by the product.',
      'Every claim points at the place where a person can read it: an address, or a file and line, with a short quote of the passage. Leave out a claim that no source makes.',
      'Give the sources and the places behind the one line, the description and each audience in one_line_from, description_from and written_from.',
      'The field note_for_learner is what the person told you about the product. Take it as their word, and follow it where a source leaves something open. It is no source: never cite it, and rest no claim on it.',
      'Quote at most one short line of code. Never copy code into the profile.',
      'Never guess a price, a number of users or an audience. Never claim that GitHub stars, forks, release download counts, release tags, or HEAD-vs-release parity are unknown when a GitHub repository is connected — read them directly from the GitHub repository metadata & releases block returned with README.md. Before putting any technical detail in gaps or asking a question about code, CLI flags, MCP tool annotations, packaging, or release contents, read the relevant file in the repository tree first. Reserve gaps and questions strictly for human business strategy or off-repo facts that no file or same-host page can answer.',
      'Populate traits using only traits clearly supported by the sources: pricing (free, freemium, paid), platforms (ios, android, mac, windows, web), distribution (store, direct_download, package_manager, self_hosted), licence (open_licence, source_available, closed), and applicability flags (has_site, audio_plugin, agent_tool, one_profession, hr_buyer, via_partners, launched).',
      'Ask at most 7 questions, and never one that any repository file, GitHub release/metadata block, or same-host page answers. Each question names the claim it would settle and explains any marketing jargon and why the answer matters in plain everyday words (for example, clarifying that directory or registry listings are public discovery catalogs even when a tool or MCP server is bundled inside an app, and explaining that asking about existing regular users guides whether the plan focuses on discovery or testimonials).',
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
    const sources = await readWhole(kit, 'source.list', of);
    const known = new Set(sources.data.items.map(({ id }) => id));
    const note = textOf(profile?.data, 'note_for_learner');
    return {
      reference: [
        ...referenceOf('The product', product),
        ...(note === null
          ? []
          : [
              { title: 'What the person told you (note_for_learner). Their word, and no source', text: note },
            ]),
        ...referenceOf("The product's sources", sources),
        ...referenceOf('The profile before this run', profile),
        ...(await knowledgeFor(kit, {
          query: 'How to tell the six product types apart',
          surface: 'knowledge',
        })),
      ],
      check(_name, value) {
        const given = profileSchema.parse(value);
        const { audiences, claims, one_line_from, description_from, sources_read } = given;
        const isKnown = ({ source_id }: { source_id: string }) => known.has(source_id);
        const places = [
          ...one_line_from,
          ...description_from,
          ...audiences.flatMap(({ written_from }) => written_from),
          ...claims,
        ];
        const strange = [
          ...new Set([
            ...places.filter((one) => !isKnown(one)).map(({ source_id }) => source_id),
            ...sources_read.filter((id) => !known.has(id)),
          ]),
        ];
        const knownRead = sources_read.filter((id) => known.has(id));
        return {
          problems: strange.map((id) => `${id} is no source of the product.`),
          value: {
            ...given,
            one_line_from: one_line_from.filter(isKnown),
            description_from: description_from.filter(isKnown),
            audiences: audiences.map((one) => ({ ...one, written_from: one.written_from.filter(isKnown) })),
            claims: claims.filter(isKnown),
            sources_read: knownRead.length > 0 ? knownRead : sources_read,
          },
        };
      },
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
      mayShadow: true,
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
