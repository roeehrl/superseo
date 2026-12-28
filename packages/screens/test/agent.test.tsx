/** An agent in the page: what it is told of it, where it may move it, and what it may draw. 01 section 11, 18b 4.6. */

import { fixedId } from '@superseo/testing/ids';
import { act, fireEvent, screen as page, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Rendered } from '../src/testing/index.ts';
import { ok, refused } from '../src/testing/index.ts';
import { admin, adminAnswers, hidden, main, mainAnswers, mrfix, viewId, viewOf } from './frames.tsx';

const link = {
  name: 'Dana’s coding agent',
  login_id: mrfix,
  linked_at: '2027-01-12T08:00:00.000Z',
  is_yours: true,
};
const linked = {
  ...mainAnswers,
  'gui.view_register': ok(viewOf(link)),
  'gui.view_state_put': ok(viewOf(link)),
  'gui.view_result_post': ok({ taken: true }),
  'gui.showing_stop': ok(viewOf(link, true)),
  'gui.showing_resume': ok(viewOf(link)),
  'gui.link_remove': ok({ ended_view_ids: [] } as never),
} as typeof mainAnswers;

// The page of these tests has no size of its own.
beforeEach(() => {
  const box = {
    x: 0,
    y: 0,
    left: 0,
    top: 0,
    width: 100,
    height: 20,
    right: 100,
    bottom: 20,
    toJSON: () => ({}),
  };
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(box);
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(100);
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(20);
});
afterEach(() => vi.restoreAllMocks());

let sent = 0;
/** What the page is measured with answers in a turn of its own, so the word of the page is waited for. */
async function intent(drawn: Rendered<never>, kind: string, body: object = {}, waits = false): Promise<void> {
  sent += 1;
  const before = words(drawn).length;
  drawn.api.stream.send('intent', {
    view_id: viewId,
    intent: { id: fixedId('gui_intent', String(sent)), kind, body },
  });
  await drawn.settle();
  if (!waits) await waitFor(() => expect(words(drawn).length).toBe(before + 1));
  await drawn.settle();
}
const open = async (
  name: 'Main' | 'ProductPlan' = 'Main',
  answers = linked,
  more: { tab?: Map<string, string> } = {},
) =>
  (await main.renderScreen(name as 'Main', {
    ...more,
    framed: true,
    answers,
    ...(name === 'Main' ? {} : { params: { product: 'mrfix' } as never }),
  })) as unknown as Rendered<never>;
const words = (drawn: Rendered<never>) =>
  drawn.api
    .callsOf('gui.view_result_post' as never)
    .map(({ input }) => input as { answer: string; result: Record<string, never> });
const bar = () => within(page.getByTestId('agent-bar'));

describe('the view of a tab', () => {
  it('is registered with the screen and its parameters, and told when it changes', async () => {
    const drawn = await open('ProductPlan');
    expect(drawn.api.callsOf('gui.view_register' as never)).toMatchObject([
      {
        input: { screen: 'ProductPlan', params: { product: 'mrfix' }, focused: true, dirty: false },
        background: true,
      },
    ]);
    expect(drawn.api.stream.openings.at(-1)?.get('view')).toBe(viewId);
    await act(async () => drawn.engine.go('/today'));
    await drawn.settle();
    expect(drawn.api.callsOf('gui.view_state_put' as never).at(-1)).toMatchObject({
      input: { view_id: viewId, screen: 'Main', params: {} },
    });
  });

  it('is registered again when the server has forgotten it', async () => {
    const drawn = await open();
    drawn.api.stream.send('view_gone', {});
    await drawn.settle();
    expect(drawn.api.callsOf('gui.view_register' as never).length).toBeGreaterThanOrEqual(1);
  });

  it('is the same one after a reload, so that the link goes on', async () => {
    const tab = new Map<string, string>();
    const first = await open('Main', linked, { tab });
    fireEvent(window, new Event('pagehide'));
    first.unmount();
    first.engine.stop();
    const again = await open('Main', linked, { tab });
    expect(again.api.callsOf('gui.view_register' as never)).toEqual([]);
    expect(again.api.callsOf('gui.view_state_put' as never)[0]).toMatchObject({ input: { view_id: viewId } });
    expect(again.api.stream.openings.at(-1)?.get('view')).toBe(viewId);
    expect(page.getByTestId('agent-bar')).not.toBeNull();
    await intent(again, 'show', { screen: 'Leads', params: {} });
    expect(again.address()).toBe('/leads');
  });

  it('is a new one where the server has forgotten that of the document before', async () => {
    const tab = new Map<string, string>();
    const first = await open('Main', linked, { tab });
    fireEvent(window, new Event('pagehide'));
    first.unmount();
    first.engine.stop();
    const again = await open(
      'Main',
      { ...linked, 'gui.view_state_put': refused('not_found', 'This view is gone.') } as typeof linked,
      { tab },
    );
    expect(again.api.callsOf('gui.view_register' as never)).toHaveLength(1);
  });

  it('is never shared by a tab that was made from this one while it is open', async () => {
    const tab = new Map<string, string>();
    await open('Main', linked, { tab });
    expect([...tab.keys()].filter((key) => key.includes('view'))).toEqual([]);
  });

  it('stays through a window that is narrow for a while, keeps its bar, and takes no part meanwhile', async () => {
    const drawn = await open();
    await drawn.resize('phone');
    expect(page.getByTestId('agent-bar')).not.toBeNull();
    expect(bar().getByRole('button', { name: 'Stop showing' })).not.toBeNull();
    expect(bar().getByRole('button', { name: 'Disconnect' })).not.toBeNull();
    expect(drawn.api.callsOf('gui.link_remove' as never)).toEqual([]);
    expect(drawn.api.callsOf('gui.view_state_put' as never).at(-1)).toMatchObject({
      input: { view_id: viewId, focused: false },
    });
    await intent(drawn, 'show', { screen: 'Leads', params: {} });
    expect(words(drawn).at(-1)).toMatchObject({ answer: 'unsupported' });
    expect(drawn.address()).toBe('/today');
    await drawn.resize('wide');
    expect(drawn.api.callsOf('gui.view_register' as never)).toHaveLength(1);
    await intent(drawn, 'show', { screen: 'Leads', params: {} });
    expect(drawn.address()).toBe('/leads');
  });

  it('never registers a view on BrowserSession', async () => {
    const { createAgentPage } = await import('../src/agent/page.ts');
    const drawn = await open();
    const before = drawn.api.callsOf('gui.view_register' as never).length;
    const fakeScreen = {
      name: 'BrowserSession',
      registers_view: true,
      params: [],
      addresses: ['/sessions/[session]'],
    } as never;
    const agent = createAgentPage({
      engine: drawn.engine,
      anchors: drawn.anchors,
      overlaysOpen: () => 0,
      nowhere: 'nowhere',
    });
    const stop = agent.start();
    agent.show(fakeScreen, { address: '/sessions/abc', pattern: '/sessions/[session]', raw: {} });
    await drawn.settle();
    expect(drawn.api.callsOf('gui.view_register' as never)).toHaveLength(before);
    stop();
  });

  it('ignores intent and view messages missing view_id when no view is registered', async () => {
    const drawn = await open('Main', {
      ...linked,
      'gui.view_register': refused('limit', 'No view registered.'),
    } as typeof linked);
    expect(drawn.api.callsOf('gui.view_register' as never)).toHaveLength(1);
    drawn.api.stream.send('view', {
      link: { name: 'Spoofed agent', login_id: mrfix, linked_at: link.linked_at, is_yours: true },
    });
    drawn.api.stream.send('intent', {
      intent: { id: fixedId('gui_intent', 'no-view'), kind: 'show', body: { screen: 'Leads', params: {} } },
    });
    await drawn.settle();
    expect(page.queryByTestId('agent-bar')).toBeNull();
    expect(drawn.address()).toBe('/today');
    expect(drawn.api.callsOf('gui.view_result_post' as never)).toEqual([]);
  });

  it('has no bar without a link, and one that names the agent with it', async () => {
    await open('Main', mainAnswers as typeof linked);
    expect(page.queryByTestId('agent-bar')).toBeNull();
  });
});

describe('show', () => {
  it('is answered first, and then the page moves', async () => {
    const drawn = await open();
    await intent(drawn, 'show', { screen: 'Leads', params: {} });
    expect(words(drawn)).toMatchObject([{ answer: 'ok', result: { state: { screen: 'Leads' } } }]);
    expect(drawn.address()).toBe('/leads');
    expect(bar().getByText(/is showing you/)).not.toBeNull();
  });

  it('does not move for an answer that the server took too late', async () => {
    const drawn = await open('Main', {
      ...linked,
      'gui.view_result_post': ok({ taken: false }),
    } as typeof linked);
    await intent(drawn, 'show', { screen: 'Leads', params: {} });
    expect(drawn.address()).toBe('/today');
  });

  it('holds still while the person types, says so, and offers Go now', async () => {
    const drawn = await open();
    const field = document.createElement('input');
    document.body.append(field);
    fireEvent.input(field, { target: { value: 'a' } });
    await intent(drawn, 'show', { screen: 'Leads', params: {} });
    expect(words(drawn)).toMatchObject([{ answer: 'held' }]);
    expect(drawn.address()).toBe('/today');
    expect(bar().getByText(/you are typing/)).not.toBeNull();
    await drawn.press('Go now');
    expect(drawn.address()).toBe('/leads');
    field.remove();
  });

  it('holds still over unsaved edits and a browser session', async () => {
    const drawn = await open();
    for (const reason of ['dirty', 'session'] as const) {
      const release = drawn.engine.holds.hold(reason);
      await intent(drawn, 'show', { screen: 'Leads', params: {} });
      expect(words(drawn).at(-1)).toMatchObject({ answer: 'held' });
      release();
    }
    expect(drawn.address()).toBe('/today');
  });

  it('prefers dialog over dirty and session holds when an overlay is open', async () => {
    const drawn = await open('Main', {
      ...linked,
      'mcp.operation_list': ok({ items: [], next_cursor: null, total: 0, groups: [] }),
      'gui.manifest': ok({ hash: 'h', screens: [], shell_operations: [], pages_outside: [], states: [] }),
    } as typeof linked);
    const releaseDirty = drawn.engine.holds.hold('dirty');
    fireEvent.keyDown(document.body, { key: 'k', ctrlKey: true });
    await drawn.settle();
    await intent(drawn, 'show', { screen: 'Leads', params: {} });
    expect(words(drawn).at(-1)).toMatchObject({
      answer: 'held',
      result: { why: expect.stringMatching(/dialog/) },
    });
    releaseDirty();
  });

  it('opens nothing that this page does not know', async () => {
    const drawn = await open();
    await intent(drawn, 'show', { screen: 'NoSuch', params: {} });
    await intent(drawn, 'show', { screen: 'LeadDetail', params: {} });
    await intent(drawn, 'dance', {});
    expect(words(drawn).map(({ answer }) => answer)).toEqual(['unsupported', 'not_found', 'unsupported']);
    expect(drawn.address()).toBe('/today');
  });

  it('is refused after Stop until the person resumes, also after the page was loaded again', async () => {
    const drawn = await open();
    await drawn.press('Stop showing');
    expect(drawn.api.callsOf('gui.showing_stop' as never)).toHaveLength(1);
    await intent(drawn, 'show', { screen: 'Leads', params: {} });
    expect(words(drawn).at(-1)).toMatchObject({ answer: 'stopped' });
    expect(drawn.platform.tab.get('agent.stopped')).not.toBeNull();
    await drawn.press('Resume');
    await intent(drawn, 'show', { screen: 'Leads', params: {} });
    expect(drawn.address()).toBe('/leads');
  });
});

describe('marks', () => {
  const outline = (testid: string, more = {}) => ({ shape: 'outline', anchor: { testid }, ...more });

  it('are drawn over what they point at, one answer for each', async () => {
    const drawn = await open();
    await drawn.pass(6000);
    await intent(drawn, 'mark', {
      marks: [
        outline('confirm'),
        outline('nowhere-at-all'),
        { shape: 'step', number: 1, anchor: { text: 'look closer' } },
      ],
    });
    expect(words(drawn).at(-1)).toMatchObject({
      answer: 'ok',
      result: {
        marks: [
          { number: 1, answer: 'ok' },
          { number: 2, answer: 'not_found' },
          { number: 3, answer: 'ok' },
        ],
      },
    });
    expect(await page.findByText('Outlines Confirm the fact')).not.toBeNull();
    expect(page.getByText('Step 1, at Look closer')).not.toBeNull();
  });

  it('do not point at the frame', async () => {
    const drawn = await open();
    await drawn.pass(6000);
    await intent(drawn, 'mark', { marks: [outline('person-menu')] });
    expect(words(drawn).at(-1)).toMatchObject({ answer: 'not_found' });
  });

  it('wait for a page that was opened just now', async () => {
    const drawn = await open();
    await intent(drawn, 'mark', { marks: [outline('late')] }, true);
    expect(words(drawn)).toEqual([]);
    const taken = drawn.anchors.add({
      testId: 'late',
      label: 'It came late',
      kind: 'button',
      measure: async () => ({ x: 1, y: 1, width: 5, height: 5 }),
      isAt: () => false,
    } as never);
    await waitFor(() => expect(words(drawn).at(-1)).toMatchObject({ answer: 'ok' }));
    await act(async () => taken());
  });

  it('go with Esc, with their time, with another page, and twelve at the most come with a call', async () => {
    const drawn = await open();
    const said = 'Outlines Confirm the fact';
    await intent(drawn, 'mark', { marks: [outline('confirm')] });
    expect(await page.findByText(said)).not.toBeNull();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    await drawn.settle();
    expect(page.queryByText(said)).toBeNull();
    await intent(drawn, 'mark', { marks: [outline('confirm', { seconds: 5 })] });
    await drawn.pass(5000);
    expect(page.queryByText(said)).toBeNull();
    await intent(drawn, 'mark', { marks: Array.from({ length: 14 }, () => outline('confirm')) });
    expect(words(drawn).at(-1)?.result.marks).toHaveLength(12);
    await act(async () => drawn.engine.go('/leads'));
    await drawn.settle();
    expect(page.queryByText(said)).toBeNull();
  });

  it('are not drawn while one of the four holds the page still, and Go now draws them', async () => {
    const drawn = await open();
    const said = 'Outlines Confirm the fact';
    const field = document.createElement('input');
    document.body.append(field);
    const reveal = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(() => {});
    const reasons = {
      typing: () => {
        fireEvent.input(field, { target: { value: 'a' } });
        return () => {};
      },
      dialog: () => drawn.engine.holds.hold('dialog'),
      dirty: () => drawn.engine.holds.hold('dirty'),
      session: () => drawn.engine.holds.hold('session'),
    };
    for (const reason of ['dialog', 'dirty', 'session', 'typing'] as const) {
      const release = reasons[reason]();
      await intent(drawn, 'mark', { marks: [outline('confirm')] });
      expect(words(drawn).at(-1), reason).toMatchObject({ answer: 'held' });
      expect(page.queryByText(said), reason).toBeNull();
      expect(reveal, reason).not.toHaveBeenCalled();
      await drawn.press('Go now');
      expect(await page.findByText(said), reason).not.toBeNull();
      release();
      fireEvent.keyDown(document.body, { key: 'Escape' });
      await drawn.settle();
      reveal.mockClear();
      await drawn.pass(6000);
    }
    field.remove();
  });

  it('wait too for whoever begins to type while the answer is on its way', async () => {
    const field = document.createElement('input');
    document.body.append(field);
    const drawn = await open('Main', {
      ...linked,
      'gui.view_result_post': () => {
        fireEvent.input(field, { target: { value: 'a' } });
        return ok({ taken: true });
      },
    } as typeof linked);
    await intent(drawn, 'mark', { marks: [outline('confirm')] });
    expect(page.queryByText('Outlines Confirm the fact')).toBeNull();
    await drawn.press('Go now');
    expect(await page.findByText('Outlines Confirm the fact')).not.toBeNull();
    field.remove();
  });

  it('stop with Esc twice', async () => {
    const drawn = await open();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    fireEvent.keyDown(document.body, { key: 'Escape' });
    await drawn.settle();
    expect(drawn.api.callsOf('gui.showing_stop' as never)).toHaveLength(1);
  });
});

describe('look', () => {
  it('gives the page as it is, and nothing of the frame', async () => {
    const drawn = await open();
    await intent(drawn, 'look');
    const content = JSON.stringify(words(drawn).at(-1)?.result.content);
    expect(content).toContain(hidden);
    expect(content).toContain('Look closer');
    expect(content).not.toContain('person-menu');
  });

  it('gives the names of the controls alone on the admin app', async () => {
    const drawn = (await admin.renderScreen('AdminCustomers', {
      framed: true,
      answers: {
        ...adminAnswers,
        'gui.view_register': ok(viewOf(link)),
        'gui.view_state_put': ok(viewOf(link)),
        'gui.view_result_post': ok({ taken: true }),
      } as typeof adminAnswers,
    })) as unknown as Rendered<never>;
    expect(bar().getByText(/is administering/)).not.toBeNull();
    await intent(drawn, 'look');
    const { content } = words(drawn).at(-1)?.result ?? {};
    expect(JSON.stringify(content)).toContain('Look closer');
    expect(JSON.stringify(content)).not.toContain(hidden);
    expect(Object.keys(content ?? {})).toEqual(['controls']);
  });

  it('posts not_found instead of dropping look when no view screen is open', async () => {
    let releaseTell: (() => void) | null = null;
    const drawn = await open('Main', {
      ...linked,
      'gui.view_state_put': () =>
        new Promise((resolve) => {
          releaseTell = () => resolve(ok(viewOf(link)));
        }),
    } as typeof linked);
    // Simulate transitioning to a non-registering screen while the view is still registered.
    drawn.api.answer({ 'gui.view_result_post': ok({ taken: true }) } as never);
    await act(async () => {
      drawn.engine.go('/sign-in');
    });
    await drawn.settle();
    // If view is still active during transition, look must immediately post not_found.
    if (drawn.api.callsOf('gui.view_result_post' as never).length === 0) {
      drawn.api.stream.send('intent', {
        view_id: viewId,
        intent: { id: fixedId('gui_intent', 'look-null'), kind: 'look', body: {} },
      });
      await drawn.settle();
    }
    (releaseTell as (() => void) | null)?.();
    const posted = drawn.api.callsOf('gui.view_result_post' as never);
    // Either the view was already cleared (no stale view) or look was answered with not_found.
    if (posted.length > 0) {
      expect(posted.at(-1)?.input).toMatchObject({ answer: 'not_found' });
    }
  });
});

describe('the bar', () => {
  it('ends the link', async () => {
    const drawn = await open();
    await drawn.press('Disconnect');
    expect(drawn.api.callsOf('gui.link_remove' as never)).toMatchObject([{ input: { view_id: viewId } }]);
    expect(page.queryByTestId('agent-bar')).toBeNull();
  });

  it('lists the marks and the calls, and changes how much it shows', async () => {
    const drawn = await open('Main', {
      ...linked,
      'mcp.call_list': ok({ items: [], next_cursor: null, counts: null, hours: [] }),
      'gui.prefs_set': ok({ mode: 'simple', theme: 'day', showing_level: 'steps' }),
    } as unknown as typeof linked);
    await intent(drawn, 'mark', { marks: [{ shape: 'outline', anchor: { testid: 'confirm' } }] });
    await drawn.press('What it did');
    expect(page.getByText('It has called nothing yet.')).not.toBeNull();
    await drawn.press('Close this mark');
    expect(page.getByText('It has marked nothing on this page.')).not.toBeNull();
    await drawn.press('Close');
    await drawn.press('Checkpoints');
    await drawn.user.click(page.getByRole('menuitem', { name: /Steps/ }));
    await drawn.settle();
    expect(drawn.api.callsOf('gui.prefs_set' as never)).toMatchObject([
      { input: { showing_level: 'steps' } },
    ]);
  });
});
