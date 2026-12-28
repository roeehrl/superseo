/** An experiment as every answer shows it. Nothing of its result is shown before its read date. Chapter 11 §5.3. */
import type { Wire } from '@superseo/api-contract/ops';
import type {
  ExperimentStartPayload,
  experimentVerdictSchema,
  storeExperimentSchema,
} from '@superseo/api-contract/ops/main/store';
import { z } from 'zod';
import { actorsOf } from '../../actors.ts';
import type { ReadContext } from '../../context.ts';
import { readChecks, stopping, whyStopped } from '../release/checks.ts';
import { canBeUsed } from './assets.ts';
import { wayTo } from './experiment-route.ts';
import {
  dayOf,
  type ExperimentRow,
  isAbandoned,
  readText,
  type Variant,
  variantOf,
  whatIsBefore,
} from './experiment-row.ts';
import { lastReadings, limitsOf, type Reads } from './listings.ts';
import { storeName } from './names.ts';
import { charactersOf, readValue } from './values.ts';

type Shown = Wire<z.output<typeof storeExperimentSchema>>;
type Verdict = z.output<typeof experimentVerdictSchema>;
type Asset = ExperimentStartPayload['variant']['assets'][number];

/** What the listing has now in the field that is tested, as it was read last. */
export async function currentText(ctx: Reads, row: ExperimentRow, field: string | null) {
  if (field === null || row.product_source_id === null) return null;
  const readings = await lastReadings(ctx, [row.product_source_id]);
  const reading = readings.find(({ locale }) => locale === row.locale);
  const read = (reading?.fields ?? {}) as Readonly<Record<string, unknown>>;
  const text = readValue(read[field])?.text ?? null;
  return text === null || reading === undefined ? null : { text, read_at: reading.last_checked_at };
}

/** The assets of a variant in their order. One that is gone is not among them. */
export async function variantAssets(
  ctx: Reads,
  ids: readonly string[],
): Promise<(Asset & { can_be_used: boolean; is_outdated: boolean })[]> {
  if (ids.length === 0) return [];
  const rows = await ctx.trx
    .selectFrom('assets')
    .leftJoin('files', (join) =>
      join.onRef('files.org_id', '=', 'assets.org_id').onRef('files.id', '=', 'assets.file_id'),
    )
    .select([
      'assets.id',
      'assets.kind',
      'assets.name',
      'files.name as file_name',
      'assets.place',
      'assets.file_id',
      'assets.video_url',
      'assets.state',
      'assets.demo_check_result',
    ])
    .where('assets.org_id', '=', ctx.orgId)
    .where('assets.id', 'in', [...new Set(ids)])
    .execute();
  return ids.flatMap((id) => {
    const row = rows.find((one) => one.id === id);
    if (row === undefined) return [];
    const { state, demo_check_result, file_name, name, ...asset } = row;
    return {
      ...asset,
      name: name || file_name || row.kind.replaceAll('_', ' '),
      can_be_used: canBeUsed({ state, demo_check_result }),
      is_outdated: state === 'needs_update',
    };
  });
}

type Text = NonNullable<Awaited<ReturnType<typeof readText>>>;
const ofVariant = async (ctx: Reads, variant: Variant | null): Promise<Text | null> =>
  variant?.draft_id == null || variant.field === null
    ? null
    : await readText(ctx, variant.draft_id, variant.field);

async function lacksOfText(ctx: Reads, text: Text | null, now: string | null): Promise<string[]> {
  if (text === null || text.text === null) return ['The new text is missing.'];
  if (text.text === now) return ['The new text is the one that the listing has already.'];
  if (['sent', 'discarded', 'sent_back'].includes(text.state)) {
    return ['Save the new text again, so that its checks read it once more.'];
  }
  if (text.state === 'stale') return ['What the new text rests on changed. Have its checks run again.'];
  const stopped = stopping(await readChecks(ctx.trx, ctx.orgId, text.version_id));
  return stopped === undefined ? [] : [whyStopped(stopped)];
}

/** What has to be given or to pass before a start can be asked for, in sentences. */
export async function lacksOf(ctx: Reads, row: ExperimentRow): Promise<string[]> {
  const variant = variantOf(row);
  const lacks: string[] = [];
  if (row.product_source_id === null)
    lacks.push('Its listing is not among the links of the product any more.');
  if (row.size_that_matters === null) lacks.push('Write down the size of difference that would matter.');
  if (row.store === 'google_play' && row.confidence_level === null) {
    lacks.push('Google Play asks for the confidence level at the start.');
  }
  if (variant === null) return [...lacks, 'It has no variant yet.'];
  if (row.element === 'description') {
    const now = await currentText(ctx, row, variant.field);
    return [...lacks, ...(await lacksOfText(ctx, await ofVariant(ctx, variant), now?.text ?? null))];
  }
  const assets = await variantAssets(ctx, variant.asset_ids);
  const isBuiltIn = row.element === 'icon' && row.store === 'app_store';
  if (isBuiltIn && variant.app_icon_name === null)
    lacks.push("Name the icon that is inside the app's build.");
  if (!isBuiltIn && assets.length === 0) lacks.push('Its pictures are missing.');
  if (assets.length < variant.asset_ids.length) lacks.push('An asset of the variant was removed.');
  for (const { name, can_be_used, is_outdated } of assets) {
    if (!can_be_used) lacks.push(`"${name}" is missing, or did not pass its demo-data check.`);
    // A test of a picture that shows an old version says nothing about the one that replaces it.
    else if (is_outdated) lacks.push(`"${name}" needs an update. Register the new picture first.`);
  }
  return lacks;
}

async function requestsOf(ctx: Reads, ids: readonly string[]) {
  const rows = await ctx.trx
    .selectFrom('approvals')
    .distinctOn(['record_id', 'operation'])
    .select(['id', 'record_id', 'operation', 'state', 'expires_at'])
    .where('org_id', '=', ctx.orgId)
    .where('record_kind', '=', 'store_experiment')
    .where('record_id', 'in', [...ids])
    .where('operation', 'in', ['store.experiment_start', 'store.experiment_stop'])
    .orderBy('record_id')
    .orderBy('operation')
    .orderBy('created_at', 'desc')
    .orderBy('id')
    .execute();
  return (id: string, operation: string): Shown['start_request'] => {
    const row = rows.find((one) => one.record_id === id && one.operation === operation);
    if (row === undefined) return null;
    const state = row.state as NonNullable<Shown['start_request']>['state'];
    return { approval_id: row.id, state, expires_at: row.expires_at };
  };
}

const besideOf = (ctx: Reads, ids: readonly string[]) =>
  ctx.trx
    .selectFrom('store_experiments as experiment')
    .leftJoin('tasks as task', (join) =>
      join.onRef('task.org_id', '=', 'experiment.org_id').onRef('task.id', '=', 'experiment.task_id'),
    )
    .leftJoin('plan_items as item', (join) =>
      join.onRef('item.org_id', '=', 'experiment.org_id').onRef('item.id', '=', 'experiment.plan_item_id'),
    )
    .select(['experiment.id', 'task.state as task_state', 'item.title as plan_title'])
    .where('experiment.org_id', '=', ctx.orgId)
    .where('experiment.id', 'in', [...ids])
    .execute();

/** `store_experiments.result`, in the words of `store.experiment_record` and of the sweep. */
export const undecided = 'no difference shown';
const figures = z.object({ visitors: z.int().nullable(), installs: z.int().nullable() }).nullable();
export const resultShape = z.object({
  verdict: z.enum(['better', 'worse', undecided]),
  words: z.string().nullable().default(null),
  figures_until: z.string().nullable().default(null),
  current: figures.default(null),
  variant: figures.default(null),
  difference_percent: z.object({ low: z.number(), high: z.number() }).nullable().default(null),
});

type Named = Awaited<ReturnType<typeof actorsOf>>;
const recorderOf = (row: ExperimentRow) => ({
  by: row.result_recorded_by,
  via: row.result_recorded_by_via_login_id,
  run: row.result_recorded_by_run_id,
});

function showResult(ctx: ReadContext, row: ExperimentRow, named: Named): Shown['result'] {
  const isOver = ['ended', 'read', 'applied'].includes(row.state);
  if (!isOver || row.result === null || (row.read_after ?? '9') > dayOf(ctx.now)) return null;
  const { verdict, words, ...result } = resultShape.parse(row.result);
  if (words !== null) {
    ctx.outside({
      from: `The console of ${storeName(row.store)}`,
      source: `store_experiment:${row.id}`,
      read_at: row.result_recorded_at ?? row.updated_at,
      text: words,
    });
  }
  return {
    verdict: verdict === undecided ? 'none' : (verdict satisfies Verdict),
    ...result,
    file_id: row.result_file_id,
    recorded:
      row.result_recorded_at === null ? null : { by: named(recorderOf(row)), at: row.result_recorded_at },
  };
}

function progressOf(ctx: ReadContext, row: ExperimentRow): Shown['progress'] {
  if (row.started_at === null || row.read_after === null) return null;
  const day = (at: string | Date) => Date.parse(typeof at === 'string' ? at : dayOf(at)) / 86_400_000;
  const end = row.ended_at ?? row.stopped_at ?? ctx.now;
  const start = day(row.started_at);
  return {
    day: Math.max(0, day(end) - start),
    of_days: day(row.read_after) - start,
    can_be_read: ['running', 'ended'].includes(row.state) && row.read_after <= dayOf(ctx.now),
  };
}

async function showVariant(ctx: Reads, row: ExperimentRow): Promise<Shown['variant']> {
  const variant = variantOf(row);
  const text = await ofVariant(ctx, variant);
  const limits = variant?.field == null ? undefined : (await limitsOf(ctx, row.store)).get(variant.field);
  const checks = text === null ? [] : await readChecks(ctx.trx, ctx.orgId, text.version_id);
  type Draft = NonNullable<Shown['variant']['draft']>;
  return {
    name: variant?.name ?? '',
    note: variant?.note ?? null,
    text: text?.text ?? null,
    characters: text?.text == null ? null : charactersOf(text.text),
    characters_most: limits?.characters_most ?? null,
    app_icon_name: variant?.app_icon_name ?? null,
    assets: (await variantAssets(ctx, variant?.asset_ids ?? [])).map(({ is_outdated: _, ...asset }) => asset),
    draft:
      text === null
        ? null
        : {
            id: text.draft_id,
            version_id: text.version_id,
            state: text.state as Draft['state'],
            check_state: text.check_state as Draft['check_state'],
            checks_passed: checks.filter(({ stands }) => stands === 'pass' || stands === 'overridden').length,
            checks: checks.length,
          },
  };
}

/** In the order of `rows`. */
export async function showExperiments(ctx: ReadContext, rows: readonly ExperimentRow[]): Promise<Shown[]> {
  if (rows.length === 0) return [];
  const ids = rows.map(({ id }) => id);
  const beside = new Map((await besideOf(ctx, ids)).map((one) => [one.id, one] as const));
  const requestOf = await requestsOf(ctx, ids);
  const makerOf = (row: ExperimentRow) => ({ by: row.created_by, via: row.created_by_via_login_id });
  const named = await actorsOf(
    ctx,
    rows.flatMap((row) => [makerOf(row), recorderOf(row)]),
  );
  const shown: Shown[] = [];
  for (const row of rows) {
    const { task_state = null, plan_title = null } = beside.get(row.id) ?? {};
    const field = variantOf(row)?.field ?? null;
    const now = await currentText(ctx, row, field);
    // What was left behind by a by-hand task that nobody finished can be asked for again.
    const isOpen = row.state === 'planned' || (await isAbandoned(ctx, row));
    const isBefore = isOpen || row.state === 'waiting_release';
    shown.push({
      id: row.id,
      product_id: row.product_id,
      store: row.store,
      source_id: row.product_source_id,
      locale: row.locale,
      element: row.element as Shown['element'],
      field,
      current: now === null ? null : { ...now, characters: charactersOf(now.text) },
      variant: await showVariant(ctx, row),
      share_percent: row.share_percent,
      size_that_matters: row.size_that_matters,
      confidence_level: row.confidence_level === null ? null : Number(row.confidence_level),
      planned_start_on: row.planned_start_on,
      state: row.state as Shown['state'],
      started_at: row.started_at,
      read_after: row.read_after,
      last_day: row.last_day,
      progress: progressOf(ctx, row),
      route: isBefore ? (await wayTo(ctx, row)).route : null,
      lacks: isOpen ? await lacksOf(ctx, row) : [],
      waits_for: isOpen ? await whatIsBefore(ctx, row) : null,
      start_request: requestOf(row.id, 'store.experiment_start'),
      stop_request: requestOf(row.id, 'store.experiment_stop'),
      task:
        row.task_id === null || task_state === null
          ? null
          : { id: row.task_id, state: task_state as NonNullable<Shown['task']>['state'] },
      result: showResult(ctx, row, named),
      ended_at: row.ended_at,
      applied_at: row.applied_at,
      stopped_at: row.stopped_at,
      plan_item:
        row.plan_item_id === null || plan_title === null ? null : { id: row.plan_item_id, title: plan_title },
      created: { by: named(makerOf(row)), at: row.created_at },
      updated_at: row.updated_at,
    });
  }
  return shown;
}

export async function showExperiment(ctx: ReadContext, id: string): Promise<Shown> {
  const row = await ctx.trx
    .selectFrom('store_experiments')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .executeTakeFirstOrThrow();
  const [shown] = await showExperiments(ctx, [row]);
  if (shown === undefined) throw new Error('One experiment is shown for one');
  return shown;
}
