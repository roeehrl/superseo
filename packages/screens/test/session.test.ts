/** Who is signed in: a cookie in a browser, and a bearer on a phone. Chapter 24 sections 4 and 5. */
import { createTestClock } from '@superseo/testing/clock';
import { describe, expect, it, vi } from 'vitest';
import { createSession } from '../src/session/session.ts';
import { type AuthAnswers, apiOrigin, createFakeApi } from '../src/testing/api.ts';
import { away, broken, ok, personOf, refused, tidewater } from '../src/testing/index.ts';
import { createFakePlatform } from '../src/testing/platform.ts';
import { app } from './sample.tsx';

function world(
  options: {
    phone?: boolean;
    person?: ReturnType<typeof personOf> | null;
    auth?: AuthAnswers;
    admin?: boolean;
  } = {},
) {
  const { phone = false, auth, admin = false } = options;
  const api = createFakeApi<'main'>({
    app,
    person: options.person === undefined ? personOf('main', 'member') : options.person,
    auth,
  });
  const sent: RequestInit[] = [];
  const platform = createFakePlatform({
    phone,
    fetch: ((url: string, init: RequestInit) => {
      sent.push(init);
      return api.fetch(url, init);
    }) as typeof fetch,
  });
  const clock = createTestClock();
  const session = createSession({
    server: admin ? 'admin' : 'main',
    apiOrigin,
    fetch: platform.fetch,
    clock,
    tab: platform.tab,
    secrets: platform.secrets,
    kept: platform.kept,
    deviceName: 'Sample',
  });
  const headers = () => sent.at(-1)?.headers as Record<string, string>;
  return { api, platform, clock, session, sent, headers };
}

describe('in a browser', () => {
  it('sends the cookie and no bearer, and says that the app asks', async () => {
    const { session, sent, headers } = world();
    await session.start();
    expect(session.get()).toMatchObject({ state: 'signed_in', is_kept: false, person: { role: 'member' } });
    expect(session.bearer).toBeUndefined();
    expect(sent[0]?.credentials).toBe('include');
    expect(headers()).toMatchObject({ 'x-superseo-app': '1' });
    expect(headers().authorization).toBeUndefined();
  });

  it('is signed out without one, and gives no reason to who never was signed in', async () => {
    const { session } = world({ person: null });
    await session.start();
    expect(session.get()).toEqual({ state: 'signed_out', why: null });
  });

  it.each([
    ['away', away],
    ['broken', broken],
  ])('does not know when the server is %s', async (_, session) => {
    const one = world({ auth: { session } });
    await one.session.start();
    expect(one.session.get().state).toBe('unreachable');
  });

  it('keeps who is signed in when a later reading fails', async () => {
    const { session, api } = world();
    await session.start();
    api.isAway = true;
    await session.start();
    expect(session.get().state).toBe('signed_in');
  });

  it('forgets what was read, and says why, when the session ended', async () => {
    const { session, api } = world();
    const forgets = vi.fn();
    session.onOtherOwner(forgets);
    await session.start();
    api.setPerson(null);
    await session.start();
    expect(session.get()).toEqual({ state: 'signed_out', why: 'Sign in to continue.' });
    expect(forgets).toHaveBeenCalledOnce();
  });

  it('is fresh for as long as the server says', async () => {
    const { session, clock } = world({
      person: personOf('main', 'owner', { fresh_until: '2027-01-12T09:05:00.000Z' }),
    });
    await session.start();
    expect(session.isFresh()).toBe(true);
    clock.set('2027-01-12T09:05:00.000Z');
    expect(session.isFresh()).toBe(false);
  });

  it('forgets the first organization at a switch, and not after a refusal', async () => {
    const { session } = world();
    const forgets = vi.fn();
    session.onOtherOwner(forgets);
    await session.start();
    const { status } = await session.switchOrganization('0c5ca0de-0000-4000-8000-000000000000');
    expect(status).toBe('refused');
    expect(forgets).not.toHaveBeenCalled();
    await session.switchOrganization(tidewater);
    expect(session.get()).toMatchObject({ person: { org_id: tidewater, role: 'viewer' } });
    expect(forgets).toHaveBeenCalled();
  });

  it('does what has to be done before a sign-out, and leaves when that fails', async () => {
    const { session, api } = world();
    await session.start();
    session.beforeSignOut(async () => {
      throw new Error('No connection');
    });
    const before = vi.fn(async () => {});
    session.beforeSignOut(before);
    await session.signOut(true);
    expect(before).toHaveBeenCalledOnce();
    expect(api.authCalls).toEqual([{ path: 'sign-out', body: { everywhere: true } }]);
    expect(session.get()).toEqual({ state: 'signed_out', why: null });
  });

  it('gives the refusal of a link to the page', async () => {
    const { session, api } = world({ person: null, auth: { link: refused('limit', 'Wait a minute.') } });
    expect(await session.sendLink('dana@codonic.test', '/today')).toMatchObject({ status: 'refused' });
    expect(api.authCalls).toEqual([{ path: 'link', body: { email: 'dana@codonic.test', next: '/today' } }]);
  });
});

describe('on a phone', () => {
  it('sends the bearer from the store of the system, and no cookie', async () => {
    const { session, sent, headers } = world({ phone: true });
    await session.start();
    expect(headers().authorization).toBe('Bearer session-of-the-test');
    expect(sent[0]?.credentials).toBe('omit');
    expect(session.bearer?.()).toBe('session-of-the-test');
  });

  it('shows who was signed in last when there is no connection', async () => {
    const { session, api } = world({ phone: true });
    await session.start();
    const next = world({ phone: true, auth: { session: away } });
    await next.platform.kept?.write('session', JSON.stringify(personOf('main', 'member')));
    await next.session.start();
    expect(next.session.get()).toMatchObject({ state: 'signed_in', is_kept: true });
    expect(api.problems).toEqual([]);
  });

  it('puts the session of an exchange into the store, and into nothing else', async () => {
    const { session, platform, api } = world({
      phone: true,
      auth: { 'phone/exchange': ok({ session: 'a-new-secret' }) },
    });
    platform.seen.secrets.clear();
    await session.start();
    expect(session.get().state).toBe('signed_out');
    await session.finishGoogle({ code: 'c', verifier: 'v' });
    expect(api.authCalls).toEqual([
      { path: 'phone/exchange', body: { code: 'c', verifier: 'v', device_name: 'Sample' } },
    ]);
    expect(platform.seen.secrets.get('session')).toBe('a-new-secret');
    expect(JSON.stringify([...platform.seen.kept])).not.toContain('a-new-secret');
    expect(JSON.stringify(session.get())).not.toContain('a-new-secret');
  });

  it('completes a link with the key that was made when it was asked for', async () => {
    const times = {
      email: 'dana@codonic.test',
      sent_at: '2027-01-12T09:00:00.000Z',
      send_again_at: '2027-01-12T09:01:00.000Z',
      expires_at: '2027-01-12T09:15:00.000Z',
    };
    const { session, platform, api } = world({
      phone: true,
      auth: {
        link: ok({ ...times, device_key: 'key-of-this-phone' }),
        'link/complete': ok({ session: 'a-new-secret' }),
      },
    });
    const sent = await session.sendLink(times.email, null);
    expect(sent).toEqual({ status: 'ok', data: times });
    expect(platform.seen.secrets.get('link_key')).toBe('key-of-this-phone');
    await session.finishLink('token', null);
    expect(api.authCalls.at(-1)?.body).toMatchObject({ token: 'token', device_key: 'key-of-this-phone' });
    expect(platform.seen.secrets.has('link_key')).toBe(false);
  });

  it('leaves nothing on the phone after a sign-out', async () => {
    const { session, platform } = world({ phone: true });
    await session.start();
    await platform.kept?.write('a reading', '{}');
    await session.signOut(false);
    expect(platform.seen.secrets.size).toBe(0);
    expect(platform.seen.kept.size).toBe(0);
  });
});

describe('"View as"', () => {
  it('goes with every call, notes each screen, and belongs to the admin app', async () => {
    const { session, headers, api } = world({ admin: true });
    session.viewAs.set('support-1');
    await session.noteScreen('AdminOverview');
    expect(headers()['x-superseo-support-session']).toBe('support-1');
    expect(api.authCalls).toEqual([{ path: 'view-as/screen', body: { screen: 'AdminOverview' } }]);
    session.viewAs.set(null);
    await session.noteScreen('AdminOverview');
    expect(api.authCalls).toHaveLength(1);
    expect(() => world().session.viewAs.set('x')).toThrow('admin');
  });
});
