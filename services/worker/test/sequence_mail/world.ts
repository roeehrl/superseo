/** A released sequence whose mailbox stands at a Gmail that takes what is sent. */
import type { TestApp } from '@superseo/api/testing';
import { buildProduct } from '@superseo/testing/builders/product';
import { sql } from 'kysely';
import { started } from '../../../api/test/routes/main/outreach/world.ts';
import { connectProvider, type TestWorker } from '../../src/testing.ts';
import { find, org_id, overWaits, query, type Row } from '../mailbox_reading/world.ts';
import type { SendingGmail } from './outside.ts';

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
