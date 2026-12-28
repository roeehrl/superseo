/**
 * The guards that the engine holds itself: the column "Refused when" of chapter 21, as far as the record and
 * the records under it answer it. What needs more than that belongs to the handler, which knows the input:
 * the hash that a page showed, the checks of a draft, the approver rule, `confirm: true`.
 */
import { refuse } from '@superseo/api-contract/ops';
import type { MachineTable, PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { type HardSwitches, readSwitches } from '../../pipeline/switches.ts';
import { type InOrg, inOrgOf } from './in-org.ts';
import type { Values } from './side-fields.ts';
import { campaignWentOut, roundOpened, tasksOfPlanItem, tasksOfRevision, taskWentOut } from './went-out.ts';

/** `AGENTS` of the configuration: the hard form of `kill.org_agents`, for every organization (25 section 12). */
export type HardAgents = Pick<HardSwitches, 'agents'>;

export interface Guarded {
  readonly call: PortCall<Trx>;
  readonly hard: HardAgents;
  readonly from: string;
  readonly to: string;
  /** The record as it was locked. */
  readonly row: Values;
  readonly set: Values;
  /** The operation whose row of the machine is used. */
  readonly operation: string;
  /** The change is the default of a decision, taken by its job. */
  readonly byDefault: boolean;
}

type Guard = (change: Guarded) => void | Promise<void>;

const day = 24 * 3_600_000;
const timeOf = (value: unknown): number | null =>
  value === null || value === undefined ? null : new Date(value as string | Date).getTime();
const after = (change: Guarded, column: string): unknown =>
  column in change.set ? change.set[column] : change.row[column];
const text = (value: unknown): string => (typeof value === 'string' ? value : '');

/** Whether the organization's agents or the product are paused, or stopped by a switch of the platform. */
export async function decisionsPaused(
  call: PortCall<Trx>,
  productId: string | null,
  hard: HardAgents,
): Promise<boolean> {
  if (!hard.agents) return true;
  const { on, agentsPaused } = await readSwitches(call.trx, call.orgId);
  if (agentsPaused || ['kill.org_agents', 'read_only', 'abuse.suspend'].some((key) => on.has(key)))
    return true;
  if (productId === null) return false;
  const product = await call.trx
    .selectFrom('products')
    .select(['paused', 'state'])
    .where('org_id', '=', call.orgId)
    .where('id', '=', productId)
    .executeTakeFirst();
  return product !== undefined && (product.paused || product.state === 'archived');
}

/** Chapter 21 section 26. A default is taken only while the record still says so and its time has passed. */
async function defaultHolds({ call, from, row, hard }: Guarded): Promise<void> {
  if (row.default_action === 'wait' || row.default_action === null) {
    throw refuse.state(from, 'It waits for a person and is never decided by default.');
  }
  const answerBy = timeOf(row.answer_by);
  if (answerBy === null || answerBy > call.clock.now().getTime()) {
    throw refuse.state(from, 'The time for an answer has not passed.');
  }
  if (await decisionsPaused(call, text(row.product_id) || null, hard)) {
    throw refuse.paused('The agents are paused. A default is taken when the pause ends.', {
      operation: 'org.agents_resume',
    });
  }
}

/** Until when the undo of each kind of decision is open. Throws the refusal when it is closed. */
export async function undoIsOpen(at: InOrg, table: MachineTable, row: Values, state: string): Promise<void> {
  if (row.defaulted_at === null) throw refuse.state(state, 'It was not decided by default.');
  const id = String(row.id);
  switch (table) {
    case 'plan_items':
      if (await taskWentOut(at, await tasksOfPlanItem(at, id))) {
        throw refuse.state(state, 'One of its tasks already went out.', 'plan.item_withdraw');
      }
      return;
    case 'campaigns':
      if (await campaignWentOut(at, id)) {
        throw refuse.state(state, 'An item of it already left. Pause it, or discard it.', 'campaign.pause');
      }
      return;
    case 'revisions':
      if (await taskWentOut(at, await tasksOfRevision(at, id))) {
        throw refuse.state(state, 'A task it added already went out.', 'revision.propose');
      }
      return;
    case 'prompt_sets':
      if (await roundOpened(at, id)) {
        throw refuse.state(state, 'A round has opened with it.', 'sample.set_release');
      }
      return;
    default:
      return;
  }
}

async function noRunningSequence(
  { call, from }: Guarded,
  column: 'product_id' | 'campaign_id' | 'mailbox_id',
  id: string,
): Promise<void> {
  const running = await call.trx
    .selectFrom('sequences')
    .select('name')
    .where('org_id', '=', call.orgId)
    .where(column, '=', id)
    .where('state', '=', 'running')
    .limit(1)
    .executeTakeFirst();
  if (running !== undefined) {
    throw refuse.state(from, `The sequence "${running.name}" is running.`, 'outreach.sequence_pause');
  }
}

const guards: Partial<Record<MachineTable, Guard>> = {
  async products(change) {
    if (change.to !== 'archived') return;
    const id = String(change.row.id);
    await noRunningSequence(change, 'product_id', id);
    const live = await change.call.trx
      .selectFrom('browser_sessions')
      .select('id')
      .where('org_id', '=', change.call.orgId)
      .where('product_id', '=', id)
      .where('state', 'in', ['starting', 'running', 'handoff', 'closing'])
      .limit(1)
      .executeTakeFirst();
    if (live !== undefined) {
      throw refuse.state(change.from, `The browser session ${live.id} is live.`, 'browser.session_close');
    }
  },
  async plan_items({ call, to, from, row }) {
    if (to !== 'done') return;
    const open = await call.trx
      .selectFrom('tasks')
      .select('title')
      .where('org_id', '=', call.orgId)
      .where('plan_item_id', '=', String(row.id))
      .where('state', 'in', ['scheduled', 'preparing', 'needs_person', 'held', 'sending'])
      .limit(1)
      .executeTakeFirst();
    if (open !== undefined)
      throw refuse.state(from, `The task "${open.title}" is still open.`, 'task.complete');
  },
  tasks(change) {
    const { call, from, to, row } = change;
    const windowEnds = timeOf(row.window_ends_at);
    if (
      (from === 'skipped' || from === 'not_posted') &&
      to === 'scheduled' &&
      windowEnds !== null &&
      windowEnds <= call.clock.now().getTime()
    ) {
      throw refuse.state(from, 'Its conversation is closed or its window has passed.', 'task.create');
    }
    if (from === 'needs_person' && to === 'scheduled' && Number(row.handoff_tries) >= 3) {
      throw refuse.state(from, 'It was tried 3 times. It waits for the person.', 'browser.handoff_take');
    }
  },
  async campaigns(change) {
    const { call, from, to, row, byDefault } = change;
    if (to === 'finished') await noRunningSequence(change, 'campaign_id', String(row.id));
    if (to !== 'active' || from !== 'proposed' || byDefault) return;
    const audience = await call.trx
      .selectFrom('audiences')
      .select('state')
      .where('org_id', '=', call.orgId)
      .where('id', '=', String(row.audience_id))
      .executeTakeFirst();
    if (audience?.state !== 'confirmed') {
      throw refuse.state(from, 'Its audience is not confirmed.', 'audience.confirm');
    }
  },
  approvals({ call, from, to, row }) {
    const now = call.clock.now().getTime();
    const expires = timeOf(row.expires_at);
    if (from === 'pending' && to === 'approved' && expires !== null && expires <= now) {
      throw refuse.expired('The request has expired. Ask for the approval again.', {
        operation: 'approval.request',
      });
    }
    const useBy = timeOf(row.use_by);
    if (
      to === 'used' &&
      row.kind !== 'standing' &&
      !coversSends(row) &&
      useBy !== null &&
      useBy <= now &&
      row.sending_since === null
    ) {
      throw refuse.expired('The approval was not used in time. Ask for it again.', {
        operation: 'approval.request',
      });
    }
  },
  standing_approvals(change) {
    const { call, from, to, operation } = change;
    const now = call.clock.now().getTime();
    const ends = timeOf(after(change, 'ends_at')) ?? 0;
    if (to === 'active' && ends <= now) {
      throw refuse.state(from, 'Its end has passed.', 'standing.renew');
    }
    if (['standing.give', 'standing.renew'].includes(operation) && ends > now + 90 * day) {
      throw refuse.invalid('ends_at', 'The end is at most 90 days ahead.');
    }
  },
  mailboxes({ call, from, to, row }) {
    const wait = timeOf(row.resume_not_before);
    if (from === 'paused_itself' && to === 'ramping' && wait !== null && wait > call.clock.now().getTime()) {
      throw refuse.limit(
        "Gmail's own daily limit was reached. It can be resumed after 24 hours.",
        new Date(wait),
      );
    }
  },
  async connections(change) {
    if (change.to !== 'removed' || change.operation !== 'connection.disconnect') return;
    const mailboxes = await change.call.trx
      .selectFrom('mailboxes')
      .select('id')
      .where('org_id', '=', change.call.orgId)
      .where('connection_id', '=', String(change.row.id))
      .execute();
    for (const { id } of mailboxes) await noRunningSequence(change, 'mailbox_id', id);
  },
  handoffs({ call, from, to, row, operation }) {
    const person = 'membershipId' in call.caller ? call.caller.membershipId : null;
    if (operation === 'browser.handoff_return' && to === 'returned' && row.taken_by !== person) {
      throw refuse.state(
        from,
        'Another person took it, and that person hands it back.',
        'browser.handoff_list',
      );
    }
  },
  page_sets(change) {
    if (change.to === 'expanding' && after(change, 'pilot_reviewed_at') === null) {
      throw refuse.state(change.from, 'No review of its pilot is recorded.', 'source.page_set_update');
    }
  },
  store_experiments({ call, from, to, row }) {
    const readAfter = timeOf(row.read_after);
    if (to === 'read' && readAfter !== null && readAfter > call.clock.now().getTime()) {
      throw refuse.state(from, 'It is before its read date.', 'store.experiment_list');
    }
  },
  notifications(change) {
    if (change.to !== 'snoozed') return;
    if (change.row.urgency === 'fyi') {
      throw refuse.state(change.from, 'A notice that asks for nothing is not left until later.');
    }
    const until = timeOf(after(change, 'snoozed_until'));
    const now = change.call.clock.now().getTime();
    if (until === null || until <= now || until > now + 28 * day) {
      throw refuse.invalid('until', 'Give a date in the next 28 days.');
    }
  },
};

/** The yes for a sequence or a prompt set covers every send that lies in it, and is used up at its end date. */
export const coversSends = (approval: Values): boolean =>
  ['sequence', 'prompt_set'].includes(String(approval.record_kind)) ||
  ['outreach.sequence_start', 'sample.set_release'].includes(String(approval.operation));

export async function guard(change: Guarded, table: MachineTable): Promise<void> {
  if (change.byDefault) await defaultHolds(change);
  if (change.operation === 'decision.undo')
    await undoIsOpen(inOrgOf(change.call), table, change.row, change.from);
  await guards[table]?.(change);
}
