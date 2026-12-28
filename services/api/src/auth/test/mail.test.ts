/** The platform's own mail: Brevo's adapter, and its authenticated reports. Chapter 25 section 4. */
import { randomUUID } from 'node:crypto';
import { codonic, people } from '@superseo/api/testing';
import { charactersHeader } from '@superseo/api-contract/ops';
import { untranslated } from '@superseo/i18n/testing';
import { buildNotification, buildNotificationDelivery } from '@superseo/testing/builders/tenancy';
import type { FakeMailReport } from '@superseo/testing/fakes/platform-mail';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { busOf, channels } from '../../hub/bus.ts';
import { createBrevoMailer, idempotencyKeyOf } from '../mail/brevo.ts';
import { isWorthRetry, type Mail } from '../mail/mailer.ts';
import { invitationMail, signInMail, staffMail } from '../mail/messages.ts';
import { endsMailTo, isSigned } from '../mail/report.ts';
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

describe('the adapter of Brevo', () => {
  function answering(status: number, body: unknown, from = 'SuperSEO <hello@superseo.example>') {
    const asked: { url: string; init: RequestInit }[] = [];
    const mailer = createBrevoMailer({
      key: 'xkeysib-key',
      from,
      fetch: (async (url: string, init: RequestInit) => {
        asked.push({ url, init });
        return typeof body === 'string' ? new Response(body, { status }) : Response.json(body, { status });
      }) as typeof fetch,
    });
    return { mailer, asked };
  }

  test('sends one mail, with its key and what it is for', async () => {
    const { mailer, asked } = answering(201, { messageId: '<message-1@smtp-relay.mailin.fr>' });
    expect(await mailer.send(mail)).toEqual({ message_id: '<message-1@smtp-relay.mailin.fr>' });
    const [call] = asked;
    expect(call?.url).toBe('https://api.brevo.com/v3/smtp/email');
    expect(call?.init.headers).toEqual({
      accept: 'application/json',
      'api-key': 'xkeysib-key',
      'content-type': 'application/json',
    });
    expect(JSON.parse(String(call?.init.body))).toEqual({
      sender: { name: 'SuperSEO', email: 'hello@superseo.example' },
      to: [{ email: 'dana@codonic.dev' }],
      subject: 'One approval waits',
      textContent: 'It waits.',
      htmlContent: '<p>It waits.</p>',
      tags: ['kind:notice'],
      headers: { ...mail.headers, 'Idempotency-Key': idempotencyKeyOf('delivery-1') },
    });
    expect(idempotencyKeyOf('delivery-1')).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(idempotencyKeyOf('delivery-1')).toBe(idempotencyKeyOf('delivery-1'));
    expect(idempotencyKeyOf('550E8400-E29B-41D4-A716-446655440000')).toBe(
      '550e8400-e29b-41d4-a716-446655440000',
    );

    const bare = answering(
      201,
      { messageId: '<message-2@smtp-relay.mailin.fr>' },
      'notices@superseo.example',
    );
    await bare.mailer.send(mail);
    expect(JSON.parse(String(bare.asked[0]?.init.body)).sender).toEqual({
      email: 'notices@superseo.example',
    });
  });

  test('says which failures are worth another try, and never the address', async () => {
    for (const [status, body, retry] of [
      [429, { code: 'too_many_requests' }, true],
      [500, 'broken', true],
      [400, { code: 'invalid_parameter', message: 'dana@codonic.dev is wrong' }, false],
      [401, { code: 'unauthorized' }, false],
      [402, { code: 'not_enough_credits' }, false],
      [200, {}, true],
    ] as const) {
      const failure = await answering(status, body)
        .mailer.send(mail)
        .catch((error: unknown) => error);
      expect(failure).toMatchObject({ name: 'MailFailed', retry });
      expect(isWorthRetry(failure)).toBe(retry);
      expect(String(failure)).not.toContain('dana@');
    }
    const unreachable = createBrevoMailer({
      key: 'xkeysib-key',
      from: 'notices@superseo.example',
      fetch: () => Promise.reject(new TypeError('no network')),
    });
    await expect(unreachable.send(mail)).rejects.toMatchObject({ retry: true });
  });

  test('treats duplicate_parameter within the idempotency window as already accepted', async () => {
    const { mailer } = answering(400, { code: 'duplicate_parameter', message: 'duplicate key' });
    await expect(mailer.send(mail)).resolves.toEqual({
      message_id: `duplicate:${idempotencyKeyOf(mail.key)}`,
    });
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

test('renders sign-in, member invitation, customer invitation, and staff mails in en and pseudo', () => {
  const mails = {
    signInMain: {
      en: signInMail({
        to: 'dana@codonic.dev',
        url: 'https://app.superseo.example/sign-in?token=x',
        app: 'main',
        key: 's1',
      }),
      pseudo: signInMail({
        to: 'dana@codonic.dev',
        url: 'https://app.superseo.example/sign-in?token=x',
        app: 'main',
        key: 's1',
        locale: 'pseudo',
      }),
    },
    signInAdmin: {
      en: signInMail({
        to: 'ops@superseo.example',
        url: 'https://admin.superseo.example/sign-in?token=x',
        app: 'admin',
        key: 's2',
      }),
      pseudo: signInMail({
        to: 'ops@superseo.example',
        url: 'https://admin.superseo.example/sign-in?token=x',
        app: 'admin',
        key: 's2',
        locale: 'pseudo',
      }),
    },
    memberInvite: {
      en: invitationMail({
        to: 'new@people.example',
        url: 'https://app.superseo.example/invite?token=x',
        organization: 'Codonic',
        invitedBy: 'Dana',
        role: 'member',
        expiresAt: new Date('2027-01-19T09:00:00Z'),
        key: 'i1',
      }),
      pseudo: invitationMail({
        to: 'new@people.example',
        url: 'https://app.superseo.example/invite?token=x',
        organization: 'Codonic',
        invitedBy: 'Dana',
        role: 'member',
        expiresAt: new Date('2027-01-19T09:00:00Z'),
        key: 'i1',
        locale: 'pseudo',
      }),
    },
    customerInvite: {
      en: invitationMail({
        to: 'owner@newco.example',
        url: 'https://app.superseo.example/invite?token=y',
        organization: 'NewCo',
        invitedBy: null,
        role: 'owner',
        expiresAt: new Date('2027-01-19T09:00:00Z'),
        key: 'i2',
      }),
      pseudo: invitationMail({
        to: 'owner@newco.example',
        url: 'https://app.superseo.example/invite?token=y',
        organization: 'NewCo',
        invitedBy: null,
        role: 'owner',
        expiresAt: new Date('2027-01-19T09:00:00Z'),
        key: 'i2',
        locale: 'pseudo',
      }),
    },
    staffInvite: {
      en: staffMail({
        to: 'staff@superseo.example',
        url: 'https://admin.superseo.example/sign-in',
        role: 'support',
        key: 'st1',
      }),
      pseudo: staffMail({
        to: 'staff@superseo.example',
        url: 'https://admin.superseo.example/sign-in',
        role: 'support',
        key: 'st1',
        locale: 'pseudo',
      }),
    },
  };

  expect(mails.signInMain.en.subject).toBe('Your sign-in link for SuperSEO');
  expect(mails.signInAdmin.en.subject).toBe('Your sign-in link for the SuperSEO admin app');
  expect(mails.customerInvite.en.subject).toBe('SuperSEO invited you to NewCo on SuperSEO');
  expect(mails.staffInvite.en.subject).toBe("You were invited to the SuperSEO platform's team");

  for (const [name, pair] of Object.entries(mails)) {
    expect(pair.en.html, `${name}:en-dir`).toContain('<html lang="en" dir="ltr">');
    expect(pair.pseudo.html, `${name}:pseudo-dir`).toContain('<html lang="pseudo" dir="rtl">');
    expect(pair.en.html, `${name}:button-style`).toContain('display:inline-block');
    expect(pair.en.html, `${name}:tokens`).not.toContain('#1c1c1c');
    expect(pair.en.html, `${name}:tokens`).not.toContain('#ffffff');
    expect(pair.en.html, `${name}:brand`).toContain('Super<b style=');
    expect(untranslated(pair.pseudo.subject), `${name}:subject`).toBe('');
    const bodyWithoutUrl = pair.pseudo.text.replace(/https?:\/\/\S+/g, '');
    expect(untranslated(bodyWithoutUrl), `${name}:text`).toBe('');
  }
});

test('accepts either token while the webhook secret rotates', () => {
  const pair = 'first_token_at_least_16_chars\nsecond_token_at_least_16_chars';
  expect(isSigned('Bearer first_token_at_least_16_chars', pair)).toBe(true);
  expect(isSigned('Bearer second_token_at_least_16_chars', pair)).toBe(true);
  expect(isSigned('Bearer wrong_token_at_least_16_chars', pair)).toBe(false);
  expect(isSigned('Basic first_token_at_least_16_chars', pair)).toBe(false);
  expect(isSigned('Bearer short', 'short')).toBe(false);
});

describe('a report of the mail service', () => {
  let world: AuthWorld;
  beforeAll(async () => {
    world = await createAuthWorld();
  });
  afterAll(() => world.app.close());

  const post = ({ headers, payload }: FakeMailReport) =>
    world.app.main.http.inject({ method: 'POST', url: '/hooks/brevo', headers, payload });

  /** A notice that the service took. */
  async function delivery() {
    const { build } = world.app;
    const notification = await buildNotification(build, {
      org_id: codonic.id,
      record_kind: 'draft',
      record_id: randomUUID(),
    });
    const sent = { message_id: `<${randomUUID()}@smtp-relay.mailin.fr>`, kind: 'notice' as const };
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
      expect((await post(world.mail.report('delivered', sent))).statusCode).toBe(204);
      expect(await now()).toEqual({ sent_at: world.app.clock.now(), failed_reason: null });
      await vi.waitFor(() => expect(reported).toContain(sent.message_id));
    } finally {
      stop();
    }

    for (const [event, reason, ends] of [
      ['soft_bounce', 'soft_bounce', false],
      ['hard_bounce', 'hard_bounce', true],
      ['invalid_email', 'hard_bounce', true],
      ['spam', 'complaint', true],
      ['blocked', 'suppressed', true],
      ['error', 'not_sent', false],
    ] as const) {
      const failed = await delivery();
      expect((await post(world.mail.report(event, failed.sent))).statusCode).toBe(204);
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
    const notice = { provider: 'brevo', noticed_on: '2027-01-12', mailbox_id: null, state: 'new' };
    const { sent } = await delivery();
    await post(world.mail.report('soft_bounce', sent));
    expect(await notices(sent.message_id)).toEqual([]);
    await post(world.mail.report('spam', sent));
    await post(world.mail.report('spam', sent));
    expect(await notices(sent.message_id)).toEqual([{ ...notice, kind: 'complaint', org_id: codonic.id }]);

    // The mail of a sign-in is nobody's: the notice names no organization.
    const link = { message_id: `<${randomUUID()}@smtp-relay.mailin.fr>`, kind: 'sign_in' as const };
    await post(world.mail.report('hard_bounce', link));
    expect(await notices(link.message_id)).toEqual([{ ...notice, kind: 'hard_bounce', org_id: null }]);
  });

  test('without the right bearer token is refused, and changes nothing', async () => {
    const { sent, now } = await delivery();
    const good = world.mail.report('hard_bounce', sent);
    const badHeaders: readonly Readonly<Record<string, string>>[] = [
      { 'content-type': 'application/json' },
      { 'content-type': 'application/json', authorization: 'Bearer wrong_token_at_least_16_chars' },
      { 'content-type': 'application/json', authorization: 'Basic brevo_report_secret_for_tests_32chars' },
    ];
    for (const headers of badHeaders) {
      expect((await post({ ...good, headers })).statusCode).toBe(401);
    }
    expect(await now()).toEqual({ sent_at: null, failed_reason: null });
  });

  test('that comes before its row is asked for again, and for an hour only', async () => {
    const early = { message_id: `<${randomUUID()}@smtp-relay.mailin.fr>`, kind: 'notice' as const };
    expect((await post(world.mail.report('delivered', early))).statusCode).toBe(503);
    const old = new Date('2027-01-12T07:59:00Z');
    expect((await post(world.mail.report('delivered', early, {}, old))).statusCode).toBe(204);
    await world.askLink(world.main(), people.lin.email);
    const link = world.mail.sent.at(-1);
    if (link === undefined) throw new Error('No mail');
    expect((await post(world.mail.report('hard_bounce', link))).statusCode).toBe(204);
    expect((await post(world.mail.report('opened', early))).statusCode).toBe(204);
  });

  test('has no address on the admin server', async () => {
    const { headers, payload } = world.mail.report('delivered', { message_id: 'm', kind: 'notice' });
    const response = await world.app.admin.http.inject({
      method: 'POST',
      url: '/hooks/brevo',
      headers,
      payload,
    });
    expect(response.statusCode).toBe(404);
  });

  test('localizes person-facing HTTP refusals for pseudo while keeping bearer/MCP paths English', async () => {
    const notFoundEn = await world.app.main.http.inject({
      method: 'GET',
      url: '/no-such-route-for-i18n-test',
    });
    expect(notFoundEn.statusCode).toBe(404);
    expect(notFoundEn.json()).toMatchObject({
      status: 'refused',
      refusal: { reason: 'not_found', next: { text: 'There is no such address.' } },
    });

    const notFoundPseudo = await world.app.main.http.inject({
      method: 'GET',
      url: '/no-such-route-for-i18n-test',
      headers: { 'accept-language': 'pseudo' },
    });
    expect(notFoundPseudo.statusCode).toBe(404);
    const notFoundBody = notFoundPseudo.json();
    expect(notFoundBody.refusal.reason).toBe('not_found');
    expect(untranslated(notFoundBody.refusal.next.text)).toBe('');

    const opRoute = world.app.main.api.routes.routes.find(({ method }) => method === 'GET');
    if (opRoute === undefined) throw new Error('No GET operation route registered');

    const unauthEn = await world.app.main.http.inject({
      method: 'GET',
      url: opRoute.path,
    });
    expect(unauthEn.statusCode).toBe(401);
    expect(unauthEn.json().refusal).toMatchObject({ reason: 'expired', next: { text: 'Sign in first.' } });

    const unauthPseudo = await world.app.main.http.inject({
      method: 'GET',
      url: opRoute.path,
      headers: { 'accept-language': 'pseudo' },
    });
    expect(unauthPseudo.statusCode).toBe(401);
    expect(unauthPseudo.json().refusal.reason).toBe('expired');
    expect(untranslated(unauthPseudo.json().refusal.next.text)).toBe('');

    const bearerPseudo = await world.app.main.http.inject({
      method: 'GET',
      url: opRoute.path,
      headers: { authorization: 'Bearer not-a-valid-token', 'accept-language': 'pseudo' },
    });
    expect(bearerPseudo.statusCode).toBe(401);
    expect(bearerPseudo.json().refusal.next.text).toBe('Sign in first.');

    const browser = world.main();
    const signedIn = await world.withLink(browser, people.dana.email);
    expect(signedIn.status).toBe(200);
    const badCharsEn = await browser.get(opRoute.path, { [charactersHeader]: 'nope' });
    expect(badCharsEn.status).toBe(400);
    expect(badCharsEn.body.refusal).toMatchObject({
      reason: 'invalid',
      next: { text: 'A whole number, 1 or more.' },
    });

    const badCharsPseudo = await browser.get(opRoute.path, {
      [charactersHeader]: 'nope',
      'accept-language': 'pseudo',
    });
    expect(badCharsPseudo.status).toBe(400);
    expect(badCharsPseudo.body.refusal.reason).toBe('invalid');
    expect(untranslated(badCharsPseudo.body.refusal.next.text)).toBe('');

    // Person's saved identities.locale also drives HTTP refusal localization when Accept-Language is absent.
    const previousLocale = await world.app.owner.transaction({ kind: 'job', app: 'app' }, async (trx) => {
      const row = await trx
        .selectFrom('identities')
        .select('locale')
        .where('id', '=', people.dana.identityId)
        .executeTakeFirstOrThrow();
      await trx
        .updateTable('identities')
        .set({ locale: 'pseudo' })
        .where('id', '=', people.dana.identityId)
        .execute();
      return row.locale;
    });
    try {
      const savedLocaleRefusal = await browser.get(opRoute.path, { [charactersHeader]: 'nope' });
      expect(savedLocaleRefusal.status).toBe(400);
      expect(savedLocaleRefusal.body.refusal.reason).toBe('invalid');
      expect(untranslated(savedLocaleRefusal.body.refusal.next.text)).toBe('');

      // Rate-limit (429) refusals skip the identities.locale DB lookup and use Accept-Language only.
      const dbSpy = vi.spyOn(world.app.main.api.database, 'transaction');
      let callsAfterPipeline = -1;
      const retryAt = new Date(world.app.clock.now().getTime() + 60_000).toISOString();
      const pipelineSpy = vi
        .spyOn(world.app.main.api.pipeline, 'call')
        .mockImplementationOnce(async () => {
          callsAfterPipeline = dbSpy.mock.calls.length;
          return {
            status: 'refused',
            refusal: {
              reason: 'limit',
              next: { text: 'Over the limit of 10 calls a minute.', retry_at: retryAt },
            },
          };
        })
        .mockImplementationOnce(async () => {
          callsAfterPipeline = dbSpy.mock.calls.length;
          return {
            status: 'refused',
            refusal: {
              reason: 'limit',
              next: { text: 'Over the limit of 10 calls a minute.', retry_at: retryAt },
            },
          };
        });
      try {
        const limitedDefault = await browser.get(opRoute.path);
        expect(limitedDefault.status).toBe(429);
        expect(limitedDefault.body.refusal.next.text).toBe('Over the limit of 10 calls a minute.');
        expect(callsAfterPipeline).toBeGreaterThanOrEqual(0);
        expect(dbSpy.mock.calls.length).toBe(callsAfterPipeline);

        const limitedPseudo = await browser.get(opRoute.path, { 'accept-language': 'pseudo' });
        expect(limitedPseudo.status).toBe(429);
        expect(untranslated(limitedPseudo.body.refusal.next.text)).toBe('');
        expect(dbSpy.mock.calls.length).toBe(callsAfterPipeline);
      } finally {
        pipelineSpy.mockRestore();
        dbSpy.mockRestore();
      }
    } finally {
      await world.app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
        trx
          .updateTable('identities')
          .set({ locale: previousLocale })
          .where('id', '=', people.dana.identityId)
          .execute(),
      );
    }
  });
});
