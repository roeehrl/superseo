/** What a page stands on: the way from page to page, what a phone keeps, notices, and the small stores. */
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useActOperation } from '../src/data/use-act.ts';
import { EngineContext } from '../src/define/engine.ts';
import { createHolds } from '../src/define/holds.ts';
import { createMemoryRouter } from '../src/define/router.ts';
import { usePreferences, useSignIn, useSignOut, useSwitchOrganization } from '../src/session/index.ts';
import { usePush } from '../src/session/push.ts';
import { ok, personOf, refused, tidewater } from '../src/testing/index.ts';
import { app, factsPage, product, renderScreen } from './sample.tsx';

const answers = {
  'fact.list': factsPage(['Pad runs offline']),
  'fact.names_get': ok({ own_names: [], other_products: [] }),
};
const notices = ok({
  items: [],
  next_cursor: null,
  counts: { new: 0, open: { stop: 0, needs_you: 0 } },
});
const text = () => document.body.textContent ?? '';
type Page = Awaited<ReturnType<typeof renderScreen>>;
const hook = <Value,>({ engine }: Page, use: () => Value) =>
  renderHook(use, { wrapper: ({ children }) => <EngineContext value={engine}>{children}</EngineContext> })
    .result;

describe('holds', () => {
  it('says each reason once, in one order, until all who hold let go', () => {
    const holds = createHolds();
    const told = vi.fn();
    holds.subscribe(told);
    const one = holds.hold('dirty');
    const two = holds.hold('dirty');
    const dialog = holds.hold('dialog');
    expect(holds.get()).toEqual(['dialog', 'dirty']);
    expect(told).toHaveBeenCalledTimes(2);
    one();
    dialog();
    expect(holds.has('dirty')).toBe(true);
    two();
    expect(holds.get()).toEqual([]);
  });
});

describe('the links of the server', () => {
  it('are followed inside the app where they are ours', async () => {
    const { engine } = await renderScreen('ProductProfile', { params: { product }, answers });
    expect(engine.inside('https://app.superseo.test/today?group=approve')).toBe('/today?group=approve');
    expect(engine.inside('/today')).toBe('/today');
    expect(engine.inside('https://evil.example/today')).toBeNull();
    expect(engine.inside('//evil.example/today')).toBeNull();
    expect(engine.inside('/nowhere')).toBeNull();
    expect(engine.inside('javascript:alert(1)')).toBeNull();
  });
});

describe('a router', () => {
  it('goes back, and to a page where there is none', () => {
    const router = createMemoryRouter(app.screens, '/today');
    router.push('/settings/access-log');
    router.back('/today');
    expect(router.place.get().address).toBe('/today');
    router.back('/settings/access-log');
    expect(router.place.get()).toMatchObject({ pattern: '/settings/access-log', raw: {} });
  });
  it('lets a guard run what was allowed', async () => {
    const { engine, address } = await renderScreen('ProductProfile', { params: { product }, answers });
    const end = engine.guard();
    const let_go = engine.holds.hold('dirty');
    // A filter takes nothing away, and neither does a link to this page.
    await act(async () => engine.go(`/p/${product}/profile?facts=confirmed`));
    await act(async () => engine.go(`/p/${product}/profile?facts=confirmed`));
    expect(address()).toBe(`/p/${product}/profile?facts=confirmed`);
    expect(engine.leaving.get()).toBeNull();
    await act(async () => engine.go('/today'));
    await act(async () => engine.leave(true));
    expect(engine.allowed.get()).not.toBeNull();
    engine.allowed.get()?.go();
    expect(address()).toBe('/today');
    let_go();
    end();
  });
});

describe('a phone', () => {
  it('shows what it read last, with its time, when there is no connection', async () => {
    const first = await renderScreen('PhoneToday', {
      onPhone: true,
      answers: { 'notification.list': notices },
    });
    expect(text()).toContain('0 notices');
    expect([...first.platform.seen.kept.keys()].some((name) => name.includes('notification.list'))).toBe(
      true,
    );
    const kept = [...first.platform.seen.kept];
    first.unmount();

    const second = await renderScreen('PhoneToday', {
      onPhone: true,
      person: null,
      answers: { 'notification.list': notices },
    });
    const { api, platform, engine, settle } = second;
    // The app was closed, and is opened again where there is no network.
    api.isAway = true;
    platform.seen.secrets.set('session', 'session-of-the-test');
    for (const [name, value] of kept) platform.seen.kept.set(name, value);
    await act(() => engine.session.start());
    act(() => second.engine.router.replace('/today'));
    await settle();
    expect(engine.session.get()).toMatchObject({ is_kept: true });
    expect(text()).toContain('0 notices');
    expect(engine.isOffline()).toBe(true);

    api.isAway = false;
    api.setPerson(personOf('main', 'owner'));
    await act(async () => platform.comeBack());
    await settle();
    expect(engine.session.get()).toMatchObject({ is_kept: false });
    expect(engine.isOffline()).toBe(false);
    expect(api.stream.isOpen).toBe(true);
  });

  it('keeps no secret and nothing of a wide screen', async () => {
    const { platform } = await renderScreen('ProductProfile', {
      onPhone: true,
      params: { product },
      answers,
    });
    expect([...platform.seen.kept.keys()]).toEqual(['session']);
  });
});

describe('notices on this device', () => {
  const device = {
    id: product,
    kind: 'web' as const,
    name: 'Sample',
    push_on: true,
    last_push_at: null,
    last_seen_at: null,
    registered_at: '2027-01-12T09:00:00.000Z',
    is_this_one: true,
  };
  it('are turned on by the person, opened inside the app, and forgotten at a sign-out', async () => {
    const drawn = await renderScreen('ProductProfile', {
      params: { product },
      answers: {
        ...answers,
        'notification.device_register': ok(device),
      },
    });
    const { api, platform, address, settle } = drawn;
    const push = hook(drawn, usePush);
    await settle();
    expect(push.current.permission).toBe('not_asked');
    expect(api.callsOf('notification.device_register')).toEqual([]);
    platform.setPush('not_asked', { kind: 'web', name: 'Sample', push_address: 'https://push.example/1' });
    await act(() => push.current.turnOn());
    expect(push.current.permission).toBe('yes');
    expect(api.callsOf('notification.device_register')).toMatchObject([
      { input: { kind: 'web', push_address: 'https://push.example/1' } },
    ]);
    await act(async () => platform.pressNotice('https://app.superseo.test/today'));
    expect(address()).toBe('/today');
    await act(async () => platform.pressNotice('https://evil.example/today'));
    expect(address()).toBe('/today');
    await act(async () => void (await drawn.engine.session.signOut(false)));
    // The server takes the device of a session off its list with the session, so nothing is asked of it before.
    expect(api.callsOf('notification.device_remove')).toEqual([]);
    expect(platform.tab.get('push_device')).toBeNull();
    expect(platform.seen.forgot_push()).toBe(1);
  });
});

describe('the session of a page', () => {
  it('starts at home in another organization, and says where', async () => {
    const drawn = await renderScreen('ProductProfile', { params: { product }, answers });
    const change = hook(drawn, useSwitchOrganization);
    await act(async () => void (await change.current(tidewater)));
    await drawn.settle();
    expect(drawn.address()).toBe('/today');
    expect(text()).toContain('Tidewater');
    await drawn.pass(8000);
    expect(text()).not.toContain('Tidewater');
  });

  it('goes to the sign-in page after a sign-out', async () => {
    const drawn = await renderScreen('ProductProfile', { params: { product }, answers });
    const leave = hook(drawn, useSignOut);
    await act(async () => void (await leave.current()));
    expect(drawn.address()).toBe('/sign-in');
    expect(drawn.api.stream.isOpen).toBe(false);
  });

  it('leaves for Google in a browser, and finishes a link where it was meant to lead', async () => {
    const auth = {
      'google/start': ok({ url: 'https://accounts.google.example/o' }),
      'link/complete': ok({ open: 'https://app.superseo.test/settings/access-log' }),
      invitation: refused('expired', 'This invitation is over.'),
    };
    const drawn = await renderScreen('SignIn', { person: null, auth });
    const ways = hook(drawn, useSignIn);
    await act(async () => void (await ways.current.google('/today')));
    expect(drawn.platform.seen.opened).toEqual(['https://accounts.google.example/o']);
    expect(await ways.current.readInvitation('t')).toMatchObject({ status: 'refused' });
    drawn.api.setPerson(personOf('main', 'admin'));
    await act(async () => void (await ways.current.finishLink('token', null)));
    expect(drawn.address()).toBe('/settings/access-log');
  });

  it('opens the consent page of the API, and no other address outside', async () => {
    const drawn = await renderScreen('SignIn', { person: null });
    const ways = hook(drawn, useSignIn);
    await act(async () => ways.current.openAfter('https://api.superseo.test/oauth/authorize?x=1'));
    expect(drawn.platform.seen.opened).toEqual(['https://api.superseo.test/oauth/authorize?x=1']);
    await act(async () => ways.current.openAfter('https://evil.example/'));
    expect(drawn.platform.seen.opened).toHaveLength(1);
    expect(drawn.address()).toBe('/today');
  });
});

describe('what is shown before the server answered', () => {
  it('is put back after a refusal', async () => {
    const drawn = await renderScreen('ProductProfile', {
      params: { product },
      answers: { ...answers, 'gui.prefs_set': refused('limit', 'Too many calls.') },
    });
    const prefs = hook(drawn, usePreferences);
    expect(prefs.current.scheme).toBe('day');
    let answered: Promise<void> = Promise.resolve();
    act(() => {
      answered = prefs.current.set({ theme: 'night' });
    });
    await act(async () => {});
    await act(() => answered);
    await drawn.settle();
    expect(prefs.current.scheme).toBe('day');
    expect(prefs.current.act.now.state).toBe('refused');
  });

  it('stays after a yes', async () => {
    const drawn = await renderScreen('ProductProfile', {
      params: { product },
      answers: {
        ...answers,
        'gui.prefs_set': ok({ showing_level: 'checkpoints', mode: 'simple', theme: 'night' }),
      },
    });
    drawn.api.answer({
      'gui.prefs_get': ok({ showing_level: 'checkpoints', mode: 'simple', theme: 'night' }),
    });
    const prefs = hook(drawn, usePreferences);
    await act(() => prefs.current.set({ theme: 'night' }));
    await drawn.settle();
    expect(prefs.current.scheme).toBe('night');
  });
});

describe('an act of the whole app', () => {
  it('belongs to an operation that there is', async () => {
    const drawn = await renderScreen('ProductProfile', { params: { product }, answers });
    const { error } = console;
    console.error = () => {};
    expect(() => hook(drawn, () => useActOperation('no.such'))).toThrow('no.such');
    console.error = error;
  });
});

describe('the stream of a page', () => {
  it('says that it is not live after ten seconds, and is quiet when it is back', async () => {
    const { useNotLive } = await import('../src/live/index.ts');
    const drawn = await renderScreen('ProductProfile', { params: { product }, answers });
    const line = hook(drawn, useNotLive);
    expect(line.current).toBeNull();
    drawn.api.stream.refuses = true;
    drawn.api.stream.drop();
    await drawn.pass(9000);
    expect(line.current).toBeNull();
    await drawn.pass(2000);
    expect(line.current).toContain('Not live, last read 09:00');
    expect(text()).toContain('Not live, last read 09:00');
    drawn.api.stream.refuses = false;
    await drawn.pass(30_000);
    expect(line.current).toBeNull();
  });

  it('force-reopens a live stream when connectivity returns even if data arrived recently', async () => {
    const drawn = await renderScreen('ProductProfile', { params: { product }, answers });
    const openingsBefore = drawn.api.stream.openings.length;
    await act(async () => drawn.platform.comeBack());
    await drawn.settle();
    expect(drawn.api.stream.openings.length).toBe(openingsBefore);
    await act(async () => drawn.platform.setOnline(true));
    await drawn.settle();
    expect(drawn.api.stream.openings.length).toBe(openingsBefore + 1);
  });
});
