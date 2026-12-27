/** People who were written to from a mailbox that Gmail keeps: rows here, and the same mails there. */
import { codonic, people, type TestApp } from '@superseo/api/testing';
import { buildMailbox } from '@superseo/testing/builders/outreach';
import { buildProduct } from '@superseo/testing/builders/product';
import { type RawBuilder, sql } from 'kysely';
import { sequence } from '../../../api/test/routes/main/outreach/world.ts';
import { type Written, written } from '../../../api/test/routes/main/thread/world.ts';
import { connectProvider, type TestWorker } from '../../src/testing.ts';
import type { FakeGmail } from './gmail.ts';

export const org_id = codonic.id;
export const minute = 60_000;
export const day = 24 * 60 * minute;

export const query = <Row = Record<string, unknown>>(app: TestApp, asked: RawBuilder<Row>) =>
  app.owner.transaction({ kind: 'job', app: 'app' }, async (trx) => (await asked.execute(trx)).rows);

export type Row = Record<string, unknown>;
export const find = async (app: TestApp, table: string, id: string): Promise<Row> =>
  (await app.find(table as 'leads', id)) as Row;

/** What the platform's team enters for its own app at Google, with the topic of the push notices. */
export const googleApp = {
  client_id: 'client-1.apps.googleusercontent.com',
  client_secret: 'the-app-secret',
  push_topic: 'projects/superseo-mail/topics/gmail',
  push_audience: 'https://api.superseo.example/hooks/gmail',
  push_account: 'push@example.iam.gserviceaccount.com',
};
export async function setGoogleApp(app: TestApp, credential: Record<string, string> = googleApp) {
  const [row] = await query<{ id: string }>(
    app,
    sql`select id from provider_apps where provider = 'google' and host = ''`,
  );
  await app.staff.owner.ok('connector.key_set', { connector_id: String(row?.id), credential });
}

let made = 0;
/** A mailbox of Dana's that sends, with a released sequence, connected through the real host. */
export async function openWorld(app: TestApp, gmail: FakeGmail, values: Row = {}) {
  made += 1;
  const address = `dana${made}@mail-${made}.example`;
  gmail.reset();
  gmail.state.address = address;
  const connection_id = await connectProvider(app, {
    org_id,
    provider: 'gmail',
    credential: { access_token: 'the-access-token', refresh_token: 'the-refresh-token' },
    values: { kind: 'mail', external_id: address, external_name: address },
  });
  const mailbox = await buildMailbox(app.build, {
    org_id,
    connection_id,
    owner_member_id: people.dana.membershipId,
    address,
    state: 'sending',
    sync_history_id: gmail.point(),
    last_synced_at: app.clock.now(),
    ...values,
  });
  const product = await buildProduct(app.build, { org_id, state: 'planned' });
  const of = await sequence(app, product.id, { state: 'running', mailbox_id: mailbox.id });
  return { address, connection_id, mailbox, product, of, from: mailbox };
}
export type World = Awaited<ReturnType<typeof openWorld>>;

/** Somebody who had the first of two steps. Gmail holds that mail, and so does the thread. */
export async function writtenTo(
  app: TestApp,
  gmail: FakeGmail,
  world: World,
  given: Parameters<typeof written>[3] = {},
) {
  made += 1;
  const gmail_thread_id = `e${made.toString(16).padStart(6, '0')}`;
  const mail_id = `<${gmail_thread_id}@mail.gmail.com>`;
  const one = await written(app, world.product.id, world, {
    ...given,
    thread: { gmail_thread_id, ...given.thread },
  });
  await query(
    app,
    sql`update mail_messages set gmail_message_id = ${gmail_thread_id},
      headers = jsonb_build_object('message-id', ${mail_id}::text) where thread_id = ${one.thread.id}`,
  );
  gmail.put({
    id: gmail_thread_id,
    threadId: gmail_thread_id,
    at: new Date(app.clock.now().getTime() - 5 * 60 * minute),
    from: world.address,
    headers: { To: one.email, 'Message-ID': mail_id },
    labels: ['SENT'],
  });
  await query(
    app,
    sql`update mailboxes set sync_history_id = ${gmail.point()} where id = ${world.mailbox.id}`,
  );
  return { ...one, gmail_thread_id, mail_id };
}
export type To = Written & { readonly gmail_thread_id: string; readonly mail_id: string };

/** They answer in the thread. */
export const answers = (gmail: FakeGmail, to: To, given: Parameters<FakeGmail['put']>[0] = {}) =>
  gmail.put({ threadId: to.gmail_thread_id, from: `Ada Holm <${to.email}>`, answers: to.mail_id, ...given });

export const messagesOf = (app: TestApp, thread_id: string) =>
  query(
    app,
    sql<Row>`select * from mail_messages where thread_id = ${thread_id} order by happened_at, created_at`,
  );

export const eventsOf = async (app: TestApp, id: string) =>
  (await app.events()).filter(({ record_id }) => record_id === id).map(({ name }) => name);

export const sync = async (
  worker: TestWorker,
  world: World,
  kind: 'mail.sync' | 'mail.full_check' = 'mail.sync',
) => {
  const mailbox_id = world.mailbox.id;
  await worker.add(
    kind,
    { org_id, mailbox_id },
    { key: `${kind}:${mailbox_id}`, queue: `mailbox:${mailbox_id}` },
  );
  return (await worker.work()).filter((end) => end.kind === kind);
};

/** Moves the clock while a call to the outside waits between its own tries, and stands still for the rest. */
export async function overWaits<Result>(app: TestApp, work: Promise<Result>): Promise<Result> {
  let isOver = false;
  const over = () => {
    isOver = true;
  };
  work.then(over, over);
  while (!isOver) {
    for (let turn = 0; turn < 400 && !isOver; turn += 1) await new Promise((next) => setImmediate(next));
    if (!isOver && app.clock.waiting > 0) app.clock.advance(250);
  }
  return work;
}
