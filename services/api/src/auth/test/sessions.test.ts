/** The sessions of both apps: chapter 24 sections 3 and 4, chapter 26 section 13. */
import { randomUUID } from 'node:crypto';
import { codonic, people, staff, tidewater } from '@superseo/api/testing';
import { days, hours, minutes } from '@superseo/testing';
import { buildApiToken, buildSession } from '@superseo/testing/builders/access';
import { buildDevice, buildIdentity, buildMembership } from '@superseo/testing/builders/tenancy';
import { sessionOf, tokenOf } from '@superseo/testing/world';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { hashToken } from '../../pipeline/identify.ts';
import type { Browser } from './browser.ts';
import { authLoaders } from './lines.ts';
import { type AuthWorld, adminCookie, createAuthWorld, mainCookie } from './world.ts';

let world: AuthWorld;
let start: Date;
beforeAll(async () => {
  world = await createAuthWorld({ loaders: authLoaders });
  start = world.app.clock.now();
});
afterAll(() => world.app.close());
beforeEach(() => world.app.clock.set(start));

/** A new person with a membership in each of the organizations, signed in. */
async function signedIn(orgs: readonly string[] = [codonic.id], role = 'member') {
  const { build } = world.app;
  const person = await buildIdentity(build, { email: `${randomUUID()}@people.example` });
  for (const org_id of orgs) await buildMembership(build, { org_id, identity_id: person.id, role });
  const browser = world.main();
  await world.withLink(browser, person.email);
  return { person, browser };
}
const status = async (browser: Browser) => (await browser.get('/auth/session')).status;
const sessionsOf = (identityId: string) =>
  world.app.owner.transaction({ kind: 'job', app: 'app' }, async (trx) => {
    const found = await sql<{ id: string; device_id: string | null; last_used_at: Date }>`
      select * from sessions where identity_id = ${identityId} order by created_at`.execute(trx);
    return found.rows;
  });
let keys = 0;
const call = (browser: Browser, operation: string, input: object = {}) => {
  keys += 1;
  return browser.post(`/v1/${operation.replace('.', '/')}`, {
    input,
    confirm: true,
    idempotency_key: `sessions-${keys}`,
  });
};

describe('a session', () => {
  test('of the main app lasts 30 days however much it is used', async () => {
    const { browser } = await signedIn();
    for (let day = 0; day < 29; day += 10) {
      await world.app.clock.advance(days(day === 20 ? 9.9 : 10));
      expect(await status(browser)).toBe(200);
    }
    await world.app.clock.advance(days(0.2));
    expect(await status(browser)).toBe(401);
  });

  test('of the main app ends after 14 days unused', async () => {
    const { browser } = await signedIn();
    await world.app.clock.advance(days(14));
    expect(await status(browser)).toBe(200);
    await world.app.clock.advance(days(14) + 1);
    expect(await status(browser)).toBe(401);
  });

  test('of the admin app lasts 12 hours, or 1 hour unused', async () => {
    const value = randomUUID();
    const expires_at = world.app.build.at(hours(12));
    await buildSession(world.app.build, value, {
      identity_id: staff.owner.identityId,
      app: 'admin',
      expires_at,
    });
    const browser = world.admin();
    browser.cookies.set(adminCookie, value);
    for (let hour = 0; hour < 11; hour += 1) {
      await world.app.clock.advance(hours(1));
      expect(await status(browser)).toBe(200);
    }
    await world.app.clock.advance(hours(1));
    expect(await status(browser)).toBe(401);

    world.app.clock.set(start);
    const idle = randomUUID();
    await buildSession(world.app.build, idle, {
      identity_id: staff.owner.identityId,
      app: 'admin',
      expires_at,
    });
    browser.cookies.set(adminCookie, idle);
    await world.app.clock.advance(hours(1) + 1);
    expect(await status(browser)).toBe(401);
  });

  test('belongs to one app', async () => {
    const { browser } = await signedIn();
    const value = browser.cookies.get(mainCookie) ?? '';
    const admin = world.admin();
    admin.cookies.set(mainCookie, value).set(adminCookie, value);
    expect(await status(admin)).toBe(401);
    const main = world.main();
    main.cookies.set(mainCookie, sessionOf(staff.owner.identityId));
    expect(await status(main)).toBe(401);
  });

  test('gets a new id with every sign-in, and the one before stops', async () => {
    const { person, browser } = await signedIn();
    const first = browser.cookies.get(mainCookie) ?? '';
    await world.withLink(browser, person.email);
    expect(browser.cookies.get(mainCookie)).not.toBe(first);
    expect(await sessionsOf(person.id)).toHaveLength(1);
    const old = world.main();
    old.cookies.set(mainCookie, first);
    expect(await status(old)).toBe(401);
    // A value that a stranger planted is not taken up.
    const planted = world.main();
    planted.cookies.set(mainCookie, 'planted');
    await world.withLink(planted, person.email);
    expect(planted.cookies.get(mainCookie)).not.toBe('planted');
  });

  test('of someone else in the same browser ends when another person signs in', async () => {
    const one = await signedIn();
    const two = await buildIdentity(world.app.build, { email: `${randomUUID()}@people.example` });
    await world.withLink(one.browser, two.email);
    expect(await sessionsOf(one.person.id)).toHaveLength(0);
    expect((await one.browser.get('/auth/session')).body.data.person.identity_id).toBe(two.id);
  });

  test('is not kept alive by the agent of its person', async () => {
    const before = await sessionsOf(people.dana.identityId);
    const token = tokenOf(people.dana.identityId, 'operate');
    const { clock, main } = world.app;
    await clock.advance(minutes(30));
    const caller = await main.api.identify({ kind: 'token', value: token });
    expect(caller.kind).toBe('person_agent');
    expect(await sessionsOf(people.dana.identityId)).toEqual(before);
  });

  describe.each(['main', 'admin'] as const)('of the %s app is not kept alive', (server) => {
    const identity_id = server === 'main' ? people.dana.identityId : staff.owner.identityId;
    const unused = server === 'main' ? days(14) : hours(1);
    const begin = async () => {
      const value = randomUUID();
      const row = await buildSession(world.app.build, value, {
        identity_id,
        app: server === 'main' ? 'app' : 'admin',
        current_org_id: server === 'main' ? codonic.id : null,
        expires_at: world.app.build.at(server === 'main' ? days(30) : hours(12)),
      });
      const browser = world[server]();
      browser.cookies.set(server === 'main' ? mainCookie : adminCookie, value);
      const used = async () => (await world.app.find('sessions', row.id))?.last_used_at;
      return { browser, used };
    };
    const background = { 'x-superseo-background': '1' };

    test.each(['gui.view_register', 'gui.view_state_put', 'gui.view_result_post'])(
      'by the %s of its page',
      async (name) => {
        const { browser, used } = await begin();
        const path = `/v1/${name.replace('.', '/')}`;
        const body = { input: {}, idempotency_key: 'key-00001' };
        await world.app.clock.advance(unused - minutes(1));
        expect((await browser.post(path, body)).status).not.toBe(401);
        expect(await used()).toEqual(start);
        await world.app.clock.advance(minutes(1) + 1);
        expect((await browser.post(path, body)).status).toBe(401);
      },
    );

    test('by what the page marks as not asked by the person', async () => {
      const { browser, used } = await begin();
      await world.app.clock.advance(unused - minutes(1));
      expect((await browser.get('/auth/session', background)).status).toBe(200);
      expect(await used()).toEqual(start);
      // The same request without the mark is the person's.
      expect((await browser.get('/auth/session')).status).toBe(200);
      expect(await used()).toEqual(world.app.clock.now());
      await world.app.clock.advance(unused + 1);
      expect((await browser.get('/auth/session', background)).status).toBe(401);
    });
  });

  test('is no way in for a token of an agent or a script', async () => {
    const { identityId } = people.dana;
    const script = randomUUID();
    await buildApiToken(world.app.build, script, {
      org_id: codonic.id,
      identity_id: identityId,
      kind: 'script',
      label: 'Nightly',
    });
    for (const [token, code] of [
      [tokenOf(identityId, 'administer'), 410],
      [script, 403],
    ] as const) {
      const headers = { authorization: `Bearer ${token}` };
      const response = await world.app.main.http.inject({ url: '/auth/session', headers });
      expect(response.statusCode).toBe(code);
    }
  });
});

describe('requests from other sites', () => {
  test('change nothing', async () => {
    const { browser } = await signedIn([codonic.id, tidewater.id]);
    for (const path of ['/auth/sign-out', '/auth/organization', '/auth/invitation/accept']) {
      for (const headers of [
        { origin: 'https://evil.example' },
        { origin: 'https://admin.superseo.example' },
        { origin: 'null' },
        { 'x-superseo-app': '' },
      ] as Record<string, string>[]) {
        const answer = await browser.post(path, {}, headers);
        expect(answer.status).toBe(400);
        expect(answer.body.refusal.field).toBe('origin');
        expect(answer.setCookies).toEqual([]);
      }
    }
    expect(await status(browser)).toBe(200);
    expect((await browser.get('/auth/session', { origin: 'https://evil.example' })).status).toBe(400);
  });

  test('cannot frame a page or keep an answer', async () => {
    const { headers } = await world.main().get('/auth/session');
    expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(headers['cache-control']).toBe('no-store');
  });
});

describe('a fresh sign-in', () => {
  test('is one of the last 10 minutes, and signing in again makes one', async () => {
    const { person, browser } = await signedIn([codonic.id], 'admin');
    const target = async () => {
      const identity = await buildIdentity(world.app.build);
      return buildMembership(world.app.build, { org_id: codonic.id, identity_id: identity.id });
    };
    const first = await browser.get('/auth/session');
    expect(first.body.data.fresh_until).toBe('2027-01-12T09:10:00.000Z');
    expect((await call(browser, 'member.remove', { id: (await target()).id })).status).toBe(200);
    await world.app.clock.advance(minutes(11));
    const stale = await call(browser, 'member.remove', { id: (await target()).id });
    expect(stale.body).toMatchObject({ status: 'refused', refusal: { reason: 'expired' } });
    expect(await status(browser)).toBe(200);
    await world.withLink(browser, person.email);
    expect((await call(browser, 'member.remove', { id: (await target()).id })).status).toBe(200);
  });
});

describe('the organization switcher', () => {
  test('lists the organizations of the person and moves this session alone', async () => {
    const { person, browser } = await signedIn([codonic.id, tidewater.id]);
    const other = world.main();
    await world.withLink(other, person.email);
    const { data } = (await browser.get('/auth/session')).body;
    expect(data.organizations.map((o: { org_name: string }) => o.org_name).sort()).toEqual([
      'Codonic',
      'Tidewater',
    ]);
    const target = data.org_id === codonic.id ? tidewater.id : codonic.id;
    const moved = await browser.post('/auth/organization', { org_id: target });
    expect(moved.body.data.organization).toMatchObject({ org_id: target, role: 'member' });
    expect((await browser.get('/auth/session')).body.data.org_id).toBe(target);
    expect((await other.get('/auth/session')).body.data.org_id).toBe(data.org_id);
    const row = (await world.app.audit('organization_switch')).at(-1);
    expect(row).toMatchObject({ org_id: target, identity_id: person.id });

    // The next sign-in opens where this browser was.
    await world.withLink(browser, person.email);
    expect((await browser.get('/auth/session')).body.data.org_id).toBe(target);
  });

  test('answers the same for an organization of others and for none', async () => {
    const { browser } = await signedIn();
    const answers = await Promise.all(
      [tidewater.id, randomUUID()].map((org_id) => browser.post('/auth/organization', { org_id })),
    );
    expect(answers.map(({ status: code }) => code)).toEqual([404, 404]);
    expect(answers[0]?.body).toEqual(answers[1]?.body);
    expect((await browser.get('/auth/session')).body.data.org_id).toBe(codonic.id);
  });

  test('a membership that ended leaves the person with no organization', async () => {
    const { person, browser } = await signedIn();
    await world.app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      sql`update memberships set state = 'removed', removed_at = ${start}
        where identity_id = ${person.id}`.execute(trx),
    );
    expect((await browser.get('/auth/session')).body.data).toMatchObject({ org_id: null, organizations: [] });
  });
});

describe('signing out', () => {
  test('ends this session, or every one of the app', async () => {
    const { person, browser } = await signedIn();
    const phone = world.main();
    const laptop = world.main();
    await world.withLink(phone, person.email);
    await world.withLink(laptop, person.email);
    const one = await browser.post('/auth/sign-out');
    expect(one.body.data).toEqual({ ended: 1 });
    expect(browser.cookies.has(mainCookie)).toBe(false);
    expect(await status(phone)).toBe(200);
    expect((await phone.post('/auth/sign-out', { everywhere: true })).body.data).toEqual({ ended: 2 });
    expect(await status(laptop)).toBe(401);
    expect((await laptop.post('/auth/sign-out')).body.data).toEqual({ ended: 0 });
    expect(laptop.cookies.has(mainCookie)).toBe(false);
    const rows = (await world.app.audit('sign_out')).filter((row) => row.identity_id === person.id);
    expect(rows).toHaveLength(2);
  });

  test('a device that is signed out gets no more push', async () => {
    const { person, browser } = await signedIn();
    const device = await buildDevice(world.app.build, { identity_id: person.id });
    await world.app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      sql`update sessions set device_id = ${device.id} where identity_id = ${person.id}`.execute(trx),
    );
    // Signing in again on the same device keeps it.
    await world.withLink(browser, person.email);
    expect((await sessionsOf(person.id))[0]?.device_id).toBe(device.id);
    await browser.post('/auth/sign-out');
    expect(await world.app.find('devices', device.id)).toBeUndefined();
  });
});

describe('the list of the devices of a person', () => {
  test('names each, and ends one', async () => {
    const { person, browser } = await signedIn();
    const phone = world.main('Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) Version/19 Safari/604');
    await world.app.clock.advance(minutes(5));
    await world.withLink(phone, person.email);
    const list = await browser.get('/v1/member/session_list');
    const { sessions } = list.body.data;
    expect(sessions.map((row: { device_name: string }) => row.device_name).sort()).toEqual([
      'Safari on a Mac',
      'Safari on an iPhone',
    ]);
    const lost = sessions.find((row: { device_name: string }) => row.device_name.includes('iPhone'));
    expect(lost.expires_at).toBe('2027-01-26T09:05:00.000Z');
    expect((await call(browser, 'member.session_end', { id: lost.id })).body.data).toEqual({ ended: true });
    expect(await status(phone)).toBe(401);
    // Someone else's is not there to end.
    const foreign = await signedIn();
    const [theirs] = await sessionsOf(foreign.person.id);
    const tried = await call(browser, 'member.session_end', { id: theirs?.id ?? '' });
    expect(tried.body.data).toEqual({ ended: false });
    expect(await status(foreign.browser)).toBe(200);
  });

  test('leaves out one that is past its time', async () => {
    const { person, browser } = await signedIn();
    await buildSession(world.app.build, randomUUID(), {
      identity_id: person.id,
      last_used_at: world.app.build.at(-days(15)),
      signed_in_at: world.app.build.at(-days(16)),
    });
    expect((await browser.get('/v1/member/session_list')).body.data.sessions).toHaveLength(1);
  });
});

test('the database holds no value of a cookie', async () => {
  const { browser } = await signedIn();
  const value = browser.cookies.get(mainCookie) ?? '';
  const rows = await world.app.owner.transaction({ kind: 'job', app: 'app' }, async (trx) => {
    const found = await sql<{ all: string }>`
      select coalesce(string_agg(s::text, ' '), '') || (select string_agg(a::text, ' ') from audit_log a) as all
      from sessions s`.execute(trx);
    return found.rows[0]?.all ?? '';
  });
  expect(rows).toContain(hashToken(value).toString('hex'));
  expect(rows).not.toContain(value);
});
