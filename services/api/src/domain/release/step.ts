/**
 * The release step. Chapter 01 section 3.1, chapter 23 section 12.1, chapter 28 section 2.3.
 *
 * It stores one row for one item: `standing` when the six conditions hold, `item` or `breakpoint` with its
 * reason otherwise. It runs again for a request that waits, when the second reader has read it and when a
 * standing approval becomes active.
 */
import { standingLimits } from '@superseo/api-contract/manifest/standing-kinds';
import { refuse } from '@superseo/api-contract/ops';
import type {
  ApprovedItem,
  Redeemed,
  ReleaseDecision,
  ReleaseItem,
  ReleasePayload,
} from '@superseo/api-contract/ports';
import { ChangedApprovalError } from '../../pipeline/release.ts';
import { raiseTask, unblocking } from '../machines/raise-task.ts';
import { releaseAnswer } from './answers.ts';
import { flagged, type HeldCheck, stopping } from './checks.ts';
import { judge, type Verdict } from './conditions.ts';
import { type Act, type Desk, follow } from './desk.ts';
import { type AboutItem, readFacts } from './facts.ts';
import { checkFit } from './fit.ts';
import { payloadHash, storedAs } from './payload.ts';
import {
  type ApprovalRow,
  aboutRow,
  cancelRow,
  draftOf,
  insertRequest,
  isSilent,
  lockApproval,
  openRow,
  type Reading,
  readingColumns,
  recordOf,
  recordsWait,
  replacedBy,
  type StoredItem,
  storedItem,
  tellRequested,
  type Wait,
  waitColumns,
  withdrawOlder,
} from './rows.ts';
import { zoneOf } from './slots.ts';
import { bornReleased } from './standing-row.ts';
import type { StandingRow } from './standing-stop.ts';
import { addDays, localTime, momentOf } from './zone.ts';

const minute = 60_000;

export const approvedItem = (row: ApprovalRow, now: Date): ApprovedItem => ({
  approval_id: row.id,
  kind: row.kind as ApprovedItem['kind'],
  standing_approval_id: row.standing_approval_id,
  payload: row.payload as ReleasePayload,
  payload_hash: row.payload_hash,
  product_id: row.product_id,
  record: recordOf(row),
  draft_version_id: row.draft_version_id,
  leaves_at: row.leaves_at ?? now,
});

/** One reading of a version under a standing approval at a time, whoever queues it. */
export const readingKey = (read: ReadVersion): string =>
  `second_reader:${read.draft_version_id}:${read.standing_approval_id}`;

const nextTry = (now: Date) => new Date(now.getTime() + standingLimits.second_reader_retry_minutes * minute);

/**
 * Queues the reading of one version. The job calls `finishReading` with what the reader said. The time of the
 * next try is stored with the first one too, so that the sweep sees a job that was lost. With `anew` the hour
 * in which it is tried begins at that time.
 */
async function askReader(
  desk: Desk,
  versionId: string,
  standingId: string,
  at?: Date,
  anew = false,
): Promise<void> {
  const draftId = await draftOf(desk.trx, desk.orgId, versionId);
  if (draftId !== null) {
    await desk.trx
      .updateTable('drafts')
      .set((eb) => ({
        second_reader_since:
          at === undefined || anew
            ? (at ?? desk.now)
            : eb.fn.coalesce('second_reader_since', eb.val(desk.now)),
        second_reader_retry_at: at ?? nextTry(desk.now),
      }))
      .where('org_id', '=', desk.orgId)
      .where('id', '=', draftId)
      .execute();
  }
  await desk.call.enqueue({
    kind: 'release.second_reader',
    payload: { draft_version_id: versionId, standing_approval_id: standingId },
    key: readingKey({ draft_version_id: versionId, standing_approval_id: standingId }),
    ...(at === undefined ? {} : { run_at: at }),
  });
}

const readerDone = (desk: Act, draftId: string) =>
  desk.trx
    .updateTable('drafts')
    .set({ second_reader_since: null, second_reader_retry_at: null })
    .where('org_id', '=', desk.orgId)
    .where('id', '=', draftId)
    .execute();

/** The reason that the caller gave, where the only other one is that nothing covers the item. */
function named(item: StoredItem, checks: readonly HeldCheck[], verdict: Verdict): Verdict {
  const found = item.waits_because === undefined ? undefined : flagged(checks);
  return found !== undefined && verdict.outcome === 'wait' && verdict.wait.because === 'no_standing'
    ? { outcome: 'wait', wait: { because: 'check', check: found.check } }
    : verdict;
}

/** The one line of the release step: what one item becomes. */
export async function decideItem(desk: Desk, item: ReleaseItem, appOrigin: string): Promise<ReleaseDecision> {
  const stored = storedItem(item);
  const hash = payloadHash(item.payload);
  const { operation } = desk.call;
  const answer = releaseAnswer(desk, appOrigin);

  const open = await openRow(desk, hash);
  if (open !== undefined) {
    if (open.operation !== operation) {
      throw refuse.state(open.state, `The same payload already waits as ${open.operation}.`, 'approval.get');
    }
    return answer(open);
  }
  const went = await releasedBefore(desk, stored, hash);
  if (went !== undefined) return answer(went);
  const facts = await readFacts(desk.trx, desk.orgId, stored);
  const asksReading = stored.waits_because === 'check' && desk.call.caller.kind === 'platform_agent';
  const checks = await checkFit(desk.trx, desk.orgId, stored, facts, desk.now, { reads: asksReading });
  const older = await withdrawOlder(desk, stored, hash);
  // A text that failed is only there to be read. The yes to it is refused until a person has accepted the flag.
  const failed = stopping(checks);
  const judged = await judge(desk, { item: stored, operation, facts, checks, counts: true });
  const verdict: Verdict =
    failed === undefined
      ? named(stored, checks, judged)
      : { outcome: 'wait', wait: { because: 'check', check: failed.check } };
  const row = await store(desk, stored, hash, operation, verdict);
  await replacedBy(desk, older, row.id);
  return answer(row);
}

/** The released row whose item already left. The same text of a draft never leaves a second time. */
const releasedBefore = async (
  desk: Desk,
  item: StoredItem,
  hash: string,
): Promise<ApprovalRow | undefined> =>
  item.draft_version_id === null
    ? undefined
    : desk.trx
        .selectFrom('approvals')
        .selectAll()
        .where('org_id', '=', desk.orgId)
        .where('payload_hash', '=', hash)
        .where('kind', '=', 'standing')
        .where('state', '=', 'used')
        .where('operation', '=', desk.call.operation)
        .orderBy('used_at', 'desc')
        .limit(1)
        .executeTakeFirst();

async function store(
  desk: Desk,
  item: StoredItem,
  hash: string,
  operation: string,
  verdict: Verdict,
): Promise<ApprovalRow> {
  if (verdict.outcome === 'release') {
    const { standing, leaves_at } = verdict;
    return bornReleased(desk, { item, hash, operation, standing, leaves_at, reading: null });
  }
  const told = verdict.outcome === 'wait';
  const wait: Wait =
    verdict.outcome === 'wait'
      ? verdict.wait
      : { because: 'second_reader', held_under: verdict.standing.id, reading: { said: 'not_run' } };
  const row = await insertRequest(desk, { item, hash, wait, told, operation });
  await recordsWait(desk, row, told);
  if (verdict.outcome === 'read' && item.draft_version_id !== null) {
    await askReader(desk, item.draft_version_id, verdict.standing.id);
  }
  return row;
}

/** A request that waits becomes a released item: it closes, and a standing row is born in its place. */
async function releaseWaiting(
  desk: Desk,
  row: ApprovalRow,
  item: AboutItem,
  standing: StandingRow,
  leaves_at: Date,
  reading: Reading,
): Promise<ApprovalRow> {
  await cancelRow(desk, row, { reason: 'Released under a standing approval', keepsRecords: true });
  const born = await bornReleased(desk, {
    item: { ...item, sends_total: row.sends_total, note: row.asked_note },
    hash: row.payload_hash,
    operation: row.operation,
    standing,
    leaves_at,
    reading,
  });
  await replacedBy(desk, [row], born.id);
  return born;
}

/** Judges a request that waits once more. Null: it cannot leave today, and nothing about it changes. */
async function judgeWaiting(
  desk: Desk,
  row: ApprovalRow,
  reading?: Reading,
  counts = reading?.said === 'disagreed',
): Promise<Verdict | null> {
  const item = aboutRow(row);
  const facts = await readFacts(desk.trx, desk.orgId, item);
  const fit = await checkFit(desk.trx, desk.orgId, item, facts, desk.now).catch((error: unknown) => {
    if (error instanceof Error && 'refusal' in error) return null;
    throw error;
  });
  if (fit === null) return null;
  return judge(desk, {
    item,
    operation: row.operation,
    facts,
    checks: fit,
    approval_id: row.id,
    counts,
    ...(reading === undefined ? {} : { reading }),
  });
}

/** From here on a person is asked. */
async function tellPerson(desk: Desk, row: ApprovalRow, wait: Wait): Promise<void> {
  const wasSilent = isSilent(row);
  // The kind of a stored row is fixed. One that a breakpoint catches only now is asked for anew.
  if (wait.because === 'breakpoint' && row.kind !== 'breakpoint') {
    await cancelRow(desk, row, { reason: 'A breakpoint caught it', keepsRecords: true });
    const item = { ...aboutRow(row), sends_total: row.sends_total, note: row.asked_note };
    const next = await insertRequest(desk, {
      item,
      hash: row.payload_hash,
      wait,
      told: true,
      operation: row.operation,
    });
    await replacedBy(desk, [row], next.id);
    await recordsWait(desk, next, true);
    return;
  }
  const told = await desk.trx
    .updateTable('approvals')
    .set(waitColumns(wait))
    .where('org_id', '=', desk.orgId)
    .where('id', '=', row.id)
    .returningAll()
    .executeTakeFirstOrThrow();
  if (wasSilent) await tellRequested(desk, told);
  await recordsWait(desk, told, true);
}

export interface ReadVersion {
  readonly draft_version_id: string;
  readonly standing_approval_id: string;
}

/** The requests that wait for the reading of one version under one standing approval. */
const waitingForReader = (desk: Act, { draft_version_id, standing_approval_id }: ReadVersion) =>
  desk.trx
    .selectFrom('approvals')
    .selectAll()
    .where('org_id', '=', desk.orgId)
    .where('state', '=', 'pending')
    .where('draft_version_id', '=', draft_version_id)
    .where('held_under_id', '=', standing_approval_id)
    .where('second_reader', '=', 'not_run')
    .orderBy('created_at')
    .forUpdate()
    .execute();

/**
 * What the second reader said of a version, for each request that waits for it. Answers the ids of the rows
 * that were released: the job then runs each as the operation it is (`runApproved`).
 *
 * `agreed`: the six conditions are held against the world as it is now. `disagreed`: a person is asked, with
 * its reason, and it counts as a miss. `not_run`: it is asked again every 5 minutes for an hour, and then a
 * person is. An item never leaves on one provider's word, and this is not a trip. With the day's model budget
 * spent a person is asked at once, and the reader again on the next day.
 */
export async function finishReading(
  desk: Desk,
  read: ReadVersion,
  reading: Reading,
): Promise<{ released: string[]; retry_at: Date | null }> {
  const { draft_version_id, standing_approval_id } = read;
  const rows = await waitingForReader(desk, read);
  const draftId = await draftOf(desk.trx, desk.orgId, draft_version_id);
  if (rows.length === 0 || draftId === null) return { released: [], retry_at: null };

  if (reading.said === 'not_run') {
    const draft = await desk.trx
      .selectFrom('drafts')
      .select('second_reader_since')
      .where('org_id', '=', desk.orgId)
      .where('id', '=', draftId)
      .executeTakeFirstOrThrow();
    const since = draft.second_reader_since;
    // It was given up while this try was under way, and a person was asked.
    if (since === null) return { released: [], retry_at: null };
    if (reading.because === 'budget') {
      const zone = await zoneOf(desk.trx, desk.orgId);
      const tomorrow = momentOf({ date: addDays(localTime(desk.now, zone).date, 1), minutes: 0 }, zone);
      await askReader(desk, draft_version_id, standing_approval_id, tomorrow, true);
      for (const row of rows)
        await tellNotRun(desk, row, reading.reason ?? 'The model budget of the day is spent');
      return { released: [], retry_at: tomorrow };
    }
    const next = nextTry(desk.now);
    const last = since.getTime() + standingLimits.second_reader_retry_for_minutes * minute;
    if (next.getTime() <= last) {
      await askReader(desk, draft_version_id, standing_approval_id, next);
      return { released: [], retry_at: next };
    }
    await giveUpReading(desk, read, reading.reason);
    return { released: [], retry_at: null };
  }

  await readerDone(desk, draftId);
  const released: string[] = [];
  let missCounted = false;
  for (const row of rows) {
    const shouldCount = reading?.said === 'disagreed' && !missCounted;
    const verdict = await judgeWaiting(desk, row, reading, shouldCount);
    if (shouldCount && verdict?.outcome === 'wait' && verdict.wait.because === 'second_reader') {
      missCounted = true;
    }
    if (verdict?.outcome === 'release') {
      const { standing, leaves_at } = verdict;
      const born = await releaseWaiting(desk, row, aboutRow(row), standing, leaves_at, reading);
      released.push(born.id);
    } else if (verdict?.outcome === 'wait') {
      await tellPerson(desk, row, { ...verdict.wait, reading });
    } else {
      // Its text, its mailbox or its recipient no longer allows it. A person sees why on the request.
      await tellPerson(desk, row, { because: 'second_reader', held_under: standing_approval_id, reading });
    }
  }
  return { released, retry_at: null };
}

/** A person is told of a request whose reading did not run, once, and may approve it. */
async function tellNotRun(desk: Act, row: ApprovalRow, reason: string): Promise<void> {
  await desk.trx
    .updateTable('approvals')
    .set(readingColumns({ said: 'not_run', reason }))
    .where('org_id', '=', desk.orgId)
    .where('id', '=', row.id)
    .execute();
  if (!isSilent(row)) return;
  await tellRequested(desk, row);
  await recordsWait(desk, row, true);
}

/**
 * The reader could not run for an hour, or its job failed for good: a person is told of each request that
 * waits for it, and a task waits in the group Unblock. That is the task of the item, or a new one about its
 * draft when that task has gone on or there is none. For the last try, for the sweep, and for a job that gave up.
 */
export async function giveUpReading(
  desk: Act,
  read: ReadVersion,
  reason = 'The second reader could not run',
): Promise<void> {
  const rows = await waitingForReader(desk, read);
  const draft = await desk.trx
    .selectFrom('drafts as draft')
    .innerJoin('draft_versions as version', (join) =>
      join.onRef('version.draft_id', '=', 'draft.id').onRef('version.org_id', '=', 'draft.org_id'),
    )
    .leftJoin('tasks as task', (join) =>
      join.onRef('task.id', '=', 'draft.task_id').onRef('task.org_id', '=', 'draft.org_id'),
    )
    .select([
      'draft.id',
      'draft.product_id',
      'draft.campaign_id',
      'draft.mailbox_id',
      'draft.title',
      'draft.second_reader_since',
      'task.kind as task_kind',
    ])
    .where('draft.org_id', '=', desk.orgId)
    .where('version.id', '=', read.draft_version_id)
    .executeTakeFirst();
  if (draft === undefined || draft.second_reader_since === null || rows.length === 0) return;
  await readerDone(desk, draft.id);
  let moved = false;
  for (const row of rows) {
    if (row.task_id !== null) {
      const task = await follow(desk, 'tasks', row.task_id, {
        from: ['preparing'],
        to: 'needs_person',
        set: { queue_group: 'unblock' },
        event: 'task.needs_person',
      });
      moved ||= task !== null;
    }
    await tellNotRun(desk, row, reason);
  }
  if (moved) return;
  await raiseTask(desk.call, {
    product_id: draft.product_id,
    campaign_id: draft.campaign_id,
    kind: unblocking(draft),
    title: `The second reader could not run: ${draft.title}`,
    reason: 'It was tried and could not run. The item never leaves on the word of one provider',
    record: { kind: 'draft', id: draft.id },
  });
}

/**
 * The release step again, for each request that waits inside the scope of a standing approval that became
 * active. One that passes everything but the reading is read first. Answers what was released at once, which
 * is nothing while each still needs its reading.
 */
export async function recheckWaiting(desk: Desk, standingId: string): Promise<{ asked: string[] }> {
  const standing = await desk.trx
    .selectFrom('standing_approvals')
    .select(['product_id', 'kind', 'state'])
    .where('org_id', '=', desk.orgId)
    .where('id', '=', standingId)
    .executeTakeFirst();
  if (standing === undefined || standing.state !== 'active') return { asked: [] };
  const rows = await desk.trx
    .selectFrom('approvals')
    .selectAll()
    .where('org_id', '=', desk.orgId)
    .where('state', '=', 'pending')
    .where('kind', '=', 'item')
    .where('waits_because', 'in', ['no_standing', 'standing_paused'])
    // The reader said no to this very text. It is not asked again until it says yes.
    .where((eb) => eb.or([eb('second_reader', 'is', null), eb('second_reader', '!=', 'disagreed')]))
    .where('product_id', '=', standing.product_id)
    .where('standing_kind', '=', standing.kind)
    .orderBy('created_at')
    .forUpdate()
    .execute();
  const asked: string[] = [];
  for (const row of rows) {
    const verdict = await judgeWaiting(desk, row);
    if (verdict?.outcome !== 'read' || verdict.standing.id !== standingId) continue;
    if (row.draft_version_id === null) continue;
    await desk.trx
      .updateTable('approvals')
      .set({ held_under_id: standingId, second_reader: 'not_run' })
      .where('org_id', '=', desk.orgId)
      .where('id', '=', row.id)
      .execute();
    await askReader(desk, row.draft_version_id, standingId);
    asked.push(row.id);
  }
  return { asked };
}

/**
 * The lines whose effect is made later, by the sender or by the broker. Their row stays `approved` until
 * `sent` closes it. The row of any other line is `used` with the effect, in one transaction.
 */
const sentLater = new Set([
  'approval.request',
  'thread.reply_send',
  'outreach.note_send',
  'outreach.sequence_start',
  'sample.set_release',
  'store.experiment_start',
  'store.experiment_stop',
  'browser.act',
]);

/** The approved row, for the pipeline to run what it asks for. */
export async function redeemRow(desk: Desk, id: string): Promise<Redeemed> {
  const row = await lockApproval(desk, id);
  if (row.state !== 'approved') {
    throw refuse.state(row.state, 'Only an approved request runs. Ask for the approval again.');
  }
  if (row.use_by !== null && row.use_by <= desk.now) {
    throw refuse.expired('The approval was not used in time. Ask for it again.');
  }
  const is = storedAs({ operation: row.operation, payload: row.payload, payload_hash: row.payload_hash });
  if (is === null) {
    throw new ChangedApprovalError(
      row.id,
      'What is stored is not what was approved, so nothing goes out. Ask for the approval again.',
    );
  }
  if (is === 'input' || !sentLater.has(row.operation)) {
    await follow(desk, 'approvals', row.id, {
      from: ['approved'],
      to: 'used',
      set: { sends_done: row.sends_total },
      event: 'approval.used',
    });
  }
  return { operation: row.operation, payload_is: is, item: approvedItem(row, desk.now) };
}
