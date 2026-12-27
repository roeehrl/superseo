/** The one act that confirms a profile with its type, its audiences, its facts and its never-say entries. 21 §2. */
import { createHash } from 'node:crypto';
import { agentType } from '@superseo/api-contract/manifest/agents';
import { type InputOf, refuse } from '@superseo/api-contract/ops';
import type contracts from '@superseo/api-contract/ops/main/product';
import type { ReadContext, WriteContext } from '../../context.ts';
import { dollars } from '../samples/index.ts';
import { dataOf, enginesOf } from '../sources/index.ts';
import { confirmAudience } from './audiences.ts';
import { type Product, some } from './find.ts';
import { isAnswered, type Profile, questionsOf } from './profile.ts';
import { closeConfirmTasks, newestOf, typeWords } from './save-profile.ts';

type Operations = (typeof contracts)['operations'];
export type ConfirmInput = InputOf<Operations['product.profile_confirm']>;

const takenOut = 'Taken out when the profile was confirmed';

export interface ToConfirm {
  readonly profile: Profile;
  readonly type: string;
  readonly audiences: readonly string[];
  readonly facts: { readonly kept: readonly string[]; readonly out: readonly string[] };
  readonly never_say: { readonly kept: readonly string[]; readonly out: readonly string[] };
  readonly open_questions: number;
}

const idsOf = (rows: readonly { readonly id: string }[]): string[] => rows.map(({ id }) => id);

async function proposedFacts(ctx: ReadContext, productId: string) {
  return ctx.trx
    .selectFrom('facts')
    .select(['id', 'statement', 'source_id', 'source_place', 'is_public', 'replaces_fact_id'])
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', productId)
    .where('state', '=', 'proposed')
    .orderBy('created_at')
    .orderBy('id')
    .execute();
}

/**
 * What one yes would confirm as it stands, and a fingerprint of all of it. A person confirms what they read, so
 * the yes carries the fingerprint: a fact that an agent proposes while the dialog is open is not in it.
 */
export async function proposedNow(ctx: ReadContext, product: Product, profile: Profile | undefined) {
  const facts = await proposedFacts(ctx, product.id);
  const never_say = await ctx.trx
    .selectFrom('never_say')
    .select(['id', 'kind', 'value', 'reason'])
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', product.id)
    .where('state', '=', 'proposed')
    .orderBy('created_at')
    .orderBy('id')
    .execute();
  const audiences = await ctx.trx
    .selectFrom('audiences')
    .select(['id', 'name', 'description', 'traits', 'roles', 'disqualifiers', 'signals'])
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', product.id)
    .where('state', '=', 'proposed')
    .orderBy('created_at')
    .orderBy('id')
    .execute();
  const read = [
    product.id,
    profile?.version ?? null,
    typeAfter(product, profile),
    facts.map((row) => Object.values(row)),
    never_say.map((row) => Object.values(row)),
    audiences.map((row) => Object.values(row)),
  ];
  return {
    facts: idsOf(facts),
    never_say: idsOf(never_say),
    audiences: idsOf(audiences),
    fingerprint: createHash('sha256').update(JSON.stringify(read)).digest('hex').slice(0, 32),
  };
}

/**
 * The type that the yes gives it. What a person set stays, and what an earlier version of the profile brought
 * follows the version that is confirmed (21 section 2).
 */
const typeAfter = (product: Product, profile: Profile | undefined): string | null =>
  product.type === null || product.type_from_profile
    ? (profile?.proposed_type ?? product.type)
    : product.type;

/** What the person keeps and what they take out. A named one that does not wait here is not found. */
function split(all: readonly string[], without: readonly string[], what: string) {
  const out = [...new Set(without)];
  if (out.some((id) => !all.includes(id))) throw refuse.notFound(what);
  return { kept: all.filter((id) => !out.includes(id)), out };
}

/** What the yes would confirm. It refuses what the confirmation refuses. */
export async function toConfirm(
  ctx: ReadContext,
  product: Product,
  input: Pick<ConfirmInput, 'version' | 'fingerprint' | 'without_fact_ids' | 'without_never_say_ids'>,
): Promise<ToConfirm> {
  const profile = await newestOf(ctx, product.id);
  if (profile === undefined || product.state === 'registered' || product.state === 'learning') {
    throw refuse.state(product.state, 'It has no profile to confirm yet.', 'product.learn');
  }
  if (input.version > profile.version) throw refuse.notFound('version of the profile');
  if (input.version < profile.version) {
    throw refuse.state(
      'changed',
      `Version ${profile.version} is newer than the one you read. Read it first.`,
      'product.profile_get',
    );
  }
  if (profile.state === 'confirmed') {
    throw refuse.state(
      'confirmed',
      `Version ${profile.version} is confirmed already. A later fact is confirmed by itself.`,
      'fact.confirm',
    );
  }
  const type = typeAfter(product, profile);
  if (type === null) {
    throw refuse.state('without a type', 'Say what kind of product it is first.', 'product.update');
  }
  const proposed = await proposedNow(ctx, product, profile);
  const facts = split(proposed.facts, input.without_fact_ids, 'proposed fact');
  const never_say = split(proposed.never_say, input.without_never_say_ids, 'proposed never-say entry');
  if (proposed.fingerprint !== input.fingerprint) {
    throw refuse.state(
      'changed',
      'Something else waits now than what you read. Read it again.',
      'product.profile_get',
    );
  }
  return {
    profile,
    type,
    audiences: proposed.audiences,
    facts,
    never_say,
    open_questions: questionsOf(profile).filter((question) => !isAnswered(question)).length,
  };
}

/**
 * The most that the runs cost which the yes starts: an audit of each source that has a surface, the research of the
 * market, and the plan (19 section 6). Null: the product was planned before, so nothing starts.
 */
export async function costOfPlanStart(ctx: ReadContext, product: Product): Promise<number | null> {
  if (product.state !== 'profile_proposed') return null;
  const sources = await ctx.trx
    .selectFrom('product_sources')
    .select('kind')
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', product.id)
    .where('removed_at', 'is', null)
    .where('read_state', '<>', 'failed')
    .execute();
  const audits = sources.filter(({ kind }) => (enginesOf[kind]?.length ?? 0) > 0).length;
  const mostOf = (key: 'auditor' | 'researcher' | 'planner') => agentType(key).budget.budget_micros;
  return audits * mostOf('auditor') + mostOf('researcher') + mostOf('planner');
}

/** "1 type, 2 audiences, 31 facts, 6 never-say entries", as the dialog and the answer to an agent say it. */
export function confirmWords(product: Product, { type, ...found }: ToConfirm, cost: number | null): string {
  const { profile, audiences, facts, never_say, open_questions } = found;
  const counts = [
    `1 type (${typeWords(type)})`,
    some(audiences.length, 'audience', 'audiences'),
    some(facts.kept.length, 'fact', 'facts'),
    some(never_say.kept.length, 'never-say entry', 'never-say entries'),
  ].join(', ');
  const out = facts.out.length + never_say.out.length;
  const other = profile.proposed_type;
  return [
    `Confirms version ${profile.version} of the profile of ${product.name}: ${counts}.`,
    ...(product.type !== null && product.type !== type ? [`Its type was: ${typeWords(product.type)}.`] : []),
    ...(other === null || other === type
      ? []
      : [
          `This version proposes another type (${typeWords(other)}). The one that a person set stays until product.update changes it.`,
        ]),
    ...(out === 0 ? [] : [`${some(out, 'proposal is', 'proposals are')} rejected.`]),
    ...(cost === null ? [] : [`The audits and the plan start. They cost up to ${dollars(cost)}.`]),
    ...(open_questions === 0
      ? []
      : [
          `${some(open_questions, 'question stays open and holds', 'questions stay open and hold')} nothing.`,
        ]),
  ].join(' ');
}

export async function confirmProfile(
  ctx: WriteContext,
  product: Product,
  found: ToConfirm,
): Promise<ToConfirm> {
  const { profile, type, audiences, facts, never_say } = found;
  const by = { confirmed_by: ctx.who.membership_id, confirmed_via_login_id: ctx.who.login_id };
  if (product.type !== type) {
    await ctx.trx
      .updateTable('products')
      .set({ type, type_from_profile: true })
      .where('org_id', '=', ctx.orgId)
      .where('id', '=', product.id)
      .execute();
  }
  await ctx.trx
    .updateTable('product_profile')
    .set({ state: 'confirmed', confirmed_at: ctx.now, ...by })
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', profile.id)
    .execute();
  // The product comes first, so that the event of the whole is the one that names this call.
  if (product.state === 'profile_proposed') {
    await ctx.transition({
      table: 'products',
      id: product.id,
      from: ['profile_proposed'],
      to: 'planning',
      set: { profile_reminder_at: null, profile_go_on_at: null },
    });
  }
  for (const id of audiences) await confirmAudience(ctx, id);
  for (const fact_id of facts.out) dataOf(await ctx.call('fact.reject', { fact_id, reason: takenOut }));
  if (never_say.out.length > 0) {
    await ctx.trx
      .updateTable('never_say')
      .set({
        state: 'rejected',
        rejected_at: ctx.now,
        rejected_by: ctx.who.membership_id,
        rejected_via_login_id: ctx.who.login_id,
      })
      .where('org_id', '=', ctx.orgId)
      .where('id', 'in', [...never_say.out])
      .execute();
  }
  for (const fact_id of facts.kept) dataOf(await ctx.call('fact.confirm', { fact_id }, { confirm: true }));
  for (const entry_id of never_say.kept) dataOf(await ctx.call('fact.never_say_add', { entry_id }));
  await closeConfirmTasks(ctx, product.id);
  ctx.audit({
    details: {
      version: profile.version,
      type,
      audiences: audiences.length,
      facts: facts.kept.length,
      never_say: never_say.kept.length,
      rejected: { facts: facts.out.length, never_say: never_say.out },
    },
  });
  return found;
}
