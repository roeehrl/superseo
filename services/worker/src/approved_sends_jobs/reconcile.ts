/**
 * After a restore: the database does not know what went out since its backup, and would send it again. Chapter 25
 * section 8, chapter 21 section 23. Every standing approval is paused first. Then each item that may have left is
 * looked up at its provider, and one that is there is marked. Nothing is written at a provider, and `OUTBOUND` is
 * not touched: the owner turns sending on by hand.
 */
import { actOf, follow } from '@superseo/api/domain/release/desk';
import { cancelRow } from '@superseo/api/domain/release/rows';
import { pauseItself } from '@superseo/api/domain/release/standing-stop';
import type { ApprovalRow } from '@superseo/api/release';
import type { ExperimentStartPayload, ExperimentStopPayload } from '@superseo/api-contract/ops/main/store';
import { ConnectorError } from '@superseo/connectors';
import { deskFor, markSent, type WriteContext } from '../api.ts';
import type { JobContext } from '../context.ts';
import { GiveUpError, type Later, later } from '../define.ts';
import { contextFor } from '../operation-context.ts';
import type { mailCarrier } from '../sending/index.ts';
import { findAtStore, hasStarted, isOver, recordStart } from './experiments.ts';
import { answerCarrier, noteCarrier } from './mails.ts';
import { findPost, readPost } from './posts.ts';
import { dueMessages, isSequence, stepCarrier } from './sequence-messages.ts';
import { recordPost, type TextPayload } from './shared.ts';
import { findChange, findReply, isStore, readStoreItem, recordStoreItem } from './stores.ts';

const pauseReason = 'The database was restored from a backup';
const wentOut = 'It had gone out before the database was restored';
const cannotTell =
  'The database was restored, and nobody can say whether this went out before. Look there, and ask again if it did not.';
const againMs = 5 * 60_000;

/** What passes by itself. Anything else, such as a connection that is gone, is an answer: nobody can be asked. */
const passes: ReadonlySet<string> = new Set([
  'rate_limited',
  'quota_spent',
  'unavailable',
  'timeout',
  'in_progress',
]);

type Record = (ctx: WriteContext, row: ApprovalRow) => Promise<unknown>;
/** `cannot_say`: the provider has no list that would show it. */
type Found = { readonly record: Record } | null | 'cannot_say';

const within = <Result>(ctx: JobContext, orgId: string, work: (own: WriteContext) => Promise<Result>) =>
  ctx.inOrg(orgId, (call) => work(contextFor(call, ctx)));

/**
 * Pauses what may leave by itself, and answers what may have left. What a pause cancels is among it, also when an
 * earlier run of this job made the pause.
 */
async function begin(ctx: JobContext, orgId: string): Promise<string[]> {
  return ctx.inOrg(orgId, async (call) => {
    const desk = deskFor(call, ctx.ports.machines, ctx.hard);
    const standing = await desk.trx
      .selectFrom('standing_approvals')
      .select('id')
      .where('org_id', '=', orgId)
      .where('state', '=', 'active')
      .orderBy('id')
      .execute();
    for (const { id } of standing) {
      await pauseItself(desk, id, { trip: null, record: null, reason: pauseReason });
    }
    const rows = await desk.trx
      .selectFrom('approvals')
      .select('id')
      .where('org_id', '=', orgId)
      .where((eb) =>
        eb.or([
          eb('state', '=', 'pending'),
          eb.and([
            eb('state', '=', 'approved'),
            eb.or([
              eb('leaves_at', '<=', desk.now),
              eb('sending_since', 'is not', null),
              eb('leaves_at', 'is', null),
            ]),
          ]),
          eb.and([
            eb('state', '=', 'cancelled'),
            eb('cancel_reason', '=', `Its standing approval was paused: ${pauseReason}`),
          ]),
        ]),
      )
      .orderBy('created_at')
      .orderBy('id')
      .execute();
    return rows.map(({ id }) => id);
  });
}

const readRow = (ctx: JobContext, orgId: string, id: string) =>
  ctx.inOrg(orgId, ({ trx }) =>
    trx
      .selectFrom('approvals')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('id', '=', id)
      .executeTakeFirst(),
  );

/** An earlier run of this job wrote down what became of it. */
const isWritten = (ctx: JobContext, { org_id, id }: ApprovalRow) =>
  ctx.inOrg(org_id, async ({ trx }) => {
    const placed = await trx
      .selectFrom('placements')
      .select('id')
      .where('org_id', '=', org_id)
      .where('approval_id', '=', id)
      .limit(1)
      .executeTakeFirst();
    const mail = await trx
      .selectFrom('mail_messages')
      .select('id')
      .where('org_id', '=', org_id)
      .where('body_file_id', '=', id)
      .limit(1)
      .executeTakeFirst();
    return placed !== undefined || mail !== undefined;
  });

/** The item is what its provider says. */
async function settle(ctx: JobContext, given: ApprovalRow, record: Record): Promise<void> {
  await ctx.inOrg(given.org_id, async (call) => {
    const desk = deskFor(call, ctx.ports.machines, ctx.hard);
    const act = actOf(call);
    const row = await desk.trx
      .selectFrom('approvals')
      .selectAll()
      .where('org_id', '=', desk.orgId)
      .where('id', '=', given.id)
      .forUpdate()
      .executeTakeFirst();
    if (row === undefined || row.state !== given.state) return;
    if (row.state === 'approved') {
      await markSent(desk, row.id);
    } else {
      // The yes to it is gone with the backup, so it is not `used`. Its request has nothing left to ask.
      if (row.state === 'pending') await cancelRow(act, row, { reason: wentOut, keepsRecords: true });
      const version =
        row.draft_version_id === null
          ? undefined
          : await desk.trx
              .selectFrom('draft_versions')
              .select('draft_id')
              .where('org_id', '=', desk.orgId)
              .where('id', '=', row.draft_version_id)
              .executeTakeFirst();
      if (version !== undefined) {
        const { draft_id } = version;
        await follow(act, 'drafts', draft_id, { from: ['waiting_approval'], to: 'ready' });
        await follow(act, 'drafts', draft_id, { from: ['ready'], to: 'sent' });
      }
    }
    await record(contextFor(call, ctx), row);
    if (row.task_id !== null) {
      const done = { from: ['sending', 'needs_person'], to: 'done', event: 'task.done' } as const;
      await follow(act, 'tasks', row.task_id, done);
    }
  });
}

type AnyMail = ReturnType<typeof mailCarrier>;
async function findMail(ctx: JobContext, row: ApprovalRow, carrier: AnyMail): Promise<Found> {
  const prepared = await within(ctx, row.org_id, (own) => carrier.prepare(own, row));
  const nothingLeaves = () => Promise.reject(new Error('Nothing is sent while it is looked up'));
  const before = { state: 'started', since: row.created_at } as const;
  const answer = await carrier.look?.({ ctx, row, write: nothingLeaves, before }, prepared);
  return answer == null ? null : { record: (own, now) => carrier.record(own, now, answer, prepared) };
}

async function findText(ctx: JobContext, row: ApprovalRow): Promise<Found> {
  const { org_id, created_at, route } = row;
  const payload = row.payload as unknown as TextPayload;
  if (route === 'pull_request') return 'cannot_say';
  if (isStore(payload.venue.network)) {
    const item = await within(ctx, org_id, (own) => readStoreItem(own, row));
    const answer = await (payload.action === 'review_reply' ? findReply : findChange)(ctx, org_id, item);
    if (answer === null || answer === 'cannot_say') return answer;
    return { record: (own, now) => recordStoreItem(own, now, answer, item) };
  }
  const post = await within(ctx, org_id, (own) => readPost(own, row));
  const placed = await findPost(ctx, org_id, post, created_at);
  if (placed === null || placed === 'cannot_say') return placed;
  return { record: (own, now) => recordPost(own, now, placed) };
}

async function findExperiment(ctx: JobContext, row: ApprovalRow): Promise<Found> {
  const payload = row.payload as unknown as ExperimentStartPayload | ExperimentStopPayload;
  if (row.route !== 'api' || payload.connection_id === null) return 'cannot_say';
  const held = await findAtStore(ctx, row.org_id, payload);
  if (row.operation === 'store.experiment_start') {
    return held !== undefined && hasStarted(held) ? { record: recordStart } : null;
  }
  return held !== undefined && isOver(held) ? { record: async () => undefined } : null;
}

const lookers: Readonly<
  Partial<globalThis.Record<string, (ctx: JobContext, row: ApprovalRow) => Promise<Found>>>
> = {
  'outreach.note_send': (ctx, row) => findMail(ctx, row, noteCarrier),
  'thread.reply_send': (ctx, row) => findMail(ctx, row, answerCarrier),
  'approval.request': findText,
  'store.experiment_start': findExperiment,
  'store.experiment_stop': findExperiment,
};

/** Asks a provider. A connection that cannot be used, and a mailbox that has none, say nothing. */
async function asked<Result>(ctx: JobContext, row: ApprovalRow, look: () => Promise<Result>) {
  try {
    return await look();
  } catch (error) {
    const isAnswer = error instanceof ConnectorError && !passes.has(error.kind);
    if (!isAnswer && !(error instanceof GiveUpError)) throw error;
    ctx.log.warn(
      { org_id: row.org_id, approval_id: row.id, reason: error.message },
      'An item cannot be looked up',
    );
    return 'cannot_say' as const;
  }
}

/** The messages of a sequence, one after the other: a later one stands in the thread of the one before. */
async function reconcileSequence(ctx: JobContext, row: ApprovalRow): Promise<void> {
  const { org_id } = row;
  const messages = await within(ctx, org_id, (own) => dueMessages(own, row));
  let isWithdrawn = row.state !== 'pending';
  /** Of a person whose first message did not leave, no later one did. */
  const without = new Set<string | null>();
  for (const message of messages) {
    const { lead_person_id } = message.mail;
    if (without.has(lead_person_id)) continue;
    const found = await asked(ctx, row, () => findMail(ctx, row, stepCarrier(message)));
    if (found === 'cannot_say') {
      if (row.state === 'approved') await withdraw(ctx, row);
      return;
    }
    if (found === null) {
      without.add(lead_person_id);
      continue;
    }
    await ctx.inOrg(org_id, async (call) => {
      const desk = deskFor(call, ctx.ports.machines, ctx.hard);
      if (!isWithdrawn) await cancelRow(actOf(call), row, { reason: wentOut });
      await found.record(contextFor(call, ctx), row);
      if (row.state === 'approved') await markSent(desk, row.id);
    });
    isWithdrawn = true;
  }
}

/** What cannot be looked up is never sent again by itself. A person looks, and asks for it once more. */
async function withdraw(ctx: JobContext, { org_id, id }: ApprovalRow): Promise<void> {
  await ctx.inOrg(org_id, async (call) => {
    const row = await call.trx
      .selectFrom('approvals')
      .selectAll()
      .where('org_id', '=', org_id)
      .where('id', '=', id)
      .where('state', '=', 'approved')
      .forUpdate()
      .executeTakeFirst();
    if (row !== undefined) await cancelRow(actOf(call), row, { reason: cannotTell });
  });
}

async function reconcileItem(ctx: JobContext, orgId: string, id: string): Promise<void> {
  const row = await readRow(ctx, orgId, id);
  if (row === undefined || (row.state === 'cancelled' && (await isWritten(ctx, row)))) return;
  if (isSequence(row)) return reconcileSequence(ctx, row);
  const look = lookers[row.operation];
  const found = look === undefined ? 'cannot_say' : await asked(ctx, row, () => look(ctx, row));
  if (found === 'cannot_say') {
    if (row.state === 'approved') await withdraw(ctx, row);
  } else if (found !== null) {
    await settle(ctx, row, found.record);
  }
}

export async function reconcile(ctx: JobContext): Promise<Later | undefined> {
  const waiting = new Map<string, readonly string[]>();
  // First everything that leaves by itself is stopped, in all of them, and only then is anybody asked.
  for (const orgId of await ctx.organizationIds()) waiting.set(orgId, await begin(ctx, orgId));
  let next: { at: Date; why: string } | null = null;
  for (const [orgId, ids] of waiting) {
    for (const id of ids) {
      try {
        await reconcileItem(ctx, orgId, id);
      } catch (error) {
        if (!(error instanceof ConnectorError)) throw error;
        const now = ctx.clock.now();
        const at =
          error.retry_at !== null && error.retry_at > now
            ? error.retry_at
            : new Date(now.getTime() + againMs);
        if (next === null || at > next.at) next = { at, why: error.message };
      }
    }
  }
  if (next !== null) return later(next.at, `Not every provider answered: ${next.why}`);
  ctx.log.info(
    { organizations: waiting.size },
    'What was sent since the backup is marked. Turn sending on by hand',
  );
  return undefined;
}
