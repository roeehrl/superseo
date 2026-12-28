/**
 * The one way in which an approved item leaves. Chapter 19 section 7, chapter 21 sections 4 and 8, chapter 25
 * section 6.
 *
 *   1. One transaction builds the payload again, asks the release rule and marks the item as `sending`. It
 *      commits before the provider is called.
 *   2. The provider is called with no transaction open. The id of the approval is the key of the write, so the
 *      connector host answers what the first try did, or asks the provider whether it is there.
 *   3. One transaction marks the item as sent, records what stands now and ends its task, or gives the task back
 *      to a person with the provider's words.
 *
 * An item that is found `sending` was cut between 1 and 3. It leaves again only when it still may. When it no
 * longer may, and nobody knows whether it left, a person looks at the provider.
 */

import { raiseTask } from '@superseo/api/machines';
import type { ApprovalRow } from '@superseo/api/release';
import type { TaskKind } from '@superseo/api-contract/manifest/task-kinds';
import { RefusedError } from '@superseo/api-contract/ops';
import type { PortCall, ReleasePayload } from '@superseo/api-contract/ports';
import { isConnectorError } from '@superseo/connectors';
import type { Trx } from '@superseo/db';
import {
  beginSending,
  clearSending,
  type Desk,
  deskFor,
  type Leave,
  markRefused,
  markSent,
  mayLeave,
  messageMayLeave,
  type WriteContext,
} from '../api.ts';
import type { JobContext } from '../context.ts';
import { type Later, later } from '../define.ts';
import { contextFor } from '../operation-context.ts';
import { buildAgain } from './builders.ts';
import { failedAs, type Written, writtenUnder } from './outcome.ts';

export interface Item {
  readonly org_id: string;
  readonly approval_id: string;
  /** One message of a sequence, whose approval lists them all. `id` is that of `sequence_messages`. */
  readonly message?: { readonly id: string; readonly payload: ReleasePayload; readonly to: string };
}

export interface ProviderWrite {
  readonly connection_id: string;
  readonly method: string;
  readonly args: unknown;
}

export interface Sending {
  readonly ctx: JobContext;
  readonly row: ApprovalRow;
  /**
   * One write through the connector host. An item that takes several names each after the first, so that each
   * has a key of its own and a repeated job goes on where it stopped.
   */
  write(asked: ProviderWrite, step?: string): Promise<unknown>;
  /** What an earlier try did. Its arguments have to be the same again, so they leave out what came since. */
  readonly before: Written;
}

/** What is an operation's own: whom it asks, and what it records. */
export interface Carrier<Prepared, Answer> {
  /** Reads what the write needs, in the transaction that marks the item. It runs again after a cut. */
  prepare(ctx: WriteContext, row: ApprovalRow): Promise<Prepared>;
  /**
   * Asks the provider, with no transaction open. A `Later` puts the item back unsent, for something that was
   * seen right before, such as an answer in the thread.
   */
  send(sending: Sending, prepared: Prepared): Promise<Answer | Later>;
  /**
   * Whether an item that was cut is at the provider, where the provider can be asked. Without it the connector
   * host looks right before it writes again, and an item that may not be written again waits for a person.
   */
  look?(sending: Sending, prepared: Prepared): Promise<Answer | null>;
  /** Writes down what stands now: the placement, the message, the state of the record. */
  record(ctx: WriteContext, row: ApprovalRow, answer: Answer, prepared: Prepared): Promise<void>;
  /** What the record says when it did not leave. The approval and the task are done. */
  refused?(ctx: WriteContext, row: ApprovalRow, reason: string): Promise<void>;
}

export type Left =
  | { readonly end: 'sent' }
  /** This recipient is written to no more. The rest of a sequence goes on. */
  | { readonly end: 'skip'; readonly reason: string }
  /** It does not leave: void, expired, cancelled, or something it rests on is gone. */
  | { readonly end: 'never'; readonly reason: string }
  /** The provider, or a rule of the operation, refused it. A person was asked. */
  | { readonly end: 'refused'; readonly reason: string }
  /** Nobody knows whether it left. A person was asked to look. */
  | { readonly end: 'unknown'; readonly reason: string };

const minute = 60_000;
/** How long an item that a pause holds waits before it is looked at again. */
const heldMs = 10 * minute;
/** Another message under the same approval is on its way. Longer than a write lasts. */
const otherMessageMs = 5 * minute;

const isLater = (value: unknown): value is Later =>
  typeof value === 'object' && value !== null && 'later' in value && 'because' in value;

/** The key under which the connector host keeps the writes of an item. */
export const keyOf = ({ approval_id, message }: Item): string =>
  message === undefined ? approval_id : `${approval_id}:${message.id}`;

/** Undoes the transaction that would have let a cut item go again. */
class NotAgain extends Error {
  readonly leave: Leave;
  constructor(leave: Leave) {
    super('It may not leave again');
    this.leave = leave;
  }
}

/** Hands the task of an item to a person, under "Would move faster with you", with the reason. */
async function unblock(desk: Desk, row: ApprovalRow, reason: string): Promise<void> {
  const { call, trx, orgId } = desk;
  if (row.task_id !== null) {
    const task = await trx
      .selectFrom('tasks')
      .select('state')
      .where('org_id', '=', orgId)
      .where('id', '=', row.task_id)
      .forUpdate()
      .executeTakeFirst();
    if (task?.state === 'sending') {
      await desk.transition({
        table: 'tasks',
        id: row.task_id,
        from: ['sending'],
        to: 'needs_person',
        event: 'task.send_refused',
        set: { queue_group: 'unblock', reason },
      });
    }
    return;
  }
  if (row.product_id === null) return;
  await raiseTask(call, {
    product_id: row.product_id,
    campaign_id: row.campaign_id,
    kind: kindFor(row),
    title: 'Something you approved did not leave',
    reason,
    record: { kind: 'approval', id: row.id },
  });
}

/** An item without a task gets one of the kind that its record, its mailbox or its place gives. */
const kindFor = ({ mailbox_id, record_kind }: ApprovalRow): TaskKind =>
  mailbox_id !== null
    ? 'outreach.unsorted'
    : record_kind === 'store_experiment'
      ? 'stores.listing_experiment'
      : 'communities.venue_review';

/** Its item left, so its task is done. One that a person took back meanwhile stays with them. */
async function endTask(desk: Desk, taskId: string | null): Promise<void> {
  if (taskId === null) return;
  const task = await desk.trx
    .selectFrom('tasks')
    .select('state')
    .where('org_id', '=', desk.orgId)
    .where('id', '=', taskId)
    .forUpdate()
    .executeTakeFirst();
  if (task?.state !== 'sending') return;
  await desk.transition({ table: 'tasks', id: taskId, from: ['sending'], to: 'done' });
}

export async function leave<Prepared, Answer>(
  ctx: JobContext,
  item: Item,
  carrier: Carrier<Prepared, Answer>,
): Promise<Later | Left> {
  const { org_id, approval_id, message } = item;
  const key = keyOf(item);
  const { clock, hard, ports } = ctx;
  const deskOf = (call: PortCall<Trx>) => deskFor(call, ports.machines, hard);
  const inDesk = <Result>(work: (desk: Desk, own: WriteContext) => Promise<Result>) =>
    ctx.inOrg(org_id, (call) => work(deskOf(call), contextFor(call, ctx)));

  /** The item goes back to a person. What was marked as leaving is so no more. */
  const giveBack = (row: ApprovalRow, reason: string): Promise<Left> =>
    inDesk(async (desk, own) => {
      await markRefused(desk, approval_id, reason);
      await unblock(desk, row, reason);
      await carrier.refused?.(own, row, reason);
      return { end: 'refused', reason };
    });

  const ask = async (
    desk: Desk,
    own: WriteContext,
    row: ApprovalRow,
  ): Promise<Leave | { refused: string }> => {
    if (message !== undefined) {
      return messageMayLeave(desk, { approval_id, message: message.payload, to: message.to });
    }
    try {
      return await mayLeave(desk, { approval_id, payload: await buildAgain(own, row) });
    } catch (error) {
      if (!(error instanceof RefusedError)) throw error;
      // The release rule knows an item that is over for good better than the operation, which only refuses.
      const known = await mayLeave(desk, { approval_id, payload: row.payload as ReleasePayload });
      return known.outcome === 'go' ? { refused: error.message } : known;
    }
  };

  type Taken =
    | { readonly go: Prepared; readonly row: ApprovalRow; readonly before: Written }
    | { readonly leave: Leave }
    | { readonly refused: string; readonly row: ApprovalRow }
    | { readonly end: Left };

  const sendingOf = (row: ApprovalRow, before: Written): Sending => ({
    ctx,
    row,
    before,
    async write(asked, step) {
      if (step === undefined && before.state === 'done') return before.answer;
      const own = step === undefined ? key : `${key}:${step}`;
      return (await ports.connectors.host.write(org_id, { ...asked, key: own })).answer;
    },
  });
  const readRow = (trx: Trx) =>
    trx
      .selectFrom('approvals')
      .selectAll()
      .where('org_id', '=', org_id)
      .where('id', '=', approval_id)
      .forUpdate()
      .executeTakeFirst();
  const isMessageRecorded = async (trx: Trx): Promise<boolean> => {
    if (message === undefined) return false;
    const found = await trx
      .selectFrom('mail_messages')
      .select('id')
      .where('org_id', '=', org_id)
      .where('sequence_message_id', '=', message.id)
      .where('direction', '=', 'outbound')
      .limit(1)
      .executeTakeFirst();
    return found !== undefined;
  };
  const record = (row: ApprovalRow, answer: Answer, prepared: Prepared): Promise<Left> =>
    inDesk(async (desk, own) => {
      if (await isMessageRecorded(desk.trx)) return { end: 'sent' };
      const { used } = await markSent(desk, approval_id);
      await carrier.record(own, row, answer, prepared);
      if (used) await endTask(desk, row.task_id);
      return { end: 'sent' };
    });

  /** An item whose write was begun and never answered, looked up. Null: it is not there, or nobody can say. */
  let isNotThere = false;
  const lookUp = async (): Promise<Left | null> => {
    const { look } = carrier;
    if (look === undefined) return null;
    const cut = await inDesk(async (desk, own) => {
      const before = await writtenUnder(desk.trx, org_id, key);
      const row = await readRow(desk.trx);
      if (before.state !== 'started' || row?.state !== 'approved') return null;
      return { row, before, prepared: await carrier.prepare(own, row) };
    });
    if (cut === null) return null;
    const found = await look(sendingOf(cut.row, cut.before), cut.prepared);
    isNotThere = found === null;
    return found === null ? null : record(cut.row, found, cut.prepared);
  };

  const takeUp = (): Promise<Taken> =>
    inDesk(async (desk, own): Promise<Taken> => {
      const row = await readRow(desk.trx);
      if (row === undefined) return { end: { end: 'never', reason: 'No approval holds it' } };
      const before = await writtenUnder(desk.trx, org_id, key);
      if (message !== undefined && before.state === 'done' && (await isMessageRecorded(desk.trx))) {
        return { end: { end: 'sent' } };
      }
      if (row.state === 'used' && before.state !== 'done') {
        return message === undefined
          ? { end: { end: 'sent' } }
          : { end: { end: 'never', reason: 'Its approval is already used' } };
      }
      if (row.state === 'used' && message === undefined) return { end: { end: 'sent' } };
      if (before.state === 'done') return { go: await carrier.prepare(own, row), row, before };
      const { sending_since } = row;
      if (sending_since !== null && message !== undefined && before.state === 'none') {
        const free = new Date(sending_since.getTime() + otherMessageMs);
        if (free > desk.now) {
          return { leave: { outcome: 'later', at: free, reason: 'Another message is being sent' } };
        }
      }
      // It was marked and then cut. Clear the mark for the re-check without stamping a refusal.
      if (sending_since !== null) await clearSending(desk, approval_id);
      const answer = await ask(desk, own, { ...row, sending_since: null });
      const isGoing = 'outcome' in answer && answer.outcome === 'go';
      if (!isGoing && before.state === 'started' && !isNotThere) {
        throw new NotAgain('refused' in answer ? { outcome: 'never', reason: answer.refused } : answer);
      }
      if ('refused' in answer) return { refused: answer.refused, row };
      if (!isGoing) return { leave: answer };
      if (!(await beginSending(desk, approval_id))) throw new Error(`${approval_id} is locked and was taken`);
      return { go: await carrier.prepare(own, row), row, before };
    });

  /** It may be at the provider and may not go again. The item stays `sending`, and a person looks. */
  const unknown = (reason: string): Promise<Left> =>
    inDesk(async (desk) => {
      const row = await desk.trx
        .selectFrom('approvals')
        .selectAll()
        .where('org_id', '=', org_id)
        .where('id', '=', approval_id)
        .executeTakeFirstOrThrow();
      const words = `Nobody knows whether it was sent: ${reason} Look there first.`;
      await desk.trx
        .updateTable('approvals')
        .set({ refused_at: desk.now, refused_reason: words })
        .where('org_id', '=', org_id)
        .where('id', '=', approval_id)
        .where('state', '=', 'approved')
        .where('sending_since', 'is not', null)
        .where('refused_at', 'is', null)
        .execute();
      await unblock(desk, row, words);
      ctx.log.warn({ alert: 'send_unknown', level_of_alert: 'warn', org_id, approval_id }, words);
      return { end: 'unknown', reason: words };
    });

  let taken: Taken;
  try {
    const found = await lookUp();
    if (found !== null) return found;
    taken = await takeUp();
  } catch (error) {
    if (!(error instanceof NotAgain)) {
      const failed = failedAs(error, clock.now());
      if (failed.is === 'waiting') return failed.until;
      return unknown(failed.reason);
    }
    const { leave: answer } = error;
    if (answer.outcome === 'later') return later(answer.at, answer.reason);
    if (answer.outcome === 'held') return later(new Date(ctx.now.getTime() + heldMs), answer.reason);
    return unknown(answer.outcome === 'go' ? '' : `${answer.reason}.`);
  }
  if ('end' in taken) return taken.end;
  if ('refused' in taken) return giveBack(taken.row, taken.refused);
  if ('leave' in taken) {
    const { leave: answer } = taken;
    if (answer.outcome === 'later') return later(answer.at, answer.reason);
    if (answer.outcome === 'held') return later(new Date(ctx.now.getTime() + heldMs), answer.reason);
    if (answer.outcome === 'go') throw new Error('It goes, and was not marked');
    return { end: answer.outcome, reason: answer.reason };
  }

  const { go: prepared, row, before } = taken;
  let answer: Answer | Later;
  try {
    answer = await carrier.send(sendingOf(row, before), prepared);
  } catch (error) {
    const failed = failedAs(error, clock.now());
    if (failed.is === 'unknown') return unknown(failed.reason);
    if (failed.is === 'refused') return giveBack(row, failed.reason);
    // What is being sent by another call, or may already have arrived at the provider, keeps its mark.
    const keepsMark =
      isConnectorError(error) && (error.kind === 'in_progress' || error.happened === 'unknown');
    if (!keepsMark) {
      await inDesk((desk) => clearSending(desk, approval_id));
    }
    return failed.until;
  }
  if (isLater(answer)) {
    await inDesk((desk) => clearSending(desk, approval_id));
    return answer;
  }
  return record(row, answer, prepared);
}
