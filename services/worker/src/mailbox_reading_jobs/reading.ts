/**
 * Reading a mailbox: what is new since the stored point, one thread, and all that is open. Chapter 14 section 4.1.
 *
 * Only three kinds of mail are opened: those of the threads that the platform started, those that answer one of its
 * own mails from another thread, and the reports about them. Of every other mail three headers are looked at, and
 * nothing is kept.
 */
import { isConnectorError } from '@superseo/connectors';
import { sql } from 'kysely';
import type { JobContext } from '../context.ts';
import { contextFor } from '../operation-context.ts';
import { checkOptOutHost } from '../sequence_mail_jobs/checks.ts';
import {
  changesShape,
  headersShape,
  type IncomingMail,
  messageShape,
  type NewMail,
  pointShape,
  receivedShape,
  threadShape,
} from './mail.ts';
import { type AskHow, askGmail, type Mailbox, whileReading } from './mailbox.ts';
import { askAboutPause } from './pause-task.ts';
import { askToRead, type InThread, NotRecordedError, recordMessage } from './record.ts';
import { sortLeftOver } from './sorting.ts';
import { judgeSpamRate } from './spam-rate.ts';

type Box = Pick<Mailbox, 'org_id' | 'connection_id'>;

/** What the adapter takes at once. */
const mostKnown = 1_000;
const mostHeaders = 50;
const mostAnswered = 500;
/** What is read again before the last reading, for a mail that was on its way then. */
const overlapMs = 10 * 60_000;

/**
 * The mails of one thread that are not stored, the oldest first. Nothing is written. `recordMessage` writes them down.
 * Empty for a thread that the person deleted.
 */
export async function readThread(
  ctx: JobContext,
  box: Box,
  { thread_id }: Pick<InThread, 'thread_id'>,
  how: AskHow = {},
): Promise<IncomingMail[]> {
  const held = await ctx.inOrg(box.org_id, async ({ trx }) => {
    const { gmail_thread_id } = await trx
      .selectFrom('mail_threads')
      .select('gmail_thread_id')
      .where('org_id', '=', box.org_id)
      .where('id', '=', thread_id)
      .executeTakeFirstOrThrow();
    const known = await trx
      .selectFrom('mail_messages')
      .select('gmail_message_id as id')
      .where('org_id', '=', box.org_id)
      .where('thread_id', '=', thread_id)
      // One of ours whose Message-ID was not told is read again for it: answers and reports name that id.
      .where(sql<boolean>`(direction = 'inbound' or headers ? 'message-id')`)
      .orderBy('happened_at', 'desc')
      .limit(mostKnown)
      .execute();
    return { gmail_thread_id, known: known.map(({ id }) => id) };
  });
  const found: IncomingMail[] = [];
  for (;;) {
    const known_ids = [...found.map(({ id }) => id), ...held.known].slice(0, mostKnown);
    try {
      const { messages, is_complete } = await askGmail(
        ctx,
        box,
        'thread',
        { thread_id: held.gmail_thread_id, known_ids },
        threadShape,
        how,
      );
      found.push(...messages);
      if (is_complete || messages.length === 0) return inOrder(found);
    } catch (error) {
      if (isConnectorError(error, 'not_found')) return inOrder(found);
      throw error;
    }
  }
}
const inOrder = (mails: readonly IncomingMail[]) =>
  [...mails].sort((a, b) => a.happened_at.getTime() - b.happened_at.getTime());

/** A mail or a thread that could not be read or written down, while the others were. */
type Failed = NotRecordedError | Error;

/**
 * Whether a failure is about this one mail or thread: it was not written down although the rest can be, or Gmail's
 * answer about it makes no sense. Every other one, a limit or a lost access among them, is about the mailbox.
 */
const isOfOne = (error: unknown): error is Failed =>
  error instanceof NotRecordedError ||
  isConnectorError(error, 'unexpected_answer') ||
  isConnectorError(error, 'invalid');

/** Names the error and never a word of the mail: what a database says may hold its values. */
function tell(ctx: JobContext, box: Box, thread_id: string, error: Failed): void {
  const { cause = error } = error;
  const { name, code } = cause as { name?: string; code?: unknown };
  ctx.log.error(
    {
      org_id: box.org_id,
      thread_id,
      error: name ?? 'unknown',
      ...(typeof code === 'string' ? { code } : {}),
      ...(isConnectorError(cause) ? { kind: cause.kind } : {}),
      ...(error instanceof NotRecordedError ? { gmail_message_id: error.mail_id } : {}),
    },
    'A mail could not be written down. The others are read all the same',
  );
}

async function writeThread(ctx: JobContext, box: Box, thread_id: string, how: AskHow) {
  let fresh = 0;
  const failed: Failed[] = [];
  for (const mail of await readThread(ctx, box, { thread_id }, how)) {
    try {
      const recorded = await recordMessage(ctx, { org_id: box.org_id, thread_id }, mail);
      if (recorded !== 'known' && recorded !== 'ours') fresh += 1;
    } catch (error) {
      if (!isOfOne(error)) throw error;
      failed.push(error);
      tell(ctx, box, thread_id, error);
    }
  }
  return { fresh, failed };
}

/**
 * Reads one thread and writes down what is new in it. Answers how many mails were new. It fails when one of them
 * could not be written down, after the others: nobody may send into a thread that was not read to its end.
 */
export async function syncThread(
  ctx: JobContext,
  box: Box,
  thread_id: string,
  how: AskHow = {},
): Promise<number> {
  const { fresh, failed } = await writeThread(ctx, box, thread_id, how);
  if (failed[0] !== undefined) throw failed[0];
  return fresh;
}

/** The same for one of many threads: what fails in it alone is told, and the others go on. */
async function syncOneOf(ctx: JobContext, box: Box, thread_id: string, how: AskHow = {}): Promise<Failed[]> {
  try {
    return (await writeThread(ctx, box, thread_id, how)).failed;
  } catch (error) {
    if (!isOfOne(error)) throw error;
    tell(ctx, box, thread_id, error);
    return [error];
  }
}

const chunks = <Item>(items: readonly Item[], size: number): Item[][] =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, at) => items.slice(at * size, (at + 1) * size));

/** Our threads among those of Gmail, by its id. */
async function ourThreads(ctx: JobContext, box: Mailbox, gmailIds: readonly string[]) {
  if (gmailIds.length === 0) return new Map<string, string>();
  const rows = await ctx.inOrg(box.org_id, ({ trx }) =>
    trx
      .selectFrom('mail_threads')
      .select(['id', 'gmail_thread_id'])
      .where('org_id', '=', box.org_id)
      .where('mailbox_id', '=', box.id)
      .where('gmail_thread_id', 'in', gmailIds)
      .execute(),
  );
  return new Map(rows.map(({ id, gmail_thread_id }) => [gmail_thread_id, id]));
}

/** The threads in which our mails with these ids stand: `Message-ID` to `mail_threads.id`. */
async function answeredThreads(ctx: JobContext, box: Mailbox, mailIds: readonly string[]) {
  if (mailIds.length === 0) return new Map<string, string>();
  const rows = await ctx.inOrg(
    box.org_id,
    async ({ trx }) =>
      (
        await sql<{ mail_id: string; thread_id: string }>`
          select m.headers ->> 'message-id' as mail_id, m.thread_id from mail_messages m
            join mail_threads t on t.org_id = m.org_id and t.id = m.thread_id
          where m.org_id = ${box.org_id} and t.mailbox_id = ${box.id} and m.direction = 'outbound'
            and m.headers ->> 'message-id' = any(${mailIds})`.execute(trx)
      ).rows,
  );
  return new Map(rows.map(({ mail_id, thread_id }) => [mail_id, thread_id]));
}

/** Mails of threads that are not ours, by their headers alone. One that answers a mail of ours is opened. */
async function readStrangers(ctx: JobContext, box: Mailbox, mails: readonly NewMail[]): Promise<Failed[]> {
  const failed: Failed[] = [];
  for (const some of chunks(mails, mostHeaders)) {
    const { messages } = await askGmail(
      ctx,
      box,
      'headers',
      { message_ids: some.map(({ id }) => id) },
      headersShape,
    );
    const threads = await answeredThreads(
      ctx,
      box,
      messages.flatMap(({ answers }) => answers),
    );
    for (const { id, answers } of messages) {
      const ours = answers.filter((mailId) => threads.has(mailId));
      // The last of them is the one that is answered.
      const thread_id = threads.get(ours.at(-1) ?? '');
      if (thread_id === undefined) continue;
      try {
        const { message } = await askGmail(
          ctx,
          box,
          'message',
          { message_id: id, sent_mail_ids: ours.slice(-mostAnswered) },
          messageShape,
        );
        if (message !== null) await recordMessage(ctx, { org_id: box.org_id, thread_id }, message);
      } catch (error) {
        // The person deleted it between the two reads.
        if (isConnectorError(error, 'not_found')) continue;
        if (!isOfOne(error)) throw error;
        tell(ctx, box, thread_id, error);
        failed.push(error);
        // It answers a mail of ours, and nobody knows what it says.
        if (!(error instanceof NotRecordedError)) await askToRead(ctx, { org_id: box.org_id, thread_id });
      }
    }
  }
  return failed;
}

async function readNew(ctx: JobContext, box: Mailbox, mails: readonly NewMail[]): Promise<Failed[]> {
  const threads = await ourThreads(ctx, box, [...new Set(mails.map(({ thread_id }) => thread_id))]);
  const failed: Failed[] = [];
  for (const [gmailId, id] of threads) {
    const of = await syncOneOf(ctx, box, id);
    failed.push(...of);
    const isUnread = of.some((error) => !(error instanceof NotRecordedError));
    // Somebody wrote in it, and nobody knows what.
    if (isUnread && mails.some((mail) => mail.thread_id === gmailId && mail.direction === 'inbound')) {
      await askToRead(ctx, { org_id: box.org_id, thread_id: id });
    }
  }
  const strangers = mails.filter(({ thread_id }) => !threads.has(thread_id));
  return [...failed, ...(await readStrangers(ctx, box, strangers))];
}

/** So long a mail that could not be written down is read again by each sync. Afterwards the nightly check does it. */
const heldForMs = 24 * 60 * 60_000;
const isHeldFor = (error: Failed, now: Date): boolean =>
  error instanceof NotRecordedError && now.getTime() - error.happened_at.getTime() < heldForMs;

const keep = (ctx: JobContext, box: Mailbox, values: Partial<Mailbox>) =>
  ctx.inOrg(box.org_id, ({ trx }) =>
    trx
      .updateTable('mailboxes')
      .set(values as never)
      .where('org_id', '=', box.org_id)
      .where('id', '=', box.id)
      .execute(),
  );

/** Every thread that is not closed, against the mailbox. */
async function readOpenThreads(ctx: JobContext, box: Mailbox): Promise<void> {
  const threads = await ctx.inOrg(box.org_id, ({ trx }) =>
    trx
      .selectFrom('mail_threads')
      .select('id')
      .where('org_id', '=', box.org_id)
      .where('mailbox_id', '=', box.id)
      .where('state', '<>', 'closed')
      .orderBy('last_message_at', 'desc')
      .orderBy('id')
      .execute(),
  );
  // Google's pace for one mailbox is waited for: with many threads the check goes on, slowly.
  for (const { id } of threads) await syncOneOf(ctx, box, id, { longest_wait_ms: 5 * 60_000 });
}

/** The stored point is too old for Gmail to tell what changed since: everything is looked at once. */
async function catchUp(ctx: JobContext, box: Mailbox): Promise<string> {
  // Before the reading: what comes in meanwhile is after this point, and is read by the next sync.
  const { history_id } = await askGmail(ctx, box, 'mailbox', {}, pointShape);
  await readOpenThreads(ctx, box);
  const since = new Date((box.last_synced_at ?? box.created_at).getTime() - overlapMs).toISOString();
  let cursor: string | null = null;
  do {
    const found: { messages: NewMail[]; next_cursor: string | null } = await askGmail(
      ctx,
      box,
      'received',
      { since, cursor },
      receivedShape,
    );
    await readNew(ctx, box, found.messages);
    cursor = found.next_cursor;
  } while (cursor !== null);
  return history_id;
}

/**
 * `mail.sync`. The new point is stored after the mails before it, so a run that is cut reads them again and finds
 * them stored. A mail that cannot be written down holds the point for a day and no other mail: the ones after it are
 * read, and the mailbox counts as read.
 */
export const syncMailbox = (ctx: JobContext, box: Mailbox) =>
  whileReading(ctx, box, async () => {
    const began = ctx.clock.now();
    let point = box.sync_history_id;
    let held: string | null = null;
    if (point === null && box.last_synced_at === null && !(await hasThreads(ctx, box))) {
      // A mailbox that was just connected. Nothing in it is ours.
      point = (await askGmail(ctx, box, 'mailbox', {}, pointShape)).history_id;
    } else {
      for (;;) {
        const changes =
          point === null ? null : await askGmail(ctx, box, 'changes', { since: point }, changesShape);
        if (changes === null || changes.is_expired || changes.history_id === null) {
          point = await catchUp(ctx, box);
          held = null;
          break;
        }
        const failed = await readNew(ctx, box, changes.messages);
        if (failed.some((error) => isHeldFor(error, began))) held ??= point;
        const isStuck = !changes.is_complete && changes.history_id === point;
        point = changes.history_id;
        if (changes.is_complete) break;
        if (isStuck) throw new Error('Gmail names more changes and no point after them');
        if (held === null) await keep(ctx, box, { sync_history_id: point });
      }
    }
    await keep(ctx, box, { sync_history_id: held ?? point, last_synced_at: began });
    await noteCap(ctx, box);
    await lookAtHealth(ctx, box);
    await sortLeftOver(ctx, { org_id: box.org_id, mailbox_id: box.id });
  });

/** A figure of Google's that nobody looked at, and the task of a pause that a send or a run of the Sorter made. */
const lookAtHealth = (ctx: JobContext, box: Mailbox) =>
  ctx.inOrg(box.org_id, async (call) => {
    const context = contextFor(call, ctx);
    await judgeSpamRate(context, box.id);
    await askAboutPause(context, box.id);
  });

/** The cap of today beside what was sent today, for the health of the mailbox: 14 section 4.3. */
const noteCap = (ctx: JobContext, box: Mailbox) =>
  ctx.inOrg(box.org_id, ({ trx }) =>
    sql`update mail_health h set cap = m.cap_today from mailboxes m join organizations o on o.id = m.org_id
      where h.org_id = ${box.org_id} and h.mailbox_id = ${box.id} and h.cap is null
        and h.day = (${ctx.clock.now()}::timestamptz at time zone o.time_zone)::date
        and m.org_id = h.org_id and m.id = h.mailbox_id`.execute(trx),
  );

const hasThreads = async (ctx: JobContext, box: Mailbox): Promise<boolean> =>
  (await ctx.inOrg(box.org_id, ({ trx }) =>
    trx
      .selectFrom('mail_threads')
      .select('id')
      .where('org_id', '=', box.org_id)
      .where('mailbox_id', '=', box.id)
      .limit(1)
      .executeTakeFirst(),
  )) !== undefined;

/** `mail.full_check`. The point of the sync is left alone. */
export const checkMailbox = (ctx: JobContext, box: Mailbox) =>
  whileReading(ctx, box, async () => {
    const began = ctx.clock.now();
    await readOpenThreads(ctx, box);
    await keep(ctx, box, { last_full_check_at: began });
    await checkOptOutHost(ctx, box);
    await sortLeftOver(ctx, { org_id: box.org_id, mailbox_id: box.id });
  });
