/** The push notice of Gmail, `mail.watch_renew` and `collect.google_postmaster`: chapter 14 sections 4.1 and 4.4. */
import { generateKeyPairSync } from 'node:crypto';

import { createTestApp, people, type TestApp, tidewater } from '@superseo/api/testing';
import { signJwt } from '@superseo/connectors';
import { buildMailbox } from '@superseo/testing/builders/outreach';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import gmailNotices from '../../api/src/gmail_notices/plugin.ts';
import { connectProvider, createTestWorker, type TestWorker } from '../src/testing.ts';
import { createGmail, type FakeGmail, json, refusal } from './mailbox_reading/gmail.ts';
import {
  day,
  eventsOf,
  find,
  googleApp,
  minute,
  openWorld,
  org_id,
  overWaits,
  query,
  type Row,
  setGoogleApp,
  type World,
  writtenTo,
} from './mailbox_reading/world.ts';

let app: TestApp;
let worker: TestWorker;
let gmail: FakeGmail;
let world: World;
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
let keysAnswer = true;

beforeAll(async () => {
  app = await createTestApp({
    plugins: [gmailNotices],
    outside: (input, init) => gmail.reach(input, init),
    fetch: async () => {
      if (!keysAnswer) throw new TypeError('fetch failed');
      return json({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'key-1' }] });
    },
  });
  gmail = createGmail(app.clock);
  worker = await createTestWorker(app);
  await setGoogleApp(app);
});
afterAll(async () => {
  await worker?.close();
  await app?.close();
});
beforeEach(async () => {
  await worker.pool.query('delete from graphile_worker._private_jobs');
  world = await openWorld(app, gmail);
});
const box = () => find(app, 'mailboxes', world.mailbox.id);

describe('POST /hooks/gmail', () => {
  const signed = (audience = googleApp.push_audience) => {
    const now = Math.floor(app.clock.now().getTime() / 1000);
    return `Bearer ${signJwt({
      algorithm: 'RS256',
      private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
      key_id: 'key-1',
      claims: {
        iss: 'https://accounts.google.com',
        aud: audience,
        email: googleApp.push_account,
        email_verified: true,
        iat: now - 10,
        exp: now + 3590,
      },
    })}`;
  };
  const notify = async (emailAddress: string, authorization: string | null = signed(), payload?: string) => {
    const data = Buffer.from(JSON.stringify({ emailAddress, historyId: 9000 })).toString('base64');
    return app.main.http.inject({
      method: 'POST',
      url: '/hooks/gmail',
      headers: { 'content-type': 'application/json', ...(authorization === null ? {} : { authorization }) },
      payload: payload ?? JSON.stringify({ message: { data, messageId: '2070443601311540' } }),
    });
  };
  const queued = () => app.fakes.jobs.of('mail.sync');

  // Kept first: afterwards the keys are held for some hours.
  test('asks to be sent again while Google’s keys cannot be read', async () => {
    const before = queued().length;
    keysAnswer = false;
    expect((await notify(world.address)).statusCode).toBe(503);
    keysAnswer = true;
    expect(queued()).toHaveLength(before);
  });

  test('queues the reading of each mailbox with that address, in every organization', async () => {
    const connection_id = await connectProvider(app, {
      org_id: tidewater.id,
      provider: 'gmail',
      credential: { access_token: 'another-token', refresh_token: 'another-refresh' },
      values: { kind: 'mail', external_id: world.address, external_name: world.address },
    });
    const other = await buildMailbox(app.build, {
      org_id: tidewater.id,
      connection_id,
      owner_member_id: people.ravi.membershipId,
      address: world.address,
      state: 'sending',
    });
    const before = queued().length;
    expect((await notify(world.address.toUpperCase())).statusCode).toBe(204);
    const made = queued().slice(before);
    expect(made).toHaveLength(2);
    for (const [on, mailbox_id] of [
      [org_id, world.mailbox.id],
      [tidewater.id, other.id],
    ]) {
      expect(made).toContainEqual(
        expect.objectContaining({
          kind: 'mail.sync',
          payload: { org_id: on, mailbox_id },
          key: `mail.sync:${mailbox_id}`,
          queue: `mailbox:${mailbox_id}`,
        }),
      );
    }
  });

  test('is content with a notice about an address that nobody has, or that lost its access', async () => {
    const before = queued().length;
    expect((await notify('nobody@else.example')).statusCode).toBe(204);
    await query(app, sql`update mailboxes set state = 'reconnect_needed' where id = ${world.mailbox.id}`);
    expect((await notify(world.address)).statusCode).toBe(204);
    expect(queued()).toHaveLength(before);
  });

  test('refuses what Google did not sign, and does not ask again for what it cannot read', async () => {
    const before = queued().length;
    expect((await notify(world.address, null)).statusCode).toBe(401);
    expect((await notify(world.address, signed('https://else.example'))).statusCode).toBe(401);
    expect((await notify(world.address, signed(), '{"message":{}}')).statusCode).toBe(204);
    expect(queued()).toHaveLength(before);
  });
});

describe('mail.watch_renew', () => {
  const renew = async () => {
    const mailbox_id = world.mailbox.id;
    await worker.add('mail.watch_renew', { org_id, mailbox_id }, { queue: `mailbox:${mailbox_id}` });
    return (await worker.work()).filter(({ kind }) => kind === 'mail.watch_renew');
  };

  test('is done where the platform has no topic: the mailbox is read every 10 minutes', async () => {
    await setGoogleApp(app, { client_id: googleApp.client_id, client_secret: googleApp.client_secret });
    try {
      expect(await renew()).toMatchObject([{ outcome: 'done' }]);
    } finally {
      await setGoogleApp(app);
    }
    expect(await box()).toMatchObject({ state: 'sending', watch_expires_at: null });
  });

  test('asks for another week, and leaves the point of the reading alone', async () => {
    const { sync_history_id } = await box();
    gmail.put({});
    expect(await renew()).toMatchObject([{ outcome: 'done' }]);
    expect(gmail.state.watched).toMatchObject([{ topicName: googleApp.push_topic }]);
    const watch_expires_at = new Date(app.clock.now().getTime() + 7 * day);
    expect(await box()).toMatchObject({ watch_expires_at, sync_history_id });
    app.clock.advance(day);
    await renew();
    expect((await box()).watch_expires_at).toEqual(new Date(app.clock.now().getTime() + 7 * day));
  });

  test('of a mailbox whose access is lost marks the mailbox', async () => {
    gmail.state.trouble = () => refusal(401, 'authError');
    expect(await renew()).toMatchObject([{ outcome: 'waits' }]);
    app.clock.advance(6 * minute);
    await worker.work();
    expect(await box()).toMatchObject({ state: 'reconnect_needed' });
  });
});

describe('collect.google_postmaster', () => {
  const connect = () =>
    connectProvider(app, {
      org_id,
      provider: 'google_postmaster',
      credential: { access_token: 'the-access-token', refresh_token: 'the-refresh-token' },
      values: { kind: 'numbers', external_name: 'dana@studio.example' },
    });
  const collect = async () => {
    const mailbox_id = world.mailbox.id;
    await worker.add('collect.google_postmaster', { org_id, mailbox_id }, { queue: `mailbox:${mailbox_id}` });
    return (await worker.work()).filter(({ kind }) => kind === 'collect.google_postmaster');
  };
  const reports = (days: Readonly<Record<string, number>>) => {
    gmail.state.postmaster = (domain) =>
      json({
        domainStats: Object.entries(days).map(([on, floatValue]) => {
          const [year, month, of] = on.split('-').map(Number);
          return {
            name: `domains/${domain}/domainStats/${on}`,
            metric: 'spam_rate',
            date: { year, month, day: of },
            value: { floatValue },
          };
        }),
      });
  };
  const rates = () =>
    query(
      app,
      sql<Row>`select day::text, google_spam_rate::float8 as rate from mail_health
        where mailbox_id = ${world.mailbox.id} and google_spam_rate is not null order by day`,
    );
  const ago = (days: number) => new Date(app.clock.now().getTime() - days * day).toISOString().slice(0, 10);

  beforeEach(() =>
    query(
      app,
      sql`update connections set state = 'removed', removed_at = app.now() where provider = 'google_postmaster'`,
    ),
  );

  test('ends quietly where nobody connected Postmaster Tools', async () => {
    expect(await collect()).toMatchObject([{ outcome: 'done' }]);
    expect(await rates()).toEqual([]);
    expect(gmail.asked()).toEqual([]);
  });

  test('writes the days that Google reports, and a day without a figure stays empty', async () => {
    await connect();
    reports({ [ago(5)]: 0.0002, [ago(3)]: 0 });
    expect(await collect()).toMatchObject([{ outcome: 'done' }]);
    const written = [
      { day: ago(5), rate: 0.0002 },
      { day: ago(3), rate: 0 },
    ];
    expect(await rates()).toEqual(written);
    expect(await box()).toMatchObject({ state: 'sending' });
    await collect();
    expect(await rates()).toEqual(written);
  });

  test('a warning pauses nothing', async () => {
    await connect();
    reports({ [ago(2)]: 0.0015 });
    await collect();
    expect(await box()).toMatchObject({ state: 'sending' });
  });

  test('0.3% pauses the mailbox once, keeps every place, and says so', async () => {
    const to = await writtenTo(app, gmail, world);
    await connect();
    reports({ [ago(2)]: 0.003 });
    expect(await collect()).toMatchObject([{ outcome: 'done' }]);
    const paused = await box();
    expect(paused).toMatchObject({ state: 'paused_itself' });
    expect(paused.state_reason).toBeTruthy();
    expect(paused.pause_history).toMatchObject([{ signal: 'google_spam_rate', people_held: 1 }]);
    expect(await eventsOf(app, world.mailbox.id)).toContain('mailbox.paused_itself');
    expect(await find(app, 'sequence_enrollments', to.enrollment.id)).toMatchObject({ state: 'held' });
    // A person looked, and started it again. The same figure does not pause it a second time.
    await query(app, sql`update mailboxes set state = 'ramping' where id = ${world.mailbox.id}`);
    await collect();
    expect(await box()).toMatchObject({ state: 'ramping' });
  });

  test('a domain that the account did not prove has no figure', async () => {
    await connect();
    gmail.state.postmaster = () =>
      json({ error: { code: 403, message: 'No permission', status: 'PERMISSION_DENIED' } }, 403);
    expect(await collect()).toMatchObject([{ outcome: 'done' }]);
    expect(await rates()).toEqual([]);
  });

  test('a limit waits, a provider that is down is tried again, and a figure without sense writes nothing', async () => {
    await connect();
    gmail.state.postmaster = () =>
      json({ error: { code: 429, message: 'slow' } }, 429, { 'retry-after': '1800' });
    expect(await collect()).toMatchObject([{ outcome: 'waits' }]);
    await worker.pool.query('delete from graphile_worker._private_jobs');
    app.clock.advance(31 * minute);
    gmail.state.postmaster = () => refusal(503, 'backendError');
    expect(await overWaits(app, collect())).toMatchObject([{ outcome: 'tried_again' }]);
    await worker.pool.query('delete from graphile_worker._private_jobs');
    reports({ [ago(2)]: 7 });
    expect(await collect()).toMatchObject([{ outcome: 'tried_again' }]);
    expect(await rates()).toEqual([]);
    expect(await box()).toMatchObject({ state: 'sending' });
  });

  test('a credential that is refused twice ends the tries, and the mailbox goes on', async () => {
    const connection_id = await connect();
    gmail.state.postmaster = () => refusal(401, 'authError');
    expect(await collect()).toMatchObject([{ outcome: 'waits' }]);
    app.clock.advance(6 * minute);
    expect((await worker.work()).filter(({ kind }) => kind === 'collect.google_postmaster')).toMatchObject([
      { outcome: 'failed' },
    ]);
    expect(await find(app, 'connections', connection_id)).toMatchObject({ state: 'lost' });
    expect(await box()).toMatchObject({ state: 'sending' });
  });
});
