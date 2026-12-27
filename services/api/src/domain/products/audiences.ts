/** The audiences of a product. Chapter 27 section 3, chapter 14 section 4, chapter 21 section 5. */
import { refuse } from '@superseo/api-contract/ops';
import type { AudienceState } from '@superseo/api-contract/ops/main/audience';
import type { Audiences } from '@superseo/db';
import { type Selectable, sql } from 'kysely';
import { type ActorRef, actorsOf } from '../../actors.ts';
import type { ReadContext, WriteContext } from '../../context.ts';
import { deskOf } from '../release/index.ts';
import { sameWords } from '../release/scope.ts';
import { endItself } from '../release/standing-stop.ts';
import { findProduct, mustBeInUse, type Product } from './find.ts';
import { writtenFromOf } from './profile.ts';

export type Audience = Selectable<Audiences>;

/** The row, for a caller who may see its product. One that was removed is not there. */
export async function findAudience(ctx: ReadContext, id: string, lock = false): Promise<Audience> {
  let query = ctx.trx
    .selectFrom('audiences')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .where('state', '<>', 'removed');
  if (lock) query = query.forUpdate();
  const audience = await query.executeTakeFirst();
  if (audience === undefined) throw refuse.notFound('audience');
  ctx.inScope(audience.product_id);
  return audience;
}

/**
 * The audience for a change, with its product. The product is locked first, as the confirmation of a profile and
 * a new version of one do, which change the audiences behind it: in the other order two calls would hold each
 * other up.
 */
export async function lockAudience(
  ctx: ReadContext,
  id: string,
): Promise<{ readonly audience: Audience; readonly product: Product }> {
  const { product_id } = await findAudience(ctx, id);
  const product = await findProduct(ctx, product_id, true);
  mustBeInUse(product);
  return { audience: await findAudience(ctx, id, true), product };
}

const proposedBy = (row: Audience): ActorRef => ({
  by: row.proposed_by,
  via: row.proposed_via_login_id,
  run: row.proposed_run_id,
});
const confirmedBy = (row: Audience): ActorRef => ({ by: row.confirmed_by, via: row.confirmed_via_login_id });

export async function showAudiences(ctx: ReadContext, rows: readonly Audience[]) {
  const ids = rows.map(({ id }) => id);
  if (ids.length === 0) return [];
  const campaigns = await ctx.trx
    .selectFrom('campaigns')
    .select(['id', 'name', 'state', 'audience_id'])
    .where('org_id', '=', ctx.orgId)
    .where('audience_id', 'in', ids)
    .orderBy('created_at')
    .orderBy('id')
    .execute();
  const leads = await ctx.trx
    .selectFrom('leads')
    .select((eb) => ['audience_id', eb.fn.countAll<number>().as('n')])
    .where('org_id', '=', ctx.orgId)
    .where('audience_id', 'in', ids)
    .groupBy('audience_id')
    .execute();
  const leadsOf = new Map(leads.map((row) => [row.audience_id, Number(row.n)]));
  const named = await actorsOf(
    ctx,
    rows.flatMap((row) => [proposedBy(row), confirmedBy(row)]),
  );
  return rows.map((row) => ({
    id: row.id,
    product_id: row.product_id,
    name: row.name,
    description: row.description,
    traits: row.traits,
    roles: row.roles,
    disqualifiers: row.disqualifiers,
    signals: row.signals,
    written_from: writtenFromOf(row.written_from),
    state: row.state as AudienceState,
    answer_by: row.state === 'proposed' ? row.answer_by : null,
    default_action: row.state === 'proposed' ? (row.default_action as 'accept' | 'wait' | null) : null,
    defaulted_at: row.defaulted_at,
    proposed: { by: named(proposedBy(row)), at: row.proposed_at },
    confirmed: row.confirmed_at === null ? null : { by: named(confirmedBy(row)), at: row.confirmed_at },
    campaigns: campaigns
      .filter(({ audience_id }) => audience_id === row.id)
      .map(({ id, name, state }) => ({ id, name, state })),
    leads: leadsOf.get(row.id) ?? 0,
    updated_at: row.updated_at,
  }));
}

/** By its id, also one that was removed: a campaign that ended shows it with its state. */
export async function showAudience(ctx: ReadContext, id: string) {
  const row = await ctx.trx
    .selectFrom('audiences')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .executeTakeFirst();
  if (row === undefined) throw refuse.notFound('audience');
  ctx.inScope(row.product_id);
  const [shown] = await showAudiences(ctx, [row]);
  if (shown === undefined) throw new Error(`The audience ${id} was read and is not shown`);
  return shown;
}

/** How the event and the audit row name it. */
export const aboutAudience = (row: Pick<Audience, 'id' | 'name' | 'product_id'>) => ({
  kind: 'audience',
  id: row.id,
  name: row.name,
  product_id: row.product_id,
});

/** The yes of a person. After it no time runs any more, and one that the platform had taken is theirs. */
export async function confirmAudience(ctx: WriteContext, id: string): Promise<void> {
  await ctx.trx
    .updateTable('audiences')
    .set({
      state: 'confirmed',
      confirmed_at: ctx.now,
      confirmed_by: ctx.who.membership_id,
      confirmed_via_login_id: ctx.who.login_id,
      answer_by: null,
      default_action: null,
      defaulted_at: null,
    })
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .execute();
}

type Rule = Pick<Audience, 'traits' | 'roles' | 'disqualifiers'>;

/**
 * Ends the standing approvals of first emails that name this audience by another rule. A person read the rule when
 * they said yes, so a change to the traits, the roles or the disqualifiers ends it (14 section 5.4). Without a
 * `rule` the audience is gone. Answers how many ended.
 */
export async function endStandingFor(
  ctx: WriteContext,
  { id, name }: Pick<Audience, 'id' | 'name'>,
  rule: Rule | null,
): Promise<number> {
  const rows = await ctx.trx
    .selectFrom('standing_approvals')
    .select(['id', 'scope'])
    .where('org_id', '=', ctx.orgId)
    .where('kind', '=', 'email_first')
    .where('state', 'in', ['proposed', 'active', 'paused'])
    .where(sql<string>`scope -> 'audience_rule' ->> 'audience_id'`, '=', id)
    .orderBy('id')
    .execute();
  const reason = rule === null ? `The audience "${name}" was removed` : `The audience "${name}" changed`;
  let ended = 0;
  for (const row of rows) {
    const { audience_rule: held } = row.scope as unknown as { audience_rule: Rule };
    const holds =
      rule !== null &&
      sameWords(rule.traits, held.traits) &&
      sameWords(rule.roles, held.roles) &&
      sameWords(rule.disqualifiers, held.disqualifiers);
    if (!holds && (await endItself(deskOf(ctx), row.id, { reason }))) ended += 1;
  }
  return ended;
}

const atWork: readonly string[] = ['proposed', 'active', 'paused'];

/** Refused while a campaign is at work for it. One that ended keeps its words, and holds nobody up. */
export async function mayRemoveAudience(
  ctx: ReadContext,
  audience: Audience,
): Promise<{ readonly leads: number; readonly ended_campaigns: number }> {
  const campaigns = await ctx.trx
    .selectFrom('campaigns')
    .select(['name', 'state'])
    .where('org_id', '=', ctx.orgId)
    .where('audience_id', '=', audience.id)
    .execute();
  // A product has one open campaign for an audience at a time (21 section 5).
  const working = campaigns.find(({ state }) => atWork.includes(state));
  if (working !== undefined) {
    throw refuse.state(
      'in use',
      `The campaign "${working.name}" is for it. Finish it first, or change what the audience says.`,
      'audience.save',
    );
  }
  const { n } = await ctx.trx
    .selectFrom('leads')
    .select((eb) => eb.fn.countAll().as('n'))
    .where('org_id', '=', ctx.orgId)
    .where('audience_id', '=', audience.id)
    .executeTakeFirstOrThrow();
  return { leads: Number(n), ended_campaigns: campaigns.length };
}

/**
 * Takes it out of every list. A campaign that ended stays readable with its results (21 section 5) and names its
 * audience, so then the row stays behind it. Nothing else holds on to it in either case.
 */
export async function removeAudience(
  ctx: WriteContext,
  audience: Audience,
  endedCampaigns: number,
): Promise<void> {
  if (endedCampaigns === 0) {
    await ctx.trx
      .deleteFrom('audiences')
      .where('org_id', '=', ctx.orgId)
      .where('id', '=', audience.id)
      .execute();
    return;
  }
  for (const table of ['leads', 'plan_items'] as const) {
    await ctx.trx
      .updateTable(table)
      .set({ audience_id: null })
      .where('org_id', '=', ctx.orgId)
      .where('audience_id', '=', audience.id)
      .execute();
  }
  await ctx.trx
    .updateTable('audiences')
    .set({
      state: 'removed',
      answer_by: null,
      default_action: null,
      defaulted_at: null,
      confirmed_at: null,
      confirmed_by: null,
      confirmed_via_login_id: null,
    })
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', audience.id)
    .execute();
}
