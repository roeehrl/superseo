import thread, { replyKindSchema } from '@superseo/api-contract/ops/main/thread';
import { showingWord } from '@superseo/i18n';
import { act, screen as page, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resetCompanionStore } from '../src/companion/index.ts';
import type { DataOf } from '../src/define/types.ts';
import { useBareFrame } from '../src/shell/index.ts';
import {
  broken,
  expectNoViolation,
  fixedId,
  ok,
  personOf,
  refused,
  tidewater,
} from '../src/testing/index.ts';
import {
  admin,
  adminAnswers,
  changedProduct,
  dana,
  hidden,
  main,
  mainAnswers,
  mrfix,
  notices,
  organizationOf,
  pages,
  productOf,
  productRow,
} from './frames.tsx';

afterEach(() => {
  resetCompanionStore();
});

const at = '2027-01-11T09:00:00.000Z';
const framed = { framed: true, answers: mainAnswers } as const;
const prefs = (mode: 'simple' | 'power') =>
  ({
    'gui.prefs_get': ok({ mode, theme: 'day', showing_level: 'checkpoints' } as never),
  }) as const;
const menu = () => page.getByRole('navigation', { name: 'Main menu' });
const linksOf = (box: HTMLElement) =>
  within(box)
    .queryAllByRole('link')
    .map((one) => one.textContent);

const states = Object.keys(thread.operations['thread.list'].output.shape.counts.shape.by_state.shape);
const zeros = (words: readonly string[]) => Object.fromEntries(words.map((word) => [word, 0]));
const threadsOf = (waiting: object) => ({
  items: [],
  next_cursor: null,
  counts: {
    all: 5,
    by_kind: zeros(replyKindSchema.options),
    not_sorted: 0,
    by_state: { ...zeros(states), ...waiting },
  },
});

describe('the frame of the main app', () => {
  it('has the menu in its groups with the products, and lights where the person is', async () => {
    const { container } = await main.renderScreen('Main', framed);
    expect(
      within(menu())
        .getAllByRole('group')
        .map((one) => one.getAttribute('aria-label')),
    ).toEqual(['Work', 'Products', 'Reach', 'Measure', 'Setup']);
    const current = within(menu()).getByRole('link', { current: 'page' });
    expect(current.textContent).toContain('Today');
    expect(within(menu()).getByRole('link', { name: /MrFix/ }).getAttribute('href')).toBe('/p/mrfix');
    expect(page.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(page.getAllByRole('main')).toHaveLength(1);
    await expectNoViolation(container);
  });

  it('counts what waits and shows a dot for the review, and says no count that it could not read', async () => {
    await main.renderScreen('Main', framed);
    expect(within(menu()).getByRole('link', { name: /Approvals/ }).textContent).toContain(
      '2 wait for your yes',
    );
    expect(within(menu()).getByRole('link', { name: /Weekly review/ }).textContent).toContain(
      'Your weekly review is open',
    );
    expect(within(menu()).getByRole('link', { name: /Inbox/ }).textContent).toBe('Inbox');
    expect(within(menu()).getByRole('link', { name: /Insights/ }).textContent).toBe('Insights');
  });

  it('adds the agents in Power, and refuses no address in Simple', async () => {
    await main.renderScreen('Agents', framed);
    expect(linksOf(menu())).not.toContain('Runs');
    expect(page.getByRole('heading', { level: 1 }).textContent).toContain('Agents');
  });

  it('has the ways to Instructions, Control and Diagrams in Power', async () => {
    await main.renderScreen('Agents', { framed: true, answers: { ...mainAnswers, ...prefs('power') } });
    expect(linksOf(menu())).toEqual(expect.arrayContaining(['Agents', 'Runs', 'Knowledge']));
    expect(linksOf(page.getByRole('navigation', { name: 'Pages of Agents' }))).toEqual([
      'Agents',
      'Instructions',
      'Control',
      'Diagrams',
    ]);
  });

  it('keeps the choice of the mode with the person', async () => {
    const drawn = await main.renderScreen('Main', {
      framed: true,
      answers: {
        ...mainAnswers,
        'gui.prefs_set': ok({ mode: 'power', theme: 'day', showing_level: 'checkpoints' } as never),
      },
    });
    await drawn.user.click(page.getByRole('button', { name: 'Power' }));
    await drawn.settle();
    expect(drawn.api.callsOf('gui.prefs_set')).toMatchObject([{ input: { mode: 'power' } }]);
  });

  it('lights the parent of a page that has no item', async () => {
    await main.renderScreen('Mailboxes', framed);
    expect(within(menu()).getByRole('link', { current: 'page' }).textContent).toContain('Sequences');
    expect(linksOf(page.getByRole('navigation', { name: 'Where you are' }))).toEqual([
      'Codonic',
      'Sequences',
    ]);
  });

  it('is only icons in a window of middle width, and each still has its name', async () => {
    await main.renderScreen('Main', { ...framed, width: 'medium' });
    expect(within(menu()).getByRole('link', { name: /Approvals/ })).not.toBeNull();
    const banner = page.getByRole('banner');
    for (const id of ['search', 'agents-working', 'bell', 'person-menu']) {
      const control = within(banner).getByTestId(id);
      expect(control.style.alignSelf, id).not.toBe('flex-start');
    }
  });

  it('says who paused what under the bar, and what the platform stopped', async () => {
    await main.renderScreen('Main', {
      framed: true,
      answers: {
        ...mainAnswers,
        'org.get': ok(
          organizationOf({
            pauses: {
              agents: { is_on: true, changed_by: dana, changed_at: at },
              outbound: { is_on: false, changed_by: null, changed_at: null },
            },
            platform_stops: [{ stops: 'browser', what: 'Browser sessions', mailbox_id: null, since: at }],
          }) as never,
        ),
      },
    });
    expect(page.getByText(/Dana Reyes paused all agents, Mon 11 Jan/)).not.toBeNull();
    expect(page.getByText(/The platform stopped this, .*Browser sessions/)).not.toBeNull();
    expect(page.getByRole('link', { name: 'Agents paused' }).getAttribute('href')).toBe('/agents/control');
  });

  it('asks before a link of the menu leaves edits that are not saved', async () => {
    const drawn = await main.renderScreen('Main', framed);
    act(() => {
      drawn.engine.holds.hold('dirty');
    });
    const leads = () => within(menu()).getByRole('link', { name: /Leads/ });
    await drawn.user.click(leads());
    await drawn.settle();
    expect(drawn.address()).toBe('/today');
    await drawn.press(drawn.engine.words('form.leave_no'));
    expect(drawn.address()).toBe('/today');
    await drawn.user.click(leads());
    await drawn.settle();
    await drawn.press(drawn.engine.words('form.leave_yes'));
    expect(drawn.address()).toBe('/leads');
  });

  it('counts the agents at work, and an item that waits is no stop', async () => {
    const run = (state: string) => ({ state }) as never;
    const { workOf } = await import('../src/shell/top-bar.tsx');
    const agents = {
      items: [
        { runs: [run('running'), run('running')], subagents: [run('running'), run('waiting')] },
        { runs: [run('waiting')], subagents: [] },
      ],
    } as never;
    expect(workOf(agents, false, true)).toEqual({ state: 'working', count: 2 });
    expect(workOf(agents, true, false)).toEqual({ state: 'paused' });
    expect(workOf({ items: [] } as never, false, true)).toEqual({ state: 'spent' });
    expect(workOf({ items: [] } as never, false, false)).toEqual({ state: 'idle' });
    expect(workOf(null, false, false)).toBeNull();
  });
});

it('counts the threads that wait for a person', async () => {
  await main.renderScreen('Main', {
    framed: true,
    answers: { ...mainAnswers, 'thread.list': ok(threadsOf({ needs_reading: 2, needs_answer: 3 }) as never) },
  });
  expect(within(menu()).getByRole('link', { name: /Inbox/ }).textContent).toContain('5');
});

describe('a product', () => {
  it('has its head and the tabs of its type', async () => {
    const { container } = await main.renderScreen('ProductPlan', { ...framed, params: { product: 'mrfix' } });
    expect(linksOf(page.getByRole('navigation', { name: 'Parts of MrFix' }))).toEqual([
      'Overview',
      'Profile and facts',
      'Plan',
      'Campaigns',
      'Stores',
      'Search',
      'AI answers',
      'Communities',
      'Assets',
      'Numbers',
    ]);
    expect(page.getByText('Plan running')).not.toBeNull();
    expect(within(menu()).getByRole('link', { current: 'page' }).textContent).toContain('MrFix');
    await expectNoViolation(container);
  });

  it('opens the overview for a tab that its type has not, and says so', async () => {
    const drawn = await main.renderScreen('ProductOpenSource', { ...framed, params: { product: 'mrfix' } });
    expect(drawn.address()).toBe('/p/mrfix');
    expect(page.getByText('MrFix has no Open source. This is its overview.')).not.toBeNull();
  });

  it('opens the step that it is at while it is set up', async () => {
    const drawn = await main.renderScreen('ProductPlan', {
      framed: true,
      params: { product: 'mrfix' },
      answers: {
        ...mainAnswers,
        'product.list': ok({
          items: [productRow(mrfix, 'mrfix', 'MrFix', { onboarding: 'profile', state: 'profile_proposed' })],
          next_cursor: null,
        } as never),
      },
    });
    expect(drawn.address()).toBe('/p/mrfix/setup/profile');
  });

  it('that is archived opens to read, with Restore', async () => {
    const drawn = await main.renderScreen('ProductPlan', {
      framed: true,
      params: { product: 'old' },
      answers: {
        ...mainAnswers,
        'product.list': (({ states }: { states?: readonly string[] }) =>
          ok({
            items: states === undefined ? [] : [productRow(mrfix, 'old', 'Old one', { state: 'archived' })],
            next_cursor: null,
          })) as never,
        'product.get': ok(productOf(mrfix, 'old', 'Old one', { state: 'archived' }) as never),
        'product.restore': ok(changedProduct(mrfix, 'old', 'Old one') as never),
      },
    });
    await drawn.press('Restore');
    expect(drawn.api.callsOf('product.restore')).toMatchObject([{ input: { product_id: mrfix } }]);
  });

  it('asks its supervisor in a thread', async () => {
    const drawn = await main.renderScreen('ProductPlan', {
      framed: true,
      params: { product: 'mrfix' },
      answers: {
        ...mainAnswers,
        'chat.thread_get': broken,
        'chat.thread_open': ok({
          thread_id: mrfix,
          title: 'MrFix',
          agent: { id: null, type: 'supervisor', name: 'Supervisor' },
          product_id: mrfix,
          anchor: null,
          joined: false,
          message_id: null,
        } as never),
      },
    });
    await drawn.press('Ask the supervisor');
    expect(drawn.address()).toBe('/p/mrfix/plan');
    expect(page.getByTestId('companion-surface')).toBeTruthy();
  });
});

describe('the top bar', () => {
  const notice = {
    id: mrfix,
    event: 'approval.requested',
    urgency: 'needs_you',
    state: 'sent',
    product: { id: mrfix, key: 'mrfix', name: 'MrFix' },
    record: { kind: 'approvals', id: mrfix, state: 'pending', is_gone: false },
    opens: { screen: 'ApprovalDetail', params: { approval: mrfix }, path: `/approvals/${mrfix}` },
    text: {
      subject: 'A reply waits for your yes',
      line: 'One reply to a review of MrFix.',
      why: 'It is outside the standing approval.',
      if_nobody_acts: 'It expires and nothing is sent.',
      action: 'Open it',
    },
    at,
    ends_at: '2027-01-14T09:00:00.000Z',
    is_new: true,
    opened_at: null,
    belongs_to: dana,
    nudged: { count: 0, next_at: null },
    also_told: { backup_person_at: null, owners_at: null },
    left: null,
    acted: null,
    closed: null,
    can_leave: true,
    why_not_leave: null,
  };

  it('lists the last notices, with what happens if nobody acts, and leaves one', async () => {
    const drawn = await main.renderScreen('Main', {
      framed: true,
      answers: {
        ...mainAnswers,
        'notification.list': ok(notices([notice], { stop: 0, needs_you: 1 }, 1) as never),
        'notification.snooze': ok({
          ...notice,
          left: { by: dana, until: '2027-01-14T08:00:00.000Z', is_on: true },
        } as never),
        'notification.read_mark': ok({ marked: 1, new: 0 }),
      },
    });
    await drawn.press('Notifications: one asks for your yes');
    expect(page.getByText('If nobody acts: It expires and nothing is sent.')).not.toBeNull();
    expect(page.getByRole('link', { name: 'All notifications' }).getAttribute('href')).toBe('/notifications');
    expect(page.getByRole('link', { name: 'Notification settings' }).getAttribute('href')).toBe(
      '/settings/notifications',
    );
    await drawn.press('Leave it until');
    await drawn.user.type(page.getByLabelText('Leave it until'), '2027-01-14');
    await drawn.press('Leave it');
    expect(drawn.api.callsOf('notification.snooze')).toMatchObject([
      { input: { notification_id: mrfix, until: '2027-01-14' } },
    ]);
    await drawn.press('Mark all read');
    expect(drawn.api.callsOf('notification.read_mark')).toMatchObject([{ input: { all: true } }]);
  });

  it('disables Mark all read with a reason when offline', async () => {
    const drawn = await main.renderScreen('Main', {
      framed: true,
      answers: {
        ...mainAnswers,
        'notification.list': ok(notices([notice], { stop: 0, needs_you: 1 }, 1) as never),
      },
    });
    drawn.platform.setOnline(false);
    await drawn.settle();
    await drawn.press('Notifications: one asks for your yes');
    const button = page.getByRole('button', { name: 'Mark all read' });
    expect(button.getAttribute('aria-disabled')).toBe('true');
    const describedBy = button.getAttribute('aria-describedby') ?? '';
    expect(document.getElementById(describedBy)?.textContent).toBe('No connection');
  });

  it('clamps the bell popover width on narrow screens', async () => {
    const innerWidth = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
    try {
      const drawn = await main.renderScreen('Main', {
        framed: true,
        width: 'medium',
        answers: {
          ...mainAnswers,
          'notification.list': ok(notices([notice], { stop: 0, needs_you: 1 }, 1) as never),
        },
      });
      await drawn.press('Notifications: one asks for your yes');
      const popover = page.getByTestId('notifications');
      expect(Number.parseFloat(popover.style.width)).toBeLessThanOrEqual(374);
    } finally {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: innerWidth });
    }
  });

  it('has the bell of a stop before all others', async () => {
    const { lookOfBell } = await import('../src/shell/bell.tsx');
    const read = (stop: number, fresh: number) => ({ counts: { new: fresh, open: { stop, needs_you: 0 } } });
    expect(lookOfBell(read(1, 0), true)).toBe('stop');
    expect(lookOfBell(read(0, 2), true)).toBe('needs_you');
    expect(lookOfBell(read(0, 2), false)).toBe('fyi');
    expect(lookOfBell(read(0, 0), false)).toBe('none');
  });

  it('changes the organization: the link of the agent ends first, and Today opens', async () => {
    const drawn = await main.renderScreen('Runs', {
      framed: true,
      auth: {} as never,
      answers: { ...mainAnswers, 'gui.link_remove': ok({ ended_view_ids: [] } as never) },
    });
    await drawn.user.click(page.getByRole('button', { name: /^Codonic/ }));
    await drawn.user.click(page.getByRole('menuitem', { name: /Tidewater/ }));
    await drawn.settle();
    expect(drawn.address()).toBe('/today');
    expect(page.getByText('You are now in Tidewater')).not.toBeNull();
    expect(drawn.api.callsOf('gui.link_remove')).toHaveLength(1);
  });
});

describe('the menu of the person', () => {
  const session = (id: string, device_name: string) => ({
    id,
    kind: 'browser' as const,
    device_name,
    signed_in_with: 'google' as const,
    signed_in_at: at,
    last_used_at: at,
    expires_at: at,
    is_current: false,
  });
  const you = async (more: object = {}) => {
    const drawn = await main.renderScreen('Main', {
      framed: true,
      answers: {
        ...mainAnswers,
        'member.session_list': ok({ sessions: [session(mrfix, 'Firefox on Linux')] }),
        ...more,
      },
    });
    await drawn.user.click(page.getByTestId('person-menu'));
    await drawn.settle();
    return drawn;
  };

  it('changes the theme and the showing level, and ends another session', async () => {
    const drawn = await you({
      'gui.prefs_set': ok({ mode: 'simple', theme: 'night', showing_level: 'checkpoints' } as never),
      'member.session_end': ok({
        id: mrfix,
        device_name: 'Firefox on Linux',
        state: 'ended',
        was_current: false,
      } as never),
    });
    await drawn.user.click(page.getByRole('menuitem', { name: /You/ }));
    await drawn.settle();
    await drawn.press('Night');
    expect(drawn.api.callsOf('gui.prefs_set')).toMatchObject([{ input: { theme: 'night' } }]);
    expect(page.getByText('Firefox on Linux')).not.toBeNull();
    await drawn.press('Sign it out');
    expect(drawn.api.callsOf('member.session_end')).toMatchObject([{ input: { session_id: mrfix } }]);
  });

  it('signs out', async () => {
    const drawn = await you();
    await drawn.user.click(page.getByRole('menuitem', { name: 'Sign out' }));
    await drawn.settle();
    expect(drawn.address()).toContain('/sign-in');
  });
});

describe('the other frames', () => {
  it('shows a page before a session with the mark only', async () => {
    const drawn = await main.renderScreen('SignIn', { framed: true, person: null, answers: {} });
    expect(page.queryByRole('navigation')).toBeNull();
    expect(page.getByText('SuperSEO')).not.toBeNull();
    expect(drawn.api.callsOf('gui.view_register')).toEqual([]);
  });

  it('lets a page without the menu reach the edges, and say the host at the end of the head', async () => {
    pages.SignIn = () => {
      useBareFrame({ flush: true, end: 'superseo.example' });
      return <p data-testid="flush">{'The page'}</p>;
    };
    const draw = () => main.renderScreen('SignIn', { framed: true, person: null, answers: {} });
    const paddingOf = (element: HTMLElement) => getComputedStyle(element.parentElement ?? element).paddingTop;
    const drawn = await draw();
    expect(within(page.getByRole('banner')).getByText('superseo.example')).not.toBeNull();
    expect(paddingOf(page.getByTestId('flush'))).not.toBe('24px');
    drawn.unmount();
    pages.SignIn = () => <p data-testid="flush">{'The page'}</p>;
    await draw();
    expect(page.queryByText('superseo.example')).toBeNull();
    expect(paddingOf(page.getByTestId('flush'))).toBe('24px');
    delete pages.SignIn;
  });

  it('has the five steps over setting a product up, and links to those that were reached', async () => {
    await main.renderScreen('Onboard3Profile', {
      framed: true,
      params: { product: 'mrfix' },
      answers: {
        ...mainAnswers,
        'product.list': ok({
          items: [productRow(mrfix, 'mrfix', 'MrFix', { onboarding: 'plan', state: 'plan_proposed' })],
          next_cursor: null,
        } as never),
      },
    });
    const steps = page.getByRole('navigation', { name: 'Steps of setting a product up' });
    expect(linksOf(steps)).toEqual(['The Learner reads the product', 'The first plan']);
    expect(page.getByRole('navigation', { name: 'Main menu' })).not.toBeNull();
  });

  it('has a head, the page and four tabs on a phone, and takes no part in showing', async () => {
    const drawn = await main.renderScreen('PhoneToday', { ...framed, onPhone: true });
    const tabs = page.getByRole('navigation', { name: 'Tabs' });
    expect(within(tabs).getAllByRole('link')).toHaveLength(4);
    expect(within(tabs).getByRole('link', { current: 'page' }).textContent).toContain('Today');
    expect(page.queryByRole('navigation', { name: 'Main menu' })).toBeNull();
    expect(page.queryByRole('button', { name: /Search/ })).toBeNull();
    expect(drawn.api.callsOf('gui.view_register')).toEqual([]);
  });

  it('has one title over a page of its own on a phone, which stands in the head', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    pages.PhoneStatus = () => {
      throw new Error('A fault of the page');
    };
    await main.renderScreen('PhoneStatus', { ...framed, onPhone: true });
    expect(page.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(page.getAllByRole('main')).toHaveLength(1);
    expect(page.getByRole('heading', { level: 2 }).textContent).toBe('This page could not be opened');
    delete pages.PhoneStatus;
    quiet.mockRestore();
  });

  it('does not nest a second main landmark inside desktop or bare frames', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    pages.Main = () => {
      throw new Error('A fault of the desktop page');
    };
    const desktop = await main.renderScreen('Main', framed);
    expect(page.getAllByRole('main')).toHaveLength(1);
    desktop.unmount();
    delete pages.Main;

    pages.SignIn = () => {
      throw new Error('A fault of the bare page');
    };
    await main.renderScreen('SignIn', { framed: true, person: null, answers: {} });
    expect(page.getAllByRole('main')).toHaveLength(1);
    delete pages.SignIn;
    quiet.mockRestore();
  });

  it('applies bottom safe-area inset in PhoneShell ScrollView when PhoneTabs is absent', async () => {
    const ui = await import('@superseo/ui');
    const spy = vi.spyOn(ui, 'useInsets').mockReturnValue({ top: 47, bottom: 34, left: 0, right: 0 });
    try {
      const drawn = await admin.renderScreen('AdminRoutes', {
        framed: true,
        width: 'phone',
        answers: adminAnswers,
      });
      const mainBox = page.getByRole('main');
      const hasBottomInset = [...mainBox.querySelectorAll<HTMLElement>('*')].some(
        (el) => el.style.paddingBottom === '50px',
      );
      expect(hasBottomInset).toBe(true);
      drawn.unmount();

      await main.renderScreen('SignIn', { framed: true, person: null, width: 'phone', answers: {} });
      expect(page.getByRole('banner').style.paddingTop).toBe('59px');
      expect(page.getByRole('main').style.paddingBottom).toBe('34px');
    } finally {
      spy.mockRestore();
    }
  });

  it('reads again whether the weekly review waits when a day begins where the person is', async () => {
    const drawn = await main.renderScreen('Main', framed);
    // The fake stream sends no keepalives, so stop it before advancing 38 hours.
    drawn.engine.live.stop();
    expect(drawn.api.callsOf('weekly.get')[0]?.input).toEqual({ opens: false });
    const reads = () => drawn.api.callsOf('weekly.get').length;
    const before = reads();
    // It is 10:00 in Berlin.
    await drawn.pass(13 * 3_600_000);
    expect(reads()).toBe(before);
    await drawn.pass(3_600_000 + 1000);
    expect(reads()).toBe(before + 1);
    await drawn.pass(24 * 3_600_000);
    expect(reads()).toBe(before + 2);
  });

  it('has neither the agent logins nor the showing level in the menu of a phone', async () => {
    const drawn = await main.renderScreen('PhoneToday', {
      framed: true,
      answers: { ...mainAnswers, 'member.session_list': ok({ sessions: [] }) },
      onPhone: true,
    });
    await drawn.user.click(page.getByTestId('person-menu'));
    await drawn.settle();
    expect(page.getAllByRole('menuitem').length).toBeGreaterThan(1);
    expect(page.queryByRole('menuitem', { name: /Agent logins/ })).toBeNull();
    await drawn.user.click(page.getByRole('menuitem', { name: /You/ }));
    await drawn.settle();
    expect(page.getByRole('button', { name: 'Night' })).not.toBeNull();
    expect(page.queryByText('It opens each finished part of its work.')).toBeNull();
    expect(page.queryByText(showingWord('en', 'checkpoints'))).toBeNull();
  });

  it('says on every tab of a phone who paused what, and leads to Status', async () => {
    const paused = ok(
      organizationOf({
        pauses: {
          agents: { is_on: true, changed_by: dana, changed_at: at },
          outbound: { is_on: false, changed_by: null, changed_at: null },
        },
      }) as never,
    );
    for (const name of ['PhoneToday', 'PhoneInbox', 'PhoneStatus', 'PhoneNotifications'] as const) {
      const drawn = await main.renderScreen(name, {
        framed: true,
        answers: { ...mainAnswers, 'org.get': paused },
        onPhone: true,
      });
      expect(page.getByText(/Dana Reyes paused all agents, Mon 11 Jan/), name).not.toBeNull();
      expect(page.getByRole('link', { name: 'Open Status' }).getAttribute('href')).toBe('/agents');
      drawn.unmount();
    }
  });

  it('has the menu of the platform on the admin app, and no switch of organization or mode', async () => {
    const { container, api } = await admin.renderScreen('AdminRoutes', {
      framed: true,
      answers: adminAnswers,
    });
    expect(
      within(menu())
        .getAllByRole('group')
        .map((one) => one.getAttribute('aria-label')),
    ).toEqual(['Platform', 'Intelligence', 'Plumbing']);
    expect(within(menu()).getByRole('link', { current: 'page' }).textContent).toContain('AI');
    expect(linksOf(page.getByRole('navigation', { name: 'Pages of AI' }))).toHaveLength(3);
    expect(page.getByText('ADMIN')).not.toBeNull();
    expect(page.queryByRole('button', { name: 'Power' })).toBeNull();
    expect(api.callsOf('gui.view_register')).toHaveLength(1);
    await expectNoViolation(container);
  });

  it('shows active kill switches as a banner on every admin screen and updates on pause events', async () => {
    type KillSwitch = DataOf<'admin', 'kill.list'>['switches'][number];
    const sw = (over: Partial<KillSwitch> = {}): KillSwitch => ({
      key: 'kill.outbound',
      name: 'All outbound sending',
      does: 'Stops outbound work.',
      on_means: 'stopped',
      org_id: null,
      org_name: null,
      mailbox_id: null,
      is_on: false,
      hard_off: false,
      reason: '',
      set_by: null,
      set_at: null,
      ...over,
    });
    const drawn = await admin.renderScreen('AdminRoutes', {
      framed: true,
      answers: {
        ...adminAnswers,
        'kill.list': ok({ switches: [sw({})] }),
      },
    });
    expect(page.queryByTestId('kill-banner')).toBeNull();

    drawn.api.answer({
      'kill.list': ok({
        switches: [
          sw({
            is_on: true,
            reason: 'Bounce spike',
            set_by: 'Ops Lead',
            set_at: at,
          }),
          sw({
            key: 'kill.browser',
            name: 'Browser work',
            hard_off: true,
          }),
          sw({
            key: 'kill.org_agents',
            name: 'Organization agents',
            org_id: tidewater,
            org_name: 'Tidewater',
            is_on: true,
          }),
        ],
      }),
    });
    await drawn.event('pause.started');
    const banner = page.getByTestId('kill-banner');
    expect(banner.textContent).toContain('All outbound sending is on');
    expect(banner.textContent).toContain('Bounce spike');
    expect(banner.textContent).toContain('Browser work is set in the server environment.');
    expect(banner.textContent).toContain('Organization agents is on for Tidewater.');
    expect(within(banner).getByRole('link', { name: 'Open Operations' }).getAttribute('href')).toBe(
      '/operations',
    );
    await expectNoViolation(drawn.container);
  });

  it('shows active View as banner non-dismissibly on every admin screen for admins and skips call for support', async () => {
    type ViewAs = DataOf<'admin', 'support.view_as_list'>['items'][number];
    const openSession: ViewAs = {
      id: fixedId('view_as', 'one'),
      by: { identity_id: fixedId('identity', 'owner'), name: 'Ada Berg' },
      organization: { id: tidewater, name: 'Tidewater' },
      reads_as: { role: 'viewer', member: null },
      reason: 'Debugging permissions',
      is_open: true,
      started_at: at,
      ends_at: '2027-01-12T10:00:00.000Z',
      how_ended: null,
      duration_seconds: 0,
      writing: null,
      writes: { made: 0, refused: 0 },
      screens: [],
      customer_sees: null,
    };
    const drawn = await admin.renderScreen('AdminRoutes', {
      framed: true,
      answers: {
        ...adminAnswers,
        'support.view_as_list': ok({ items: [], next_cursor: null, open: [openSession], counts: null }),
      },
    });
    const banner = page.getByTestId('view-as-banner');
    expect(banner.textContent).toContain('Read-only');
    expect(banner.textContent).toContain('Tidewater');
    expect(banner.textContent).toContain('Viewer');
    expect(within(banner).queryByRole('button', { name: /dismiss|close/i })).toBeNull();
    expect(within(banner).getByRole('link', { name: 'Open Support' }).getAttribute('href')).toBe(
      `/support?session=${openSession.id}`,
    );
    await expectNoViolation(drawn.container);
    drawn.unmount();

    const sup = await admin.renderScreen('AdminRoutes', {
      framed: true,
      person: 'support',
      answers: adminAnswers,
    });
    expect(sup.api.callsOf('support.view_as_list')).toHaveLength(0);
    expect(page.queryByTestId('view-as-banner')).toBeNull();
  });
});

describe('an organization that the platform suspended', () => {
  const suspended = refused('switch', 'This organization is suspended. Ask SuperSEO support.');
  const everywhere = Object.fromEntries(
    [...Object.keys(mainAnswers), 'gui.prefs_get'].map((name) => [name, suspended]),
  ) as unknown as typeof mainAnswers;
  const text = () => document.body.textContent ?? '';
  const again = { ...mainAnswers, ...prefs('simple') };

  it('has a notice in the place of every page, and opens the page once it is over', async () => {
    const drawn = await main.renderScreen('Main', { framed: true, answers: everywhere });
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('Codonic is suspended');
    expect(drawn.platform.seen.title()).toBe('Codonic is suspended');
    expect(text()).toContain('Ask SuperSEO support.');
    expect(page.queryByRole('navigation')).toBeNull();
    expect(text()).not.toContain(hidden);
    await expectNoViolation(drawn.container);
    await drawn.press('Look again');
    expect(text()).toContain('Codonic is suspended');
    drawn.api.answer(again);
    await drawn.press('Look again');
    expect(text()).toContain(hidden);
    // What was refused meanwhile is read again, and not only the settings.
    expect(within(menu()).getByRole('link', { name: /MrFix/ })).not.toBeNull();
  });

  it('is told of its end by the stream', async () => {
    const drawn = await main.renderScreen('Main', { framed: true, answers: everywhere });
    drawn.api.answer(again);
    await drawn.event('pause.ended');
    expect(text()).toContain(hidden);
  });

  it('says it over a page that was open, which stays with what was typed', async () => {
    pages.Main = () => <input aria-label="Typed" />;
    const drawn = await main.renderScreen('Main', framed);
    await drawn.user.type(page.getByLabelText('Typed'), 'My text');
    drawn.api.answer(everywhere);
    await drawn.event('pause.started');
    expect(page.getByTestId('suspended').textContent).toContain('This organization is suspended.');
    expect(page.getByLabelText<HTMLInputElement>('Typed').value).toBe('My text');
    drawn.api.answer(again);
    await drawn.event('pause.ended');
    expect(page.queryByTestId('suspended')).toBeNull();
    expect(page.getByLabelText<HTMLInputElement>('Typed').value).toBe('My text');
    delete pages.Main;
  });

  it('lets a person go to another organization of theirs, sign out, and sign in', async () => {
    const drawn = await main.renderScreen('Main', { framed: true, answers: everywhere });
    await drawn.press('Codonic');
    drawn.api.answer(again);
    await drawn.user.click(page.getByRole('menuitem', { name: /Tidewater/ }));
    await drawn.settle();
    expect(drawn.api.authCalls).toMatchObject([{ path: 'organization', body: { org_id: tidewater } }]);
    expect(text()).toContain(hidden);
    drawn.unmount();

    const alone = personOf('main', 'owner');
    const only = {
      ...alone,
      organizations: alone.organizations.filter(({ org_id }) => org_id === alone.org_id),
    };
    const other = await main.renderScreen('Main', { framed: true, person: only, answers: everywhere });
    expect(page.queryByRole('button', { name: 'Codonic' })).toBeNull();
    await other.press('Sign out');
    expect(other.address()).toContain('/sign-in');
    other.unmount();

    await main.renderScreen('SignInInvitation', { framed: true, person: only, answers: everywhere });
    expect(text()).not.toContain('is suspended');
  });

  it('is not what a pause of the agents is', async () => {
    await main.renderScreen('Main', {
      framed: true,
      answers: { ...mainAnswers, 'insight.list': refused('switch', 'The agents are paused.') },
    });
    expect(page.queryByTestId('suspended')).toBeNull();
    expect(text()).toContain(hidden);
  });
});
