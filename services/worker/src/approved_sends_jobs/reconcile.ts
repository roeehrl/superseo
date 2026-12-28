/**
 * After a restore: the database does not know what went out since its backup, and would send it again. Chapter 25
 * section 8, chapter 21 section 23. Every standing approval is paused first. Then each item that may have left is
 * looked up at its provider, and one that is there is marked. Nothing is written at a provider, and `OUTBOUND` is
 * not touched: the owner turns sending on by hand.
 */
import { actOf, type Desk, follow } from '@superseo/api/domain/release/desk';
import { cancelRow, draftOf } from '@superseo/api/domain/release/rows';
import { pauseItself } from '@superseo/api/domain/release/standing-stop';
import { raiseTask } from '@superseo/api/machines';
import type { ApprovalRow } from '@superseo/api/release';
import type { ExperimentStartPayload, ExperimentStopPayload } from '@superseo/api-contract/ops/main/store';
import type { PortCall } from '@superseo/api-contract/ports';
import { ConnectorError } from '@superseo/connectors';
import type { Trx } from '@superseo/db';
import { deskFor, markSent, type WriteContext } from '../api.ts';
import type { JobContext } from '../context.ts';
import { GiveUpError, type Later, later } from '../define.ts';
import { contextFor } from '../operation-context.ts';
import { repeatDeletions } from '../platform_upkeep_jobs/deletions.ts';
import type { mailCarrier } from '../sending/index.ts';
import { findAtStore, hasStarted, isOver, recordStart } from './experiments.ts';
import { answerCarrier, noteCarrier } from './mails.ts';
import { findPost, readPost } from './posts.ts';
import { dueMessages, isSequence, stepCarrier } from './sequence-messages.ts';
import { kindFor, recordPost, type TextPayload } from './shared.ts';
import { findChange, findReply, isStore, readStoreItem, recordStoreItem } from './stores.ts';
import { askToLook, buildUnasked, findUnasked, insertLost, type Unasked } from './unasked.ts';

/** Texts, sequences and experiments whose request was lost are the work of `unasked.ts`. */
const pauseReason = 'The database was restored from a backup';
const wentOut = 'It had gone out before the database was restored';
const cannotTell =
  'The database was restored, and nobody can say whether this went out before. Look there, and ask again if it did not.';
const pausedReason = `Its standing approval was paused: ${pauseReason}`;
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
type Found = { readonly record: Record; readonly at: Date | null } | null | 'cannot_say';
type Shown = Exclude<Found, null | 'cannot_say'>;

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
          eb.and([eb('state', '=', 'cancelled'), eb('cancel_reason', '=', pausedReason)]),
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

/** The caps and the age of an account count from the day on which it really left (21 section 8.1). */
async function dateIt(trx: Trx, row: ApprovalRow, at: Date | null): Promise<void> {
  if (at === null) return;
  if (row.state === 'approved') {
    await trx
      .updateTable('approvals')
      .set({ leaves_at: at })
      .where('org_id', '=', row.org_id)
      .where('id', '=', row.id)
      .where('state', '=', 'used')
      .execute();
  }
  if (row.account_id === null) return;
  await trx
    .updateTable('accounts')
    .set({ first_used_at: at })
    .where('org_id', '=', row.org_id)
    .where('id', '=', row.account_id)
    .where((eb) => eb.or([eb('first_used_at', 'is', null), eb('first_used_at', '>', at)]))
    .execute();
}

/** The item is what its provider says. */
async function settle(ctx: JobContext, given: ApprovalRow, found: Shown): Promise<void> {
  await ctx.inOrg(given.org_id, async (call) => {
    const desk = deskFor(call, ctx.ports.machines, ctx.hard);
    const row = await desk.trx
      .selectFrom('approvals')
      .selectAll()
      .where('org_id', '=', desk.orgId)
      .where('id', '=', given.id)
      .forUpdate()
      .executeTakeFirst();
    if (row !== undefined && row.state === given.state) await settleRow(ctx, call, desk, row, found);
  });
}

async function settleRow(
  ctx: JobContext,
  call: PortCall<Trx>,
  desk: Desk,
  row: ApprovalRow,
  { record, at }: Shown,
): Promise<void> {
  const act = actOf(call);
  if (row.state === 'approved') {
    await markSent(desk, row.id);
  } else {
    // The yes to it is gone with the backup, so it is not `used`. Its request has nothing left to ask.
    if (row.state === 'pending') await cancelRow(act, row, { reason: wentOut, keepsRecords: true });
    const draftId =
      row.draft_version_id === null ? null : await draftOf(desk.trx, desk.orgId, row.draft_version_id);
    if (draftId !== null) {
      await follow(act, 'drafts', draftId, {
        from: ['waiting_approval', 'drafting', 'flagged'],
        to: 'ready',
      });
      await follow(act, 'drafts', draftId, { from: ['ready'], to: 'sent' });
    }
  }
  await record(contextFor(call, ctx), row);
  await dateIt(desk.trx, row, at);
  if (row.task_id !== null) {
    const done = { from: ['sending', 'needs_person'], to: 'done', event: 'task.done' } as const;
    await follow(act, 'tasks', row.task_id, done);
  }
}

type AnyMail = ReturnType<typeof mailCarrier>;
async function findMail(ctx: JobContext, row: ApprovalRow, carrier: AnyMail): Promise<Found> {
  const prepared = await within(ctx, row.org_id, (own) => carrier.prepare(own, row));
  const nothingLeaves = () => Promise.reject(new Error('Nothing is sent while it is looked up'));
  const before = { state: 'started', since: row.created_at } as const;
  const answer = await carrier.look?.({ ctx, row, write: nothingLeaves, before }, prepared);
  if (answer == null) return null;
  return { record: (own, now) => carrier.record(own, now, answer, prepared), at: answer.sent_at };
}

async function findText(ctx: JobContext, row: ApprovalRow): Promise<Found> {
  const { org_id, created_at, route } = row;
  const payload = row.payload as unknown as TextPayload;
  if (route === 'pull_request') return 'cannot_say';
  if (isStore(payload.venue.network)) {
    const item = await within(ctx, org_id, (own) => readStoreItem(own, row));
    const answer = await (payload.action === 'review_reply' ? findReply : findChange)(ctx, org_id, item);
    if (answer === null || answer === 'cannot_say') return answer;
    return {
      record: (own, now) => recordStoreItem(own, now, answer, item),
      at: answer.posted_at ?? null,
    };
  }
  const post = await within(ctx, org_id, (own) => readPost(own, row));
  const placed = await findPost(ctx, org_id, post, created_at);
  if (placed === null || placed === 'cannot_say') return placed;
  return { record: (own, now) => recordPost(own, now, placed), at: placed.posted_at ?? null };
}

async function findExperiment(ctx: JobContext, row: ApprovalRow): Promise<Found> {
  const payload = row.payload as unknown as ExperimentStartPayload | ExperimentStopPayload;
  if (row.route !== 'api' || payload.connection_id === null) return 'cannot_say';
  const held = await findAtStore(ctx, row.org_id, payload);
  if (row.operation === 'store.experiment_start') {
    return held !== undefined && hasStarted(held) ? { record: recordStart, at: null } : null;
  }
  return held !== undefined && isOver(held) ? { record: async () => undefined, at: null } : null;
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
async function reconcileSequence(
  ctx: JobContext,
  row: ApprovalRow,
  { is_lost = false }: { readonly is_lost?: boolean } = {},
): Promise<'cannot_say' | undefined> {
  const { org_id } = row;
  const messages = await within(ctx, org_id, (own) => dueMessages(own, row));
  let isWithdrawn = is_lost || row.state !== 'pending';
  /** Of a person whose first message did not leave, no later one did. */
  const without = new Set<string | null>();
  for (const message of messages) {
    const { lead_person_id } = message.mail;
    if (without.has(lead_person_id)) continue;
    const found = await asked(ctx, row, () => findMail(ctx, row, stepCarrier(message)));
    if (found === 'cannot_say') return found;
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
  return undefined;
}

/**
 * What cannot be looked up is never sent again by itself, and no yes is given to it unseen: also a request that waits
 * may have been approved after the backup. A person is told to look, and asks for it once more. One that the pause of
 * its standing approval withdrew gets the same words, which it could not have then.
 */
async function withdraw(ctx: JobContext, { org_id, id }: ApprovalRow): Promise<void> {
  await ctx.inOrg(org_id, async (call) => {
    const row = await call.trx
      .selectFrom('approvals')
      .selectAll()
      .where('org_id', '=', org_id)
      .where('id', '=', id)
      .forUpdate()
      .executeTakeFirst();
    if (row === undefined) return;
    if (row.state === 'approved' || row.state === 'pending') {
      await cancelRow(actOf(call), row, { reason: cannotTell });
    } else if (row.state === 'cancelled' && row.cancel_reason === pausedReason) {
      await call.trx
        .updateTable('approvals')
        .set({ cancel_reason: cannotTell })
        .where('org_id', '=', org_id)
        .where('id', '=', id)
        .execute();
    } else return;
    if (row.product_id === null) return;
    await raiseTask(call, {
      product_id: row.product_id,
      campaign_id: row.campaign_id,
      kind: kindFor(row),
      title: 'Look whether something went out before the database was restored',
      reason: cannotTell,
      record: { kind: 'approval', id },
    });
  });
}

async function reconcileItem(ctx: JobContext, orgId: string, id: string): Promise<void> {
  const row = await readRow(ctx, orgId, id);
  if (row === undefined || (row.state === 'cancelled' && (await isWritten(ctx, row)))) return;
  // A request that no provider would have been asked for, such as one for a plan or for a deletion, only waits.
  if (row.state === 'pending' && row.route === null) return;
  const look = lookers[row.operation];
  const found = isSequence(row)
    ? await reconcileSequence(ctx, row)
    : look === undefined
      ? 'cannot_say'
      : await asked(ctx, row, () => look(ctx, row));
  if (found === 'cannot_say') await withdraw(ctx, row);
  else if (found != null) await settle(ctx, row, found);
}

/** What the restored database has no request for, although it may have been asked for and sent since the backup. */
async function reconcileUnasked(ctx: JobContext, one: Unasked): Promise<void> {
  const built = await buildUnasked(ctx, one);
  if (built === null) return;
  if (built === 'refused') return askToLook(ctx, one, cannotTell);
  const { item, row, is_exact } = built;
  const look = lookers[row.operation];
  const found =
    one.of === 'sequence'
      ? await reconcileSequence(ctx, row, { is_lost: true })
      : look === undefined
        ? 'cannot_say'
        : await asked(ctx, row, () => look(ctx, row));
  if (found === 'cannot_say' || (found === null && !is_exact)) return askToLook(ctx, one, cannotTell);
  if (found == null) return;
  await ctx.inOrg(one.org_id, async (call) => {
    const desk = deskFor(call, ctx.ports.machines, ctx.hard);
    const lost = await insertLost(desk, one, item);
    if (lost.task_id !== null) {
      // The restored task is where it was before its item was asked for.
      await follow(actOf(call), 'tasks', lost.task_id, { from: ['scheduled'], to: 'preparing' });
      await follow(actOf(call), 'tasks', lost.task_id, { from: ['preparing'], to: 'sending' });
    }
    await settleRow(ctx, call, desk, lost, found);
  });
}

export async function reconcile(ctx: JobContext): Promise<Later | undefined> {
  // What was deleted for good is in the backup again. It goes first, so that nothing is done with it.
  await repeatDeletions(ctx);
  const waiting = new Map<string, readonly string[]>();
  // First everything that leaves by itself is stopped, in all of them, and only then is anybody asked.
  for (const orgId of await ctx.organizationIds()) waiting.set(orgId, await begin(ctx, orgId));
  let next = null as { at: Date; why: string } | null;
  for (const [orgId, ids] of waiting) {
    /** A provider that does not answer holds up nobody else. */
    const attempt = async (work: () => Promise<void>) => {
      try {
        await work();
      } catch (error) {
        if (!(error instanceof ConnectorError)) throw error;
        const now = ctx.clock.now();
        const at =
          error.retry_at !== null && error.retry_at > now
            ? error.retry_at
            : new Date(now.getTime() + againMs);
        if (next === null || at > next.at) next = { at, why: error.message };
      }
    };
    for (const id of ids) await attempt(() => reconcileItem(ctx, orgId, id));
    for (const one of await findUnasked(ctx, orgId, [pausedReason, wentOut, cannotTell])) {
      await attempt(() => reconcileUnasked(ctx, one));
    }
  }
  if (next !== null) return later(next.at, `Not every provider answered: ${next.why}`);
  ctx.log.info(
    { organizations: waiting.size },
    'What was sent since the backup is marked. Turn sending on by hand',
  );
  return undefined;
}
