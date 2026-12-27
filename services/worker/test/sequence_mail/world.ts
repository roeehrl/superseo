/** A released sequence whose mailbox stands at a Gmail that takes what is sent. */
import type { TestApp } from '@superseo/api/testing';
import { createRealWork } from '@superseo/connectors/suite';
import { buildProduct } from '@superseo/testing/builders/product';
import { sql } from 'kysely';
import pg from 'pg';
import { started } from '../../../api/test/routes/main/outreach/world.ts';
import { connectProvider, type TestWorker } from '../../src/testing.ts';
import { find, org_id, overWaits as oldWaits, query, type Row } from '../mailbox_reading/world.ts';
import type { SendingGmail } from './outside.ts';

/**
 * The queries that are under way. A slow one is no wait of the clock: a write to Gmail reads its connection while its
 * own deadline of 100 seconds runs, and a clock that moved on meanwhile ended it on a busy machine.
 */
const real = createRealWork();
const { query: ask } = pg.Client.prototype;
type Ask = (...asked: unknown[]) => unknown;
pg.Client.prototype.query = function (this: pg.Client, ...asked: unknown[]) {
  const answer = (ask as Ask).apply(this, asked);
  return answer instanceof Promise ? real.track(answer) : answer;
} as typeof ask;

/** Moves the clock while a call to the outside waits between its own tries, and stands still for all that is real. */
export async function overWaits<Result>(app: TestApp, work: Promise<Result>): Promise<Result> {
  if (process.env.OLD) { const a = app.clock.now().getTime(); const b = Date.now(); const w = await oldWaits(app, work); console.log('DRIFT', app.clock.now().getTime() - a, 'real', Date.now() - b); return w; }
  let isOver = false;
  const over = () => {
    isOver = true;
  };
  work.then(over, over);
  while (!isOver) {
    await real.idle();
    for (let turn = 0; turn < 400 && !isOver && !real.busy; turn += 1) {
      await new Promise((next) => setImmediate(next));
    }
    if (!isOver && !real.busy && app.clock.waiting > 0) await app.clock.advance(250);
  }
  return work;
}

let made = 0;
/** Gmail holds the mailbox under `address`, and the platform reads and writes it through the real host. */
export async function connectMailbox(app: TestApp, gmail: SendingGmail, mailboxId: string, address: string) {
  gmail.state.address = address;
  const connection_id = await connectProvider(app, {
    org_id,
    provider: 'gmail',
    credential: { access_token: 'the-access-token', refresh_token: 'the-refresh-token' },
    values: { kind: 'mail', external_id: address, external_name: address },
  });
  await query(
    app,
    sql`update mailboxes set connection_id = ${connection_id}, sync_history_id = ${gmail.point()},
      last_synced_at = ${app.clock.now()} where id = ${mailboxId}`,
  );
  return connection_id;
}

export async function openSequence(
  app: TestApp,
  gmail: SendingGmail,
  given: NonNullable<Parameters<typeof started>[2]> = {},
) {
  made += 1;
  gmail.reset();
  const address = `dana${made}@out-${made}.example`;
  const product = await buildProduct(app.build, { org_id, state: 'planned' });
  const of = await started(app, product.id, {
    ...given,
    mailbox: { address, domain: `out-${made}.example`, sender_name: 'Dana Lee', ...given.mailbox },
  });
  const connection_id = await connectMailbox(app, gmail, of.mailbox.id, address);
  return { ...of, address, connection_id, product };
}
export type Open = Awaited<ReturnType<typeof openSequence>>;

export const places = (app: TestApp, open: Open) =>
  query<Row & { id: string; state: string; next_send_at: Date }>(
    app,
    sql`select * from sequence_enrollments where sequence_id = ${open.id} order by next_send_at, id`,
  );
export const mailsOf = (app: TestApp, enrollment_id: string) =>
  query<Row & { id: string; state: string }>(
    app,
    sql`select * from sequence_messages where enrollment_id = ${enrollment_id} order by position`,
  );
export const healthOf = (app: TestApp, open: Open) =>
  query(
    app,
    sql<Row>`select day::text as day, sent, planned, cap from mail_health
      where mailbox_id = ${open.mailbox.id} order by day`,
  );

/** Puts the clock at a moment. The mailbox was read just before, as the sync of every 10 minutes does it. */
export async function at(app: TestApp, open: Open, time: Date): Promise<void> {
  if (time > app.clock.now()) app.clock.set(time);
  await query(
    app,
    sql`update mailboxes set last_synced_at = ${app.clock.now()} where id = ${open.mailbox.id}`,
  );
}

/** The time at which a person is next looked at. */
export const timeOf = async (app: TestApp, enrollment_id: string): Promise<Date> =>
  (await find(app, 'sequence_enrollments', enrollment_id)).next_send_at as Date;

/** Queues the next mail of a person as the sweep does, and runs what is due. */
export async function sendTo(app: TestApp, worker: TestWorker, open: Open, enrollment_id: string) {
  await worker.add(
    'send.sequence_message',
    { org_id, sequence_id: open.id, enrollment_id },
    { key: `send.sequence_message:${enrollment_id}`, queue: `mailbox:${open.mailbox.id}` },
  );
  const ends = await overWaits(app, worker.work());
  return ends.filter(({ kind }) => kind === 'send.sequence_message');
}

/** The mailbox alone: what other tests left open is not swept with it. */
export const alone = (app: TestApp, id: string) =>
  query(app, sql`update mailboxes set state = 'removed', connection_id = null where id <> ${id}`);

/** The mails that came are read and sorted, and what follows from them runs. */
export async function hear(app: TestApp, worker: TestWorker, open: Open): Promise<void> {
  const mailbox_id = open.mailbox.id;
  await worker.add(
    'mail.sync',
    { org_id, mailbox_id },
    { key: `mail.sync:${mailbox_id}`, queue: `mailbox:${mailbox_id}` },
  );
  await overWaits(app, worker.work());
  await worker.add('event.dispatch');
  await overWaits(app, worker.work());
}
