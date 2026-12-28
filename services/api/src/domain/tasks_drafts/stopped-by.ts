/**
 * How many drafts the two lists that cannot be switched off have stopped: the fact sheet and the never-say list. Chapter
 * 18a section 9.2. A draft counts once, however many of its versions were stopped, and also after it was put right.
 */
import type { GuardrailFlagKey } from '@superseo/api-contract/manifest/guardrails';
import { sql } from 'kysely';
import type { ReadContext } from '../../context.ts';

const dayMs = 86_400_000;
/** The window that the numbers of a product have everywhere (15 section 5). */
const windowDays = 28;

/** The Reviewer reads for what code cannot match, and what it finds counts for the list that it broke. */
const lists = {
  fact_sheet: ['review_claim_off_sheet'],
  never_say: ['review_never_say_topic', 'review_never_say_claim'],
} as const satisfies Record<string, readonly GuardrailFlagKey[]>;
export type StoppingList = keyof typeof lists;

/** The checks of the window that found something, those of one product or of the whole organization. */
const stopping = (ctx: ReadContext, productId: string | null) => sql`
  select v.draft_id, c.check_key, c.flags from guardrail_checks c
  join draft_versions v on v.org_id = c.org_id and v.id = c.draft_version_id
  where c.org_id = ${ctx.orgId} and c.first_failed_at >= ${new Date(ctx.now.getTime() - windowDays * dayMs)}
    and (${productId}::uuid is null or c.product_id = ${productId})`;

export async function stoppedByList(
  ctx: ReadContext,
  list: StoppingList,
  productId: string | null,
): Promise<number> {
  const { rows } = await sql<{ drafts: number }>`
    select count(distinct s.draft_id)::integer as drafts from (${stopping(ctx, productId)}) s
    where s.check_key = ${list} or (s.check_key = 'reviewer' and exists (
      select from jsonb_array_elements(s.flags) f where f->>'flag' = any(${[...lists[list]]}::text[])))`.execute(
    ctx.trx,
  );
  return rows[0]?.drafts ?? 0;
}

interface Entry {
  readonly id: string;
  readonly kind: string;
  readonly value: string;
}

/**
 * The same for single entries of the never-say list, by the entry that a flag names. A topic, a claim and a form in words
 * of its own are read by the Reviewer, whose flag names no entry: they are not in the answer.
 */
export async function stoppedByEntries(
  ctx: ReadContext,
  entries: readonly Entry[],
  productId: string | null,
): Promise<ReadonlyMap<string, number>> {
  const named = JSON.stringify(entries.map(({ id, kind, value }) => ({ id, kind, value })));
  const { rows } = await sql<{ id: string; by_reviewer: boolean; drafts: number }>`
    with stopped as materialized (${stopping(ctx, productId)} and c.check_key = 'never_say')
    select e.id, e.kind in ('topic', 'claim')
        or exists (select from guardrail_checks c where c.org_id = ${ctx.orgId} and c.check_key = 'never_say'
          and c.evidence->'read_by_the_reviewer' ? e.id) as by_reviewer,
      (select count(distinct s.draft_id)::integer from stopped s where exists (
        select from jsonb_array_elements(s.flags) f
        where starts_with(f->>'text', 'On your never-say list: "' || e.value || '".'))) as drafts
    from jsonb_to_recordset(${named}::jsonb) as e(id text, kind text, value text)`.execute(ctx.trx);
  return new Map(rows.flatMap(({ id, by_reviewer, drafts }) => (by_reviewer ? [] : [[id, drafts]])));
}
