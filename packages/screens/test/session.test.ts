/** Who is signed in: a cookie in a browser, and a bearer on a phone. Chapter 24 sections 4 and 5. */
import { createTestClock } from '@superseo/testing/clock';
import { describe, expect, it, vi } from 'vitest';
import { createSession, type Session } from '../src/session/session.ts';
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
    tabs: platform.tabs,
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

  it('undoes what is on this device after a sign-out, and leaves when that fails', async () => {
    const { session, api } = world();
    await session.start();
    session.onSignedOut(async () => {
      throw new Error('No connection');
    });
    const after = vi.fn(async () => {});
    session.onSignedOut(after);
    await session.signOut(true);
    expect(after).toHaveBeenCalledOnce();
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

const signedIn = (session: Session) => {
  const now = session.get();
  if (now.state !== 'signed_in') throw new Error(`The session is ${now.state}`);
  return now.person;
};

describe('a switch of which nobody knows the end', () => {
  it('shows nobody as signed in while it is on its way, and where the server says they are after it', async () => {
    let arrives = false;
    const { session, api, platform } = world({
      auth: {
        organization: () => {
          if (arrives) api.setPerson(personOf('main', 'viewer', { org_id: tidewater }));
          return away;
        },
      },
    });
    await session.start();
    const seen: string[] = [];
    session.subscribe(() => seen.push(session.get().state));
    // The answer was lost, and nothing was done.
    await expect(session.switchOrganization(tidewater)).rejects.toThrow();
    expect(seen).toEqual(['starting', 'signed_in']);
    expect(signedIn(session).org_id).not.toBe(tidewater);
    // The answer was lost, and it was done.
    arrives = true;
    expect(await session.switchOrganization(tidewater)).toEqual({ status: 'ok', data: null });
    expect(signedIn(session).org_id).toBe(tidewater);
    expect(platform.seen.told_tabs()).toBe(2);
  });

  it('does not stay in the first when the session cannot be read after it', async () => {
    const { session, api } = world({
      auth: {
        organization: () => {
          api.isAway = true;
          return ok({});
        },
      },
    });
    const forgets = vi.fn();
    session.onOtherOwner(forgets);
    await session.start();
    await session.switchOrganization(tidewater);
    expect(session.get().state).toBe('unreachable');
    expect(forgets).toHaveBeenCalled();
  });
});

describe('the clock of the device', () => {
  it('may be a quarter of an hour ahead, and a new sign-in is still fresh', async () => {
    const { session, clock, api } = world({ auth: { 'link/complete': ok({ open: null }) } });
    await session.start();
    api.setPerson(
      personOf('main', 'owner', {
        session_id: 'another',
        signed_in_at: '2027-01-12T09:00:00.000Z',
        fresh_until: '2027-01-12T09:15:00.000Z',
      }),
    );
    clock.set('2027-01-12T09:16:00.000Z');
    await session.finishLink('token', null);
    expect(session.isFresh()).toBe(true);
    clock.set('2027-01-12T09:31:00.000Z');
    expect(session.isFresh()).toBe(false);
  });

  it('is measured after Google too, which leaves the page', async () => {
    const { session, clock, api } = world();
    await session.start();
    session.goesToSignIn();
    clock.set('2027-01-12T09:16:00.000Z');
    // The person came back without a new sign-in: nothing is known of the clocks.
    await session.start();
    expect(session.isFresh()).toBe(false);
    api.setPerson(
      personOf('main', 'owner', {
        session_id: 'another',
        signed_in_at: '2027-01-12T09:00:00.000Z',
        fresh_until: '2027-01-12T09:15:00.000Z',
      }),
    );
    await session.start();
    expect(session.isFresh()).toBe(true);
  });
});

describe('what is no end of a session', () => {
  it('is a store that does not open, before and after it was read', async () => {
    const { session, platform } = world({ phone: true });
    platform.setSecretsOpen(false);
    await session.start();
    expect(session.get().state).toBe('unreachable');
    platform.setSecretsOpen(true);
    await session.start();
    expect(session.get()).toMatchObject({ state: 'signed_in', is_kept: false });
    platform.setSecretsOpen(false);
    await session.start();
    expect(session.get()).toMatchObject({ state: 'signed_in', is_kept: false });
    expect(platform.seen.secrets.get('session')).toBe('session-of-the-test');
  });

  it.each(['limit', 'switch'] as const)('is a refusal for now: %s', async (reason) => {
    let isRefused = false;
    const person = personOf('main', 'member');
    const { session, platform } = world({
      phone: true,
      auth: { session: () => (isRefused ? refused(reason, 'Not now.') : ok(person)) },
    });
    await session.start();
    isRefused = true;
    await session.start();
    expect(session.get().state).toBe('signed_in');
    expect(platform.seen.secrets.has('session')).toBe(true);
  });
});

describe('what a phone kept', () => {
  it('is read as nothing when it is broken, and is taken away', async () => {
    const { session, platform } = world({ phone: true, auth: { session: away } });
    platform.seen.kept.set('session', '{"person":');
    await session.start();
    expect(session.get().state).toBe('unreachable');
    expect(platform.seen.kept.has('session')).toBe(false);
  });

  it('goes when the role changed since', async () => {
    const { session, platform } = world({ phone: true, person: personOf('main', 'viewer') });
    const order: string[] = [];
    let finishInFlight: () => void = () => {};
    session.onOtherOwner(async () => {
      order.push('forget-start');
      await new Promise<void>((resolve) => {
        finishInFlight = () => {
          platform.seen.kept.set('stale-under-old-role', '{}');
          order.push('in-flight-write-done');
          resolve();
        };
      });
      order.push('forget-end');
    });
    const clear = platform.kept?.clear.bind(platform.kept);
    if (clear !== undefined && platform.kept !== null) {
      vi.spyOn(platform.kept, 'clear').mockImplementation(async () => {
        order.push('kept-clear');
        await clear();
      });
    }
    platform.seen.kept.set('session', JSON.stringify({ ...personOf('main', 'viewer'), role: 'owner' }));
    platform.seen.kept.set('a reading of an owner', '{}');
    const started = session.start();
    await vi.waitFor(() => expect(order).toEqual(['forget-start']));
    finishInFlight();
    await started;
    expect(order).toEqual(['forget-start', 'in-flight-write-done', 'forget-end', 'kept-clear']);
    expect([...platform.seen.kept.keys()]).toEqual(['session']);
  });

  it('is not written again behind a sign-out', async () => {
    const { session, platform, api } = world({ phone: true });
    await session.start();
    const reading = session.start();
    api.setPerson(null);
    await Promise.all([reading, session.signOut(false)]);
    expect(platform.seen.kept.size).toBe(0);
    expect(session.get().state).toBe('signed_out');
  });
});

describe('a sign-out that got no answer', () => {
  it('leaves the session of a browser open, and does nothing on the device', async () => {
    const { session, api } = world();
    await session.start();
    const after = vi.fn(async () => {});
    session.onSignedOut(after);
    api.isAway = true;
    await expect(session.signOut(false)).rejects.toThrow();
    expect(session.get().state).toBe('signed_in');
    expect(after).not.toHaveBeenCalled();
  });

  it('forgets the session of a phone, and says that the server has not heard of it', async () => {
    const { session, api, platform } = world({ phone: true });
    await session.start();
    api.isAway = true;
    expect(await session.signOut(false)).toEqual({ status: 'ok', data: { is_reached: false } });
    expect(session.get().state).toBe('signed_out');
    expect(platform.seen.secrets.size).toBe(0);
    expect(platform.seen.kept.size).toBe(0);
  });
});

describe('"View as"', () => {
  it('ends without a sign-out, and the person is themselves again', async () => {
    const { session, api, platform } = world({ admin: true, person: personOf('admin', 'support') });
    const why = vi.fn();
    const forgets = vi.fn();
    await session.start();
    session.viewAs.onOver(why);
    session.onOtherOwner(forgets);
    await session.viewAs.set('support-1');
    expect(forgets).toHaveBeenCalledOnce();
    api.setSession((headers) =>
      headers.has('x-superseo-support-session')
        ? refused('expired', 'The 30 minutes are over.', { screen: 'AdminSupport' })
        : null,
    );
    await session.start();
    expect(session.get().state).toBe('signed_in');
    expect(session.viewAs.get()).toBeNull();
    expect(platform.tab.get('view_as')).toBeNull();
    expect(why).toHaveBeenCalledWith('The 30 minutes are over.');
  });

  it('goes with every call, notes each screen, and belongs to the admin app', async () => {
    const { session, headers, api } = world({ admin: true });
    await session.viewAs.set('support-1');
    await session.noteScreen('AdminOverview');
    expect(headers()['x-superseo-support-session']).toBe('support-1');
    expect(api.authCalls).toEqual([{ path: 'view-as/screen', body: { screen: 'AdminOverview' } }]);
    await session.viewAs.set(null);
    await session.noteScreen('AdminOverview');
    expect(api.authCalls).toHaveLength(1);
    expect(() => world().session.viewAs.set('x')).toThrow('admin');
  });
});
