/** Tests for the system-wide Companion Chat UI, launcher, docking, persistence, and live context snapshot. */
import { act, fireEvent, screen as page, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import {
  clearCompanionFocus,
  openCompanion,
  rememberCompanionProduct,
  resetCompanionStore,
  setCompanionThread,
  useCompanionHost,
} from '../src/companion/index.ts';
import { ok } from '../src/testing/index.ts';
import { main, mainAnswers, pages } from './frames.tsx';

afterEach(() => {
  resetCompanionStore();
  delete pages.Main;
  delete pages.Chats;
  delete pages.Onboard4Plan;
});

describe('Companion shell UI', () => {
  it('shows the launcher in MainFrame, opens in-place, auto-opens a thread, and sends live context', async () => {
    const drawn = await main.renderScreen('Main', {
      framed: true,
      answers: {
        ...mainAnswers,
        'chat.thread_list': ok({ items: [], next_cursor: null }),
        'chat.thread_open': ok({
          thread_id: '00000000-0000-4000-8000-000000000101',
          title: '',
          agent: { id: null, type: 'orchestrator', name: 'Orchestrator' },
          product_id: null,
          anchor: null,
          joined: false,
          message_id: null,
        }),
        'chat.send': ok({
          thread_id: '00000000-0000-4000-8000-000000000101',
          message_id: '00000000-0000-4000-8000-000000000102',
          run_id: '00000000-0000-4000-8000-000000000103',
          sent_at: '2026-12-31T10:00:00.000Z',
        }),
        'chat.thread_get': ok({
          id: '00000000-0000-4000-8000-000000000101',
          title: 'What needs attention?',
          agent: { id: null, type: 'orchestrator', name: 'Orchestrator' },
          product: null,
          anchor: null,
          owner: null,
          is_mine: true,
          is_shared: false,
          opened_by_agent: false,
          answered_at: null,
          last_message: null,
          message_count: 1,
          is_summarized: false,
          created_at: '2026-12-31T10:00:00.000Z',
          last_at: '2026-12-31T10:00:00.000Z',
          archived_at: null,
          may_write: true,
          paused_by: null,
          messages: [
            {
              id: '00000000-0000-4000-8000-000000000102',
              author: 'person',
              by: null,
              run_id: '00000000-0000-4000-8000-000000000103',
              body: 'What needs attention?',
              refs: [],
              created_at: '2026-12-31T10:00:00.000Z',
            },
          ],
          runs: [],
          cost_micros: 0,
          loaded: { product: null, facts: 0, never_say: 0, reads: [] },
          notes: [],
        }),
      },
    });

    const launcher = await page.findByTestId('companion-launcher');
    fireEvent.click(launcher);
    expect(await page.findByTestId('companion-surface')).toBeTruthy();

    const composer = await page.findByTestId('companion-composer');
    fireEvent.change(composer, { target: { value: 'What needs attention?' } });
    fireEvent.click(await page.findByTestId('companion-send'));

    await waitFor(() => {
      expect(drawn.api.callsOf('chat.thread_open')).toHaveLength(1);
      expect(drawn.api.callsOf('chat.send')).toHaveLength(1);
    });
    expect(drawn.api.callsOf('chat.send')[0]?.input).toMatchObject({
      thread_id: '00000000-0000-4000-8000-000000000101',
      body: 'What needs attention?',
      context: { screen: 'Main' },
    });
  });

  it('hides the launcher and panel while Chats full-page screen is open', async () => {
    pages.Chats = () => {
      useCompanionHost('page', true);
      return null;
    };
    openCompanion();
    await main.renderScreen('Chats', {
      framed: true,
      answers: {
        ...mainAnswers,
        'chat.thread_list': ok({ items: [], next_cursor: null }),
      },
    });
    expect(page.queryByTestId('companion-launcher')).toBeNull();
    expect(page.queryByTestId('companion-surface')).toBeNull();
  });

  it('shows focused anchor chip and clears focus when requested', async () => {
    openCompanion({
      anchor: { kind: 'plan_item', id: '00000000-0000-4000-8000-000000000201', name: 'Submit to MacUpdate' },
    });
    await main.renderScreen('Main', {
      framed: true,
      answers: {
        ...mainAnswers,
        'chat.thread_list': ok({ items: [], next_cursor: null }),
      },
    });
    expect(await page.findByText(/Focused: Submit to MacUpdate/)).toBeTruthy();
    fireEvent.click(await page.findByTestId('companion-clear-focus'));
    await waitFor(() => {
      expect(page.queryByText(/Focused: Submit to MacUpdate/)).toBeNull();
    });
    clearCompanionFocus();
  });

  it('renders Markdown formatting cleanly in agent replies without raw syntax markers', async () => {
    const threadId = '00000000-0000-4000-8000-000000000301';
    openCompanion({ productId: null, threadId });
    await main.renderScreen('Main', {
      framed: true,
      answers: {
        ...mainAnswers,
        'chat.thread_list': ok({ items: [], next_cursor: null }),
        'chat.thread_get': ok({
          id: threadId,
          title: 'Markdown test',
          agent: { id: null, type: 'orchestrator', name: 'Orchestrator' },
          product: null,
          anchor: null,
          owner: null,
          is_mine: true,
          is_shared: false,
          opened_by_agent: false,
          answered_at: null,
          last_message: null,
          message_count: 1,
          is_summarized: false,
          created_at: '2026-12-31T10:00:00.000Z',
          last_at: '2026-12-31T10:00:00.000Z',
          archived_at: null,
          may_write: true,
          paused_by: null,
          messages: [
            {
              id: '00000000-0000-4000-8000-000000000302',
              author: 'agent',
              by: null,
              run_id: null,
              body: '### Summary\n\n- **Key item:** check `codonic.dev/apps/sauber`\n- Second line',
              refs: [],
              created_at: '2026-12-31T10:00:00.000Z',
            },
          ],
          runs: [],
          cost_micros: 0,
          loaded: { product: null, facts: 0, never_say: 0, reads: [] },
          notes: [],
        }),
      },
    });

    const surface = await page.findByTestId('companion-surface');
    expect(await page.findByText('Summary')).toBeTruthy();
    expect(await page.findByText('Key item:')).toBeTruthy();
    expect(await page.findByText('codonic.dev/apps/sauber')).toBeTruthy();
    const content = surface.textContent ?? '';
    expect(content).not.toContain('###');
    expect(content).not.toContain('**');
    expect(content).not.toContain('`');
  });

  it('keeps the active product conversation visible on org pages, updates In context, allows switching to Orchestrator, and clears stale focus on route change', async () => {
    const productId = '00000000-0000-4000-8000-000000000401';
    const threadId = '00000000-0000-4000-8000-000000000402';
    rememberCompanionProduct({ id: productId, key: 'sauber', name: 'Sauber' });
    setCompanionThread(`product:${productId}`, threadId);
    openCompanion({
      productId,
      threadId,
      anchor: {
        kind: 'plan_item',
        id: '00000000-0000-4000-8000-000000000403',
        name: 'Verify technical baseline',
      },
    });

    const drawn = await main.renderScreen('Main', {
      framed: true,
      address: '/p/sauber/setup/plan',
      answers: {
        ...mainAnswers,
        'chat.thread_list': ok({ items: [], next_cursor: null }),
        'chat.thread_get': ok({
          id: threadId,
          title: 'Sauber plan discussion',
          agent: { id: null, type: 'supervisor', name: 'Sauber supervisor' },
          product: { id: productId, key: 'sauber', name: 'Sauber' },
          anchor: null,
          owner: null,
          is_mine: true,
          is_shared: false,
          opened_by_agent: false,
          answered_at: null,
          last_message: null,
          message_count: 1,
          is_summarized: false,
          created_at: '2026-12-31T10:00:00.000Z',
          last_at: '2026-12-31T10:00:00.000Z',
          archived_at: null,
          may_write: true,
          paused_by: null,
          messages: [
            {
              id: '00000000-0000-4000-8000-000000000404',
              author: 'agent',
              by: null,
              run_id: null,
              body: 'Here is why I proposed this item.',
              refs: [],
              created_at: '2026-12-31T10:00:00.000Z',
            },
          ],
          runs: [],
          cost_micros: 0,
          loaded: { product: null, facts: 0, never_say: 0, reads: [] },
          notes: [],
        }),
      },
    });

    expect(await page.findByText(/Focused: Verify technical baseline/)).toBeTruthy();
    expect(await page.findByText('Here is why I proposed this item.')).toBeTruthy();

    await act(async () => drawn.engine.go('/today'));
    await drawn.settle();

    expect(await page.findByText('Here is why I proposed this item.')).toBeTruthy();
    expect((await page.findByTestId('companion-context')).textContent).toBe('In context: Today');
    await waitFor(() => {
      expect(page.queryByText(/Focused: Verify technical baseline/)).toBeNull();
    });

    fireEvent.click(await page.findByTestId('companion-switch-orchestrator'));
    await waitFor(() => {
      expect(page.queryByText('Here is why I proposed this item.')).toBeNull();
      expect(page.getByText('Ask about anything on this screen.')).toBeTruthy();
    });
  });
});
