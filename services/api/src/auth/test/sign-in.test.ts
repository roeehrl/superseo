/** The ways in: chapter 24 section 4, chapter 26 section 13, "Sign-in by an emailed link". */
import { createHash, randomUUID } from 'node:crypto';
import { codonic, people, staff } from '@superseo/api/testing';
import { minutes } from '@superseo/testing';
import { buildIdentity, buildPlatformStaff } from '@superseo/testing/builders/tenancy';
import { Redis } from 'ioredis';
import { sql } from 'kysely';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { createRates } from '../../adapters/rates.ts';
import { hashToken } from '../../pipeline/identify.ts';
import { type AuthWorld, adminCookie, createAuthWorld, mainCookie } from './world.ts';

let world: AuthWorld;
beforeAll(async () => {
  world = await createAuthWorld();
});
afterAll(() => world.app.close());
afterEach(() => {
  world.google.lie({});
  world.google.setDown(false);
  world.app.fakes.rates.stopUntil(null);
});

const fresh = () => `${randomUUID()}@gmail.com`;
const look = <Row>(query: ReturnType<typeof sql<Row>>) =>
  world.app.owner.transaction({ kind: 'job', app: 'app' }, async (trx) => (await query.execute(trx)).rows);
const identityOf = async (email: string) =>
  (
    await look(
      sql<{ id: string; google_sub: string | null; name: string; email_verified_at: Date | null }>`
        select * from identities where email = ${email}`,
    )
  )[0];
const sessionsOf = (identityId: string) =>
  look(
    sql<{ id: string; id_hash: Buffer; app: string; kind: string; current_org_id: string | null }>`
      select * from sessions where identity_id = ${identityId} order by created_at`,
  );

describe('Google', () => {
  test('signs a new person in, and keeps the hash of the session alone', async () => {
    const browser = world.main();
    const email = fresh();
    const back = await world.withGoogle(browser, { sub: email, email, name: 'Ada Novak' }, '/products/pad');
    expect(back.status).toBe(303);
    expect(back.location).toBe('https://app.superseo.example/products/pad');

    const value = browser.cookies.get(mainCookie) ?? '';
    expect(value).toMatch(/^[\w-]{43}$/);
    const identity = await identityOf(email);
    expect(identity).toMatchObject({ google_sub: email, name: 'Ada Novak' });
    expect(identity?.email_verified_at).toEqual(world.app.clock.now());
    const [session] = await sessionsOf(identity?.id ?? '');
    expect(session).toMatchObject({
      app: 'app',
      kind: 'browser',
      signed_in_with: 'google',
      device_name: 'Safari on a Mac',
      current_org_id: null,
    });
    expect(session?.id_hash.equals(hashToken(value))).toBe(true);
    expect(JSON.stringify(session)).not.toContain(value);

    const here = await browser.get('/auth/session');
    expect(here.body.data).toMatchObject({ person: { name: 'Ada Novak' }, organizations: [], org_id: null });
  });

  test('the cookie is for this host alone, over HTTPS, and no script reads it', async () => {
    const back = await world.withGoogle(world.main(), {
      sub: 'dana',
      email: people.dana.email,
      hd: 'codonic.dev',
    });
    const line = back.setCookies.find((cookie) => cookie.startsWith(`${mainCookie}=`)) ?? '';
    expect(line.split('; ').slice(1).sort()).toEqual([
      'HttpOnly',
      'Max-Age=2592000',
      'Path=/',
      'SameSite=Lax',
      'Secure',
    ]);
  });

  test('finds a known person, links their account and opens their organization', async () => {
    const browser = world.main();
    await world.withGoogle(browser, { sub: 'omar', email: 'Omar@Codonic.dev', hd: 'codonic.dev' });
    expect((await identityOf(people.omar.email))?.google_sub).toBe('omar');
    const { body } = await browser.get('/auth/session');
    expect(body.data).toMatchObject({
      person: { identity_id: people.omar.identityId },
      org_id: codonic.id,
      role: 'admin',
      organizations: [{ org_id: codonic.id, org_name: 'Codonic', role: 'admin' }],
    });
    const rows = await world.app.audit('sign_in');
    expect(rows.find((row) => row.identity_id === people.omar.identityId)).toMatchObject({
      org_id: codonic.id,
      person_name: 'Omar Haddad',
      outcome: 'ok',
      channel: 'app',
    });
    // The account is known by its own id now, whatever its address becomes.
    await world.withGoogle(world.main(), { sub: 'omar', email: 'omar@elsewhere.example' });
    expect((await identityOf(people.omar.email))?.google_sub).toBe('omar');
    expect(await identityOf('omar@elsewhere.example')).toBeUndefined();
  });

  test('is no proof of an address whose mailbox Google does not run', async () => {
    for (const person of [
      { sub: 'x1', email: people.lin.email },
      { sub: 'x2', email: people.lin.email, hd: 'codonic.dev', email_verified: false },
      { sub: 'x3', email: `${randomUUID()}@tidewater.example` },
    ]) {
      const browser = world.main();
      const back = await world.withGoogle(browser, person);
      expect(back.location).toBe('https://app.superseo.example/sign-in?error=google_email_unproven');
      expect(browser.cookies.has(mainCookie)).toBe(false);
    }
    expect((await identityOf(people.lin.email))?.google_sub).toBeNull();
  });

  test('another Google account does not take over an address that has one', async () => {
    const email = fresh();
    await world.withGoogle(world.main(), { sub: `${email} 1`, email });
    const back = await world.withGoogle(world.main(), { sub: `${email} 2`, email });
    expect(new URL(back.location).searchParams.get('error')).toBe('google_account_changed');
    expect((await identityOf(email))?.google_sub).toBe(`${email} 1`);
  });

  test('says the reason that Google gave, and keeps where the person was going', async () => {
    const browser = world.main();
    const start = await browser.post('/auth/google/start', { next: '/approvals' });
    const back = await browser.open(
      world.google.refuse(start.body.data.url, 'access_denied', 'Call 555-0100'),
    );
    const url = new URL(back.location);
    expect(url.pathname).toBe('/sign-in');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      next: '/approvals',
      error: 'google_refused',
      detail: 'access_denied',
    });
  });

  test('comes back only to the browser that went, and once', async () => {
    const browser = world.main();
    const start = await browser.post('/auth/google/start');
    const url = world.google.approve(start.body.data.url, { sub: 'dana', email: people.dana.email });
    const other = world.main();
    expect((await other.open(url)).location).toContain('error=google_refused');
    expect(other.cookies.size).toBe(0);
    const changed = new URL(url);
    changed.searchParams.set('state', 'another');
    expect((await browser.open(changed.href)).location).toContain('error=google_refused');
    expect(browser.cookies.has(mainCookie)).toBe(false);
    const good = { sub: 'g', email: 'g@gmail.com' };
    const right = world.google.approve(start.body.data.url, good);
    expect((await browser.open(right)).location).toBe('https://app.superseo.example/');
    expect((await browser.open(right)).location).toContain('error=google_refused');
  });

  test('an ID token for another client, from another issuer or past its time is none', async () => {
    for (const lie of [{ aud: 'other' }, { iss: 'https://evil.example' }, { exp: 1_000_000 }]) {
      world.google.lie(lie);
      const browser = world.main();
      const back = await world.withGoogle(browser, { sub: 'dana', email: people.dana.email });
      expect(back.location).toContain('error=google_refused');
      expect(browser.cookies.has(mainCookie)).toBe(false);
    }
  });

  test('when Google is down nobody is signed in, and the page says so', async () => {
    world.google.setDown(true);
    const back = await world.withGoogle(world.main(), { sub: 'dana', email: people.dana.email });
    expect(back.location).toContain('/sign-in?error=google_refused');
  });

  test('a sign-in never opens another site', async () => {
    for (const next of [
      'https://evil.example/',
      '//evil.example',
      'javascript:alert(1)',
      '/\\evil.example',
    ]) {
      const email = fresh();
      const back = await world.withGoogle(world.main(), { sub: email, email }, next);
      expect(new URL(back.location).origin).toBe('https://app.superseo.example');
    }
    const email = fresh();
    const approval = 'https://api.superseo.example/oauth/authorize?request=1';
    expect((await world.withGoogle(world.main(), { sub: email, email }, approval)).location).toBe(approval);
  });

  test('is started by the app alone', async () => {
    const response = await world.app.main.http.inject({
      method: 'POST',
      url: '/auth/google/start',
      headers: { origin: 'https://evil.example', 'x-superseo-app': '1' },
      payload: {},
    });
    expect(response.statusCode).toBe(400);
  });
});

describe('the emailed link', () => {
  test('says where it went and when it may be sent again', async () => {
    const asked = await world.main().post('/auth/link', { email: 'Lin@Codonic.dev' });
    expect(asked.body.data).toEqual({
      email: people.lin.email,
      sent_at: '2027-01-12T09:00:00.000Z',
      send_again_at: '2027-01-12T09:01:00.000Z',
      expires_at: '2027-01-12T09:15:00.000Z',
    });
    const sent = world.mail.to(people.lin.email).at(-1);
    expect(sent).toMatchObject({ kind: 'sign_in', subject: 'Your sign-in link for SuperSEO' });
    expect(world.mail.linkIn(sent)).toMatch(/^https:\/\/app\.superseo\.example\/sign-in\/link\?token=/);
    expect(sent?.html).toContain('Open the sign-in page');
  });

  test('works once', async () => {
    const browser = world.main();
    const token = await world.askLink(browser, people.lin.email);
    const done = await browser.post('/auth/link/complete', { token, next: '/queue' });
    expect(done.body).toEqual({ status: 'ok', data: { open: 'https://app.superseo.example/queue' } });
    expect((await browser.get('/auth/session')).body.data.person.identity_id).toBe(people.lin.identityId);

    const token2 = await world.askLink(browser, people.lin.email);
    const both = await Promise.all([
      browser.post('/auth/link/complete', { token: token2 }),
      browser.post('/auth/link/complete', { token: token2 }),
    ]);
    expect(both.map(({ status }) => status).sort()).toEqual([200, 410]);
  });

  test('stops after 15 minutes', async () => {
    const { clock } = world.app;
    const start = clock.now();
    const browser = world.main();
    const token = await world.askLink(browser, people.lin.email);
    await clock.advance(minutes(15));
    const late = await browser.post('/auth/link/complete', { token });
    clock.set(start);
    expect(late.status).toBe(410);
    expect(late.body.refusal).toMatchObject({
      reason: 'expired',
      next: { text: 'This link no longer works. Ask for a new one.' },
    });
  });

  test('completes only in the browser that asked, and another one does not use it up', async () => {
    const asked = world.main();
    const token = await world.askLink(asked, people.lin.email);
    const other = world.main();
    const stolen = await other.post('/auth/link/complete', { token });
    expect(stolen.status).toBe(409);
    expect(stolen.body.refusal.next.text).toContain('Nobody was signed in');
    // Also one that has asked for a link itself.
    await world.askLink(other, 'someone@people.example');
    expect((await other.post('/auth/link/complete', { token })).status).toBe(409);
    expect(other.cookies.has(mainCookie)).toBe(false);
    expect((await asked.post('/auth/link/complete', { token })).status).toBe(200);
  });

  test('a plain fetch of the address does not use it up', async () => {
    const browser = world.main();
    const token = await world.askLink(browser, people.lin.email);
    for (const url of [`/auth/link/complete?token=${token}`, `/sign-in/link?token=${token}`]) {
      expect((await browser.get(url)).status).toBe(404);
    }
    const scanner = await world.app.main.http.inject({
      method: 'POST',
      url: '/auth/link/complete',
      payload: { token },
    });
    expect(scanner.statusCode).toBe(400);
    expect((await browser.post('/auth/link/complete', { token })).status).toBe(200);
  });

  test('two links that one browser asked for both work', async () => {
    const browser = world.main();
    const first = await world.askLink(browser, people.lin.email);
    await world.askLink(browser, people.lin.email);
    expect((await browser.post('/auth/link/complete', { token: first })).status).toBe(200);
  });

  test('makes an account for a new address, and refuses a disabled one', async () => {
    const email = `${randomUUID()}@people.example`;
    await world.withLink(world.main(), email);
    expect((await identityOf(email))?.email_verified_at).not.toBeNull();

    const closed = await buildIdentity(world.app.build, {
      state: 'disabled',
      disabled_at: world.app.build.at(),
    });
    const browser = world.main();
    const refused = await world.withLink(browser, closed.email);
    expect(refused.status).toBe(403);
    expect(refused.body.refusal.next.text).toContain('disabled');
    expect(browser.cookies.has(mainCookie)).toBe(false);
  });

  test('is limited for an address and for a network, and says when to try again', async () => {
    const retry = new Date('2027-01-12T09:12:00Z');
    world.app.fakes.rates.stopUntil(retry);
    const network = randomUUID()
      .slice(0, 4)
      .replace(/^0+(?=.)/, '');
    const from = `2001:db8:1:${network}::7`;
    const before = world.mail.sent.length;
    for (let i = 0; i < 2; i += 1) {
      const stopped = await world
        .main()
        .post('/auth/link', { email: people.lin.email }, { 'x-forwarded-for': from });
      expect(stopped.status).toBe(429);
      expect(stopped.body.refusal.next.retry_at).toBe(retry.toISOString());
    }
    expect(world.mail.sent.length).toBe(before);
    const events = await look(sql<{ n: number }>`
      select count(*)::int as n from security_events where kind = 'failed_sign_ins'`);
    expect(events[0]?.n).toBe(1);

    world.app.fakes.rates.stopUntil(null);
    await world.main().post('/auth/link', { email: people.lin.email }, { 'x-forwarded-for': from });
    expect(world.app.fakes.rates.taken.slice(-2)).toMatchObject([
      { limit: 'sign-ins from one network', who: `2001:db8:1:${network}::/64` },
      { limit: 'sign-ins for one address', who: people.lin.email },
    ]);
  });

  test('says so when the mail does not leave', async () => {
    world.mail.fail('retry');
    const failed = await world.main().post('/auth/link', { email: people.lin.email });
    expect(failed.status).toBe(503);
    expect(failed.body.refusal.next.text).toContain('did not leave');
  });

  test('refuses what is no address', async () => {
    const refused = await world.main().post('/auth/link', { email: 'lin' });
    expect(refused.body.refusal).toMatchObject({ reason: 'invalid', field: 'email' });
  });
});

describe('the phone app', () => {
  const post = async (url: string, payload: object, headers: Record<string, string> = {}) => {
    const response = await world.app.main.http.inject({ method: 'POST', url, payload, headers });
    return { status: response.statusCode, body: response.json(), headers: response.headers };
  };
  const verifier = 'v'.repeat(50);
  const challenge = createHash('sha256').update(verifier).digest('base64url');

  test('gets its session in the answer, and sends it as a bearer', async () => {
    const asked = await post('/auth/link', { email: people.sam.email, client: 'phone' });
    expect(asked.headers['set-cookie']).toBeUndefined();
    const link = world.mail.linkIn(world.mail.to(people.sam.email).at(-1));
    const token = new URL(link).searchParams.get('token');
    const { device_key } = asked.body.data;
    expect((await post('/auth/link/complete', { client: 'phone', token })).status).toBe(409);
    const done = await post('/auth/link/complete', {
      client: 'phone',
      token,
      device_key,
      device_name: 'Sam’s phone',
    });
    const authorization = `Bearer ${done.body.data.session}`;
    expect(done.headers['set-cookie']).toBeUndefined();
    const session = await world.app.main.http.inject({ url: '/auth/session', headers: { authorization } });
    expect(session.json().data.person.name).toBe(people.sam.name);
    expect((await sessionsOf(people.sam.identityId)).at(-1)).toMatchObject({
      kind: 'phone',
      device_name: 'Sam’s phone',
    });
    expect((await post('/auth/sign-out', {}, { authorization })).body.data).toEqual({ ended: 1 });
    const after = await world.app.main.http.inject({ url: '/auth/session', headers: { authorization } });
    expect(after.statusCode).toBe(401);
  });

  test('takes over from Google with a code that is good once, for the app that asked', async () => {
    async function toApp() {
      const browser = world.main();
      const start = await browser.open(
        `https://api.superseo.example/auth/google/phone?challenge=${challenge}`,
      );
      expect(start.status).toBe(303);
      const email = fresh();
      const back = await browser.open(world.google.approve(start.location, { sub: email, email }));
      expect(back.location).toMatch(/^superseo:\/\/sign-in\?code=/);
      expect(browser.cookies.has(mainCookie)).toBe(false);
      return new URL(back.location).searchParams.get('code');
    }
    const code = await toApp();
    const done = await post('/auth/phone/exchange', { code, verifier });
    expect(done.body.data.session).toMatch(/^[\w-]{43}$/);
    expect((await post('/auth/phone/exchange', { code, verifier })).status).toBe(410);
    // Another app that caught the code has no verifier, and the code is gone after its try.
    const caught = await toApp();
    expect((await post('/auth/phone/exchange', { code: caught, verifier: 'w'.repeat(50) })).status).toBe(410);
    expect((await post('/auth/phone/exchange', { code: caught, verifier })).status).toBe(410);
  });

  test('is told when Google refused', async () => {
    const browser = world.main();
    const start = await browser.open(`https://api.superseo.example/auth/google/phone?challenge=${challenge}`);
    const back = await browser.open(world.google.refuse(start.location));
    expect(back.location).toBe('superseo://sign-in?error=google_refused&detail=access_denied');
  });

  test('is no way for a page to read a session', async () => {
    const asPage = await world.main().post('/auth/link', { email: people.sam.email, client: 'phone' });
    expect(asPage.body.refusal).toMatchObject({ reason: 'invalid', field: 'client' });
    const onAdmin = await world.app.admin.http.inject({
      method: 'POST',
      url: '/auth/link',
      payload: { email: staff.owner.email, client: 'phone' },
    });
    expect(onAdmin.statusCode).toBe(400);
    const exchange = await world.app.admin.http.inject({ method: 'POST', url: '/auth/phone/exchange' });
    expect(exchange.statusCode).toBe(404);
  });
});

describe('the admin app', () => {
  const signIn = async (email: string) => {
    const browser = world.admin();
    const before = world.mail.sent.length;
    const asked = await browser.post('/auth/link', { email });
    await vi.waitFor(() => expect(world.mail.sent.length).toBe(before + 1));
    const token = new URL(world.mail.linkIn(world.mail.sent.at(-1))).searchParams.get('token');
    return { browser, asked, done: await browser.post('/auth/link/complete', { token }) };
  };

  test('has sessions of its own, for 12 hours', async () => {
    const { browser, done } = await signIn(staff.admin.email);
    expect(done.body.data.open).toBe('https://admin.superseo.example/');
    const line = done.setCookies.find((cookie) => cookie.startsWith(`${adminCookie}=`)) ?? '';
    expect(line).toContain('Max-Age=43200');
    expect(browser.cookies.has(mainCookie)).toBe(false);
    expect((await sessionsOf(staff.admin.identityId)).at(-1)).toMatchObject({
      app: 'admin',
      kind: 'browser',
    });
    expect((await browser.get('/auth/session')).body.data).toMatchObject({
      role: 'admin',
      organizations: [],
    });
    const row = (await world.app.audit('sign_in')).find((r) => r.identity_id === staff.admin.identityId);
    expect(row).toMatchObject({ org_id: null, channel: 'app' });
  });

  test('opens the place of an invited person with their first sign-in', async () => {
    const email = `${randomUUID()}@superseo.example`;
    const row = await buildPlatformStaff(world.app.build, {
      identity_id: null,
      email,
      role: 'support',
      state: 'invited',
      joined_at: null,
    });
    const { browser } = await signIn(email);
    const found = await world.app.find('platform_staff', row.id);
    expect(found).toMatchObject({ state: 'active', joined_at: world.app.clock.now() });
    expect(found?.identity_id).toBe((await identityOf(email))?.id);
    expect((await browser.get('/auth/session')).body.data.role).toBe('support');
  });

  test.each([true, false])(
    'an invited place is not taken by a known Google account whose address is unproven (verified: %s)',
    async (email_verified) => {
      const sub = randomUUID();
      const known = await buildIdentity(world.app.build, {
        email: `${sub}@evil.example`,
        google_sub: sub,
      });
      const email = `${randomUUID()}@corp.example`;
      const row = await buildPlatformStaff(world.app.build, {
        identity_id: null,
        email,
        role: 'owner',
        state: 'invited',
        joined_at: null,
      });
      const browser = world.admin();
      const back = await world.withGoogle(browser, { sub, email, email_verified });
      expect(back.location).toBe('https://admin.superseo.example/sign-in?error=google_email_unproven');
      expect(browser.cookies.has(adminCookie)).toBe(false);
      expect(await world.app.find('platform_staff', row.id)).toMatchObject({
        state: 'invited',
        identity_id: null,
      });

      // Where Google runs the mailbox, the same account takes it up.
      await world.withGoogle(browser, { sub, email, hd: 'corp.example' });
      expect(browser.cookies.has(adminCookie)).toBe(true);
      expect(await world.app.find('platform_staff', row.id)).toMatchObject({
        state: 'active',
        identity_id: known.id,
      });
      // Their place is theirs by the account from now on, whatever address it carries.
      const again = world.admin();
      await world.withGoogle(again, { sub, email, email_verified });
      expect(again.cookies.has(adminCookie)).toBe(true);
    },
  );

  test('lets nobody else in, and does not say who works there', async () => {
    const before = world.mail.sent.length;
    const stranger = await world.admin().post('/auth/link', { email: people.dana.email });
    const known = await signIn(staff.support.email);
    expect(Object.keys(stranger.body.data)).toEqual(Object.keys(known.asked.body.data));
    expect(world.mail.sent.slice(before).map(({ to }) => to)).toEqual([staff.support.email]);

    const browser = world.admin();
    const back = await world.withGoogle(browser, { sub: 'dana g', email: 'someone@gmail.com' });
    expect(back.location).toBe('https://admin.superseo.example/sign-in?error=not_staff');
    expect(browser.cookies.has(adminCookie)).toBe(false);
    expect(await identityOf('someone@gmail.com')).toBeUndefined();
  });

  test('a removed person is a stranger', async () => {
    const identity = await buildIdentity(world.app.build, { email: 'gone@gmail.com' });
    await buildPlatformStaff(world.app.build, {
      identity_id: identity.id,
      email: 'gone@gmail.com',
      state: 'removed',
      removed_at: world.app.build.at(),
    });
    const back = await world.withGoogle(world.admin(), { sub: 'gone', email: 'gone@gmail.com' });
    expect(back.location).toContain('error=not_staff');
  });

  test('does not take a link or a Google sign-in of the main app', async () => {
    const main = world.main();
    const token = await world.askLink(main, staff.owner.email);
    const admin = world.admin();
    admin.cookies.set('__Host-superseo_admin_link', main.cookies.get('__Host-superseo_link') ?? '');
    expect((await admin.post('/auth/link/complete', { token })).status).toBe(409);
  });
});

describe('too many tries', () => {
  const redis = new Redis('redis://127.0.0.1:6379', {
    keyPrefix: `${randomUUID()}:`,
  });
  const noon = new Date('2027-01-12T09:00:00Z');
  const verifier = 'v'.repeat(50);
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  let limited: AuthWorld;
  let from: Record<string, string>;
  beforeAll(async () => {
    limited = await createAuthWorld({ ports: { rates: createRates({ redis, clock: { now: () => noon } }) } });
  });
  afterAll(async () => {
    await limited.app.close();
    redis.disconnect();
  });
  // Each test comes from a network of its own.
  let network = 0;
  beforeEach(() => {
    network += 1;
    from = { 'x-forwarded-for': `203.0.113.${network}` };
  });

  const times = async <Result>(count: number, work: (n: number) => Promise<Result>) => {
    const results: Result[] = [];
    for (let n = 0; n < count; n += 1) results.push(await work(n));
    return results;
  };
  const bursts = async () => {
    const found = await limited.app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx.selectFrom('security_events').select('id').where('kind', '=', 'failed_sign_ins').execute(),
    );
    return found.length;
  };
  const errorOf = (address: string) => Object.fromEntries(new URL(address).searchParams);
  const post = async (url: string, payload: object) =>
    (await limited.app.main.http.inject({ method: 'POST', url, payload, headers: from })).statusCode;

  test('a network starts 20 sign-ins an hour, with Google in the page and on a phone, and by a link', async () => {
    const before = await bursts();
    const browser = limited.main();
    const phone = `https://api.superseo.example/auth/google/phone?challenge=${challenge}`;
    const started = await times(10, () => browser.post('/auth/google/start', {}, from));
    expect(started.every(({ status }) => status === 200)).toBe(true);
    const onPhone = await times(10, () => browser.open(phone, from));
    expect(onPhone.every(({ location }) => location.startsWith('https://accounts.google.com/'))).toBe(true);

    const stopped = await browser.post('/auth/google/start', {}, from);
    expect(stopped.status).toBe(429);
    expect(stopped.body.refusal).toEqual({
      reason: 'limit',
      next: {
        text: 'Too many sign-ins from one network. Try again after the time given.',
        retry_at: '2027-01-12T09:03:00.000Z',
      },
    });
    const { location } = await browser.open(phone, from);
    expect(location).toMatch(/^superseo:\/\/sign-in\?/);
    expect(errorOf(location)).toEqual({ error: 'too_many_tries', retry_at: '2027-01-12T09:03:00.000Z' });
    expect((await browser.post('/auth/link', { email: fresh() }, from)).status).toBe(429);
    expect(await bursts()).toBe(before + 1);
    const other = { 'x-forwarded-for': '198.51.100.1' };
    expect((await browser.post('/auth/google/start', {}, other)).status).toBe(200);
  });

  test('an address signs in 5 times an hour, with Google and by a link together', async () => {
    const email = fresh();
    const signIn = async () => {
      const browser = limited.main();
      const start = await browser.post('/auth/google/start', { next: '/approvals' }, from);
      const { location } = await browser.open(
        limited.google.approve(start.body.data.url, { sub: email, email }),
        from,
      );
      return { browser, location };
    };
    expect((await limited.main().post('/auth/link', { email }, from)).status).toBe(200);
    const done = await times(4, signIn);
    expect(done.every(({ browser }) => browser.cookies.has(mainCookie))).toBe(true);
    const { browser, location } = await signIn();
    expect(browser.cookies.has(mainCookie)).toBe(false);
    expect(location).toMatch(/^https:\/\/app\.superseo\.example\/sign-in\?/);
    expect(errorOf(location)).toEqual({
      next: '/approvals',
      error: 'too_many_tries',
      retry_at: '2027-01-12T09:12:00.000Z',
    });
    expect((await limited.main().post('/auth/link', { email }, from)).status).toBe(429);

    // On a phone the address is counted before the app gets its code.
    const onPhone = limited.main();
    const start = await onPhone.open(
      `https://api.superseo.example/auth/google/phone?challenge=${challenge}`,
      from,
    );
    const back = await onPhone.open(limited.google.approve(start.location, { sub: email, email }), from);
    expect(back.location).toMatch(/^superseo:\/\/sign-in\?error=too_many_tries&/);
  });

  test('a network comes back from Google 20 times an hour, and a failure counts', async () => {
    const before = await bursts();
    const browser = limited.main();
    const callback = 'https://api.superseo.example/auth/callback/google?state=x&code=y';
    const failed = await times(20, () => browser.open(callback, from));
    expect(failed.every(({ location }) => location.includes('error=google_refused'))).toBe(true);
    const { location } = await browser.open(callback, from);
    expect(errorOf(location)).toEqual({ error: 'too_many_tries', retry_at: '2027-01-12T09:03:00.000Z' });
    expect(await bursts()).toBe(before + 1);
  });

  test.each([
    ['/auth/link/complete', { client: 'phone', token: 'made-up', device_key: 'made-up' }],
    ['/auth/phone/exchange', { code: 'made-up', verifier }],
  ])('a network tries %s 20 times an hour', async (url, body) => {
    const before = await bursts();
    const codes = await times(20, () => post(url, body));
    expect(codes).not.toContain(429);
    expect(codes).not.toContain(200);
    expect(await post(url, body)).toBe(429);
    expect(await bursts()).toBe(before + 1);
  });
});
