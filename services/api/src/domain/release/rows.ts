/** The rows of `approvals`: how a request is stored, found, moved and answered. Chapter 21 section 8. */
import type { BreakpointKey, GuardrailCheckKey } from '@superseo/api-contract/manifest/guardrails';
import { refuse } from '@superseo/api-contract/ops';
import type { MachineTable, RecordRef, ReleaseItem, ReleasePayload } from '@superseo/api-contract/ports';
import { type Approvals, type JsonObject, json, type Trx } from '@superseo/db';
import type { Insertable, Selectable } from 'kysely';
import { type Act, byWhom, type Desk, follow, type Step } from './desk.ts';
import { type AboutItem, aboutItem } from './facts.ts';
import { timesOf } from './payload.ts';

export type ApprovalRow = Selectable<Approvals>;

const day = 86_400_000;

export type WaitsBecause =
  | 'no_standing'
  | 'standing_paused'
  | 'never_standing'
  | 'check'
  | 'second_reader'
  | 'agent_text'
  | 'breakpoint'
  | 'pause';

/** What a second reader said of one version. */
export interface Reading {
  readonly said: 'agreed' | 'disagreed' | 'not_run';
  /** Why it did not run, where that changes what happens next: the day's model budget is spent. */
  readonly because?: 'budget';
  readonly reason?: string;
  /** The words of the text that it rests on. */
  readonly words?: readonly string[];
  /** The row of `model_calls`. */
  readonly call_id?: string;
}

/** Why a request waits for a person. */
export interface Wait {
  readonly because: WaitsBecause;
  readonly check?: GuardrailCheckKey;
  /** The breakpoint, or the row of the autonomy table. */
  readonly caught_by?: string;
  /** The active standing approval whose scope it is inside. */
  readonly held_under?: string;
  readonly reading?: Reading;
}

type ReadingColumns = Pick<
  Insertable<Approvals>,
  'second_reader' | 'second_reader_reason' | 'second_reader_words' | 'second_reader_call_id'
>;

export const readingColumns = (reading: Reading | undefined): ReadingColumns =>
  reading === undefined
    ? {}
    : {
        second_reader: reading.said,
        second_reader_reason:
          reading.said === 'disagreed'
            ? reading.reason?.trim() || 'It gave no reason'
            : (reading.reason ?? null),
        second_reader_words: [...(reading.words ?? [])],
        second_reader_call_id: reading.call_id ?? null,
      };

export const waitColumns = (wait: Wait) => ({
  waits_because: wait.because,
  waits_check: wait.because === 'check' ? (wait.check ?? 'reviewer') : null,
  breakpoint: wait.because === 'breakpoint' ? (wait.caught_by as BreakpointKey) : null,
  held_under_id: wait.held_under ?? null,
  ...readingColumns(wait.reading),
});

export const aboutRow = (row: ApprovalRow): AboutItem => ({
  payload: row.payload as ReleasePayload,
  product_id: row.product_id,
  standing_kind: row.standing_kind as AboutItem['standing_kind'],
  campaign_id: row.campaign_id,
  task_id: row.task_id,
  draft_version_id: row.draft_version_id,
  record: recordOf(row),
  text_kind: row.text_kind,
  venue_id: row.venue_id,
  account_id: row.account_id,
  mailbox_id: row.mailbox_id,
  route: row.route,
});

export const recordOf = (row: ApprovalRow): RecordRef | null =>
  row.record_kind === null || row.record_id === null ? null : { kind: row.record_kind, id: row.record_id };

/** Who asks, in the columns `asked_*`. */
function askedBy(desk: Desk) {
  const { caller } = desk.call;
  if (caller.kind === 'support') {
    throw refuse.never({ text: 'Nothing is released in the name of a customer while viewing as one.' });
  }
  const { by, via, run } = byWhom(desk);
  return { asked_by_kind: caller.kind, asked_by: by, asked_via_login_id: via, asked_run_id: run };
}

/** The columns that a request and a standing row share. */
export function itemColumns(
  desk: Desk,
  item: AboutItem & { readonly sends_total?: number; readonly note?: string | null },
  hash: string,
  operation: string,
) {
  return {
    org_id: desk.orgId,
    product_id: item.product_id,
    campaign_id: item.campaign_id,
    task_id: item.task_id,
    draft_version_id: item.draft_version_id,
    record_kind: item.record?.kind ?? null,
    record_id: item.record?.id ?? null,
    operation,
    payload: json(item.payload as JsonObject),
    payload_hash: hash,
    standing_kind: item.standing_kind,
    text_kind: item.text_kind,
    venue_id: item.venue_id,
    account_id: item.account_id,
    mailbox_id: item.mailbox_id,
    route: item.route,
    asked_note: item.note ?? null,
    sends_total: item.sends_total ?? 1,
    ...askedBy(desk),
  };
}

export type StoredItem = AboutItem & {
  readonly sends_total?: number;
  readonly note?: string | null;
  readonly waits_because?: 'check';
};
export const storedItem = (item: ReleaseItem): StoredItem => ({
  ...aboutItem(item),
  sends_total: item.sends_total ?? 1,
  note: item.note ?? null,
  ...(item.waits_because === undefined ? {} : { waits_because: item.waits_because }),
});

async function expiresAt(desk: Desk, payload: ReleasePayload): Promise<Date> {
  const settings = await desk.trx
    .selectFrom('org_settings')
    .select('approval_expiry_days')
    .where('org_id', '=', desk.orgId)
    .executeTakeFirstOrThrow();
  const usual = new Date(desk.now.getTime() + settings.approval_expiry_days * day);
  const last = timesOf(payload).ends_at;
  return last !== null && last > desk.now && last < usual ? last : usual;
}

export interface NewRequest {
  readonly item: StoredItem;
  readonly hash: string;
  readonly wait: Wait;
  /** False while a second reader is still asked: no person is told of it yet. */
  readonly told: boolean;
  /** What the call would do, when it is not the call of a `person` line. */
  readonly operation?: string;
}

/** Stores a request that waits, and tells of it. */
export async function insertRequest(desk: Desk, request: NewRequest): Promise<ApprovalRow> {
  const { item, hash, wait, told } = request;
  const row = await desk.trx
    .insertInto('approvals')
    .values({
      ...itemColumns(desk, item, hash, request.operation ?? desk.call.operation),
      kind: wait.because === 'breakpoint' ? 'breakpoint' : 'item',
      state: 'pending',
      expires_at: await expiresAt(desk, item.payload),
      ...waitColumns(wait),
    })
    .returningAll()
    .executeTakeFirstOrThrow();
  if (told) await tellRequested(desk, row);
  return row;
}

export const tellRequested = (desk: Act, row: ApprovalRow): Promise<number> =>
  desk.call.emit({
    name: 'approval.requested',
    record: { kind: 'approval', id: row.id },
    product_id: row.product_id,
    state_after: 'pending',
    params: { waits_because: row.waits_because },
  });

/**
 * A request that no person was told of, because a second reader is still asked. When a person is told that the
 * reader could not run, the row says why.
 */
export const isSilent = (row: ApprovalRow): boolean =>
  row.state === 'pending' &&
  row.waits_because === 'second_reader' &&
  row.second_reader === 'not_run' &&
  row.second_reader_reason === null;

export async function lockApproval(desk: Desk, id: string): Promise<ApprovalRow> {
  const row = await desk.trx
    .selectFrom('approvals')
    .selectAll()
    .where('org_id', '=', desk.orgId)
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirst();
  if (row === undefined) throw refuse.notFound('approval');
  return row;
}

/** The one open row that holds exactly this payload. */
export async function openRow(desk: Desk, hash: string): Promise<ApprovalRow | undefined> {
  return desk.trx
    .selectFrom('approvals')
    .selectAll()
    .where('org_id', '=', desk.orgId)
    .where('payload_hash', '=', hash)
    .where('state', 'in', ['pending', 'approved'])
    .forUpdate()
    .executeTakeFirst();
}

/** The table of a record that a `person` line is about, where the record has a state for the wait. */
const waiting: Readonly<Record<string, { table: MachineTable; before: string; while_waiting: string }>> = {
  mail_thread: { table: 'mail_threads', before: 'needs_answer', while_waiting: 'answer_waiting' },
  sequence: { table: 'sequences', before: 'draft', while_waiting: 'waiting_for_approval' },
  prompt_set: { table: 'prompt_sets', before: 'draft', while_waiting: 'waiting_release' },
  store_experiment: { table: 'store_experiments', before: 'planned', while_waiting: 'waiting_release' },
};

export async function draftOf(trx: Trx, orgId: string, versionId: string): Promise<string | null> {
  const version = await trx
    .selectFrom('draft_versions')
    .select('draft_id')
    .where('org_id', '=', orgId)
    .where('id', '=', versionId)
    .executeTakeFirst();
  return version?.draft_id ?? null;
}

async function followDraft(desk: Act, row: ApprovalRow, step: Step): Promise<void> {
  if (row.draft_version_id === null) return;
  const draftId = await draftOf(desk.trx, desk.orgId, row.draft_version_id);
  if (draftId !== null) await follow(desk, 'drafts', draftId, step);
}

const followTask = (desk: Act, row: ApprovalRow, step: Step) =>
  row.task_id === null ? null : follow(desk, 'tasks', row.task_id, step);

const isOwnAct = (row: ApprovalRow): boolean =>
  row.standing_kind !== null || row.record_kind !== null || row.draft_version_id !== null;

/** The draft, the task and the record of the request wait with it. */
export async function recordsWait(desk: Act, row: ApprovalRow, told: boolean): Promise<void> {
  if (!isOwnAct(row)) return;
  await followDraft(desk, row, { from: ['ready'], to: 'waiting_approval' });
  if (!told) return;
  await followTask(desk, row, {
    from: ['preparing'],
    to: 'needs_person',
    set: { queue_group: 'approve' },
    event: 'task.needs_person',
  });
  // The maintainer wrote the reply over, as 12 section 5.5 asks. What is left is their yes.
  if (row.task_id !== null) {
    await desk.trx
      .updateTable('tasks')
      .set({ queue_group: 'approve' })
      .where('org_id', '=', desk.orgId)
      .where('id', '=', row.task_id)
      .where('state', '=', 'needs_person')
      .where('queue_group', '=', 'unblock')
      .where('kind', '=', 'oss.issue_reply')
      .execute();
  }
  const known = waiting[row.record_kind ?? ''];
  if (known === undefined || row.record_id === null || row.operation === 'store.experiment_stop') return;
  await follow(desk, known.table, row.record_id, {
    from: [known.before],
    to: known.while_waiting,
    set: known.table === 'sequences' ? { approval_id: row.id } : {},
  });
}

/** It leaves. What the record itself becomes is the work of the `run` of its line. */
export async function recordsLeave(desk: Desk, row: ApprovalRow): Promise<void> {
  await followDraft(desk, row, { from: ['ready', 'waiting_approval'], to: 'approved' });
  await followTask(desk, row, {
    from: ['preparing', 'needs_person'],
    to: 'sending',
    set: { queue_group: null },
    event: 'task.sending',
  });
}

/** Whether another open row holds the same draft: then the draft stays where it is. */
async function draftHeldElsewhere(desk: Act, row: ApprovalRow): Promise<boolean> {
  if (row.draft_version_id === null) return false;
  const other = await desk.trx
    .selectFrom('approvals as other')
    .innerJoin('draft_versions as version', (join) =>
      join.onRef('version.id', '=', 'other.draft_version_id').onRef('version.org_id', '=', 'other.org_id'),
    )
    .select('other.id')
    .where('other.org_id', '=', desk.orgId)
    .where('other.id', '!=', row.id)
    .where('other.state', 'in', ['pending', 'approved'])
    .where('version.draft_id', '=', (eb) =>
      eb
        .selectFrom('draft_versions as own')
        .select('own.draft_id')
        .where('own.org_id', '=', desk.orgId)
        .where('own.id', '=', row.draft_version_id),
    )
    .executeTakeFirst();
  return other !== undefined;
}

export type HowItEnded = 'sent_back' | 'withdrawn' | 'stopped' | 'expired';

/** The request is over and nothing went out: what waited for it goes back to the work. */
export async function recordsReturn(desk: Act, row: ApprovalRow, how: HowItEnded): Promise<void> {
  if (!(await draftHeldElsewhere(desk, row))) {
    await followDraft(
      desk,
      row,
      how === 'sent_back'
        ? { from: ['waiting_approval'], to: 'sent_back' }
        : { from: ['waiting_approval', 'approved'], to: 'ready' },
    );
  }
  if (how === 'sent_back') {
    await followTask(desk, row, {
      from: ['needs_person'],
      to: 'preparing',
      set: { queue_group: null },
      event: 'task.returned',
    });
  } else {
    await followTask(desk, row, {
      from: ['sending'],
      to: 'needs_person',
      set: { queue_group: 'approve' },
      event: 'task.needs_person',
    });
  }
  const known = waiting[row.record_kind ?? ''];
  if (known === undefined || row.record_id === null) return;
  await follow(desk, known.table, row.record_id, {
    from: [known.while_waiting],
    to: known.before,
    ...(known.table === 'sequences'
      ? { event: 'sequence.returned' as const, set: { approval_id: null } }
      : {}),
  });
  if (known.table === 'sequences') {
    // It was released and wrote to nobody. Without its approval it cannot send, and it says so.
    await follow(desk, 'sequences', row.record_id, {
      from: ['running'],
      to: 'paused_itself',
      set: { state_reason: 'Its approval was withdrawn before anything left' },
      event: 'sequence.paused_itself',
    });
  }
}

/** Closes a request that waits, or an approved row of which nothing left. */
export async function cancelRow(
  desk: Act,
  row: ApprovalRow,
  why: { reason: string; replaced_by_id?: string | null; keepsRecords?: boolean },
): Promise<void> {
  await follow(desk, 'approvals', row.id, {
    from: ['pending', 'approved'],
    to: 'cancelled',
    set: { cancel_reason: why.reason, replaced_by_id: why.replaced_by_id ?? null },
    event: 'approval.cancelled',
    params: { reason: why.reason },
  });
  if (why.keepsRecords !== true) {
    await recordsReturn(desk, row, row.state === 'approved' ? 'stopped' : 'withdrawn');
  }
}

/**
 * Asking for a newer version withdraws the older one of the same draft or record: the request that waits, and
 * for a draft also what was approved and has not left. Else both would leave. Chapter 21 section 6.
 */
export async function withdrawOlder(desk: Desk, item: AboutItem, hash: string): Promise<ApprovalRow[]> {
  const draftId =
    item.draft_version_id === null ? null : await draftOf(desk.trx, desk.orgId, item.draft_version_id);
  const { record } = item;
  if (draftId === null && record === null) return [];
  const open = await desk.trx
    .selectFrom('approvals')
    .selectAll()
    .where('org_id', '=', desk.orgId)
    // The rest of a sequence that already wrote to somebody is the sequence's own to stop.
    .where('sends_done', '=', 0)
    .where('payload_hash', '!=', hash)
    .where((eb) =>
      draftId === null
        ? eb.and([
            eb('state', '=', 'pending'),
            eb('operation', '=', desk.call.operation),
            eb('record_kind', '=', record?.kind ?? ''),
            eb('record_id', '=', record?.id ?? null),
          ])
        : eb.and([
            eb('state', 'in', ['pending', 'approved']),
            eb(
              'draft_version_id',
              'in',
              eb
                .selectFrom('draft_versions')
                .select('id')
                .where('org_id', '=', desk.orgId)
                .where('draft_id', '=', draftId),
            ),
          ]),
    )
    // The approved row last: with it the draft goes back to `ready`, unless another row still holds it.
    .orderBy('state', 'desc')
    .forUpdate()
    .execute();
  // One listing text goes to many directories, and no place takes the turn of another.
  const rows = open.filter(
    (row) =>
      item.standing_kind !== 'directory_form' ||
      row.draft_version_id !== item.draft_version_id ||
      row.venue_id === item.venue_id,
  );
  if (rows.some((row) => row.sending_since !== null)) {
    throw refuse.state('sending', 'An earlier version is leaving at this moment.', 'approval.get');
  }
  for (const row of rows) {
    await cancelRow(desk, row, {
      reason: 'Approval was asked for a newer version',
      keepsRecords: row.state === 'pending',
    });
  }
  return rows;
}

export async function replacedBy(desk: Desk, rows: readonly ApprovalRow[], id: string): Promise<void> {
  if (rows.length === 0) return;
  await desk.trx
    .updateTable('approvals')
    .set({ replaced_by_id: id })
    .where('org_id', '=', desk.orgId)
    .where(
      'id',
      'in',
      rows.map((row) => row.id),
    )
    .execute();
}
