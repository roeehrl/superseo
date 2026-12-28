/** A product as a list, and as every change of it, answers it. Chapter 18a sections 2.2, 7.7 and 9. */
import type { ProductState } from '@superseo/api-contract/manifest/machines/product';
import type { ProductSurface, ProductType } from '@superseo/api-contract/ops/main/product';
import { sql } from 'kysely';
import { actorsOf } from '../../actors.ts';
import type { ReadContext } from '../../context.ts';
import { readAgentRows } from '../conversations/index.ts';
import { decisionKinds, decisionRecords } from '../machines/decision-records.ts';
import { readRuns, showRuns } from '../runs/index.ts';
import type { Product } from './find.ts';
import { heldProfiles, isAnswered, newestProfiles, type Profile, questionsOf } from './profile.ts';
import { confirmTask } from './save-profile.ts';
import { surfacesOf } from './surfaces.ts';

interface Waiting {
  readonly tasks: number;
  readonly approvals: number;
  readonly handoffs: number;
  readonly decisions: number;
}

/** Every proposal that `decision.list` would show as waiting, whatever its table. */
const proposals = sql.join(
  decisionKinds.flatMap((kind) => {
    const { table, waitsIn } = decisionRecords[kind];
    return waitsIn === null
      ? []
      : [
          sql`select r.org_id, r.product_id, ${kind}::text as kind, r.id from ${sql.table(table)} r
            where r.state = ${waitsIn}`,
        ];
  }),
  sql` union all `,
);

/**
 * What waits for a person in each product, as the queue groups it. What waits itself as a task is not counted
 * once more as a request, a hand-off or a decision, and neither is a decision whose request waits.
 */
async function waitingIn(
  ctx: ReadContext,
  productIds: readonly string[],
): Promise<ReadonlyMap<string, Waiting>> {
  const isWaiting = sql`t.state = 'needs_person' and (t.remind_at is null or t.remind_at <= ${ctx.now})`;
  const { rows } = await sql<Waiting & { id: string }>`
    select p.id,
      (select count(*)::integer from tasks t
        where t.org_id = p.org_id and t.product_id = p.id and ${isWaiting}) as tasks,
      (select count(*)::integer from approvals a
        where a.org_id = p.org_id and a.product_id = p.id and a.state = 'pending'
          and not exists (select from tasks t where t.org_id = a.org_id and t.id = a.task_id
            and t.state = 'needs_person')) as approvals,
      (select count(*)::integer from handoffs h
        join browser_sessions s on s.org_id = h.org_id and s.id = h.session_id
        where h.org_id = p.org_id and s.product_id = p.id and h.state in ('open', 'taken')
          and not exists (select from tasks t where t.org_id = h.org_id and t.id = s.task_id
            and t.state = 'needs_person')) as handoffs,
      (select count(*)::integer from (${proposals}) d
        where d.org_id = p.org_id and d.product_id = p.id
          and not exists (select from approvals a where a.org_id = d.org_id and a.state = 'pending'
            and a.record_kind = d.kind and a.record_id = d.id)
          and not exists (select from tasks t where t.org_id = d.org_id and t.state = 'needs_person'
            and t.record_kind = d.kind and t.record_id = d.id))
      + (select count(*)::integer from product_profile v
        where v.org_id = p.org_id and v.product_id = p.id and v.state = 'proposed'
          and p.state not in ('registered', 'learning')
          and v.version = (select max(n.version) from product_profile n
            where n.org_id = p.org_id and n.product_id = p.id)
          and not exists (select from tasks t where t.org_id = p.org_id and t.product_id = p.id
            and t.state = 'needs_person' and t.kind = ${confirmTask.kind}
            and t.record_kind = 'product' and t.record_id = p.id)) as decisions
    from products p where p.org_id = ${ctx.orgId} and p.id = any(${[...productIds]}::uuid[])`.execute(
    ctx.trx,
  );
  return new Map(rows.map(({ id, ...counts }) => [id, counts]));
}

const steps: Readonly<Record<string, 'learning' | 'profile' | 'plan'>> = {
  registered: 'learning',
  learning: 'learning',
  profile_proposed: 'profile',
  planning: 'plan',
  plan_proposed: 'plan',
};

/** `held` speaks for the product, and `newest` has the questions that are still open. */
function showRow(
  product: Product,
  held: Profile | undefined,
  newest: Profile | undefined,
  waiting: Waiting | undefined,
  pausedByName: string | null,
) {
  const isArchived = product.state === 'archived';
  const questions =
    newest === undefined || isArchived
      ? 0
      : questionsOf(newest).filter((question) => !isAnswered(question)).length;
  const { tasks = 0, approvals = 0, handoffs = 0 } = waiting ?? {};
  const decisions = isArchived ? 0 : (waiting?.decisions ?? 0);
  return {
    id: product.id,
    key: product.key,
    name: product.name,
    type: product.type as ProductType | null,
    one_line: held === undefined || held.one_line === '' ? null : held.one_line,
    state: product.state as ProductState,
    state_reason: product.state_reason,
    state_changed_at: product.state_changed_at,
    onboarding: steps[product.state] ?? null,
    paused: product.paused,
    paused_by: product.paused ? pausedByName : null,
    paused_at: product.paused ? (product.paused_at ?? null) : null,
    waits: {
      tasks,
      approvals,
      handoffs,
      questions,
      decisions,
      total: tasks + approvals + handoffs + questions + decisions,
    },
    created_at: product.created_at,
  };
}

export async function showRows(ctx: ReadContext, products: readonly Product[]) {
  const ids = products.map(({ id }) => id);
  if (ids.length === 0) return [];
  const held = await heldProfiles(ctx.trx, ctx.orgId, ids);
  const newest = await newestProfiles(ctx.trx, ctx.orgId, ids);
  const waiting = await waitingIn(ctx, ids);
  const named = await actorsOf(
    ctx,
    products.map((product) => ({ by: product.paused_by, via: product.paused_via_login_id })),
  );
  return products.map((product) =>
    showRow(
      product,
      held.get(product.id),
      newest.get(product.id),
      waiting.get(product.id),
      named({ by: product.paused_by, via: product.paused_via_login_id })?.name ?? null,
    ),
  );
}

/** The surfaces of a product: by its type, or by the one that its profile proposes. */
export async function surfacesOfProduct(ctx: ReadContext, product: Product, profile: Profile | undefined) {
  const sources = await ctx.trx
    .selectFrom('product_sources')
    .select(['kind', 'store'])
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', product.id)
    .where('removed_at', 'is', null)
    .execute();
  const type = (product.type ?? profile?.proposed_type ?? null) as ProductType | null;
  const surfaces: ProductSurface[] = surfacesOf({
    type,
    traits: profile?.traits ?? [],
    hasRepository: sources.some(({ kind }) => kind === 'repository'),
  });
  return { type, surfaces, sources };
}

/** One product with everything but its readings. */
export async function showProduct(ctx: ReadContext, product: Product) {
  const profile = (await heldProfiles(ctx.trx, ctx.orgId, [product.id])).get(product.id);
  const [row] = await showRows(ctx, [product]);
  if (row === undefined) throw new Error('A product that was found is shown');
  const { surfaces, sources } = await surfacesOfProduct(ctx, product, profile);
  const [supervisor] = await readAgentRows(ctx, { productId: product.id });
  const [learner] = await showRuns(
    ctx,
    await readRuns(
      ctx,
      sql`r.product_id = ${product.id} and r.agent_type = 'learner'`,
      sql`order by r.created_at desc, r.id desc limit 1`,
    ),
  );
  const pausedBy = { by: product.paused_by, via: product.paused_via_login_id };
  const createdBy = { by: product.created_by, via: product.created_via_login_id };
  const named = await actorsOf(ctx, [pausedBy, createdBy]);
  return {
    ...row,
    traits: profile?.traits ?? [],
    surfaces,
    languages: product.languages,
    weekly_minutes: product.weekly_minutes,
    sample_day: product.sample_day,
    pause:
      product.paused && product.paused_at !== null ? { by: named(pausedBy), at: product.paused_at } : null,
    profile_reminder_at: product.profile_reminder_at,
    profile_go_on_at: product.profile_go_on_at,
    sources: sources.length,
    supervisor:
      supervisor === undefined
        ? null
        : {
            id: supervisor.id,
            name: supervisor.name,
            state: supervisor.state,
            since: supervisor.since,
            paused_by: supervisor.paused_by,
            next_turn_at: supervisor.next_turn_at,
          },
    learner_run:
      learner === undefined
        ? null
        : {
            id: learner.id,
            state: learner.state,
            created_at: learner.created_at,
            finished_at: learner.finished_at,
          },
    created_by: named(createdBy),
  };
}
