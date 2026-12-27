/**
 * No answer of the main server names the model that a call went to: chapter 16 section 13.2. An error or the
 * reason of a route can have the name in its text, so it is taken out where such a text is shown.
 */
import { type RawBuilder, sql } from 'kysely';
import type { ReadContext } from '../../context.ts';

/** Answers how to take the names of the models that these runs called out of a text. */
export async function withoutModels(
  ctx: ReadContext,
  runIds: readonly string[],
): Promise<(text: string) => string> {
  if (runIds.length === 0) return (text) => text;
  const rows = await ctx.trx
    .selectFrom('model_calls')
    .select('model')
    .distinct()
    .where('org_id', '=', ctx.orgId)
    .where('run_id', 'in', [...runIds])
    .execute();
  // The longest first: one name can be the beginning of another.
  const names = rows.map(({ model }) => model).sort((a, b) => b.length - a.length);
  return (text) => names.reduce((left, name) => left.replaceAll(name, 'the model'), text);
}

/**
 * Why the run `r` failed or stopped, as an answer shows it. A search looks in this: in the stored text, trying
 * words would tell which model a run called.
 */
export const shownReason = (ctx: ReadContext): RawBuilder<string | null> => sql<string | null>`coalesce(
  regexp_replace(r.state_reason, (
    select string_agg(distinct regexp_replace(m.model, '([^[:alnum:]_])', '\\\\\\1', 'g'), '|')
      from model_calls m where m.org_id = ${ctx.orgId} and m.run_id = r.id and m.model <> ''
  ), 'the model', 'g'), r.state_reason)`;
