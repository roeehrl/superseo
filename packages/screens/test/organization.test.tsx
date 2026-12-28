/** Another organization, "View as", and the way out: what may cross from one to the other. Chapter 24 sections 4 and 12. */

import { adminContractLoaders } from '@superseo/api-contract/ops/admin';
import { adminOperations } from '@superseo/api-contract/registry';
import { adminScreen } from '@superseo/api-contract/screens';
import { AnchorProvider, createAnchorRegistry, ThemeProvider } from '@superseo/ui';
import { act, screen as page, render, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { EngineContext } from '../src/define/engine.ts';
import { useSignOut, useSwitchOrganization } from '../src/session/index.ts';
import { organizationHeader } from '../src/session/session.ts';
import { OrganizationSwitch } from '../src/shell/organization.tsx';
import { PersonMenu } from '../src/shell/person-menu.tsx';
import { away, ok, personOf, refused, tidewater } from '../src/testing/index.ts';
import { renderPage } from '../src/testing/render.tsx';
import { app, factsPage, product, renderScreen } from './sample.tsx';

const names = ok({ own_names: [], other_products: [] });
const answers = { 'fact.list': factsPage(['Pad runs offline']), 'fact.names_get': names };
const list = ok({
  items: [],
  next_cursor: null,
  names: { own_names: [], other_products: [] },
  trademarks: [],
  stopped_28_days: 0,
});
const text = () => document.body.textContent ?? '';
type Page = Awaited<ReturnType<typeof renderScreen>>;
const hook = <Value,>({ engine }: Page, use: () => Value) =>
  renderHook(use, { wrapper: ({ children }) => <EngineContext value={engine}>{children}</EngineContext> })
    .result;
const orgOf = ({ engine }: Page) => {
  const now = engine.session.get();
  return now.state === 'signed_in' ? now.person.org_id : now.state;
};
const checking = { ...personOf('main', 'owner'), checks_organization: true as const };
const elsewhere = { ...checking, org_id: tidewater, role: 'viewer' };

/** A part of the frame, which a test of one screen does not draw. */
async function beside(drawn: Page, part: ReactNode): Promise<void> {
  render(
    <EngineContext value={drawn.engine}>
      <ThemeProvider scheme="day">
        <AnchorProvider registry={createAnchorRegistry()}>{part}</AnchorProvider>
      </ThemeProvider>
    </EngineContext>,
  );
  await drawn.settle();
}

describe('unsaved edits', () => {
  const edited = async () => {
    const drawn = await renderScreen('Onboard3Profile', {
      params: { product },
      answers: { 'fact.never_say_list': list },
    });
    await drawn.user.type(page.getByRole('textbox'), 'half');
    await drawn.settle();
    return drawn;
  };

  it('are asked about before a switch is sent, or anything of the first is ended', async () => {
    const drawn = await edited();
    const change = hook(drawn, useSwitchOrganization);
    const before = vi.fn(async () => {});
    let answer: unknown = 'none yet';
    const go = () =>
      act(async () => {
        void change.current(tidewater, before).then((is) => {
          answer = is;
        });
      });
    await go();
    await drawn.press('Stay here');
    expect(answer).toBeNull();
    expect(before).not.toHaveBeenCalled();
    expect(drawn.api.authCalls).toEqual([]);
    await go();
    await drawn.press('Leave without saving');
    expect(before).toHaveBeenCalledOnce();
    expect(orgOf(drawn)).toBe(tidewater);
    expect(drawn.address()).toBe('/today');
    expect(drawn.engine.holds.has('dirty')).toBe(false);
  });

  it('are asked about before a sign-out too', async () => {
    const drawn = await edited();
    const leave = hook(drawn, useSignOut);
    await act(async () => void leave.current());
    await drawn.press('Stay here');
    expect(drawn.api.authCalls).toEqual([]);
    await act(async () => void leave.current());
    await drawn.press('Leave without saving');
    expect(drawn.address()).toBe('/sign-in');
  });

  it('never cross over when the switch was made in another tab', async () => {
    const drawn = await edited();
    drawn.api.setPerson(elsewhere);
    await act(async () => drawn.platform.tellFromAnotherTab());
    await drawn.settle();
    expect(drawn.address()).toBe('/today');
    expect(text()).toContain('You are now in Tidewater');
    await act(async () => drawn.engine.router.replace(`/p/${product}/profile/never-say`));
    await drawn.settle();
    expect(drawn.engine.holds.has('dirty')).toBe(false);
  });
});

describe('the start page itself', () => {
  it('is made anew in another organization, with nothing that was typed on it', async () => {
    const [start = ''] = app.screens.find(({ name }) => name === 'Onboard3Profile')?.addresses ?? [];
    const drawn = await renderPage<'main'>(
      { ...app, home: start.replace('[product]', product) },
      'Onboard3Profile',
      { address: start.replace('[product]', product), answers: { 'fact.never_say_list': list } },
    );
    expect(drawn.address()).toBe(drawn.engine.app.home);
    await drawn.user.type(page.getByRole('textbox'), 'half');
    drawn.api.setPerson(elsewhere);
    await act(async () => drawn.platform.tellFromAnotherTab());
    await drawn.settle();
    expect(orgOf(drawn)).toBe(tidewater);
    expect((page.getByRole('textbox') as HTMLInputElement).value).toBe('');
  });
});

describe('a switch in another tab that this one did not hear of', () => {
  it('moves no call of this one: the server refuses it, and the page follows', async () => {
    const drawn = await renderScreen('ProductProfile', {
      params: { product },
      person: checking,
      answers: { ...answers, 'fact.confirm': refused('state', 'It must not get here.') },
    });
    drawn.api.setPerson(elsewhere);
    await drawn.press('Confirm Pad runs offline');
    expect(drawn.api.callsOf('fact.confirm')).toEqual([]);
    expect(orgOf(drawn)).toBe(tidewater);
    expect(drawn.address()).toBe('/today');
    expect(text()).toContain('You are now in Tidewater');
    expect(drawn.api.stream.isOpen).toBe(true);
  });

  it('sends the header only to a server that reads it', async () => {
    const seen: (string | null)[] = [];
    const drawn = await renderScreen('ProductProfile', { params: { product }, answers });
    drawn.api.setSession((headers) => {
      seen.push(headers.get(organizationHeader));
      return null;
    });
    await drawn.engine.cache.call('fact.names_get', { product_id: product });
    drawn.api.setPerson(checking);
    await act(() => drawn.engine.session.start());
    await drawn.engine.cache.call('fact.names_get', { product_id: product });
    expect(seen).toEqual([null, null, checking.org_id]);
  });
});

describe('the menu of organizations', () => {
  it('says that a switch got no answer, and tries it again', async () => {
    let tries = 0;
    const drawn = await renderScreen('ProductProfile', {
      params: { product },
      answers,
      auth: {
        organization: () => {
          tries += 1;
          if (tries === 1) return away;
          drawn.api.setPerson(elsewhere);
          return ok({});
        },
      },
    });
    await beside(drawn, <OrganizationSwitch narrow={false} />);
    await drawn.press(/^Codonic/);
    await drawn.user.click(page.getByRole('menuitem', { name: /Tidewater/ }));
    await drawn.settle();
    expect(text()).toContain('Could not reach SuperSEO');
    await drawn.press('Retry');
    expect(orgOf(drawn)).toBe(tidewater);
  });
});

describe('the menu of the person', () => {
  const open = async (drawn: Page) => {
    await beside(drawn, <PersonMenu />);
    await drawn.press(/Sample owner/);
    await drawn.user.click(page.getByRole('menuitem', { name: 'Sign out' }));
    await drawn.settle();
  };
  it('does not show a person of a browser as signed out when nothing came back', async () => {
    const drawn = await renderScreen('ProductProfile', { params: { product }, answers });
    drawn.api.isAway = true;
    await open(drawn);
    expect(text()).toContain('You may still be signed in here.');
    expect(drawn.address()).not.toContain('/sign-in');
    drawn.api.isAway = false;
    await drawn.press('Retry');
    expect(drawn.address()).toBe('/sign-in');
  });

  it('signs a phone out all the same, and says what is left to do', async () => {
    const drawn = await renderScreen('ProductProfile', { params: { product }, answers, onPhone: true });
    drawn.api.isAway = true;
    await open(drawn);
    expect(drawn.address()).toBe('/sign-in');
    expect(drawn.platform.seen.secrets.size).toBe(0);
    expect(text()).toContain('SuperSEO could not be reached');
  });
});

describe('the end of "View as"', () => {
  it('leaves the person signed in, forgets the customer, and opens the page of support', async () => {
    const { address, params, role, shell, other_addresses } = adminScreen('AdminSupport');
    const [first] = app.screens;
    if (first === undefined) throw new Error('A screen');
    const admin = {
      ...app,
      server: 'admin' as const,
      operations: Object.fromEntries(
        adminOperations.map(({ name, effect, release, role }) => [name, [effect, release, role]] as const),
      ),
      contracts: adminContractLoaders,
      screens: [
        ...app.screens,
        { ...first, name: 'AdminSupport', addresses: [address, ...other_addresses], params, role, shell },
      ],
    };
    const drawn = await renderPage(admin, 'AccessLog', { person: personOf('admin', 'owner'), answers: {} });
    await act(() => drawn.engine.session.viewAs.set('support-1'));
    await drawn.settle();
    drawn.api.setSession((headers) =>
      headers.has('x-superseo-support-session')
        ? refused('expired', 'The 30 minutes are over.', { screen: 'AdminSupport' })
        : null,
    );
    await act(async () => void (await drawn.engine.cache.call('gui.prefs_get', {})));
    await drawn.settle();
    expect(drawn.engine.session.viewAs.get()).toBeNull();
    expect(drawn.engine.session.get().state).toBe('signed_in');
    expect(drawn.address()).toBe(address);
    expect(text()).toContain('The 30 minutes are over.');
  });
});
