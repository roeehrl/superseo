/**
 * Follows a listing experiment. Chapter 11 sections 5.1, 5.3 and 12, chapter 21 section 25.
 *
 *   in review   Apple approved it: it is started there and runs from Apple's own moment
 *               Apple refused it: it is planned again, with a task that says so
 *   running     it ended at Apple without us: it is over here too
 *   always      the other changes of its listing wait, and go on once it is over and what was changed was judged
 *
 * No figure of a running experiment is asked for, here or anywhere, so none can be read before day 14. The end after 42
 * days with no verdict is the timer `experiment_extension`. An experiment that a person started by hand, as every one
 * on Google Play, has nobody to ask, and only holds its listing.
 */
import { actOf, follow } from '@superseo/api/domain/release/desk';
import { readAgain, settleGates } from '@superseo/api/domain/tasks_drafts/change';
import { gateOf, readGates, storedGates, unmetOf } from '@superseo/api/domain/tasks_drafts/gates';
import { gateDeskOf } from '@superseo/api/domain/tasks_drafts/tasks';
import { raiseTask } from '@superseo/api/machines';
import { storeName } from '@superseo/api/stores';
import type { ExperimentStartPayload } from '@superseo/api-contract/ops/main/store';
import { z } from 'zod';
import { findAtStore, isOver } from '../approved_sends_jobs/experiments.ts';
import type { JobContext } from '../context.ts';
import { GiveUpError, type Later } from '../define.ts';
import { orWait } from '../github_jobs/reading.ts';
import { contextFor } from '../operation-context.ts';
import { isLater } from '../reading/index.ts';
import { writeOnce } from '../sending/index.ts';
import { disturbedSubject } from './changes.ts';
import { type OrgCall, orgOf } from './source.ts';

const kind = 'store.experiment_follow';
const table = 'store_experiments';
const day = 86_400_000;

export const experimentPayload = z.object({ org_id: z.uuid(), experiment_id: z.uuid() });
type ExperimentPayload = z.infer<typeof experimentPayload>;

const readExperiment = ({ trx, orgId }: OrgCall, id: string) =>
  trx
    .selectFrom('store_experiments as e')
    .leftJoin('approvals as a', (join) =>
      join.onRef('a.org_id', '=', 'e.org_id').onRef('a.id', '=', 'e.start_approval_id'),
    )
    .innerJoin('products as p', (join) =>
      join.onRef('p.org_id', '=', 'e.org_id').onRef('p.id', '=', 'e.product_id'),
    )
    .select(['e.id', 'e.product_id', 'e.store', 'e.locale', 'e.element', 'e.state', 'e.start_approval_id'])
    .select(['a.payload', 'p.state as product_state'])
    .where('e.org_id', '=', orgOf({ orgId }))
    .where('e.id', '=', id)
    .executeTakeFirst();
type Experiment = NonNullable<Awaited<ReturnType<typeof readExperiment>>>;

const open: readonly string[] = ['in_review', 'running'];
const waiting = ['scheduled', 'preparing', 'held'] as const;
const gateKey = 'no_experiment_running';

/** The key of the look that comes back by itself. That of the schedule is another one. */
const heldKey = (id: string) => `${kind}:${id}:held`;
export const followLater = (call: OrgCall, experimentId: string, run_at: Date): Promise<unknown> =>
  call.enqueue({
    kind,
    payload: { experiment_id: experimentId },
    key: heldKey(experimentId),
    run_at,
  });

/**
 * Holds the other changes of the listing while the experiment is open, and looks at their gates again when it is
 * not. Two changes at once could not be told apart in the numbers.
 */
async function settleListingTasks(ctx: JobContext, call: OrgCall, experiment: Experiment): Promise<void> {
  const context = contextFor(call, ctx);
  const desk = await gateDeskOf(context);
  const tasks = await call.trx
    .selectFrom('tasks')
    .selectAll()
    .where('org_id', '=', orgOf(call))
    .where('product_id', '=', experiment.product_id)
    .where('kind', 'in', ['stores.listing_change', 'stores.listing_locale'])
    .where('state', 'in', [...waiting])
    .orderBy('id')
    .forUpdate()
    .execute();
  let isLeft = false;
  for (const task of tasks) {
    const gates = storedGates(task.gates);
    if (!gates.some(({ key }) => key === gateKey)) {
      if (!open.includes(experiment.state)) continue;
      const gate = gateOf(ctx.ids, {
        key: gateKey,
        says: `No experiment runs on the listing in ${storeName(experiment.store)}`,
      });
      // A task for another store or language has nothing to wait for.
      if (unmetOf(await readGates(desk, task, [gate])).length === 0) continue;
      gates.push(gate);
    }
    const unmet = unmetOf(await readAgain(context, task, gates));
    await settleGates(context, task, unmet);
    if (unmet.some(({ key }) => key === gateKey)) isLeft = true;
  }
  // While it is open the schedule comes every day. Afterwards nothing does, and the last change is judged for 28 days.
  if (isLeft && !open.includes(experiment.state))
    await followLater(call, experiment.id, new Date(call.clock.now().getTime() + day));
}

const settle = (ctx: JobContext, orgId: string, id: string): Promise<Experiment | null> =>
  ctx.inOrg(orgId, async (call) => {
    const experiment = await readExperiment(call, id);
    if (experiment === undefined || experiment.product_state === 'archived') return null;
    await settleListingTasks(ctx, call, experiment);
    return experiment;
  });

const run = (call: OrgCall, id: string, started_at: Date) =>
  follow(actOf(call), table, id, {
    from: ['in_review'],
    to: 'running',
    set: { started_at },
    event: 'experiment.started',
  });

/** Its result still has to be written down, which the task says once it may be read. */
const end = (call: OrgCall, { id }: Experiment) =>
  follow(actOf(call), table, id, { from: ['running'], to: 'ended', event: 'experiment.ended' });

/** A change outside the platform came between the two halves, so neither may be chosen by its result (11 section 12). */
async function askToRead(call: OrgCall, experiment: Experiment): Promise<void> {
  const disturbed = await call.trx
    .selectFrom('annotations')
    .select('starts_on')
    .where('org_id', '=', orgOf(call))
    .where('product_id', '=', experiment.product_id)
    .where('kind', '=', 'experiment_disturbed')
    .where('subject', '=', disturbedSubject(experiment.id))
    .orderBy('starts_on')
    .limit(1)
    .executeTakeFirst();
  const says =
    disturbed === undefined
      ? 'No interim result was read before it'
      : `The listing was changed outside the platform on ${disturbed.starts_on} while it ran, so its result is not used. Record it without a winner`;
  await raiseTask(call, {
    product_id: experiment.product_id,
    kind: 'stores.experiment_read',
    title: `Read the result of the experiment on ${experiment.element}`,
    reason: `It ended in ${storeName(experiment.store)}, and its read date has come. ${says}`,
    record: { kind: 'store_experiment', id: experiment.id },
    prepared: true,
  });
}

/** An experiment that ended before its read date is read when that comes: the timer looks at running ones alone. */
async function readWhenDue(call: OrgCall, experiment: Experiment): Promise<void> {
  const row = await call.trx
    .selectFrom('store_experiments')
    .select(['read_after', 'result'])
    .where('org_id', '=', orgOf(call))
    .where('id', '=', experiment.id)
    .where('state', '=', 'ended')
    .executeTakeFirst();
  if (row === undefined || row.result !== null || row.read_after === null) return;
  const due = new Date(`${row.read_after}T00:00:00Z`);
  if (due > call.clock.now()) {
    await call.enqueue({
      kind,
      payload: { experiment_id: experiment.id },
      key: `${kind}:${experiment.id}:read`,
      run_at: due,
    });
    return;
  }
  const asked = await call.trx
    .selectFrom('tasks')
    .select('id')
    .where('org_id', '=', orgOf(call))
    .where('kind', '=', 'stores.experiment_read')
    .where('record_kind', '=', 'store_experiment')
    .where('record_id', '=', experiment.id)
    .limit(1)
    .executeTakeFirst();
  if (asked === undefined) await askToRead(call, experiment);
}

async function refused(call: OrgCall, experiment: Experiment): Promise<void> {
  const moved = await follow(actOf(call), table, experiment.id, { from: ['in_review'], to: 'planned' });
  if (moved === null) return;
  await raiseTask(call, {
    product_id: experiment.product_id,
    kind: 'stores.listing_experiment',
    title: `Apple rejected the experiment on ${experiment.element}`,
    reason:
      'Its review ended as "Rejected". Apple gives its reasons in App Store Connect, under App Review, and not through its API. Change the variant and start it again, which needs a new yes.',
    record: { kind: 'store_experiment', id: experiment.id },
  });
}

/** Apple passed it. The yes to its start covers this step, and a pause holds it like anything else that leaves. */
const startAtStore = (
  ctx: JobContext,
  orgId: string,
  {
    experiment,
    connection_id,
    at_store,
  }: { experiment: Experiment; connection_id: string; at_store: string },
) =>
  writeOnce<unknown>(ctx, {
    org_id: orgId,
    async read(call) {
      const now = await readExperiment(call, experiment.id);
      if (now?.state !== 'in_review' || now.start_approval_id !== experiment.start_approval_id) return null;
      return {
        write: {
          connection_id,
          method: 'start_experiment',
          args: { experiment_id: at_store },
          key: `${kind}:${experiment.start_approval_id}`,
        },
        from: { product_id: experiment.product_id, route: 'api' },
      };
    },
    async record(call, answer) {
      const { started_at } = z.object({ started_at: z.string().nullish() }).parse(answer);
      await run(call, experiment.id, started_at == null ? call.clock.now() : new Date(started_at));
    },
    async refuse(call, reason) {
      await raiseTask(call, {
        product_id: experiment.product_id,
        kind: 'stores.listing_experiment',
        title: `Start the experiment on ${experiment.element} in App Store Connect`,
        reason: `Apple approved it, and it could not be started from here: ${reason}`,
        record: { kind: 'store_experiment', id: experiment.id },
      });
    },
  });

const passed: ReadonlySet<string | null> = new Set(['ACCEPTED', 'APPROVED']);

async function followAtStore(
  ctx: JobContext,
  orgId: string,
  experiment: Experiment,
): Promise<Later | undefined> {
  const payload = experiment.payload as unknown as ExperimentStartPayload | null;
  if (payload === null || payload.connection_id === null || payload.store_item_id === null) return undefined;
  const { connection_id } = payload;
  const found = await findAtStore(ctx, orgId, payload);
  if (found === undefined) throw new GiveUpError('App Store Connect has no experiment of this name');
  const began = found.started_at == null ? null : new Date(found.started_at);
  if (experiment.state === 'in_review') {
    if (found.state === 'REJECTED') {
      await ctx.inOrg(orgId, (call) => refused(call, experiment));
      return undefined;
    }
    if (began === null && passed.has(found.state)) {
      const started = await startAtStore(ctx, orgId, { experiment, connection_id, at_store: found.id });
      return isLater(started) ? started : undefined;
    }
    if (began === null) return undefined;
    await ctx.inOrg(orgId, (call) => run(call, experiment.id, began));
  }
  if (isOver(found)) await ctx.inOrg(orgId, (call) => end(call, experiment));
  return undefined;
}

export async function followExperiment(
  ctx: JobContext,
  { org_id, experiment_id }: ExperimentPayload,
): Promise<Later | undefined> {
  const experiment = await settle(ctx, org_id, experiment_id);
  if (experiment === null) return undefined;
  if (!open.includes(experiment.state)) {
    await ctx.inOrg(org_id, (call) => readWhenDue(call, experiment));
    return undefined;
  }
  const waits = await orWait(ctx, () => followAtStore(ctx, org_id, experiment));
  if (waits !== undefined) return waits;
  // What became of it may let its listing go, or give its result a day.
  const now = await ctx.inOrg(org_id, (call) => readExperiment(call, experiment_id));
  if (now === undefined || now.state === experiment.state) return undefined;
  await settle(ctx, org_id, experiment_id);
  await ctx.inOrg(org_id, (call) => readWhenDue(call, now));
  return undefined;
}
