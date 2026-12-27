/** The platform's own mail: the service's adapter, and its signed reports. Chapter 25 section 4. */
import { randomUUID } from 'node:crypto';
import { codonic, people } from '@superseo/api/testing';
import { minutes } from '@superseo/testing';
import { buildNotification, buildNotificationDelivery } from '@superseo/testing/builders/tenancy';
import type { FakeMailReport } from '@superseo/testing/fakes/platform-mail';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { busOf, channels } from '../../hub/bus.ts';
import { isWorthRetry, type Mail } from '../mail/mailer.ts';
import { invitationMail } from '../mail/messages.ts';
import { endsMailTo } from '../mail/report.ts';
import { createResendMailer } from '../mail/resend.ts';
import { type AuthWorld, createAuthWorld } from './world.ts';

const mail: Mail = {
  kind: 'notice',
  to: 'dana@codonic.dev',
  subject: 'One approval waits',
  text: 'It waits.',
  html: '<p>It waits.</p>',
  key: 'delivery-1',
  headers: { 'List-Unsubscribe': '<https://app.superseo.example/notifications>' },
};

describe('the adapter of Resend', () => {
  function answering(status: number, body: unknown) {
    const asked: { url: string; init: RequestInit }[] = [];
    const mailer = createResendMailer({
      key: 're_key',
      from: 'SuperSEO <hello@superseo.example>',
      fetch: (async (url: string, init: RequestInit) => {
        asked.push({ url, init });
        return typeof body === 'string' ? new Response(body, { status }) : Response.json(body, { status });
      }) as typeof fetch,
    });
    return { mailer, asked };
  }

  test('sends one mail, with its key and what it is for', async () => {
    const { mailer, asked } = answering(200, { id: 'message-1' });
    expect(await mailer.send(mail)).toEqual({ message_id: 'message-1' });
    const [call] = asked;
    expect(call?.url).toBe('https://api.resend.com/emails');
    expect(call?.init.headers).toEqual({
      authorization: 'Bearer re_key',
      'content-type': 'application/json',
      'idempotency-key': 'delivery-1',
    });
    expect(JSON.parse(String(call?.init.body))).toEqual({
      from: 'SuperSEO <hello@superseo.example>',
      to: ['dana@codonic.dev'],
      subject: 'One approval waits',
      text: 'It waits.',
      html: '<p>It waits.</p>',
      tags: [{ name: 'kind', value: 'notice' }],
      headers: mail.headers,
    });
  });

  test('says which failures are worth another try, and never the address', async () => {
    for (const [status, body, retry] of [
      [429, { name: 'rate_limit_exceeded' }, true],
      [500, 'broken', true],
      [409, { name: 'concurrent_idempotent_requests' }, true],
      [409, { name: 'invalid_idempotent_request' }, false],
      [422, { name: 'validation_error', message: 'dana@codonic.dev is wrong' }, false],
      [403, { name: 'invalid_api_key' }, false],
      [200, {}, true],
    ] as const) {
      const failure = await answering(status, body)
        .mailer.send(mail)
        .catch((error: unknown) => error);
      expect(failure).toMatchObject({ name: 'MailFailed', retry });
      expect(isWorthRetry(failure)).toBe(retry);
      expect(String(failure)).not.toContain('dana@');
    }
    const unreachable = createResendMailer({
      key: 'k',
      from: 'f',
      fetch: () => Promise.reject(new TypeError('no network')),
    });
    await expect(unreachable.send(mail)).rejects.toMatchObject({ retry: true });
  });
});

test('a name that someone typed is text in the mail', () => {
  const made = invitationMail({
    to: 'new@people.example',
    url: 'https://app.superseo.example/sign-in/invitation?token=a&b=c',
    organization: '<img src=x>\r\nBcc: all',
    invitedBy: 'Dana "D" Reyes',
    role: 'member',
    expiresAt: new Date('2027-01-19T09:00:00Z'),
    key: 'k',
  });
  expect(made.subject).toBe('Dana "D" Reyes invited you to <img src=x> Bcc: all on SuperSEO');
  expect(made.html).not.toContain('<img');
  expect(made.html).toContain('token=a&#38;b=c');
  expect(made.text).toContain('open until 19 January 2027');
});

describe('a report of the mail service', () => {
  let world: AuthWorld;
  beforeAll(async () => {
    world = await createAuthWorld();
  });
  afterAll(() => world.app.close());

  const post = ({ headers, payload }: FakeMailReport) =>
    world.app.main.http.inject({ method: 'POST', url: '/hooks/resend', headers, payload });

  /** A notice that the service took. */
  async function delivery() {
    const { build } = world.app;
    const notification = await buildNotification(build, {
      org_id: codonic.id,
      record_kind: 'draft',
      record_id: randomUUID(),
    });
    const sent = { message_id: randomUUID(), kind: 'notice' as const };
    const row = await buildNotificationDelivery(build, {
      org_id: codonic.id,
      notification_id: notification.id,
      membership_id: people.dana.membershipId,
      channel: 'email',
      provider_message_id: sent.message_id,
    });
    const now = () =>
      world.app.owner.transaction({ kind: 'job', app: 'app' }, async (trx) => {
        const found = await sql<{ sent_at: Date | null; failed_reason: string | null }>`
          select sent_at, failed_reason from notification_deliveries where id = ${row.id}`.execute(trx);
        return found.rows[0];
      });
    return { sent, now };
  }

  test('is written on the delivery it is about', async () => {
    const reported: string[] = [];
    const stop = await busOf(world.app.main.api.redis).subscribe(channels.mailReported(), (id) => {
      if (id !== null) reported.push(id);
    });
    try {
      const { sent, now } = await delivery();
      expect((await post(world.mail.report('email.delivered', sent))).statusCode).toBe(204);
      expect(await now()).toEqual({ sent_at: world.app.clock.now(), failed_reason: null });
      await vi.waitFor(() => expect(reported).toContain(sent.message_id));
    } finally {
      stop();
    }

    for (const [type, more, reason, ends] of [
      ['email.bounced', { bounce: { type: 'Transient' } }, 'soft_bounce', false],
      ['email.bounced', { bounce: { type: 'Permanent' } }, 'hard_bounce', true],
      ['email.complained', {}, 'complaint', true],
      ['email.suppressed', {}, 'suppressed', true],
      ['email.failed', { failed: { reason: 'quota' } }, 'not_sent', false],
    ] as const) {
      const failed = await delivery();
      expect((await post(world.mail.report(type, failed.sent, more))).statusCode).toBe(204);
      expect(await failed.now()).toEqual({ sent_at: null, failed_reason: reason });
      expect(endsMailTo(reason)).toBe(ends);
    }
  });

  test('tells the platform what the service would not send or had back, once and without the mail', async () => {
    const notices = (messageId: string) =>
      world.app.owner.transaction({ kind: 'job', app: 'app' }, async (trx) => {
        const found = await sql<object>`
          select provider, kind, to_char(noticed_on, 'YYYY-MM-DD') as noticed_on, org_id, mailbox_id, state
          from provider_notices where provider_ref like ${`${messageId}:%`}`.execute(trx);
        return found.rows;
      });
    const notice = { provider: 'resend', noticed_on: '2027-01-12', mailbox_id: null, state: 'new' };
    const { sent } = await delivery();
    await post(world.mail.report('email.bounced', sent, { bounce: { type: 'Transient' } }));
    expect(await notices(sent.message_id)).toEqual([]);
    await post(world.mail.report('email.complained', sent));
    await post(world.mail.report('email.complained', sent));
    expect(await notices(sent.message_id)).toEqual([{ ...notice, kind: 'complaint', org_id: codonic.id }]);

    // The mail of a sign-in is nobody's: the notice names no organization.
    const link = { message_id: randomUUID(), kind: 'sign_in' as const };
    await post(world.mail.report('email.bounced', link, { bounce: { type: 'Permanent' } }));
    expect(await notices(link.message_id)).toEqual([{ ...notice, kind: 'hard_bounce', org_id: null }]);
  });

  test('without the right signature is refused, and changes nothing', async () => {
    const { sent, now } = await delivery();
    const good = world.mail.report('email.bounced', sent, { bounce: { type: 'Permanent' } });
    const without = (name: string) =>
      Object.fromEntries(Object.entries(good.headers).filter(([key]) => key !== name));
    for (const wrong of [
      { ...good, payload: good.payload.replace('Permanent', 'Transient') },
      { ...good, headers: { ...good.headers, 'svix-id': 'msg_other' } },
      { ...good, headers: { ...good.headers, 'svix-signature': 'v1,AAAA' } },
      { ...good, headers: { ...good.headers, 'svix-signature': 'v2,AAAA' } },
      { ...good, headers: without('svix-signature') },
      { ...good, headers: without('svix-timestamp') },
    ]) {
      expect((await post(wrong)).statusCode).toBe(401);
    }
    const start = world.app.clock.now();
    await world.app.clock.advance(minutes(6));
    expect((await post(good)).statusCode).toBe(401);
    world.app.clock.set(start);
    expect(await now()).toEqual({ sent_at: null, failed_reason: null });
    // While the secret is being changed there are two signatures.
    const both = `v1,AAAA ${good.headers['svix-signature']}`;
    expect((await post({ ...good, headers: { ...good.headers, 'svix-signature': both } })).statusCode).toBe(
      204,
    );
  });

  test('that comes before its row is asked for again, and for an hour only', async () => {
    const early = { message_id: randomUUID(), kind: 'notice' as const };
    expect((await post(world.mail.report('email.delivered', early))).statusCode).toBe(503);
    const old = new Date('2027-01-12T07:59:00Z');
    expect((await post(world.mail.report('email.delivered', early, {}, old))).statusCode).toBe(204);
    await world.askLink(world.main(), people.lin.email);
    const link = world.mail.sent.at(-1);
    if (link === undefined) throw new Error('No mail');
    expect((await post(world.mail.report('email.bounced', link))).statusCode).toBe(204);
    expect((await post(world.mail.report('email.opened', early))).statusCode).toBe(204);
  });

  test('has no address on the admin server', async () => {
    const { headers, payload } = world.mail.report('email.delivered', { message_id: 'm', kind: 'notice' });
    const response = await world.app.admin.http.inject({
      method: 'POST',
      url: '/hooks/resend',
      headers,
      payload,
    });
    expect(response.statusCode).toBe(404);
  });
});
