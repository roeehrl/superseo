/** A listing experiment as it is stored, and what stands beside it on its listing. Chapter 11 section 5.3. */
import { refuse } from '@superseo/api-contract/ops';
import type { StoreExperiments } from '@superseo/db';
import type { Selectable } from 'kysely';
import { z } from 'zod';
import type { ReadContext } from '../../context.ts';
import { gateOf, readGates } from '../tasks_drafts/gates.ts';
import { gateDeskOf, openStates } from '../tasks_drafts/tasks.ts';
import { type Reads, sameLanguage, stillShown } from './listings.ts';

export type ExperimentRow = Selectable<StoreExperiments>;
export type Element = 'icon' | 'screenshots' | 'video' | 'description';

const dayMs = 86_400_000;
/** The result is read after two full weeks, and an experiment runs six at most (11 section 5.3). */
export const experimentDays = { read_after: 14, step: 7, most: 42 } as const;

/** Days are those of UTC, as in `store_experiments.read_after`. */
export const dayOf = (at: Date): string => at.toISOString().slice(0, 10);
export const daysAfter = (day: string | Date, days: number): string =>
  dayOf(new Date(new Date(day).getTime() + days * dayMs));

/**
 * An entry of `store_experiments.variants`. The text of a variant is in its draft alone, because the checks read
 * it there: `field` says which field of the listing it is.
 */
export const variantShape = z.object({
  name: z.string().default('Variant B'),
  note: z.string().nullable().default(null),
  field: z.string().nullable().default(null),
  draft_id: z.string().nullable().default(null),
  app_icon_name: z.string().nullable().default(null),
  asset_ids: z.array(z.string()).default([]),
});
export type Variant = z.output<typeof variantShape>;

/** One variant against the listing as it is. Null: none was given yet. */
export function variantOf({ variants }: Pick<ExperimentRow, 'variants'>): Variant | null {
  const [first] = z.array(variantShape).parse(variants);
  return first ?? null;
}

/** The row, for a caller who may see its product. A change locks it. */
export async function findExperiment(ctx: ReadContext, id: string, lock = false): Promise<ExperimentRow> {
  let query = ctx.trx
    .selectFrom('store_experiments')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id);
  if (lock) query = query.forUpdate();
  const row = await query.executeTakeFirst();
  if (row === undefined) throw refuse.notFound('store experiment');
  ctx.inScope(row.product_id);
  return row;
}

/** The newest version of a draft, with its text for one field of a listing. */
export async function readText(ctx: Reads, draftId: string, field: string) {
  const row = await ctx.trx
    .selectFrom('drafts')
    .innerJoin('draft_versions as version', (join) =>
      join.onRef('version.org_id', '=', 'drafts.org_id').onRef('version.draft_id', '=', 'drafts.id'),
    )
    .select([
      'drafts.id as draft_id',
      'drafts.product_id',
      'drafts.venue_id',
      'drafts.state',
      'version.id as version_id',
      'version.check_state',
      'version.fields',
      'version.body',
    ])
    .where('drafts.org_id', '=', ctx.orgId)
    .where('drafts.id', '=', draftId)
    .orderBy('version.version', 'desc')
    .limit(1)
    .executeTakeFirst();
  if (row === undefined) return null;
  const { fields, body, ...draft } = row;
  const given = (fields as Readonly<Record<string, unknown>> | null)?.[field];
  return { ...draft, text: typeof given === 'string' ? given : fields === null ? body : null };
}

/** The row of the rulebook for a store: the platform's own entry for the whole of it. */
export async function storeVenue(ctx: Reads, store: string): Promise<string | null> {
  const venue = await ctx.trx
    .selectFrom('venues')
    .select('id')
    .where('network', '=', store)
    .where('community', 'is', null)
    .orderBy('id')
    .limit(1)
    .executeTakeFirst();
  return venue?.id ?? null;
}

/**
 * A start that waits for nothing any more: its request is over, and its by-hand task was closed with no start.
 * It can be changed and asked for again, and it holds the listing no longer.
 */
export async function isAbandoned(ctx: Reads, row: ExperimentRow): Promise<boolean> {
  if (row.state !== 'waiting_release') return false;
  const request = await ctx.trx
    .selectFrom('approvals')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('operation', '=', 'store.experiment_start')
    .where('record_id', '=', row.id)
    .where('state', 'in', ['pending', 'approved'])
    .limit(1)
    .executeTakeFirst();
  if (request !== undefined) return false;
  const task = await ctx.trx
    .selectFrom('tasks')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('kind', '=', 'stores.listing_experiment')
    .where((eb) =>
      eb.or([
        eb.and([eb('record_kind', '=', 'store_experiment'), eb('record_id', '=', row.id)]),
        eb('id', '=', row.task_id),
      ]),
    )
    .where('state', 'in', [...openStates])
    .limit(1)
    .executeTakeFirst();
  return task === undefined;
}

/** The other experiments that hold this listing: at a time there is one (11 section 5.3). */
export const othersOn = (ctx: Reads, row: ExperimentRow): Promise<ExperimentRow[]> =>
  ctx.trx
    .selectFrom('store_experiments')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', row.product_id)
    .where('store', '=', row.store)
    .where(sameLanguage('locale', row.locale))
    .where('product_source_id', 'is not distinct from', row.product_source_id)
    .where('id', '!=', row.id)
    .where((eb) => eb.or([eb('state', 'in', ['waiting_release', 'in_review', 'running']), stillShown]))
    .orderBy('created_at')
    .execute();

const holds: Readonly<Record<string, string>> = {
  waiting_release: 'waits for its start',
  in_review: 'is in review',
  running: 'runs',
};

/**
 * A change of this listing that is under way: a task that is worked, or a text that waits for its yes or for its
 * moment. A task that is only planned, or is held by its gate, stands behind the experiment and holds nothing.
 * Where a task or a draft names no language or no store, it can be this listing.
 */
async function changeOn(ctx: Reads, row: ExperimentRow): Promise<string | null> {
  const task = await ctx.trx
    .selectFrom('tasks')
    .leftJoin('venues', 'venues.id', 'tasks.venue_id')
    .select('tasks.title')
    .where('tasks.org_id', '=', ctx.orgId)
    .where('tasks.product_id', '=', row.product_id)
    .where('tasks.kind', 'in', ['stores.listing_change', 'stores.listing_locale'])
    .where('tasks.state', 'in', ['preparing', 'needs_person', 'sending'])
    .where((eb) => eb.or([eb('tasks.venue_id', 'is', null), eb('venues.network', '=', row.store)]))
    .where((eb) => eb.or([eb('tasks.language', 'is', null), sameLanguage('tasks.language', row.locale)]))
    .orderBy('tasks.created_at')
    .limit(1)
    .executeTakeFirst();
  if (task !== undefined) return task.title;
  const asked = await ctx.trx
    .selectFrom('approvals')
    .innerJoin('draft_versions as version', (join) =>
      join
        .onRef('version.org_id', '=', 'approvals.org_id')
        .onRef('version.id', '=', 'approvals.draft_version_id'),
    )
    .innerJoin('drafts', (join) =>
      join.onRef('drafts.org_id', '=', 'version.org_id').onRef('drafts.id', '=', 'version.draft_id'),
    )
    .innerJoin('venues', 'venues.id', 'drafts.venue_id')
    .select('drafts.title')
    .where('approvals.org_id', '=', ctx.orgId)
    .where('approvals.state', 'in', ['pending', 'approved'])
    .where('drafts.product_id', '=', row.product_id)
    .where('drafts.text_kind', '=', 'listing_change')
    .where('venues.network', '=', row.store)
    .where((eb) => eb.or([eb('drafts.language', 'is', null), sameLanguage('drafts.language', row.locale)]))
    .orderBy('approvals.created_at')
    .limit(1)
    .executeTakeFirst();
  return asked === undefined ? null : asked.title || 'A change of the listing';
}

/**
 * What is on the listing before this experiment can start, in a sentence: another experiment, one whose result
 * is not read, a change that waits (11 section 6), or one that is judged for 28 days (11 sections 5.1 and 5.3).
 * Null: nothing.
 */
export async function whatIsBefore(ctx: ReadContext, row: ExperimentRow): Promise<string | null> {
  for (const other of await othersOn(ctx, row)) {
    if (await isAbandoned(ctx, other)) continue;
    if (other.state === 'stopped') {
      return `An experiment on the ${other.element} is stopped, and the store still shows its variant until that is done there.`;
    }
    const until = other.last_day === null ? '' : `, until ${other.last_day} at least`;
    return `An experiment on the ${other.element} ${holds[other.state] ?? other.state} on this listing${until}.`;
  }
  const change = await changeOn(ctx, row);
  if (change !== null) return `"${change}" changes this listing and waits. It comes first.`;
  const [gate] = await readGates(
    await gateDeskOf(ctx),
    {
      id: null,
      product_id: row.product_id,
      campaign_id: null,
      account_id: null,
      venue_id: null,
      language: row.locale,
      record_kind: 'store_experiment',
      record_id: row.id,
    },
    [gateOf(ctx.ids, { key: 'no_experiment_running', says: 'Nothing else is tested or judged there.' })],
  );
  return gate === undefined || gate.state === 'met' ? null : gate.evidence;
}
