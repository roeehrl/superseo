/**
 * `decision.undo`: a decision that was taken by default waits for a person again, and is never decided by
 * default a second time. Chapter 21 section 26.
 *
 *   await undoDecision(call, ports.machines, { record_kind: 'plan_item', record_id });
 *
 * The engine refuses it with `state` when nothing was decided by default or when something already went out.
 */
import { refuse } from '@superseo/api-contract/ops';
import type { MachinePort, MachineTable, PortCall, Transitioned } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { type DecisionKind, decisionRecords, isDecisionKind } from './decision-records.ts';
import { undoIsOpen } from './guards.ts';
import { type InOrg, inOrgOf } from './in-org.ts';
import { tasksOfCampaign, tasksOfPlanItem, tasksOfRevision } from './went-out.ts';

export interface Undone {
  readonly record_kind: DecisionKind;
  readonly record_id: string;
  /** The state it waits in again. */
  readonly state: string;
  /** The tasks that had not gone out and were cancelled. */
  readonly cancelled_task_ids: readonly string[];
  /** The number of the event. */
  readonly event: number | null;
}

const reason = 'The decision it came from was undone';
const openTasks = ['scheduled', 'preparing', 'needs_person', 'held'] as const;

/** Cancels the tasks that did not go out, with the requests and the released items that wait under them. */
async function cancelTasks(
  call: PortCall<Trx>,
  machines: MachinePort<Trx>,
  ids: readonly string[],
): Promise<string[]> {
  if (ids.length === 0) return [];
  const approvals = await call.trx
    .selectFrom('approvals')
    .select('id')
    .where('org_id', '=', call.orgId)
    .where('task_id', 'in', [...ids])
    .where('state', 'in', ['pending', 'approved'])
    .execute();
  for (const { id } of approvals) {
    await machines.transition(call, {
      table: 'approvals',
      id,
      to: 'cancelled',
      as: 'approval.cancel',
      set: { cancel_reason: reason },
    });
  }
  const drafts = await call.trx
    .selectFrom('drafts')
    .select('id')
    .where('org_id', '=', call.orgId)
    .where('task_id', 'in', [...ids])
    .where('state', 'in', ['waiting_approval', 'approved'])
    .execute();
  for (const { id } of drafts) {
    await machines.transition(call, { table: 'drafts', id, to: 'ready', as: 'approval.cancel' });
  }
  const tasks = await call.trx
    .selectFrom('tasks')
    .select('id')
    .where('org_id', '=', call.orgId)
    .where('id', 'in', [...ids])
    .where('state', 'in', openTasks)
    .execute();
  for (const { id } of tasks) {
    await machines.transition(call, {
      table: 'tasks',
      id,
      to: 'cancelled',
      as: 'task.cancel',
      set: { cancel_reason: reason },
    });
  }
  return tasks.map(({ id }) => id);
}

const again = (
  call: PortCall<Trx>,
  machines: MachinePort<Trx>,
  table: MachineTable,
  id: string,
  to: string,
) => machines.transition(call, { table, id, to, as: 'decision.undo' });

/** Its running sequences sent nothing yet, and they do not start now. Its audience waits with it. */
async function undoCampaign(
  call: PortCall<Trx>,
  machines: MachinePort<Trx>,
  id: string,
): Promise<[Transitioned, string[]]> {
  const held = await call.trx
    .selectFrom('campaigns')
    .select(['audience_id', 'defaulted_at'])
    .where('org_id', '=', call.orgId)
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirst();
  const change = await again(call, machines, 'campaigns', id, 'proposed');
  const sequences = await call.trx
    .selectFrom('sequences')
    .select('id')
    .where('org_id', '=', call.orgId)
    .where('campaign_id', '=', id)
    .where('state', '=', 'running')
    .execute();
  for (const sequence of sequences) {
    await machines.transition(call, {
      table: 'sequences',
      id: sequence.id,
      to: 'paused',
      as: 'outreach.sequence_pause',
    });
  }
  if (held !== undefined && held.defaulted_at !== null) {
    await call.trx
      .updateTable('audiences')
      .set({ state: 'proposed', confirmed_at: null, defaulted_at: null, default_action: 'wait' })
      .where('org_id', '=', call.orgId)
      .where('id', '=', held.audience_id)
      .where('defaulted_at', '=', held.defaulted_at)
      .where(({ not, exists, selectFrom }) =>
        not(
          exists(
            selectFrom('campaigns')
              .select('id')
              .where('audience_id', '=', held.audience_id)
              .where('state', 'in', ['active', 'paused']),
          ),
        ),
      )
      .execute();
  }
  return [change, await cancelTasks(call, machines, await tasksOfCampaign(inOrgOf(call), id))];
}

/** An audience has no machine of its own, and is decided by itself only where no campaign waits with it. */
async function undoAudience(call: PortCall<Trx>, id: string): Promise<number> {
  const row = await call.trx
    .selectFrom('audiences')
    .selectAll()
    .where('org_id', '=', call.orgId)
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirst();
  if (row === undefined) throw refuse.notFound('audience');
  if (row.defaulted_at === null) throw refuse.state(row.state, 'It was not decided by default.');
  const campaign = await call.trx
    .selectFrom('campaigns')
    .select('name')
    .where('org_id', '=', call.orgId)
    .where('audience_id', '=', id)
    .where('state', 'in', ['active', 'paused', 'finished'])
    .limit(1)
    .executeTakeFirst();
  if (campaign !== undefined) {
    throw refuse.state(row.state, `The campaign "${campaign.name}" works on it.`, 'campaign.pause');
  }
  await call.trx
    .updateTable('audiences')
    .set({
      state: 'proposed',
      confirmed_at: null,
      confirmed_by: null,
      confirmed_via_login_id: null,
      defaulted_at: null,
      default_action: 'wait',
    })
    .where('org_id', '=', call.orgId)
    .where('id', '=', id)
    .execute();
  return call.emit({
    name: 'decision.undone',
    record: { kind: 'audience', id },
    product_id: row.product_id,
    state_before: row.state,
    state_after: 'proposed',
  });
}

export async function undoDecision(
  call: PortCall<Trx>,
  machines: MachinePort<Trx>,
  { record_kind, record_id: id }: { readonly record_kind: string; readonly record_id: string },
): Promise<Undone> {
  if (!isDecisionKind(record_kind)) throw refuse.invalid('record_kind', 'No decision of this kind waits.');
  const state = decisionRecords[record_kind].waitsIn;
  const undone = (event: number | null, cancelled_task_ids: readonly string[] = []): Undone => ({
    record_kind,
    record_id: id,
    state: state ?? '',
    cancelled_task_ids,
    event,
  });
  switch (record_kind) {
    case 'plan_item': {
      const change = await again(call, machines, 'plan_items', id, 'proposed');
      return undone(
        change.event,
        await cancelTasks(call, machines, await tasksOfPlanItem(inOrgOf(call), id)),
      );
    }
    case 'campaign': {
      const [change, tasks] = await undoCampaign(call, machines, id);
      return undone(change.event, tasks);
    }
    case 'revision': {
      const change = await again(call, machines, 'revisions', id, 'proposed');
      return undone(
        change.event,
        await cancelTasks(call, machines, await tasksOfRevision(inOrgOf(call), id)),
      );
    }
    case 'org_lesson': {
      // Whoever undoes it takes its rule out of the instructions: domain/instructions/apply-lesson.ts.
      const change = await again(call, machines, 'org_lessons', id, 'proposed');
      return undone(change.event);
    }
    case 'prompt_set': {
      const change = await again(call, machines, 'prompt_sets', id, 'waiting_release');
      return undone(change.event);
    }
    case 'audience':
      return undone(await undoAudience(call, id));
    case 'product_profile':
      throw refuse.state('open', 'The question can be answered at any time.', 'product.question_answer');
  }
}

/** Whether the undo is open, for a list. */
export async function canUndo(
  at: InOrg,
  kind: DecisionKind,
  row: Readonly<Record<string, unknown>>,
): Promise<boolean> {
  if (kind === 'product_profile' || row.defaulted_at === null) return false;
  if (kind === 'audience') {
    const used = await at.trx
      .selectFrom('campaigns')
      .select('id')
      .where('org_id', '=', at.orgId)
      .where('audience_id', '=', String(row.id))
      .where('state', 'in', ['active', 'paused', 'finished'])
      .limit(1)
      .executeTakeFirst();
    return used === undefined;
  }
  const undoable = {
    plan_item: ['accepted', 'running'],
    campaign: ['active'],
    revision: ['accepted', 'applied'],
    org_lesson: ['applied', 'waiting_review'],
    prompt_set: ['released'],
  }[kind];
  if (!undoable.includes(String(row.state))) return false;
  try {
    await undoIsOpen(at, decisionRecords[kind].table as MachineTable, row, String(row.state));
    return true;
  } catch (error) {
    if (error instanceof Error && error.name === 'RefusedError') return false;
    throw error;
  }
}
