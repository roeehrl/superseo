/** A screen at its address, over the kit that the screens of both apps are tested with. */

import { fixedId } from '@superseo/testing/ids';
import { act, screen as page } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { DataOf } from '../src/define/types.ts';
import { readHealth } from '../src/session/sign-in/health.ts';
import { away, broken, ok, personOf, refused, tidewater } from '../src/testing/index.ts';
import { conformsToList, factsPage, product, renderScreen } from './sample.tsx';

type Member = DataOf<'main', 'member.list'>['items'][number];

const names = ok({ own_names: [], other_products: [] });
const answers = { 'fact.list': factsPages(), 'fact.names_get': names };
function factsPages() {
  return factsPage(['Pad runs offline', 'Pad has a trial']);
}
const text = () => document.body.textContent ?? '';

conformsToList('ProductProfile', { params: { product }, answers });

describe('who may open a screen', () => {
  it('sends a person without a session to sign in, and back', async () => {
    const { address } = await renderScreen('ProductProfile', { params: { product }, person: null });
    expect(address()).toBe(`/sign-in?next=${encodeURIComponent(`/p/${product}/profile`)}`);
  });

  it('sends a person without an organization there too', async () => {
    const person = personOf('main', 'member', { org_id: null, role: null, organizations: [] });
    const { address } = await renderScreen('AccessLog', { person });
    expect(address()).toMatch(/^\/sign-in/);
  });

  it('says the name, the role, and who can change that', async () => {
    const memberOf = (name: string, role: Member['role']): Member => ({
      membership_id: fixedId('membership', name),
      name,
      email: `${name.toLowerCase()}@codonic.example`,
      role,
      state: 'active',
      is_disabled: false,
      is_you: false,
      approves: 'nothing',
      signs_in_with: 'google',
      last_sign_in_at: null,
      last_active_at: null,
      joined_at: '2026-12-01T09:00:00.000Z',
    });
    const items = [memberOf('Dana', 'owner'), memberOf('Omer', 'admin'), memberOf('Noa', 'viewer')];
    await renderScreen('AccessLog', {
      person: 'member',
      answers: { 'member.list': ok({ items, next_cursor: null, invitations: [] } as never) },
    });
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('Access log');
    expect(text()).toContain('Dana and Omer');
    expect(text()).not.toContain('Noa');
  });

  it('shows a part of the screen where the design gives one to a lower role', async () => {
    const above = await renderScreen('AgentLogins', { person: 'admin' });
    expect(text()).toContain('Every login');
    above.unmount();
    await renderScreen('AgentLogins', { person: 'viewer', params: { login: product } });
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('Agent logins');
    expect(text()).toContain(`Your own, with ${product}`);
    expect(text()).not.toContain('Every login');
    expect(page.queryByRole('button', { name: 'Go to the start' })).toBeNull();
  });

  it('takes who is signed in past the sign-in page, and only inside the app', async () => {
    const inside = await renderScreen('SignIn', { params: { next: '/settings/access-log' } });
    expect(inside.address()).toBe('/settings/access-log');
    inside.unmount();
    const outside = await renderScreen('SignIn', { params: { next: 'https://evil.example/today' } });
    expect(outside.address()).toBe('/today');
  });

  it('lets a signed-in person sign in again', async () => {
    const { address } = await renderScreen('SignIn', { params: { next: '/today', fresh: true } });
    expect(address()).toBe('/sign-in?next=%2Ftoday&fresh=true');
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('Sign in');
  });
});

describe('what is there instead of a screen', () => {
  it('says that a screen is not in this build', async () => {
    await renderScreen('Operations');
    expect(page.getByRole('heading', { level: 1 })).toBeTruthy();
    expect(text()).toContain('Operations');
  });

  it('keeps the frame when the code of a screen has a fault', async () => {
    const { error } = console;
    console.error = () => {};
    try {
      await renderScreen('Knowledge');
      expect(page.getAllByRole('main')).toHaveLength(1);
      expect(text()).toContain('This page could not be opened');
      expect(page.getByRole('button', { name: 'Retry' })).toBeTruthy();
    } finally {
      console.error = error;
    }
  });

  it('says that the server cannot be reached, and tries again', async () => {
    const { api, press } = await renderScreen('AccessLog', { auth: { session: away } }).catch((error) => {
      throw error;
    });
    expect(text()).toContain('Could not reach SuperSEO');
    expect(api.authCalls).toEqual([]);
    await press('Retry');
    expect(text()).toContain('Could not reach SuperSEO');
  });
});

describe('a reading on the page', () => {
  it('shows rows and pages, and asks for the next one by hand', async () => {
    const { api, press } = await renderScreen('ProductProfile', {
      params: { product },
      answers: {
        ...answers,
        'fact.list': ({ cursor }) =>
          cursor === undefined ? factsPage(['One'], 'second') : factsPage(['Two']),
      },
    });
    expect(text()).toContain('One');
    expect(text()).not.toContain('Two');
    await press('Show more');
    expect(text()).toContain('Two');
    expect(api.callsOf('fact.list').map(({ input }) => input)).toEqual([
      { product_id: product },
      { product_id: product, cursor: 'second' },
    ]);
    expect(page.queryByRole('button', { name: 'Show more' })).toBeNull();
  });

  it('says that there is none', async () => {
    await renderScreen('ProductProfile', {
      params: { product },
      answers: { ...answers, 'fact.list': factsPage([]) },
    });
    expect(text()).toContain('No fact was found');
  });

  it('says why it was refused, and what comes next', async () => {
    await renderScreen('ProductProfile', {
      params: { product },
      answers: {
        ...answers,
        'fact.list': refused('limit', 'Too many calls in this minute.', {
          retry_at: '2027-01-12T09:01:00.000Z',
        }),
      },
    });
    expect(text()).toContain('Too many calls in this minute.');
    expect(text()).toContain('9:01');
  });

  it('does not render unvalidated external links from refusal next.link', async () => {
    await renderScreen('ProductProfile', {
      params: { product },
      answers: {
        ...answers,
        'fact.list': refused('state', 'Moved outside.', {
          link: 'https://evil.example/phish',
        }),
      },
    });
    expect(text()).toContain('Moved outside.');
    expect(page.queryByRole('link', { name: 'Go there' })).toBeNull();
  });

  it('names the request of a fault, and reads again on Retry', async () => {
    const { press } = await renderScreen('ProductProfile', {
      params: { product },
      answers: { ...answers, 'fact.list': [broken, factsPages()] },
    });
    expect(text()).toContain('Could not reach SuperSEO');
    expect(text()).toMatch(/Request request-\d/);
    await press('Retry');
    expect(text()).toContain('Pad runs offline');
  });

  it('is read again after its event, as background work, and once for a burst', async () => {
    const { api, clock, settle, event } = await renderScreen('ProductProfile', {
      params: { product },
      answers,
    });
    api.answer({ 'fact.list': factsPage(['Pad runs offline', 'Pad has a trial', 'Pad is new']) });
    api.stream.event('product.archived');
    api.stream.event('product.restored');
    await event('product.planned');
    expect(clock.waiting).toBeGreaterThan(0);
    await settle();
    expect(text()).toContain('Pad is new');
    expect(api.callsOf('fact.list').map(({ background }) => background)).toEqual([false, true]);
    await event('lesson.applied');
    expect(api.callsOf('fact.list')).toHaveLength(2);
  });

  it('is read again when work went on for a record that it shows', async () => {
    const { api, pass } = await renderScreen('ProductProfile', {
      params: { product, version: '2' },
      answers,
    });
    api.stream.progress({ kind: 'products', id: fixedId('product', 'other') });
    await pass(300);
    expect(api.callsOf('fact.names_get')).toHaveLength(1);
    api.stream.progress({ kind: 'products', id: product });
    await pass(300);
    expect(api.callsOf('fact.names_get')).toHaveLength(2);
  });

  it('holds new rows behind their number, and changes the others in their place', async () => {
    const { api, press, event } = await renderScreen('ProductProfile', { params: { product }, answers });
    await press('Hold');
    const [old, second] = factsPages().data.items;
    if (old === undefined || second === undefined) throw new Error('Two facts');
    const [fresh] = factsPage(['Pad is new']).data.items;
    if (fresh === undefined) throw new Error('One fact');
    api.answer({
      'fact.list': ok({
        items: [fresh, { ...old, statement: 'Pad works offline' }],
        next_cursor: null,
        stopped_28_days: 0,
      }),
    });
    await event('product.planned');
    expect(text()).toContain('Pad works offline');
    expect(text()).not.toContain('Pad has a trial');
    expect(text()).not.toContain('Pad is new');
    await press('1 new');
    expect(text()).toContain('Pad is new');
    expect(page.queryByRole('button', { name: '1 new' })).toBeNull();
  });

  it('mounts the ListReading live region before data finishes loading', async () => {
    let release: () => void = () => {};
    const pending = new Promise<ReturnType<typeof factsPage>>((resolve) => {
      release = () => resolve(factsPages());
    });
    const drawnPromise = renderScreen('ProductProfile', {
      params: { product },
      answers: {
        ...answers,
        'fact.list': () => pending,
      },
    });
    await vi.waitFor(() => expect(page.queryAllByRole('status').length).toBeGreaterThan(0));
    const before = page.getAllByRole('status');
    release();
    const drawn = await drawnPromise;
    expect(before.some((node) => document.body.contains(node))).toBe(true);
    expect(text()).toContain('Pad runs offline');
    drawn.unmount();
  });

  it('keeps what it has when it could not be refreshed, and says from when it is', async () => {
    const { api, press, event } = await renderScreen('ProductProfile', { params: { product }, answers });
    api.answer({ 'fact.list': [away, factsPages()] });
    await event('product.planned');
    expect(text()).toContain('Pad runs offline');
    expect(text()).toContain('Could not refresh. This is from 09:00');
    await press('Retry');
    expect(text()).not.toContain('Could not refresh');
  });

  it('puts a filter into the address, and asks for it', async () => {
    const { api, press, address } = await renderScreen('ProductProfile', { params: { product }, answers });
    await press('Only proposed');
    expect(address()).toBe(`/p/${product}/profile?facts=proposed`);
    expect(api.callsOf('fact.list').at(-1)?.input).toEqual({ product_id: product, states: ['proposed'] });
    await press('Today');
    expect(address()).toBe('/today');
  });
});

describe('another organization', () => {
  it('forgets what was read of the first', async () => {
    const drawn = await renderScreen('ProductProfile', { params: { product }, answers });
    const { api, engine, settle, address } = drawn;
    await act(async () => void (await engine.session.switchOrganization(tidewater)));
    await settle();
    expect(address()).toBe('/today');
    expect(text()).not.toContain('Pad runs offline');
    await act(async () => engine.router.replace(`/p/${product}/profile`));
    await settle();
    expect(api.authCalls).toEqual([{ path: 'organization', body: { org_id: tidewater } }]);
    expect(api.callsOf('fact.list')).toHaveLength(2);
    expect(api.stream.openings).toHaveLength(2);
    const now = engine.session.get();
    expect(now.state === 'signed_in' && now.person.role).toBe('viewer');
  });
});

describe('the health route in a test', () => {
  it('says that all is well, or what the test wants it to say', async () => {
    const { engine, api } = await renderScreen('SignIn', { person: null });
    expect(await readHealth(engine)).toMatchObject({ state: 'normal' });
    api.health = 'away';
    expect(await readHealth(engine)).toMatchObject({ state: 'away' });
    const other = await renderScreen('SignIn', { person: null, health: 'down' });
    expect(await readHealth(other.engine)).toMatchObject({ state: 'down' });
  });
});
