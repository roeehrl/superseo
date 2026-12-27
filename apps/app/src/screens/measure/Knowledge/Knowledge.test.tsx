import {
  knowledgeItemSchema,
  knowledgeRowSchema,
  knowledgeUseSchema,
} from '@superseo/api-contract/ops/main/knowledge';
import { productRowSchema } from '@superseo/api-contract/ops/main/product';
import { type Answers, away, broken, fixedId, ok, refused, stuck } from '@superseo/screens/testing';
import { fireEvent, screen as page, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { record, sample } from '../../daily/ApprovalDetail/sample.ts';
import { conformsToList, renderScreen } from '../../testing.generated.ts';

const mrfixId = fixedId('product', 'mrfix');
const itemId = fixedId('knowledge', 'review_directories');
const useId = fixedId('plan_item', 'listing');

const mrfixRow = record(productRowSchema, {
  id: mrfixId,
  key: 'mrfix',
  name: 'MrFix',
  type: 'business_platform',
  state: 'planned',
});

const itemRow = record(knowledgeRowSchema, {
  id: itemId,
  version: 2,
  kind: 'tactic',
  surface: 'answers',
  product_types: ['business_platform'],
  state: 'live',
  title: 'Be on the pages engines cite for your category',
  summary: 'Find the pages engines cite and request inclusion.',
  evidence_strength: 'measured',
  confidence: 'high',
  sources: 1,
  last_verified_at: '2027-01-09T02:00:00.000Z',
  verify_due_at: '2027-04-09T02:00:00.000Z',
  stale: false,
  change: { how: 'verified', at: '2027-01-09T02:00:00.000Z', fields: [] },
  fits_your_products: true,
  used_by: { plan_items: 1, lessons: 0 },
  say: [
    {
      id: fixedId('say', '1'),
      kind: 'pin',
      product: null,
      reason: 'Where MrFix is missing.',
      set_by: null,
      set_at: '2027-01-06T12:00:00.000Z',
    },
  ],
});

const itemDetail = record(knowledgeItemSchema, {
  ...itemRow,
  statement: 'Engines cite retrieved pages for best-of queries.',
  works_when: 'A few pages supply most citations.',
  fails_when: 'The page sells listings.',
  mechanism: 'Retrieval drives citations.',
  mechanism_check: 'Check cited pages after 14 days.',
  sources: [
    {
      url: 'https://example.org/study',
      publisher: 'Example Research',
      source_kind: 'measured',
      source_date: '2026-10-01',
      read_on: '2027-01-09',
      opened: true,
      quoted_as: 'src_0',
    },
  ],
  retired: null,
  results: 'several_organizations',
  support: { supports: 4, contradicts: 0 },
  playbook: null,
  versions: [
    {
      version: 2,
      at: '2027-01-09T02:00:00.000Z',
      came_from: 'research',
      changes: [],
      content: { title: 'Be on the pages engines cite for your category' },
    },
    {
      version: 1,
      at: '2026-11-02T02:00:00.000Z',
      came_from: 'start',
      changes: [],
      content: { title: 'Be listed on review directories' },
    },
  ],
});

const answers: Answers<'main'> = {
  'product.list': ok(sample('product.list', { items: [mrfixRow], next_cursor: null })),
  'knowledge.list': ok(
    sample('knowledge.list', {
      items: [itemRow],
      next_cursor: null,
      numbers: {
        total: 1,
        for_your_products: 1,
        pinned: 1,
        vetoed: 0,
        by_evidence: {
          documented: 0,
          measured: 1,
          vendor_published: 0,
          practitioner: 0,
          own_results: 0,
        },
        verified_in_90_days: 1,
        stale: 0,
      },
    }),
  ),
  'knowledge.get': ok(itemDetail, {
    outside: [
      {
        from: 'Example Research',
        source: 'src_0',
        read_at: '2027-01-09T02:00:00.000Z',
        text: 'Retrieved pages explain most citations.',
      },
    ],
  }),
  'knowledge.used_by': ok(
    sample('knowledge.used_by', {
      items: [
        record(knowledgeUseSchema, {
          kind: 'plan_item',
          id: useId,
          title: 'Request review directory listing',
          product: { id: mrfixId, name: 'MrFix' },
          state: 'accepted',
          route: 'browser',
          campaign: null,
          created_at: '2027-01-05T09:00:00.000Z',
        }),
      ],
      next_cursor: null,
    }),
  ),
};

describe('Knowledge', () => {
  conformsToList('Knowledge', {
    params: { item: itemId },
    answers,
  });

  it('shows tactics table, outside source quote, used-by items, and compare modal', async () => {
    await renderScreen('Knowledge', { params: { item: itemId }, answers });
    expect(await page.findByRole('heading', { level: 1, name: /1 tactic/i })).toBeTruthy();
    expect(page.getByText('Retrieved pages explain most citations.')).toBeTruthy();
    expect(page.getByText('Request review directory listing')).toBeTruthy();
    fireEvent.click(page.getByTestId('compare'));
    expect(await page.findByText('Compare versions')).toBeTruthy();
  });

  it('calls knowledge.search when query param q is set', async () => {
    const drawn = await renderScreen('Knowledge', {
      params: { q: 'cited' },
      answers: {
        ...answers,
        'knowledge.search': ok({
          items: [
            {
              ...itemRow,
              key: null,
              statement: 'Engines cite retrieved pages.',
              works_when: 'Always',
              fails_when: 'Never',
              pinned: true,
            },
          ],
          searched_by: 'meaning',
        }),
      },
    });
    expect(await page.findByText('Matched by meaning.')).toBeTruthy();
    expect(drawn.api.callsOf('knowledge.search')[0]?.input).toMatchObject({ words: 'cited' });
  });

  it('pins, vetoes, and clears say for admin', async () => {
    const drawn = await renderScreen('Knowledge', {
      params: { item: itemId },
      answers: {
        ...answers,
        'knowledge.pin': ok(sample('knowledge.pin', { knowledge_item_id: itemId, say: itemRow.say })),
        'knowledge.veto': ok(sample('knowledge.veto', { knowledge_item_id: itemId, say: [] })),
        'knowledge.clear': ok(sample('knowledge.clear', { knowledge_item_id: itemId, say: [] })),
      },
    });
    fireEvent.click(await page.findByTestId('pin'));
    await waitFor(() => {
      expect(drawn.api.callsOf('knowledge.pin')).toHaveLength(1);
    });
    fireEvent.click(page.getByTestId('clear-say'));
    await waitFor(() => {
      expect(drawn.api.callsOf('knowledge.clear')).toHaveLength(1);
    });
    fireEvent.click(page.getByTestId('veto'));
    fireEvent.change(await page.findByTestId('field-veto-reason'), {
      target: { value: 'Not relevant here' },
    });
    fireEvent.click(page.getByTestId('veto-submit'));
    await waitFor(() => {
      expect(drawn.api.callsOf('knowledge.veto')).toHaveLength(1);
    });
    expect(drawn.api.callsOf('knowledge.veto')[0]?.input).toEqual({
      knowledge_item_id: itemId,
      reason: 'Not relevant here',
    });
  });

  it('handles loading state', async () => {
    await renderScreen('Knowledge', {
      params: {},
      answers: { ...answers, 'knowledge.list': stuck },
    });
    expect(await page.findByRole('heading', { level: 1 })).toBeTruthy();
  });

  it('handles empty state', async () => {
    await renderScreen('Knowledge', {
      params: {},
      answers: {
        ...answers,
        'knowledge.list': ok(
          sample('knowledge.list', {
            items: [],
            next_cursor: null,
            numbers: {
              total: 0,
              for_your_products: 0,
              pinned: 0,
              vetoed: 0,
              by_evidence: {
                documented: 0,
                measured: 0,
                vendor_published: 0,
                practitioner: 0,
                own_results: 0,
              },
              verified_in_90_days: 0,
              stale: 0,
            },
          }),
        ),
      },
    });
    expect(await page.findByText(/No tactics match these filters/i)).toBeTruthy();
  });

  it('handles refused state', async () => {
    await renderScreen('Knowledge', {
      params: {},
      answers: {
        ...answers,
        'knowledge.list': refused('not_found', 'Knowledge unavailable.'),
      },
    });
    expect((await page.findAllByText('Knowledge unavailable.')).length).toBeGreaterThan(0);
  });

  it('handles broken state', async () => {
    await renderScreen('Knowledge', {
      params: {},
      answers: { ...answers, 'knowledge.list': broken },
    });
    expect(await page.findByRole('heading', { level: 1 })).toBeTruthy();
  });

  it('handles offline state', async () => {
    await renderScreen('Knowledge', {
      params: {},
      answers: { ...answers, 'knowledge.list': away },
    });
    expect(await page.findByRole('heading', { level: 1 })).toBeTruthy();
  });

  it('refetches on knowledge.changed event', async () => {
    const drawn = await renderScreen('Knowledge', { params: {}, answers });
    await page.findByRole('heading', { level: 1 });
    const before = drawn.api.callsOf('knowledge.list').length;
    await drawn.event('knowledge.changed', { kind: 'knowledge_items', id: itemId });
    await waitFor(() => {
      expect(drawn.api.callsOf('knowledge.list').length).toBeGreaterThan(before);
    });
  });

  it('shows item.results, mechanism, plan_item link with localized state, and own_results KPI (findings #14, #16, #22)', async () => {
    await renderScreen('Knowledge', {
      params: { item: itemId },
      answers: {
        ...answers,
        'knowledge.list': ok(
          sample('knowledge.list', {
            items: [itemRow],
            next_cursor: null,
            numbers: {
              total: 1,
              for_your_products: 1,
              pinned: 1,
              vetoed: 0,
              by_evidence: {
                documented: 0,
                measured: 1,
                vendor_published: 0,
                practitioner: 0,
                own_results: 2,
              },
              verified_in_90_days: 1,
              stale: 0,
            },
          }),
        ),
      },
    });
    expect(await page.findByText('Supported by results in several organizations')).toBeTruthy();
    expect(page.getByText('Retrieval drives citations.')).toBeTruthy();
    expect(page.getByText('Check cited pages after 14 days.')).toBeTruthy();
    expect(page.getByText('Accepted')).toBeTruthy();
    expect(page.getByText(/2 own results/i)).toBeTruthy();
    const planLink = page.getByRole('link', { name: 'Plan item' });
    expect(planLink.getAttribute('href')).toContain('/p/mrfix/');
    expect(planLink.getAttribute('href')).toContain(useId);
  });

  it('anchors changed_since to clock, not hardcoded 2026-12-13 (finding #7)', async () => {
    const drawn = await renderScreen('Knowledge', { params: {}, answers });
    await page.findByRole('heading', { level: 1 });
    const changedCall = drawn.api
      .callsOf('knowledge.list')
      .find((c) => typeof (c.input as { changed_since?: string }).changed_since === 'string');
    expect(changedCall).toBeTruthy();
    const expected = new Date(
      Date.parse(`${drawn.clock.now().toISOString().slice(0, 10)}T00:00:00.000Z`) - 30 * 24 * 60 * 60 * 1000,
    ).toISOString();
    expect((changedCall?.input as { changed_since?: string } | undefined)?.changed_since).toBe(expected);
  });

  it('shows Admin-required note on org scope for Viewer (finding #15)', async () => {
    await renderScreen('Knowledge', {
      params: { item: itemId },
      person: 'viewer',
      answers,
    });
    expect(await page.findByTestId('say-role-note')).toBeTruthy();
    expect(page.getAllByText('Needs an Admin to change organization-wide say.').length).toBeGreaterThan(0);
  });

  it('holds dialog and shows localized field labels in CompareModal (findings #4, #13)', async () => {
    const drawn = await renderScreen('Knowledge', {
      params: { item: itemId },
      answers: {
        ...answers,
        'knowledge.get': ok({
          ...itemDetail,
          versions: [
            {
              version: 2,
              at: '2027-01-09T02:00:00.000Z',
              came_from: 'research',
              changes: [{ field: 'works_when', before: 'Old', after: 'New' }],
              content: { title: 'V2 Title', works_when: 'New condition' },
            },
            {
              version: 1,
              at: '2026-11-02T02:00:00.000Z',
              came_from: 'start',
              changes: [],
              content: { title: 'V1 Title', works_when: 'Old condition' },
            },
          ],
        }),
      },
    });
    fireEvent.click(await page.findByTestId('compare'));
    expect(drawn.engine.holds.has('dialog')).toBe(true);
    expect(await page.findByText('Compare versions')).toBeTruthy();
    expect(page.getAllByText('When it works').length).toBeGreaterThan(0);
    expect(page.queryByText('works_when')).toBeNull();
    fireEvent.click(page.getAllByRole('button', { name: 'Close' })[0] as HTMLElement);
    await waitFor(() => {
      expect(drawn.engine.holds.has('dialog')).toBe(false);
    });
  });

  it('shows Clear search action on empty search results (finding #21)', async () => {
    await renderScreen('Knowledge', {
      params: { q: 'nonexistent' },
      answers: {
        ...answers,
        'knowledge.search': ok({ items: [], searched_by: 'words' }),
      },
    });
    expect(await page.findByTestId('search-empty')).toBeTruthy();
    expect(page.getAllByRole('button', { name: 'Clear search' }).length).toBeGreaterThan(0);
  });
});
