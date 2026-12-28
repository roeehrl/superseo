/**
 * What stands still while a product is paused, and what ends when it is archived. Chapter 21 sections 2, 4, 6, 15
 * and 28, chapter 19 section 23.
 */
import { resumeHeld, stopRuns } from '@superseo/agents/runs';
import { runMachine } from '@superseo/api-contract/manifest/machines/run';
import { refuse } from '@superseo/api-contract/ops';
import type { MachinePort } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import type { ReadContext, WriteContext } from '../../context.ts';
import { wakeForWordsOf } from '../conversations/wake.ts';
import { actOf, deskOf, follow } from '../release/desk.ts';
import { cancelRow } from '../release/rows.ts';
import { endItself } from '../release/standing-stop.ts';
import { productPaused as pausedReason } from '../tasks_drafts/hold-reasons.ts';
import { letGo } from '../tasks_drafts/let-go.ts';
import { mustBeInUse, type Product, some } from './find.ts';

const activeRuns = runMachine.states.filter((state) => !('end' in state)).map(({ key }) => key);
const openTasks = ['scheduled', 'preparing', 'needs_person', 'held'] as const;
const openStanding = ['proposed', 'active', 'paused'] as const;

export { pausedReason };

const archivedReason = 'The product was archived';

const runsOf = async (ctx: ReadContext, productId: string): Promise<string[]> => {
  const rows = await ctx.trx
    .selectFrom('runs')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', productId)
    .where('state', 'in', activeRuns)
    .orderBy('id')
    .execute();
  return rows.map(({ id }) => id);
};

const tasksOf = async (
  ctx: ReadContext,
  productId: string,
  states: readonly string[],
  heldReason?: string,
): Promise<string[]> => {
  const rows = await ctx.trx
    .selectFrom('tasks')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', productId)
    .where('state', 'in', [...states])
    .$if(heldReason !== undefined, (query) => query.where('held_reason', '=', heldReason ?? ''))
    .orderBy('id')
    .execute();
  return rows.map(({ id }) => id);
};

/** The requests of the product in these states. One that has begun to leave is out of anybody's hands. */
const requestsOf = (ctx: ReadContext, productId: string, states: readonly string[]) =>
  ctx.trx
    .selectFrom('approvals')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', productId)
    .where('state', 'in', [...states])
    .where('sending_since', 'is', null)
    .where('sends_done', '=', 0)
    .orderBy('id');

const standingOf = async (ctx: ReadContext, productId: string): Promise<string[]> => {
  const rows = await ctx.trx
    .selectFrom('standing_approvals')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', productId)
    .where('state', 'in', [...openStanding])
    .orderBy('id')
    .execute();
  return rows.map(({ id }) => id);
};

/** Approved and not all of it out yet. A pause keeps it, and it is checked again as it leaves. */
const itemsWaiting = async (ctx: ReadContext, productId: string): Promise<number> => {
  const { n } = await ctx.trx
    .selectFrom('approvals')
    .select((eb) => eb.fn.countAll().as('n'))
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', productId)
    .where('state', '=', 'approved')
    .executeTakeFirstOrThrow();
  return Number(n);
};

export async function heldByPause(ctx: ReadContext, productId: string) {
  return {
    runs: (await runsOf(ctx, productId)).length,
    planned: (await tasksOf(ctx, productId, ['scheduled'])).length,
    held: (await tasksOf(ctx, productId, ['held'], pausedReason)).length,
    items: await itemsWaiting(ctx, productId),
  };
}

/** Holds the tasks that are planned. One that a run prepares keeps its run, which stands still by itself. */
export async function holdTasks(ctx: WriteContext, productId: string): Promise<number> {
  const ids = await tasksOf(ctx, productId, ['scheduled']);
  for (const id of ids) {
    await follow(actOf(ctx.port), 'tasks', id, {
      from: ['scheduled'],
      to: 'held',
      set: { held_reason: pausedReason },
      event: 'task.held',
      params: { reason: pausedReason },
    });
  }
  return ids.length;
}

export async function goOn(ctx: WriteContext, productId: string): Promise<{ runs: number; tasks: number }> {
  let tasks = 0;
  for (const id of await tasksOf(ctx, productId, ['held'], pausedReason))
    if (await letGo(actOf(ctx.port), id, [pausedReason])) tasks += 1;
  const runs = await resumeHeld(ctx.port, { orgId: ctx.orgId, productId });
  await wakeForWordsOf(ctx, productId);
  return { runs, tasks };
}

/** The two refusals of the machine, for the question that comes before the archive. */
export async function mayArchive(ctx: ReadContext, product: Product): Promise<void> {
  mustBeInUse(product);
  const sequence = await ctx.trx
    .selectFrom('sequences')
    .select('name')
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', product.id)
    .where('state', '=', 'running')
    .orderBy('created_at')
    .executeTakeFirst();
  if (sequence !== undefined) {
    throw refuse.state(
      product.state.replaceAll('_', ' '),
      `The sequence "${sequence.name}" is running.`,
      'outreach.sequence_pause',
    );
  }
  const session = await ctx.trx
    .selectFrom('browser_sessions')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', product.id)
    .where('state', 'in', ['starting', 'running', 'handoff', 'closing'])
    .executeTakeFirst();
  if (session !== undefined) {
    throw refuse.state(
      product.state.replaceAll('_', ' '),
      `The browser session ${session.id} is live.`,
      'browser.session_close',
    );
  }
}

/** What an archive would end, for its question. */
export async function whatEnds(ctx: ReadContext, productId: string) {
  const requests = await requestsOf(ctx, productId, ['pending', 'approved']).execute();
  // A task on its way out comes back when its request is withdrawn, and ends with the others.
  const returning = new Set(requests.map(({ task_id }) => task_id));
  const sending = (await tasksOf(ctx, productId, ['sending'])).filter((id) => returning.has(id));
  return {
    runs: (await runsOf(ctx, productId)).length,
    tasks: (await tasksOf(ctx, productId, openTasks)).length + sending.length,
    requests: requests.length,
    standing: (await standingOf(ctx, productId)).length,
  };
}

/** A run ends here as a part of the archive, so it is the platform's own step and not the call `run.stop`. */
const ownSteps: MachinePort<Trx> = {
  async transition(call, { table, id, to, set }) {
    const row = await follow(actOf(call), table, id, {
      from: activeRuns,
      to,
      ...(set === undefined ? {} : { set }),
      event: 'run.stopped',
      params: { reason: archivedReason },
    });
    return { from: '', to, row: row ?? {}, event: null };
  },
  created() {
    throw new Error('An archive makes no record');
  },
};

/** Ends all work of the product. What was made and what went out stays readable. */
export async function endWork(ctx: WriteContext, productId: string) {
  const desk = deskOf(ctx);
  const ended = { runs: 0, tasks: 0, requests: 0, standing: 0 };
  // The runs come first, so that none of them asks for or prepares anything while the rest ends.
  for (;;) {
    const [runId] = await runsOf(ctx, productId);
    if (runId === undefined) break;
    const { runIds } = await stopRuns(
      ctx.port,
      { machines: ownSteps },
      { orgId: ctx.orgId, runId, reason: archivedReason },
    );
    ended.runs += runIds.length;
  }
  // Counted before the standing approvals end, which withdraw the items under them.
  ended.requests = (await requestsOf(ctx, productId, ['pending', 'approved']).execute()).length;
  for (const id of await standingOf(ctx, productId)) {
    if (await endItself(desk, id, { reason: archivedReason })) ended.standing += 1;
  }
  const open = await requestsOf(ctx, productId, ['pending', 'approved']).forUpdate().execute();
  for (const row of open) await cancelRow(desk, row, { reason: archivedReason });
  for (const id of await tasksOf(ctx, productId, openTasks)) {
    await follow(desk, 'tasks', id, {
      from: openTasks,
      to: 'cancelled',
      set: { cancel_reason: archivedReason },
      event: 'task.cancelled',
      params: { reason: archivedReason },
    });
    ended.tasks += 1;
  }
  const waiting = await ctx.trx
    .selectFrom('browser_sessions')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', productId)
    .where('state', '=', 'queued')
    .orderBy('id')
    .execute();
  for (const { id } of waiting) {
    await follow(desk, 'browser_sessions', id, {
      from: ['queued'],
      to: 'stopped',
      set: {
        ends_as: 'stopped',
        end_reason: 'task_cancelled',
        end_detail: archivedReason,
        closed_by: ctx.who.membership_id,
        closed_via_login_id: ctx.who.login_id,
      },
      event: 'session.stopped',
      params: { reason: 'task_cancelled' },
    });
  }
  return ended;
}

export const countWords = {
  runs: (n: number) => some(n, 'run', 'runs'),
  tasks: (n: number) => some(n, 'task', 'tasks'),
  requests: (n: number) => some(n, 'request', 'requests'),
  standing: (n: number) => some(n, 'standing approval', 'standing approvals'),
  items: (n: number) => some(n, 'approved item', 'approved items'),
};
