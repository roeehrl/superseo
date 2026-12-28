/**
 * The profile of a product: what the columns of `product_profile` hold, and how every answer shows them.
 * Chapter 27 sections 3 and 19, chapter 21 sections 2 and 26.
 */
import type { ProductType } from '@superseo/api-contract/ops/main/product';
import type { ProductProfile, Trx } from '@superseo/db';
import type { Selectable } from 'kysely';
import { z } from 'zod';
import { type ActorRef, actorsOf } from '../../actors.ts';
import type { ReadContext } from '../../context.ts';

export type Profile = Selectable<ProductProfile>;

/** Where a line, a description or an audience was read. */
export const storedWrittenFromSchema = z.array(
  z.object({ source_id: z.uuid().nullable(), place: z.string().nullable() }),
);
export type StoredWrittenFrom = z.infer<typeof storedWrittenFromSchema>;
export const writtenFromOf = (stored: unknown): StoredWrittenFrom => storedWrittenFromSchema.parse(stored);

/** The places with the sources that the product has. One that names no source of it stands alone, or not at all. */
export async function placesIn(
  ctx: ReadContext,
  productId: string,
  given: StoredWrittenFrom,
): Promise<StoredWrittenFrom> {
  if (given.length === 0) return [];
  const known = await sourceIdsOf(ctx, productId);
  return given
    .map(({ source_id, place }) => ({
      source_id: source_id !== null && known.has(source_id) ? source_id : null,
      place,
    }))
    .filter(({ source_id, place }) => source_id !== null || place !== null);
}

/** Its sources, the removed ones too: what was read from one was read there. */
export async function sourceIdsOf(ctx: ReadContext, productId: string): Promise<ReadonlySet<string>> {
  const sources = await ctx.trx
    .selectFrom('product_sources')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', productId)
    .execute();
  return new Set(sources.map(({ id }) => id));
}

/** Words that were copied from a source. They leave only in `outside`. */
export const storedQuoteSchema = z.object({
  quote: z.string(),
  from: z.string(),
  source: z.string(),
  read_at: z.string(),
});

/** One entry of `claims`. */
export const storedClaimSchema = z.object({
  claim: z.string(),
  source_id: z.uuid().nullish(),
  place: z.string().nullish(),
  evidence: storedQuoteSchema.nullish(),
});
export type StoredClaim = z.infer<typeof storedClaimSchema>;

/** One entry of `alternatives`. */
export const storedAlternativeSchema = z.object({
  name: z.string(),
  how_it_differs: z.string().nullish(),
  named_in: z.int().min(0).nullish(),
});
export type StoredAlternative = z.infer<typeof storedAlternativeSchema>;

/** One entry of `questions`. The times come from `waits.question` of domain/machines/default-for.ts. */
export const storedQuestionSchema = z.object({
  id: z.string(),
  question: z.string(),
  claim: z.string().nullish(),
  evidence: storedQuoteSchema.nullish(),
  place: z.string().nullish(),
  choices: z.array(z.string()).nullish(),
  asked_at: z.string().nullish(),
  answer_by: z.string().nullish(),
  default_action: z.literal('write_without').nullish(),
  defaulted_at: z.string().nullish(),
  answer: z.string().nullish(),
  answered_at: z.string().nullish(),
  answered_by: z.string().nullish(),
  answered_via_login_id: z.string().nullish(),
});
export type StoredQuestion = z.infer<typeof storedQuestionSchema>;

export const questionsOf = (profile: Pick<Profile, 'questions'>): StoredQuestion[] =>
  z.array(storedQuestionSchema).parse(profile.questions);
export const claimsOf = (profile: Pick<Profile, 'claims'>): StoredClaim[] =>
  z.array(storedClaimSchema).parse(profile.claims);
export const alternativesOf = (profile: Pick<Profile, 'alternatives'>): StoredAlternative[] =>
  z.array(storedAlternativeSchema).parse(profile.alternatives);
const gapsOf = (profile: Pick<Profile, 'gaps'>): string[] => z.array(z.string()).parse(profile.gaps);

/** The versions of one product, the newest first. */
export const versionsOf = (trx: Trx, orgId: string, productId: string): Promise<Profile[]> =>
  trx
    .selectFrom('product_profile')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('product_id', '=', productId)
    .orderBy('version', 'desc')
    .execute();

/** The newest version of each of these products. */
export async function newestProfiles(
  trx: Trx,
  orgId: string,
  productIds: readonly string[],
): Promise<ReadonlyMap<string, Profile>> {
  if (productIds.length === 0) return new Map();
  const rows = await trx
    .selectFrom('product_profile')
    .selectAll()
    .distinctOn('product_id')
    .where('org_id', '=', orgId)
    .where('product_id', 'in', [...productIds])
    .orderBy('product_id')
    .orderBy('version', 'desc')
    .execute();
  return new Map(rows.map((row) => [row.product_id, row]));
}

/**
 * The version that speaks for each of these products: the newest confirmed one, which holds until a person confirms
 * the next (21 section 2), and the newest while none is confirmed.
 */
export async function heldProfiles(
  trx: Trx,
  orgId: string,
  productIds: readonly string[],
): Promise<ReadonlyMap<string, Profile>> {
  if (productIds.length === 0) return new Map();
  const rows = await trx
    .selectFrom('product_profile')
    .selectAll()
    .distinctOn('product_id')
    .where('org_id', '=', orgId)
    .where('product_id', 'in', [...productIds])
    .orderBy('product_id')
    .orderBy((eb) => eb('state', '=', 'confirmed'), 'desc')
    .orderBy('version', 'desc')
    .execute();
  return new Map(rows.map((row) => [row.product_id, row]));
}

type Named = Awaited<ReturnType<typeof actorsOf>>;

const savedBy = (row: Profile): ActorRef => ({
  by: row.saved_by,
  via: row.saved_via_login_id,
  run: row.run_id,
});
const confirmedBy = (row: Profile): ActorRef => ({ by: row.confirmed_by, via: row.confirmed_via_login_id });
const answeredBy = (question: StoredQuestion): ActorRef => ({
  by: question.answered_by ?? null,
  via: question.answered_via_login_id ?? null,
});

export const isAnswered = (question: StoredQuestion): boolean => (question.answered_at ?? null) !== null;

/** The names that a list of versions needs, read at once. */
export const namesOfProfiles = (ctx: ReadContext, rows: readonly Profile[]): Promise<Named> =>
  actorsOf(
    ctx,
    rows.flatMap((row) => [savedBy(row), confirmedBy(row), ...questionsOf(row).map(answeredBy)]),
  );

export const showVersion = (row: Profile, named: Named) => ({
  id: row.id,
  version: row.version,
  state: row.state as 'proposed' | 'confirmed',
  saved: { by: named(savedBy(row)), at: row.created_at },
  run_id: row.run_id,
  confirmed: row.confirmed_at === null ? null : { by: named(confirmedBy(row)), at: row.confirmed_at },
});

export function showQuestion(question: StoredQuestion, now: Date, named: Named) {
  const { answered_at: answeredAt = null, answer_by: answerBy = null } = question;
  const wentOn =
    (question.defaulted_at ?? null) !== null || (answerBy !== null && Date.parse(answerBy) <= now.getTime());
  return {
    id: question.id,
    question: question.question,
    claim: question.claim ?? null,
    place: question.place ?? null,
    choices: question.choices ?? [],
    state: answeredAt !== null ? ('answered' as const) : wentOn ? ('went_on' as const) : ('open' as const),
    asked_at: question.asked_at ?? null,
    answer_by: answerBy,
    answer: question.answer ?? null,
    answered: answeredAt === null ? null : { by: named(answeredBy(question)), at: answeredAt },
  };
}

/** A whole version. The quotes behind its claims and its questions go to `outside`. */
export function showProfile(ctx: ReadContext, row: Profile, named: Named) {
  const claims = claimsOf(row);
  const questions = questionsOf(row);
  const quoted = [
    ...claims.map(({ evidence }, index) => ({ evidence, what: `claim ${index + 1}` })),
    ...questions.map(({ evidence, id }) => ({ evidence, what: `question ${id}` })),
  ];
  for (const { evidence, what } of quoted) {
    if (evidence == null) continue;
    ctx.outside({
      from: evidence.from,
      source: `${what}, ${evidence.source}`,
      read_at: evidence.read_at,
      text: evidence.quote,
    });
  }
  return {
    ...showVersion(row, named),
    one_line: row.one_line,
    one_line_from: writtenFromOf(row.one_line_from),
    description: row.description,
    description_from: writtenFromOf(row.description_from),
    proposed_type: row.proposed_type as ProductType | null,
    type_reasons: row.type_reasons,
    name_is_ambiguous: row.name_is_ambiguous,
    pricing: row.pricing,
    surfaces: row.surfaces,
    traits: row.traits,
    claims: claims.map(({ claim, source_id = null, place = null, evidence }, index) => ({
      n: index + 1,
      claim,
      source_id,
      place,
      has_quote: evidence != null,
    })),
    gaps: gapsOf(row),
    alternatives: alternativesOf(row).map(({ name, how_it_differs = null, named_in = null }) => ({
      name,
      how_it_differs,
      named_in,
    })),
    confidence: row.confidence === null ? null : Number(row.confidence),
    questions: questions.map((question) => showQuestion(question, ctx.now, named)),
  };
}
