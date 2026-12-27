/**
 * Reads one stored answer: the plain match first, and then the reader. Chapter 10 section 5.2. The match is written
 * before the model is asked, so that a clear answer is counted whatever becomes of the call. What a person decided is
 * never written over.
 */
import { ModelError } from '@superseo/api-contract/ports';
import type { Samples } from '@superseo/db';
import { type Selectable, sql } from 'kysely';
import type { JobContext } from '../context.ts';
import { GiveUpError, type Later, later } from '../define.ts';
import { HeldError, heldBy } from '../gate.ts';
import { settleAnswersEngineNames } from '../mechanism_checks.ts';
import { matchOwn, type Names, placeOfName, plain, standsIn } from './names.ts';
import { type ReaderForm, readerAsk, readerVersion } from './reader.ts';
import { holdRound, hour, type OrgCall, orgOf, settle } from './rounds.ts';

export interface AnswerOf {
  readonly org_id: string;
  readonly sample_id: string;
}
type Sample = Selectable<Samples>;
interface Known {
  readonly id: string;
  readonly name: string;
  readonly aliases: readonly string[];
  readonly is_ours: boolean;
}

const factsMost = 200;
const nameLongest = 200;
const quoteLongest = 1_000;
/** An answer that no reader took for a week is left as "not yet read". */
const patienceMs = 7 * 24 * hour;

const findSample = (call: OrgCall, { sample_id }: AnswerOf): Promise<Sample | undefined> =>
  call.trx
    .selectFrom('samples')
    .selectAll()
    .where('org_id', '=', orgOf(call))
    .where('id', '=', sample_id)
    .where('kind', '=', 'ai_answer')
    .forUpdate()
    .executeTakeFirst();

const knownProducts = (call: OrgCall, productId: string): Promise<Known[]> =>
  call.trx
    .selectFrom('named_products')
    .select(['id', 'name', 'aliases', 'is_ours'])
    .where('org_id', '=', orgOf(call))
    .where('product_id', '=', productId)
    .orderBy('created_at')
    .orderBy('id')
    .execute();

/** The product as an answer can name it, with its public facts. */
async function readWorld(call: OrgCall, productId: string) {
  const org_id = orgOf(call);
  const today = call.clock.now().toISOString().slice(0, 10);
  const product = await call.trx
    .selectFrom('products')
    .select('name')
    .where('org_id', '=', org_id)
    .where('id', '=', productId)
    .executeTakeFirstOrThrow();
  const profile = await call.trx
    .selectFrom('product_profile')
    .select('name_is_ambiguous')
    .where('org_id', '=', org_id)
    .where('product_id', '=', productId)
    // The one that a person confirmed, and before there is one what the Learner proposes.
    .orderBy(sql`state = 'confirmed'`, 'desc')
    .orderBy('version', 'desc')
    .limit(1)
    .executeTakeFirst();
  const spellings = await call.trx
    .selectFrom('name_rules')
    .select('spelling')
    .where('org_id', '=', org_id)
    .where('kind', '=', 'own_name')
    .where((eb) => eb.or([eb('product_id', 'is', null), eb('product_id', '=', productId)]))
    .orderBy('spelling')
    .execute();
  const facts = await call.trx
    .selectFrom('facts')
    .select('statement')
    .where('org_id', '=', org_id)
    .where('state', '=', 'confirmed')
    .where('is_public', '=', true)
    .where((eb) => eb.or([eb('product_id', 'is', null), eb('product_id', '=', productId)]))
    .where((eb) => eb.or([eb('valid_until', 'is', null), eb('valid_until', '>=', today)]))
    .orderBy('created_at')
    .limit(factsMost)
    .execute();
  const known = await knownProducts(call, productId);
  const ours = known.filter(({ is_ours }) => is_ours);
  const names: Names = {
    own: [
      ...new Set([
        product.name,
        ...spellings.map(({ spelling }) => spelling),
        ...ours.flatMap(({ name, aliases }) => [name, ...aliases]),
      ]),
    ],
    others: known.filter(({ is_ours }) => !is_ours).flatMap(({ name, aliases }) => [name, ...aliases]),
    is_ambiguous: profile?.name_is_ambiguous ?? false,
  };
  return { product_name: product.name, names, facts: facts.map(({ statement }) => statement) };
}

async function textOf(ctx: JobContext, key: string | null): Promise<string> {
  const file = key === null ? null : await ctx.ports.files.get(key);
  if (file === null) throw new GiveUpError('The text of the answer is not in the file store');
  const parts: Uint8Array[] = [];
  for await (const part of file.body) parts.push(part);
  return Buffer.concat(parts).toString('utf8');
}

/** A stranger's product that has our name waits under this one. A name stands once in the list, and there it is ours. */
const strangersName = (name: string): string => `${name} (another product)`;

/**
 * The product of an answer's name. One that nobody has seen before is kept as unconfirmed. What the reader says is not
 * ours never lands on our own row, whatever it is called.
 */
async function rowFor(
  call: OrgCall,
  productId: string,
  { name: said, is_ours }: Pick<Mention, 'name' | 'is_ours'>,
  own: readonly string[],
): Promise<string> {
  const known = await knownProducts(call, productId);
  const hasOurName = !is_ours && own.some((one) => plain(one) === plain(said));
  const name = hasOurName ? strangersName(said) : said;
  const wanted = plain(name);
  const found = is_ours
    ? known.find((one) => one.is_ours)
    : known.find((one) => !one.is_ours && [one.name, ...one.aliases].some((own) => plain(own) === wanted));
  if (found !== undefined) return found.id;
  const row = await call.trx
    .insertInto('named_products')
    .values({ org_id: orgOf(call), product_id: productId, name, is_ours })
    .onConflict((conflict) =>
      conflict.expression(sql`org_id, product_id, lower(name)`).doUpdateSet({ updated_at: call.clock.now() }),
    )
    .returning('id')
    .executeTakeFirstOrThrow();
  return row.id;
}

interface Mention {
  readonly name: string;
  readonly is_ours: boolean;
  readonly at: number;
  readonly stance: string;
  readonly described: string | null;
  readonly quote: string;
}

/** What the form says and the answer bears out: a name that is not in the text was not named in it. */
export function mentionsIn(
  text: string,
  { products }: ReaderForm,
  { names, match }: { readonly names: Names; readonly match: 'yes' | 'no' | 'unclear' },
): Mention[] {
  const mine = names.own.map(plain);
  const found = products.flatMap((one): Mention[] => {
    const name = one.name.replace(/\s+/g, ' ').trim();
    if (name === '' || name.length > nameLongest || !standsIn(name, text)) return [];
    // A clear match of the first pass stands, whichever way it fell.
    const is_ours = match !== 'no' && (one.is_ours || (match === 'yes' && mine.includes(plain(name))));
    const own = is_ours ? placeOfName(text, [name, ...names.own]) : placeOfName(text, [name]);
    return [
      {
        name,
        is_ours,
        // One whose signs differ from those in the text keeps the place that the reader gave it, after the others.
        at: own === -1 ? Number.POSITIVE_INFINITY : own,
        stance: one.stance,
        described: is_ours ? one.described : null,
        quote: standsIn(one.quote, text) ? one.quote.trim().slice(0, quoteLongest) : '',
      },
    ];
  });
  return found.sort((a, b) => (a.at === b.at ? 0 : a.at - b.at));
}

/** The match, written before anybody is asked. Null: there is nothing left to read. */
async function firstPass(ctx: JobContext, call: OrgCall, of: AnswerOf, text: string) {
  const sample = await findSample(call, of);
  if (sample === undefined || sample.state !== 'ok' || sample.reader_version !== null) return null;
  const world = await readWorld(call, sample.product_id);
  const match = matchOwn(text, world.names);
  const byPerson = sample.named_by === 'person';
  const isEmpty = text.trim() === '';
  if ((match !== 'unclear' && !byPerson) || isEmpty) {
    await call.trx
      .updateTable('samples')
      .set({
        ...(byPerson ? {} : { named: match === 'yes', named_by: 'match' }),
        // An answer with no words names nobody, and no reader is needed to say so.
        ...(isEmpty ? { named_first: false, reader_version: readerVersion } : {}),
      })
      .where('org_id', '=', of.org_id)
      .where('id', '=', sample.id)
      .execute();
  }
  if (isEmpty) {
    await afterReading(call, sample);
    return null;
  }
  return { sample, world, match, held: await heldBy(call.trx, of.org_id, ctx.hard, { agents: true }) };
}

/** The shares are computed again, and a round that waits for its last reading is closed. */
async function afterReading(call: OrgCall, { round_id }: Sample): Promise<void> {
  const round = round_id === null ? undefined : await holdRound(call, round_id);
  if (round !== undefined) await settle(call, round);
}

/** The reader says otherwise than a clear match: it left our product out, or found it where its name does not stand. */
const disagrees = (
  text: string,
  { products }: ReaderForm,
  match: 'yes' | 'no' | 'unclear',
  isRead: boolean,
): boolean =>
  match === 'yes'
    ? !isRead
    : match === 'no' && products.some(({ name, is_ours }) => is_ours && standsIn(name, text));

async function secondPass(
  call: OrgCall,
  of: AnswerOf,
  given: {
    readonly text: string;
    readonly names: Names;
    readonly match: 'yes' | 'no' | 'unclear';
    readonly form: ReaderForm;
    readonly cost_micros: number;
  },
): Promise<void> {
  const { text, names, match, form, cost_micros } = given;
  const sample = await findSample(call, of);
  if (sample === undefined || sample.reader_version !== null) return;
  const mentions = mentionsIn(text, form, { names, match });
  // Two answers that name one new product at once would both add it.
  await sql`select pg_advisory_xact_lock(hashtextextended(${`named_products:${sample.product_id}`}, 0))`.execute(
    call.trx,
  );
  const rows: { id: string; one: Mention }[] = [];
  for (const one of mentions) {
    const id = await rowFor(call, sample.product_id, one, names.own);
    if (!rows.some((row) => row.id === id)) rows.push({ id, one });
  }
  if (rows.length > 0) {
    await call.trx
      .insertInto('answer_mentions')
      .values(
        rows.map(({ id, one: { stance, described, quote } }, at) => ({
          org_id: of.org_id,
          product_id: sample.product_id,
          sample_id: sample.id,
          sampled_at: sample.sampled_at,
          named_product_id: id,
          order: at + 1,
          stance,
          described,
          quote,
        })),
      )
      .execute();
  }
  const isRead = rows.some(({ one }) => one.is_ours);
  const named = sample.named_by === 'person' ? sample.named : match === 'unclear' ? isRead : match === 'yes';
  const [first] = mentions;
  const own = isRead ? undefined : placeOfName(text, names.own);
  const isFirst = first === undefined || first.is_ours || (own !== undefined && own !== -1 && own < first.at);
  await call.trx
    .updateTable('samples')
    .set({
      named,
      named_first: named === true && isFirst,
      reader_version: readerVersion,
      // Pass 1 stands, and somebody has to look: chapter 10 sections 5.2 and 12.
      flagged: disagrees(text, form, match, isRead) || form.not_on_fact_sheet.length > 0,
      cost_micros: Number(sample.cost_micros) + cost_micros,
      ...(sample.named_by === null ? { named_by: 'reader' } : {}),
    })
    .where('org_id', '=', of.org_id)
    .where('id', '=', sample.id)
    .execute();
  if (named === true && sample.prompt_id !== null) {
    await settleAnswersEngineNames(
      { ...call, orgId: of.org_id },
      {
        product_id: sample.product_id,
        sample_id: sample.id,
        prompt_id: sample.prompt_id,
        engine: sample.engine,
      },
    );
  }
  await afterReading(call, sample);
}

export async function readAnswer(ctx: JobContext, of: AnswerOf): Promise<Later | undefined> {
  const stored = await ctx.inOrg(of.org_id, (call) => findSample(call, of));
  if (stored === undefined || stored.state !== 'ok' || stored.reader_version !== null) return undefined;
  const text = await textOf(ctx, stored.raw);
  const begun = await ctx.inOrg(of.org_id, (call) => firstPass(ctx, call, of, text));
  if (begun === null) return undefined;
  const { sample, world, match, held } = begun;
  if (held !== null) throw new HeldError(held);

  const now = ctx.clock.now();
  const { product_name, names, facts } = world;
  try {
    const { output, cost_micros } = await ctx.ports.model.ask(
      readerAsk({
        org_id: of.org_id,
        product_id: sample.product_id,
        product_name,
        own: names.own,
        is_ambiguous: names.is_ambiguous,
        facts,
        answer: { text, source: `sample:${sample.id}`, read_at: sample.asked_at ?? sample.sampled_at },
        now,
      }),
    );
    await ctx.inOrg(of.org_id, (call) =>
      secondPass(call, of, { text, names, match, form: output, cost_micros }),
    );
    if (output.not_on_fact_sheet.length > 0) {
      ctx.log.info(
        { sample_id: sample.id, statements: output.not_on_fact_sheet.length },
        'An answer says of the product what no fact says',
      );
    }
    return undefined;
  } catch (error) {
    if (!(error instanceof ModelError)) throw error;
    const { kind, message } = error;
    // No new try mends these. A clear match stands, and an unclear answer stays "not yet read".
    if (kind === 'refused' || kind === 'too_long' || kind === 'bad_request') throw new GiveUpError(message);
    if (kind === 'rate_limited' || kind === 'overloaded') {
      return later(new Date(now.getTime() + 10 * 60_000), `The reader cannot be asked now: ${kind}`);
    }
    if (kind === 'budget' || kind === 'auth' || kind === 'no_route') {
      const asked = sample.asked_at ?? sample.sampled_at;
      if (now.getTime() - asked.getTime() > patienceMs) throw new GiveUpError(message);
      return later(new Date(now.getTime() + hour), `The reader cannot be asked now: ${kind}`);
    }
    throw error;
  }
}

/** The names that a cited page is searched for: the same ones as an answer. */
export const productNames = async (call: OrgCall, productId: string): Promise<Names> =>
  (await readWorld(call, productId)).names;
