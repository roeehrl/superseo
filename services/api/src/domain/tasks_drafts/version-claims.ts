/** What a version says it rests on, and what it left out. Chapter 23 section 4, chapter 28 section 4. */
import { refuse } from '@superseo/api-contract/ops';
import type { JsonObject } from '@superseo/db';
import { z } from 'zod';
import type { ReadContext } from '../../context.ts';
import type { SaveInput } from './save-draft.ts';

type Cited = NonNullable<SaveInput['facts_used']>;
type LeftOut = NonNullable<SaveInput['claims_left_out']>;

const present = (ids: readonly (string | null | undefined)[]): string[] => [
  ...new Set(ids.filter((id) => id != null)),
];

/** Each claim with its fact. A fact that is named alone stands for its own statement. */
export async function factsOf(
  ctx: ReadContext,
  cited: Cited,
  about: { readonly product_id: string; readonly person_id: string | null },
): Promise<JsonObject[]> {
  const wanted = present(cited.map((one) => (typeof one === 'string' ? one : one.fact_id)));
  const facts =
    wanted.length === 0
      ? []
      : await ctx.trx
          .selectFrom('facts')
          .select(['id', 'statement'])
          .where('org_id', '=', ctx.orgId)
          .where('id', 'in', wanted)
          .where((eb) => eb.or([eb('product_id', '=', about.product_id), eb('product_id', 'is', null)]))
          .execute();
  if (facts.length < wanted.length) throw refuse.notFound('fact');

  const ofLead = present(cited.map((one) => (typeof one === 'string' ? null : one.lead_fact_id)));
  if (ofLead.length > 0) {
    if (about.person_id === null)
      throw refuse.invalid('facts_used', 'Only a text to a person rests on a fact about a lead.');
    const found = await ctx.trx
      .selectFrom('lead_facts')
      .innerJoin('lead_people', (join) =>
        join
          .onRef('lead_people.lead_id', '=', 'lead_facts.lead_id')
          .onRef('lead_people.org_id', '=', 'lead_facts.org_id'),
      )
      .select('lead_facts.id')
      .where('lead_facts.org_id', '=', ctx.orgId)
      .where('lead_facts.id', 'in', ofLead)
      .where('lead_facts.removed_at', 'is', null)
      .where('lead_people.id', '=', about.person_id)
      .execute();
    if (found.length < ofLead.length) throw refuse.notFound('fact about the lead');
  }
  const statements = new Map(facts.map(({ id, statement }) => [id, statement]));
  return cited.map((one) =>
    typeof one === 'string'
      ? { claim: statements.get(one) ?? '', fact_id: one }
      : {
          claim: one.claim,
          ...(one.fact_id == null ? {} : { fact_id: one.fact_id }),
          ...(one.lead_fact_id == null ? {} : { lead_fact_id: one.lead_fact_id }),
        },
  );
}

const questionShape = z.object({
  id: z.string(),
  claim: z.string().nullish(),
  answered_at: z.string().nullish(),
});

/** Each claim with the open question that would settle it, so that the question can name the drafts it touches. */
export async function leftOutOf(ctx: ReadContext, left: LeftOut, productId: string): Promise<JsonObject[]> {
  if (left.length === 0) return [];
  const profile = await ctx.trx
    .selectFrom('product_profile')
    .select('questions')
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', productId)
    .orderBy('version', 'desc')
    .limit(1)
    .executeTakeFirst();
  const open = z
    .array(z.unknown())
    .parse(profile?.questions ?? [])
    .flatMap((value) => questionShape.safeParse(value).data ?? [])
    .filter(({ answered_at }) => answered_at == null);
  return left.map(({ claim, why = null, question_id }) => ({
    claim,
    why,
    question_id: question_id ?? open.find((question) => question.claim === claim)?.id ?? null,
  }));
}

export async function linkOf(ctx: ReadContext, id: string, productId: string): Promise<void> {
  const link = await ctx.trx
    .selectFrom('links')
    .select('retired_at')
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .where((eb) => eb.or([eb('product_id', '=', productId), eb('product_id', 'is', null)]))
    .executeTakeFirst();
  if (link === undefined) throw refuse.notFound('link');
  if (link.retired_at !== null) throw refuse.state('retired', 'Mint a new link.', 'link.mint');
}
