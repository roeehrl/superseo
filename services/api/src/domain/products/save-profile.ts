/**
 * A new version of the profile, by the Learner's supervisor or by a person, and the answers to its questions.
 * Chapter 21 sections 2 and 26, chapter 19 section 6.
 */
import type { FactState } from '@superseo/api-contract/manifest/machines/fact';
import { type InputOf, refuse } from '@superseo/api-contract/ops';
import type contracts from '@superseo/api-contract/ops/main/product';
import type { ProductType } from '@superseo/api-contract/ops/main/product';
import { json } from '@superseo/db';
import { sql } from 'kysely';
import type { ReadContext, WriteContext } from '../../context.ts';
import { waits } from '../machines/default-for.ts';
import { raiseTask } from '../machines/raise-task.ts';
import { actOf, follow } from '../release/desk.ts';
import { runOfProduct } from '../runs/of-product.ts';
import { dataOf } from '../sources/index.ts';
import { markRead } from '../sources/store.ts';
import type { Product } from './find.ts';
import {
  alternativesOf,
  claimsOf,
  isAnswered,
  newestProfiles,
  type Profile,
  placesIn,
  questionsOf,
  type StoredClaim,
  type StoredQuestion,
  sourceIdsOf,
  writtenFromOf,
} from './profile.ts';

type Operations = (typeof contracts)['operations'];
export type SaveInput = InputOf<Operations['product.profile_save']>;

/** The statements and names that say the same, whatever their case, their spaces and their last point. */
const same = (text: string): string => text.trim().replaceAll(/\s+/g, ' ').replace(/\.$/, '').toLowerCase();

export const typeWords = (type: string): string => type.replaceAll('_', ' ');

/** What `facts` takes: a longer claim is no statement that a draft could make. */
const longestStatement = 1000;
const longestPlace = 500;

export const newestOf = async (ctx: ReadContext, productId: string): Promise<Profile | undefined> =>
  (await newestProfiles(ctx.trx, ctx.orgId, [productId])).get(productId);

export interface StatedFact {
  readonly id: string;
  readonly statement: string;
  readonly state: FactState;
}

/** The facts of the product and of the organization, by what they state. */
async function statedFacts(
  ctx: ReadContext,
  productId: string,
  states: readonly FactState[],
): Promise<Map<string, StatedFact>> {
  const rows = await ctx.trx
    .selectFrom('facts')
    .select(['id', 'statement', 'state'])
    .where('org_id', '=', ctx.orgId)
    .where((eb) => eb.or([eb('product_id', '=', productId), eb('product_id', 'is', null)]))
    .where('state', 'in', [...states])
    .execute();
  return new Map(rows.map((row) => [same(row.statement), { ...row, state: row.state as FactState }]));
}

/** Each claim is proposed as a fact, once. A person who took it out before is not asked again. */
async function proposeFacts(ctx: WriteContext, product: Product, claims: readonly StoredClaim[]) {
  const stated = await statedFacts(ctx, product.id, ['proposed', 'confirmed', 'rejected', 'retired']);
  let proposed = 0;
  for (const { claim, source_id, place, evidence } of claims) {
    if (claim.length > longestStatement || stated.has(same(claim))) continue;
    const where = (place || evidence?.source || 'The sources of the product').slice(0, longestPlace);
    const fact = dataOf(
      await ctx.call('fact.propose', {
        product_id: product.id,
        statement: claim,
        source: {
          ...(source_id == null ? {} : { source_id }),
          place: where,
          // It was read from a page or a file. What a person writes by hand rests on their own word.
          from_outside: evidence != null || ctx.caller.kind === 'platform_agent',
        },
      }),
    );
    stated.set(same(claim), fact);
    proposed += 1;
  }
  return proposed;
}

async function proposeAudiences(
  ctx: WriteContext,
  product: Product,
  audiences: NonNullable<SaveInput['audiences']>,
): Promise<number> {
  const rows = await ctx.trx
    .selectFrom('audiences')
    .select('name')
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', product.id)
    .execute();
  const named = new Set(rows.map(({ name }) => name.toLowerCase()));
  let proposed = 0;
  for (const { name, description, written_from } of audiences) {
    if (named.has(name.toLowerCase())) continue;
    dataOf(await ctx.call('audience.save', { product_id: product.id, name, description, written_from }));
    named.add(name.toLowerCase());
    proposed += 1;
  }
  return proposed;
}

/** The questions of the version before with the new ones behind them. What was asked before is not asked twice. */
async function questionsAfter(
  ctx: WriteContext,
  before: readonly StoredQuestion[],
  asked: NonNullable<SaveInput['questions']>,
): Promise<StoredQuestion[]> {
  const known = new Set(before.map(({ question }) => same(question)));
  const times = asked.length === 0 ? null : await waits.question(ctx.port);
  const added: StoredQuestion[] = [];
  for (const { question, claim, choices, place, evidence } of asked) {
    if (times === null || known.has(same(question))) continue;
    known.add(same(question));
    added.push({
      id: ctx.ids.next(),
      question,
      claim: claim || null,
      choices,
      place: place ?? null,
      evidence: evidence ?? null,
      ...times,
      answer: null,
      answered_at: null,
      answered_by: null,
      answered_via_login_id: null,
    });
  }
  return [...before, ...added];
}

/** The claims with the sources that the product has. A place that names no source of it stands alone. */
async function storedClaims(
  ctx: ReadContext,
  productId: string,
  claims: NonNullable<SaveInput['claims']>,
): Promise<StoredClaim[]> {
  const known = await sourceIdsOf(ctx, productId);
  return claims.map(({ claim, source_id, place, evidence }) => ({
    claim,
    source_id: source_id !== null && known.has(source_id) ? source_id : null,
    place: place || null,
    evidence: evidence ?? null,
  }));
}

async function checkRun(ctx: ReadContext, productId: string, runId: string | undefined): Promise<void> {
  if (runId === undefined) return;
  if (ctx.caller.kind !== 'platform_agent') {
    throw refuse.invalid('run_id', "Only the platform's own agents save the result of a run.");
  }
  await runOfProduct(ctx, runId, productId);
}

/** A profile comes from the sources, so one that was never read has none to save. */
function mustHaveBeenRead(ctx: ReadContext, product: Product): void {
  if (product.state === 'registered') {
    throw refuse.state('registered', 'Its sources are read first.', 'product.learn');
  }
  if (product.state === 'learning' && ctx.caller.kind !== 'platform_agent') {
    throw refuse.state('learning', 'The Learner is reading its sources. Change what it proposes.', 'run.get');
  }
}

export const confirmTask = { kind: 'outreach.audience' } as const;

/**
 * Past the first profile the state of a product does not move back, so a task asks the person to confirm the new
 * version. No kind of chapter 27 section 21 is a profile's own: this is the one whose work is to say who the
 * product is for.
 */
async function askToConfirm(ctx: WriteContext, product: Product, version: number): Promise<string | null> {
  const raised = await raiseTask(ctx.port, {
    product_id: product.id,
    kind: confirmTask.kind,
    title: `Confirm the new profile of ${product.name}`,
    reason: `The sources were read again. Version ${version} waits for a yes, and the confirmed one holds until then`,
    record: { kind: 'product', id: product.id },
  });
  return raised ?? (await openConfirmTasks(ctx, product.id))[0] ?? null;
}

async function openConfirmTasks(ctx: ReadContext, productId: string): Promise<string[]> {
  const rows = await ctx.trx
    .selectFrom('tasks')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', productId)
    .where('record_kind', '=', 'product')
    .where('record_id', '=', productId)
    .where('kind', '=', confirmTask.kind)
    .where('state', '=', 'needs_person')
    .orderBy('created_at')
    .execute();
  return rows.map(({ id }) => id);
}

/** What the task asked for was done. */
export async function closeConfirmTasks(ctx: WriteContext, productId: string): Promise<void> {
  for (const id of await openConfirmTasks(ctx, productId)) {
    await follow(actOf(ctx.port), 'tasks', id, { from: ['needs_person'], to: 'done', event: 'task.done' });
  }
}

const contentFields = [
  'one_line',
  'one_line_from',
  'description',
  'description_from',
  'proposed_type',
  'type_reasons',
  'name_is_ambiguous',
  'pricing',
  'surfaces',
  'traits',
  'claims',
  'gaps',
  'alternatives',
  'questions',
  'confidence',
] as const;

function contentOf(row: Profile) {
  return {
    one_line: row.one_line,
    one_line_from: writtenFromOf(row.one_line_from) as readonly unknown[],
    description: row.description,
    description_from: writtenFromOf(row.description_from) as readonly unknown[],
    proposed_type: row.proposed_type as ProductType | null,
    type_reasons: row.type_reasons,
    name_is_ambiguous: row.name_is_ambiguous,
    pricing: row.pricing,
    surfaces: row.surfaces,
    traits: row.traits,
    claims: claimsOf(row) as readonly unknown[],
    gaps: row.gaps as readonly unknown[],
    alternatives: alternativesOf(row) as readonly unknown[],
    questions: questionsOf(row) as readonly unknown[],
    confidence: row.confidence === null ? null : Number(row.confidence),
  };
}

const empty: ReturnType<typeof contentOf> = {
  one_line: '',
  one_line_from: [],
  description: '',
  description_from: [],
  proposed_type: null,
  type_reasons: '',
  name_is_ambiguous: false,
  pricing: '',
  surfaces: [],
  traits: [],
  claims: [],
  gaps: [],
  alternatives: [],
  questions: [],
  confidence: null,
};

const reasonsWith = (reasons: string | undefined, other: string | null | undefined): string | undefined =>
  other == null ? reasons : `${reasons ?? ''} The second likeliest type is ${typeWords(other)}.`.trim();

export interface SavedProfile {
  readonly profile: Profile;
  readonly facts: number;
  readonly audiences: number;
  readonly task_id: string | null;
}

export async function saveProfile(
  ctx: WriteContext,
  product: Product,
  input: SaveInput,
): Promise<SavedProfile> {
  mustHaveBeenRead(ctx, product);
  await checkRun(ctx, product.id, input.run_id);
  const before = await newestOf(ctx, product.id);
  const old = before === undefined ? empty : contentOf(before);
  const claims = input.claims === undefined ? undefined : await storedClaims(ctx, product.id, input.claims);
  /** The places of a text: those that are given, none for a new wording without one, or those it had. */
  const readAt = async (field: 'one_line' | 'description') => {
    const from = input[`${field}_from`];
    if (from !== undefined) return placesIn(ctx, product.id, from);
    return input[field] === undefined || input[field] === old[field] ? undefined : [];
  };
  const given = {
    one_line: input.one_line,
    one_line_from: await readAt('one_line'),
    description: input.description,
    description_from: await readAt('description'),
    proposed_type: input.proposed_type,
    type_reasons: reasonsWith(input.type_reasons, input.other_type),
    name_is_ambiguous: input.name_is_ambiguous,
    pricing: input.pricing,
    surfaces: input.surfaces,
    traits: input.traits,
    claims,
    gaps: input.gaps,
    alternatives: input.alternatives,
    questions:
      input.questions === undefined
        ? undefined
        : await questionsAfter(ctx, before === undefined ? [] : questionsOf(before), input.questions),
    confidence: input.confidence,
  };
  if (Object.values(given).every((value) => value === undefined) && input.audiences === undefined) {
    throw refuse.invalid('one_line', 'Give what changes, such as one_line or description.');
  }
  const next = {
    ...old,
    ...Object.fromEntries(Object.entries(given).filter(([, value]) => value !== undefined)),
  } as typeof old;
  if (next.one_line === '')
    throw refuse.invalid('one_line', 'The first version says in one line what it is.');
  const changed = contentFields.filter((field) => JSON.stringify(next[field]) !== JSON.stringify(old[field]));

  const isAgent = ctx.caller.kind === 'platform_agent';
  let profile = before;
  // The Learner's reading is a version of its own, whatever it found. A person's is one when it says something new.
  if (profile === undefined || changed.length > 0 || isAgent) {
    profile = await ctx.trx
      .insertInto('product_profile')
      .values({
        org_id: ctx.orgId,
        product_id: product.id,
        version: (before?.version ?? 0) + 1,
        ...next,
        surfaces: [...next.surfaces],
        traits: [...next.traits],
        one_line_from: json(next.one_line_from as never),
        description_from: json(next.description_from as never),
        claims: json(next.claims as never),
        gaps: json(next.gaps as never),
        alternatives: json(next.alternatives as never),
        questions: json(next.questions as never),
        run_id: input.run_id ?? ctx.who.run_id,
        saved_by: ctx.who.membership_id,
        saved_via_login_id: ctx.who.login_id,
      })
      .returningAll()
      .executeTakeFirstOrThrow();
  }
  const facts = claims === undefined ? 0 : await proposeFacts(ctx, product, claims);
  const audiences = await proposeAudiences(ctx, product, input.audiences ?? []);
  if (profile === before && facts + audiences === 0) ctx.unchanged();

  let taskId: string | null = null;
  if (product.state === 'learning') {
    await ctx.transition({ table: 'products', id: product.id, from: ['learning'], to: 'profile_proposed' });
  } else if (isAgent && product.state !== 'profile_proposed') {
    taskId = await askToConfirm(ctx, product, profile.version);
  }
  const known = await sourceIdsOf(ctx, product.id);
  const readIds =
    input.sources_read === undefined ? [] : [...new Set(input.sources_read.filter((id) => known.has(id)))];
  if (readIds.length > 0) {
    const citedPlacesBySource = new Map<string, Set<string>>();
    const addPlace = (entry: unknown) => {
      if (typeof entry !== 'object' || entry === null) return;
      const sourceId = (entry as { source_id?: unknown }).source_id;
      const place = (entry as { place?: unknown }).place;
      if (typeof sourceId !== 'string' || typeof place !== 'string' || place.trim() === '') return;
      const set = citedPlacesBySource.get(sourceId) ?? new Set<string>();
      set.add(place.trim().toLowerCase());
      citedPlacesBySource.set(sourceId, set);
    };
    for (const one of next.one_line_from) addPlace(one);
    for (const one of next.description_from) addPlace(one);
    for (const claim of next.claims) addPlace(claim);

    const logCounts = await sql<{ record_id: string; read_count: number }>`
      select record_id::text as record_id, count(distinct subject)::int as read_count
      from access_log
      where org_id = ${ctx.orgId}::uuid
        and record_kind = 'product_source'
        and record_id = any(${readIds}::uuid[])
      group by record_id`.execute(ctx.trx);
    const byLog = new Map(logCounts.rows.map((row) => [row.record_id, Number(row.read_count)]));

    for (const id of readIds) {
      const byLogCount = byLog.get(id) ?? 0;
      const count = Math.max(1, byLogCount > 0 ? byLogCount : (citedPlacesBySource.get(id)?.size ?? 0));
      await markRead(ctx, id, { state: 'read', learned: { readings: count } });
    }
  }
  ctx.audit({
    details: {
      version: profile.version,
      changed,
      facts_proposed: facts,
      audiences_proposed: audiences,
      // A source that was removed while it was read is left out, as in the claims.
      ...(input.sources_read === undefined ? {} : { sources_read: readIds }),
      ...(input.not_read === undefined ? {} : { sources_not_read: input.not_read.length }),
    },
  });
  return { profile, facts, audiences, task_id: taskId };
}

/** Writes the answer into the newest version. The question closes; what it held out may be said from now on. */
export async function answerQuestion(
  ctx: WriteContext,
  product: Product,
  given: { readonly question_id: string; readonly answer: string; readonly fact?: string | undefined },
): Promise<{ question: StoredQuestion; fact: StatedFact | null; still_open: number }> {
  const profile = await newestOf(ctx, product.id);
  const questions = profile === undefined ? [] : questionsOf(profile);
  const asked = questions.find(({ id }) => id === given.question_id);
  if (profile === undefined || asked === undefined) throw refuse.notFound('question');
  if (isAnswered(asked)) {
    throw refuse.state(
      'answered',
      'What it settled is on the fact sheet, and is changed there.',
      'fact.list',
    );
  }
  const question: StoredQuestion = {
    ...asked,
    answer: given.answer,
    answered_at: ctx.now.toISOString(),
    answered_by: ctx.who.membership_id,
    answered_via_login_id: ctx.who.login_id,
  };
  const after = questions.map((one) => (one.id === question.id ? question : one));
  await ctx.trx
    .updateTable('product_profile')
    .set({ questions: json(after as never) })
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', profile.id)
    .execute();
  let fact: StatedFact | null = null;
  if (given.fact !== undefined) {
    fact = (await statedFacts(ctx, product.id, ['proposed', 'confirmed'])).get(same(given.fact)) ?? null;
    if (fact === null) {
      const place = `The answer to "${asked.question}"`.slice(0, longestPlace);
      const { id, statement, state } = dataOf(
        await ctx.call('fact.propose', { product_id: product.id, statement: given.fact, source: { place } }),
      );
      fact = { id, statement, state };
    }
  }
  ctx.audit({ details: { question_id: question.id, version: profile.version, fact_id: fact?.id ?? null } });
  return { question, fact, still_open: after.filter((one) => !isAnswered(one)).length };
}
