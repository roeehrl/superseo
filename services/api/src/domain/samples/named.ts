/** The products that the answers name, and what a person says of them. Chapter 10 sections 5.2 and 7.1. */
import type { MainData, MainInput } from '@superseo/api-contract/ops';
import { refuse } from '@superseo/api-contract/ops';
import { sql } from 'kysely';
import { actorsOf } from '../../actors.ts';
import type { ReadContext, WriteContext } from '../../context.ts';
import { answersOf, compareFigures, figureOf, type Hits, inScope, method, type Scope } from './figure.ts';
import { cursorOf, placeOf } from './prompts.ts';
import { type Reading, readReadings, type Stance, withNames } from './readings.ts';
import { findProduct, productToChange, readVersions } from './set.ts';
import { brokenBetween, countedAs, findNamed, lastDayIn, marksOf, type NamedProduct } from './share.ts';
import { isCited, readCiting } from './sources.ts';
import { roundsOf, showWindow, windowAsked } from './window.ts';

type Listed = MainData<'sample.named_list'>;
type Updated = MainData<'sample.named_update'>;
type ShownNamed = Updated['product'];

async function showNamed(ctx: ReadContext, rows: readonly NamedProduct[]): Promise<ShownNamed[]> {
  const named = await actorsOf(
    ctx,
    rows.map((row) => ({ by: row.confirmed_by, via: row.confirmed_via_login_id })),
  );
  return rows.map((row) => ({
    id: row.id,
    product_id: row.product_id,
    name: row.name,
    aliases: row.aliases,
    is_ours: row.is_ours,
    is_competitor: row.is_competitor,
    confirmed_at: row.confirmed_at?.toISOString() ?? null,
    confirmed_by: named({ by: row.confirmed_by, via: row.confirmed_via_login_id }),
    first_seen_at: row.created_at.toISOString(),
  }));
}

const isKind: Readonly<Record<string, (row: NamedProduct) => boolean>> = {
  ours: ({ is_ours }) => is_ours,
  competitor: ({ is_competitor }) => is_competitor,
  other: (row) => !row.is_ours && !row.is_competitor && row.confirmed_at !== null,
  unconfirmed: (row) => !row.is_ours && row.confirmed_at === null,
};

/** Letters and digits alone, so that "Plan Check" and `plan-check.com` are the same word. */
const letters = (text: string): string => text.toLowerCase().replaceAll(/[^\p{L}\p{N}]/gu, '');
/** A shorter name would be found in the addresses of others. */
const shortestName = 4;

/** Whether a cited page is on the product's own site. Nothing records whose site a page is on, but its name does. */
function isOnSiteOf(row: NamedProduct, source: { kind: string; host: string }): boolean {
  if (row.is_ours) return source.kind === 'own_page';
  if (source.kind !== 'other_product') return false;
  const host = letters(source.host);
  return [row.name, ...row.aliases]
    .map(letters)
    .some((name) => name.length >= shortestName && host.includes(name));
}

export async function listNamed(ctx: ReadContext, input: MainInput<'sample.named_list'>): Promise<Listed> {
  const product = await findProduct(ctx, input.product_id);
  const { setting } = await readVersions(ctx, product.id, input.setting);
  const spans = await roundsOf(ctx, product.id, setting, windowAsked(input.window));
  const of = { product_id: product.id, setting };
  const now = await readReadings(ctx, { ...of, rounds: spans.now });
  const before = await readReadings(ctx, { ...of, rounds: spans.before });
  const marks = await marksOf(ctx, product.id, spans);
  const engine = input.engine ?? null;
  const scope: Scope = { engine, by: 'consumer', is_one_prompt: false };
  const own = now.filter(inScope(scope));
  const words = input.search?.toLowerCase();
  const rows = await ctx.trx
    .selectFrom('named_products')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', product.id)
    .execute();
  // The answers that a count is taken over: those of the plain match, and those that the reader has read.
  const cellsIn = (readings: readonly Reading[]) => {
    const { good } = figureOf(readings, answersOf, scope);
    return good.length > 0 ? good : readings.filter(inScope(scope));
  };
  const matched = cellsIn(now);
  const listed = cellsIn(now.map(withNames));
  const countOf = (row: NamedProduct): number =>
    (row.is_ours ? matched : listed).reduce((sum, one) => sum + countedAs(product, row).hits(one), 0);
  const all = rows
    .filter(
      (row) =>
        (input.is === undefined || isKind[input.is]?.(row) === true) &&
        (words === undefined ||
          [row.name, ...row.aliases].some((name) => name.toLowerCase().includes(words))),
    )
    .map((row) => ({ row, count: countOf(row) }))
    .sort(
      (a, b) => b.count - a.count || a.row.name.localeCompare(b.row.name) || a.row.id.localeCompare(b.row.id),
    );
  const start = placeOf(input.cursor);
  const limit = input.limit ?? 50;
  const shown = all.slice(start, start + limit).map(({ row }) => row);
  const bySource = await readCiting(ctx, { ...of, rounds: spans.now }, 'id');
  const cited = [...bySource.keys()].filter((id) => isCited({ bySource, readings: now, scope }, id));
  const pages =
    cited.length === 0
      ? []
      : await ctx.trx
          .selectFrom('cited_sources')
          .select(['kind', 'host'])
          .where('org_id', '=', ctx.orgId)
          .where('id', 'in', cited)
          .execute();
  const compared = (hits: Hits, metric: string, base: (reading: Reading) => Reading) => {
    const figure = figureOf(now.map(base), hits, scope);
    const broken = brokenBetween(marks, spans, { metric, product_id: product.id, engine });
    return {
      ...figure.shown,
      ...compareFigures(figure, figureOf(before.map(base), hits, scope), broken, scope),
    };
  };
  const fields = await showNamed(ctx, shown);
  return {
    items: shown.flatMap((row, at) => {
      const field = fields[at];
      if (field === undefined) return [];
      const counted = countedAs(product, row);
      const ofStance = (stance: Stance) =>
        own.reduce((sum, { products }) => sum + (products[row.id]?.stances[stance] ?? 0), 0);
      return [
        {
          ...field,
          ...compared(counted.hits, counted.metric, counted.base),
          named_first: figureOf(now.map(withNames), counted.first, scope).shown,
          stances: {
            recommended: ofStance('recommended'),
            listed: ofStance('listed'),
            in_passing: ofStance('in_passing'),
            advised_against: ofStance('advised_against'),
          },
          cited_pages: pages.filter((page) => isOnSiteOf(row, page)).length,
        },
      ];
    }),
    next_cursor: start + limit < all.length ? cursorOf(start + limit) : null,
    total: all.length,
    window: showWindow(spans.now, lastDayIn(own)),
    method,
    no_product: compared(({ no_product }) => no_product, 'answers.named', withNames),
    names_not_read: own.reduce((sum, one) => sum + one.names_not_read, 0),
  };
}

const about = (row: NamedProduct) => ({
  kind: 'named_product',
  id: row.id,
  name: row.name,
  product_id: row.product_id,
});

const saidBy = (ctx: WriteContext) => ({
  confirmed_at: ctx.now,
  confirmed_by: ctx.who.membership_id,
  confirmed_via_login_id: ctx.who.login_id,
});

const save = (ctx: WriteContext, id: string, set: Partial<Omit<NamedProduct, 'id' | 'org_id'>>) =>
  ctx.trx
    .updateTable('named_products')
    .set(set)
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .returningAll()
    .executeTakeFirstOrThrow();

async function say(ctx: WriteContext, row: NamedProduct, isCompetitor: boolean): Promise<NamedProduct> {
  if (row.is_ours && isCompetitor) {
    throw refuse.invalid('is_competitor', 'It is a name of the product itself.');
  }
  if (row.is_competitor === isCompetitor && row.confirmed_at !== null) {
    ctx.unchanged();
    return row;
  }
  const saved = await save(ctx, row.id, { is_competitor: isCompetitor, ...saidBy(ctx) });
  ctx.record(about(saved));
  return saved;
}

/** The other spellings of a name, without the name and each once. */
function spellings(name: string, all: readonly string[]): string[] {
  const seen = new Set([name.toLowerCase()]);
  return all.filter((one) => {
    const key = one.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Every answer that named the one names the other from now on, once and at the earlier of the two places. */
async function moveMentions(ctx: WriteContext, from: NamedProduct, to: NamedProduct): Promise<number> {
  const { rows } = await sql<{ count: number }>`select count(*)::integer as count from answer_mentions
    where org_id = ${ctx.orgId} and named_product_id = ${from.id}`.execute(ctx.trx);
  await sql`delete from answer_mentions m using answer_mentions other
    where m.org_id = ${ctx.orgId} and other.org_id = m.org_id and other.sample_id = m.sample_id
      and m.named_product_id in (${from.id}, ${to.id}) and other.named_product_id in (${from.id}, ${to.id})
      and other.id <> m.id and other."order" < m."order"`.execute(ctx.trx);
  await sql`update answer_mentions set named_product_id = ${to.id}
    where org_id = ${ctx.orgId} and named_product_id = ${from.id}`.execute(ctx.trx);
  if (to.is_ours) {
    // The answers that named only the other spelling name the product now, because a person says so.
    await sql`update samples s set named = true, named_first = m."order" = 1, named_by = 'person'
      from answer_mentions m where s.org_id = ${ctx.orgId} and s.product_id = ${to.product_id}
        and m.org_id = s.org_id and m.sample_id = s.id and m.sampled_at = s.sampled_at
        and m.named_product_id = ${to.id} and s.state = 'ok'
        and (s.named is not true or s.named_first is distinct from (m."order" = 1))`.execute(ctx.trx);
  }
  return rows[0]?.count ?? 0;
}

export async function updateNamed(
  ctx: WriteContext,
  input: MainInput<'sample.named_update'>,
): Promise<Updated> {
  const { named_product_id: id, is_competitor: isCompetitor, merge_into: intoId } = input;
  if ((isCompetitor === undefined) === (intoId === undefined)) {
    throw refuse.invalid(
      'is_competitor',
      'Say either whether it is a competitor, or which name it is another of.',
    );
  }
  if (intoId === id) throw refuse.invalid('merge_into', 'It is the same name.');
  // Both rows in one order, so that two merges the other way round do not wait for each other.
  const locked = new Map<string, NamedProduct>();
  for (const one of [id, ...(intoId === undefined ? [] : [intoId])].sort()) {
    locked.set(one, await findNamed(ctx, one, true));
  }
  const row = locked.get(id);
  if (row === undefined) throw refuse.notFound('named product');
  await productToChange(ctx, row.product_id);
  const into = intoId === undefined ? undefined : locked.get(intoId);
  let merged: Updated['merged'] = null;
  let kept = row;
  if (into === undefined) {
    kept = await say(ctx, row, isCompetitor === true);
  } else {
    if (into.product_id !== row.product_id) {
      throw refuse.invalid('merge_into', 'It was named in the answers of another product.');
    }
    if (row.is_ours && !into.is_ours) {
      throw refuse.invalid('merge_into', "Merge the other name into the product's own, and not the reverse.");
    }
    merged = { id: row.id, name: row.name, answers: await moveMentions(ctx, row, into) };
    await ctx.trx
      .deleteFrom('named_products')
      .where('org_id', '=', ctx.orgId)
      .where('id', '=', row.id)
      .execute();
    kept = await save(ctx, into.id, {
      aliases: spellings(into.name, [...into.aliases, row.name, ...row.aliases]),
      is_competitor: !into.is_ours && (into.is_competitor || row.is_competitor),
      ...(into.confirmed_at === null ? saidBy(ctx) : {}),
    });
    ctx.record(about(kept));
    ctx.audit({ details: { merged_id: row.id, answers: merged.answers } });
  }
  const [product] = await showNamed(ctx, [kept]);
  if (product === undefined) throw new Error('One product is shown for one');
  return { product, merged };
}
