/**
 * Starting and stopping an experiment. Either waits for a person's yes, and no standing approval covers it. After
 * the yes the platform does it in the store, or a person does it from a task. Chapter 11 section 5.3, 28 section 2.2.
 */
import { type MainData, type MainInput, refuse, type Wire } from '@superseo/api-contract/ops';
import type { ExperimentStartPayload, ExperimentStopPayload } from '@superseo/api-contract/ops/main/store';
import type { ApprovedItem, ReleaseItem } from '@superseo/api-contract/ports';
import type { ReadContext, WriteContext } from '../../context.ts';
import { canonicalJson } from '../../pipeline/canonical.ts';
import { findProduct, mustBeInUse } from '../products/index.ts';
import { deskOf, follow } from '../release/desk.ts';
import { markSent } from '../release/sender.ts';
import { zoneOf } from '../release/slots.ts';
import { localTime, momentOf } from '../release/zone.ts';
import { dataOf } from '../sources/index.ts';
import { type Way, wayTo } from './experiment-route.ts';
import {
  dayOf,
  type Element,
  type ExperimentRow,
  experimentDays,
  findExperiment,
  isAbandoned,
  othersOn,
  readText,
  variantOf,
  whatIsBefore,
} from './experiment-row.ts';
import { backToPlan, experimentName } from './experiment-save.ts';
import { currentText, lacksOf, showExperiment, variantAssets } from './experiment-show.ts';
import type { Reads } from './listings.ts';
import { storeName } from './names.ts';

type Released = Wire<MainData<'store.experiment_start'>>;
type Input = MainInput<'store.experiment_start'>;

const words = (state: string): string => state.replaceAll('_', ' ');

async function targetOf(ctx: Reads, row: ExperimentRow, way: Way) {
  const source =
    row.product_source_id === null
      ? undefined
      : await ctx.trx
          .selectFrom('product_sources')
          .select('store_item_id')
          .where('org_id', '=', ctx.orgId)
          .where('id', '=', row.product_source_id)
          .executeTakeFirst();
  return {
    experiment_id: row.id,
    product_id: row.product_id,
    store: row.store,
    store_item_id: source?.store_item_id ?? null,
    source_id: row.product_source_id,
    locale: row.locale,
    element: row.element as Element,
    route: way.route,
    connection_id: way.connection_id,
    account: way.account,
  };
}

/** The day, and for what the platform does itself the moment before which it does nothing. */
type Timing = Pick<ExperimentStartPayload, 'start_on' | 'send_at'>;

/**
 * Every setting of the start. `send.approved` builds it again from the records, with the way and the timing of
 * what was approved, and nothing leaves when the two differ.
 */
export async function startPayloadOf(
  ctx: Reads,
  row: ExperimentRow,
  given: Way & Timing,
): Promise<ExperimentStartPayload> {
  const variant = variantOf(row);
  const field = variant?.field ?? null;
  const text =
    variant?.draft_id == null || field === null ? null : await readText(ctx, variant.draft_id, field);
  const assets = await variantAssets(ctx, variant?.asset_ids ?? []);
  return {
    ...(await targetOf(ctx, row, given)),
    field,
    current_text: (await currentText(ctx, row, field))?.text ?? null,
    variant: {
      name: variant?.name ?? '',
      text: text?.text ?? null,
      app_icon_name: variant?.app_icon_name ?? null,
      assets: assets.map(({ can_be_used: _, is_outdated: __, ...asset }) => asset),
    },
    share_percent: row.share_percent,
    size_that_matters: row.size_that_matters ?? '',
    confidence_level: row.confidence_level === null ? null : Number(row.confidence_level),
    // A day that has come by the time of the yes is still the day that was approved.
    start_on: given.start_on === null ? null : row.planned_start_on,
    ...(given.send_at === undefined ? {} : { send_at: given.send_at }),
    days: { read_after: experimentDays.read_after, most: experimentDays.most },
  };
}

async function timingOf(ctx: ReadContext, row: ExperimentRow, { route }: Way): Promise<Timing> {
  const zone = await zoneOf(ctx.trx, ctx.orgId);
  const date = row.planned_start_on;
  if (date === null || date <= localTime(ctx.now, zone).date) return { start_on: null };
  if (route === 'by_hand') return { start_on: date };
  return { start_on: date, send_at: momentOf({ date, minutes: 0 }, zone).toISOString() };
}

/** The task that the supervisor made for this start, while it is being prepared or asks for the yes. */
const startTasks = (ctx: Reads, id: string, states: readonly string[]) =>
  ctx.trx
    .selectFrom('tasks')
    .select(['id', 'state'])
    .where('org_id', '=', ctx.orgId)
    .where('kind', '=', 'stores.listing_experiment')
    .where('record_kind', '=', 'store_experiment')
    .where('record_id', '=', id)
    .where('state', 'in', [...states])
    .orderBy('created_at')
    .orderBy('id')
    .execute();

const openRequest = (ctx: Reads, id: string, operation: string) =>
  ctx.trx
    .selectFrom('approvals')
    .select(['id', 'state'])
    .where('org_id', '=', ctx.orgId)
    .where('operation', '=', operation)
    .where('record_id', '=', id)
    .where('state', 'in', ['pending', 'approved'])
    .orderBy('created_at', 'desc')
    .limit(1)
    .executeTakeFirst();

/**
 * Refuses what cannot start: its product is archived, it lacks something, or something else is on the listing. It
 * is asked at the request, after the yes, and by `send.approved` before anything leaves: a yes can wait for days,
 * and a check, a picture or the listing is another one by then.
 */
export async function mustBeReady(ctx: ReadContext, row: ExperimentRow): Promise<void> {
  mustBeInUse(await findProduct(ctx, row.product_id));
  const state = words(row.state);
  const [lack] = await lacksOf(ctx, row);
  if (lack !== undefined) throw refuse.state(state, lack, 'store.experiment_save');
  const before = await whatIsBefore(ctx, row);
  if (before !== null) throw refuse.state(state, before, 'store.experiment_list');
}

/** `store.experiment_start`, asked for. */
export async function askStart(
  ctx: WriteContext,
  input: Input,
): Promise<ReleaseItem<ExperimentStartPayload>> {
  const found = await findExperiment(ctx, input.experiment_id, true);
  if (found.state !== 'planned' && found.state !== 'waiting_release') {
    throw refuse.state(words(found.state), 'It has started already. Plan a new one.', 'store.experiment_get');
  }
  const request = await openRequest(ctx, found.id, 'store.experiment_start');
  if (found.state === 'waiting_release') {
    // Asked for again as it is, it is the request that waits. After the yes there is nothing to ask.
    if (request?.state !== 'pending' && !(await isAbandoned(ctx, found))) {
      throw refuse.state(
        'waiting release',
        'It has its yes, and its start is under way.',
        'store.experiment_get',
      );
    }
    if (request === undefined) await backToPlan(ctx, found.id);
  }
  // Another that waits for nothing any more gives the listing free.
  for (const other of await othersOn(ctx, found)) {
    if (await isAbandoned(ctx, other)) await backToPlan(ctx, other.id);
  }
  await mustBeReady(ctx, found);
  const { venue_id, ...way } = await wayTo(ctx, found);
  const variant = variantOf(found);
  const text =
    variant?.draft_id == null || variant.field === null
      ? null
      : await readText(ctx, variant.draft_id, variant.field);
  const [task] = await startTasks(ctx, found.id, ['preparing', 'needs_person']);
  return {
    payload: await startPayloadOf(ctx, found, { ...way, ...(await timingOf(ctx, found, way)) }),
    product_id: found.product_id,
    task_id: task?.id ?? null,
    draft_version_id: text?.version_id ?? null,
    record: { kind: 'store_experiment', id: found.id },
    // The start of an experiment is never under a standing approval (28 section 2.2).
    standing_kind: null,
    text_kind: text === null ? null : 'listing_experiment',
    venue_id,
    account_id: way.account?.id ?? null,
    route: way.route === 'by_hand' ? null : way.route,
    note: input.note ?? null,
  };
}

/** What a person types into the console, line by line. */
function settingsOf(payload: ExperimentStartPayload): string {
  const { variant, field, share_percent, confidence_level, size_that_matters, locale, element } = payload;
  const label = (field ?? element).replaceAll('_', ' ');
  const text = variant.text === null || variant.text.length > 1500 ? null : variant.text;
  const lines = [
    `Listing: ${payload.store_item_id ?? storeName(payload.store)}, ${locale}`,
    `Tested: the ${label}, one variant against the listing as it is`,
    `Variant: ${variant.name}`,
    ...(variant.app_icon_name === null ? [] : [`Icon in the build: ${variant.app_icon_name}`]),
    ...(variant.text === null ? [] : [`New ${label}: ${text ?? 'the whole text is in the experiment'}`]),
    ...(variant.assets.length === 0
      ? []
      : [`Shown in this order: ${variant.assets.map(({ name }) => name).join(', ')}`]),
    `Share of visitors: ${share_percent}%`,
    ...(confidence_level === null ? [] : [`Confidence level: ${confidence_level}%`]),
    `What would matter: ${size_that_matters}`,
    ...(payload.start_on === null ? [] : [`Not before: ${payload.start_on}`]),
  ];
  return lines.join('\n').slice(0, 4000);
}

/** The by-hand task of the start: the supervisor's own one, which had its yes, or a new one. */
async function openStartTask(ctx: WriteContext, row: ExperimentRow, payload: ExperimentStartPayload) {
  const desk = deskOf(ctx);
  const [own] = await startTasks(ctx, row.id, ['sending']);
  // One that was only planned would ask for the same a second time.
  for (const { id } of await startTasks(ctx, row.id, ['scheduled', 'preparing', 'needs_person', 'held'])) {
    await follow(desk, 'tasks', id, {
      from: ['scheduled', 'preparing', 'needs_person', 'held'],
      to: 'cancelled',
      set: { cancel_reason: 'Its start was approved, and a task by hand follows from that.' },
      event: 'task.cancelled',
    });
  }
  const note = settingsOf(payload);
  const today = localTime(ctx.now, await zoneOf(ctx.trx, ctx.orgId)).date;
  const due = payload.start_on !== null && payload.start_on > today ? payload.start_on : null;
  if (own !== undefined) {
    await follow(desk, 'tasks', own.id, {
      from: ['sending'],
      to: 'needs_person',
      set: { queue_group: 'approve', route: 'by_hand', note, due_date: due ?? today },
      event: 'task.needs_person',
    });
    return own.id;
  }
  const task = dataOf(
    await ctx.call('task.create', {
      product_id: row.product_id,
      kind: 'stores.listing_experiment',
      group: 'approve',
      route: 'by_hand',
      title: `Start the experiment on the ${row.element} in ${storeName(row.store)}`,
      why: 'Its start was approved. Set it up in the console exactly as listed, and give the day on which it started.',
      record: { kind: 'store_experiment', id: row.id },
      note,
      ...(due === null ? {} : { due_date: due }),
    }),
  );
  return task.id;
}

/** The job that does it in the store, under the key that the sweep uses for the same row. */
async function sendIt(
  ctx: WriteContext,
  { approval_id, leaves_at }: { readonly approval_id: string; readonly leaves_at: Date },
  { account }: Way,
): Promise<void> {
  await ctx.enqueue({
    kind: 'send.approved',
    payload: { approval_id },
    key: `send.approved:${approval_id}`,
    run_at: leaves_at,
    ...(account === null ? {} : { queue: `account:${account.id}` }),
  });
}

/** `store.experiment_start`, approved. It becomes `running` when the store or the person says that it started. */
export async function startIt(
  ctx: WriteContext,
  item: ApprovedItem<ExperimentStartPayload>,
): Promise<Released> {
  const { payload, approval_id, leaves_at } = item;
  const row = await findExperiment(ctx, payload.experiment_id, true);
  if (row.state !== 'waiting_release') {
    throw refuse.state(words(row.state), 'It waits for no start.', 'store.experiment_get');
  }
  if (row.start_approval_id === approval_id) {
    throw refuse.state(
      'waiting release',
      'This yes was used, and its start is under way.',
      'store.experiment_get',
    );
  }
  if (canonicalJson(await startPayloadOf(ctx, row, payload)) !== canonicalJson(payload)) {
    throw refuse.state(
      'changed',
      'The listing or the variant is another one by now. Ask for its start again.',
      'store.experiment_start',
    );
  }
  await mustBeReady(ctx, row);
  const byHand = payload.route === 'by_hand';
  const task_id = byHand ? await openStartTask(ctx, row, payload) : null;
  await ctx.trx
    .updateTable('store_experiments')
    .set({ start_approval_id: approval_id, ...(task_id === null ? {} : { task_id }) })
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', row.id)
    .execute();
  // What was approved by hand is that the task opens. The person may then take longer than a yes holds.
  if (byHand) await markSent(deskOf(ctx), approval_id);
  else await sendIt(ctx, item, payload);
  ctx.record({
    kind: 'store_experiment',
    id: row.id,
    name: experimentName(row),
    product_id: row.product_id,
  });
  ctx.audit({ details: { approval_id, route: payload.route, task_id } });
  return {
    approval_id,
    experiment: await showExperiment(ctx, row.id),
    leaves_at: byHand ? null : leaves_at,
    task_id,
  };
}

/** The stop, built again in the same way as the start. */
export async function stopPayloadOf(
  ctx: Reads,
  row: ExperimentRow,
  way: Way,
): Promise<ExperimentStopPayload> {
  return {
    ...(await targetOf(ctx, row, way)),
    variant_name: variantOf(row)?.name ?? '',
    started_on: row.started_at === null ? null : dayOf(row.started_at),
  };
}

/** `store.experiment_stop`, asked for. */
export async function askStop(ctx: WriteContext, input: Input): Promise<ReleaseItem<ExperimentStopPayload>> {
  const row = await findExperiment(ctx, input.experiment_id, true);
  if (row.state === 'planned' || row.state === 'waiting_release') {
    throw refuse.state(
      words(row.state),
      'It has not started. Withdraw its request instead.',
      'approval.cancel',
    );
  }
  if (row.state !== 'in_review' && row.state !== 'running') {
    throw refuse.state(words(row.state), 'It does not run any more.', 'store.experiment_get');
  }
  const { venue_id, ...way } = await wayTo(ctx, row);
  return {
    payload: await stopPayloadOf(ctx, row, way),
    product_id: row.product_id,
    record: { kind: 'store_experiment', id: row.id },
    standing_kind: null,
    venue_id,
    account_id: way.account?.id ?? null,
    route: way.route === 'by_hand' ? null : way.route,
    note: input.note ?? null,
  };
}

/** The tasks that read the result of an experiment. A sweep makes one at its read date. */
export async function closeReadTasks(ctx: WriteContext, id: string, done: boolean): Promise<void> {
  const desk = deskOf(ctx);
  const tasks = await ctx.trx
    .selectFrom('tasks')
    .select(['id', 'state'])
    .where('org_id', '=', ctx.orgId)
    .where('kind', '=', 'stores.experiment_read')
    .where('record_kind', '=', 'store_experiment')
    .where('record_id', '=', id)
    .where('state', 'in', ['scheduled', 'preparing', 'needs_person', 'held'])
    .execute();
  for (const task of tasks) {
    const isDone = done && task.state === 'needs_person';
    await follow(desk, 'tasks', task.id, {
      from: [task.state],
      to: isDone ? 'done' : 'cancelled',
      ...(isDone ? {} : { set: { cancel_reason: 'Its result is recorded, or it was stopped.' } }),
      event: isDone ? 'task.done' : 'task.cancelled',
    });
  }
}

/** `store.experiment_stop`, approved. It has no result from here on, whenever the store itself stops it. */
export async function stopIt(
  ctx: WriteContext,
  item: ApprovedItem<ExperimentStopPayload>,
): Promise<Released> {
  const { payload, approval_id, leaves_at } = item;
  const row = await findExperiment(ctx, payload.experiment_id, true);
  if (row.state !== 'in_review' && row.state !== 'running') {
    throw refuse.state(words(row.state), 'It does not run any more.', 'store.experiment_get');
  }
  await closeReadTasks(ctx, row.id, false);
  const byHand = payload.route === 'by_hand';
  const task_id = byHand
    ? dataOf(
        await ctx.call('task.create', {
          product_id: row.product_id,
          kind: 'other',
          group: 'unblock',
          title: `Stop the experiment on the ${row.element} in ${storeName(row.store)}`,
          why: 'Its stop was approved. The store goes on showing the variant until it is stopped in the console.',
          record: { kind: 'store_experiment', id: row.id },
          note: `Listing: ${payload.store_item_id ?? storeName(row.store)}, ${row.locale}\nVariant: ${payload.variant_name}`,
        }),
      ).id
    : null;
  // The yes of a person is what the machine asks for. What carries it out may be a job.
  await follow(deskOf(ctx), 'store_experiments', row.id, {
    from: ['in_review', 'running'],
    to: 'stopped',
    event: 'experiment.stopped',
    set: { stop_approval_id: approval_id, ...(task_id === null ? {} : { task_id }) },
  });
  // By hand the task is what was approved. Until it is done the experiment holds its listing.
  if (byHand) await markSent(deskOf(ctx), approval_id);
  else await sendIt(ctx, item, payload);
  ctx.record({
    kind: 'store_experiment',
    id: row.id,
    name: experimentName(row),
    product_id: row.product_id,
  });
  ctx.audit({ details: { approval_id, route: payload.route, task_id } });
  return {
    approval_id,
    experiment: await showExperiment(ctx, row.id),
    leaves_at: byHand ? null : leaves_at,
    task_id,
  };
}
