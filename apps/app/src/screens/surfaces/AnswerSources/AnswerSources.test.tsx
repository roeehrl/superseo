import { planItemSchema } from '@superseo/api-contract/ops/main/plan';
import { productRowSchema } from '@superseo/api-contract/ops/main/product';
import { citedSourceSchema, sampleShareSchema } from '@superseo/api-contract/ops/main/sample';
import { findingSchema } from '@superseo/api-contract/ops/main/source';
import { listingSchema } from '@superseo/api-contract/ops/main/venue';
import { type Answers, away, broken, fixedId, ok, refused, stuck } from '@superseo/screens/testing';
import { fireEvent, screen as page, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { record, sample } from '../../daily/ApprovalDetail/sample.ts';
import { conformsToList, renderScreen } from '../../testing.generated.ts';

const mrfix = fixedId('product', 'mrfix');
const sourceId = fixedId('cited_source', '1');
const listingId = fixedId('listing', '1');
const itemId = fixedId('plan_item', 'src1');

const mrfixRow = record(productRowSchema, {
  id: mrfix,
  key: 'mrfix',
  name: 'MrFix',
  type: 'business_platform',
  state: 'planned',
  paused: false,
  one_line: 'Second reader for plan sets.',
});

const answers: Answers<'main'> = {
  'product.list': ok(sample('product.list', { items: [mrfixRow], next_cursor: null })),
  'sample.source_list': ok(
    sample('sample.source_list', {
      items: [
        record(citedSourceSchema, {
          id: sourceId,
          product_id: mrfix,
          host: 'aec-reviews.example',
          names_us: 'no',
          is_gap: true,
          value: 0.3,
          count: 30,
          base: 100,
        }),
      ],
      summary: {
        answers: 100,
        searched: 70,
        from_memory: 30,
        citations: 140,
        sources: 9,
        naming_us: 3,
        answers_naming_us: { count: 22, base: 100, value: 0.22, low: 0.15, high: 0.3, state: 'ok' },
        own: [],
        unsorted: 0,
      },
      next_cursor: null,
    }),
    {
      outside: [
        {
          from: 'aec-reviews.example',
          source: `cited_source:${sourceId}`,
          read_at: '2027-01-12T08:00:00.000Z',
          text: 'Top drawing checking tools for studios',
        },
      ],
    },
  ),
  'venue.listing_list': ok(
    sample('venue.listing_list', {
      items: [
        {
          ...record(listingSchema, {
            id: listingId,
            product_id: mrfix,
            venue: {
              id: fixedId('venue', '1'),
              name: 'AEC Directory',
              network: 'directory',
              community: null,
            },
            facts: [{ field: 'price', against: 'differs', fact: null }],
          }),
          rule: 'Requires live pricing page.',
          gate: null,
        },
      ],
      next_cursor: null,
    }),
    {
      outside: [
        {
          from: 'AEC Directory',
          source: `venue_listing:${listingId}#price`,
          read_at: '2027-01-12T08:00:00.000Z',
          text: '$49/month',
        },
      ],
    },
  ),
  'sample.share': ok(
    sample('sample.share', {
      items: [
        record(sampleShareSchema, {
          product_id: mrfix,
          engine: null,
          mechanisms: [
            {
              key: 'searched_and_cites_us',
              of_answers: 0.2,
              count: 20,
              base: 100,
              value: 0.2,
              low: 0.12,
              high: 0.28,
              state: 'ok',
            },
            {
              key: 'from_memory',
              of_answers: 0.3,
              count: 30,
              base: 100,
              value: 0.3,
              low: 0.21,
              high: 0.39,
              state: 'ok',
            },
          ],
        }),
      ],
    }),
  ),
  'source.audit_get': ok(
    sample('source.audit_get', { audit: null, findings: [], findings_total: 0, speed: [] }),
  ),
  'source.finding_list': ok(
    sample('source.finding_list', {
      items: [
        record(findingSchema, {
          id: fixedId('finding', 'crawler'),
          engine: 'answers',
          check: 'gptbot',
          result: 'fail',
          what: 'GPTBot is blocked in robots.txt.',
        }),
      ],
      next_cursor: null,
    }),
  ),
  'plan.get': ok(
    sample('plan.get', {
      product_id: mrfix,
      counts: {
        by_state: { proposed: 1, accepted: 0, running: 0, done: 0, disputed: 0, withdrawn: 0 },
        by_surface: [],
      },
      items: [
        record(planItemSchema, {
          id: itemId,
          product_id: mrfix,
          title: 'Submit listing to AEC Directory',
          reason: 'Closes top citation gap.',
          surface: 'answers',
          state: 'proposed',
          route: 'by_hand',
          text_tier: 'draft_ok',
        }),
      ],
      left_out: [{ what: 'Paid listicle placement', why: 'Not supported by evidence.' }],
    }),
  ),
};

describe('AnswerSources', () => {
  conformsToList('AnswerSources', {
    params: { product: 'mrfix' },
    answers,
  });

  it('shows cited sources, listings, mechanisms, crawlers, and left-out tactics', async () => {
    await renderScreen('AnswerSources', { params: { product: 'mrfix' }, answers });
    expect(await page.findByRole('heading', { level: 1, name: /9 cited sources/i })).toBeTruthy();
    expect(page.getByText('Top drawing checking tools for studios')).toBeTruthy();
    expect(page.getByText('AEC Directory')).toBeTruthy();
    expect(page.getByText('$49/month')).toBeTruthy();
    expect(page.getByText('gptbot')).toBeTruthy();
    expect(page.getByText('Paid listicle placement')).toBeTruthy();
  });

  it('queues a source re-read', async () => {
    const drawn = await renderScreen('AnswerSources', {
      params: { product: 'mrfix' },
      answers: {
        ...answers,
        'sample.source_check': ok(sample('sample.source_check', { source_id: sourceId, reading: 'queued' })),
      },
    });
    fireEvent.click(await page.findByTestId(`source-check-${sourceId}`));
    await waitFor(() => {
      expect(drawn.api.callsOf('sample.source_check')).toHaveLength(1);
    });
  });

  it('disables export for viewers', async () => {
    await renderScreen('AnswerSources', {
      params: { product: 'mrfix' },
      person: 'viewer',
      answers,
    });
    const exportBtn = await page.findByTestId('export-sources');
    expect(exportBtn.getAttribute('aria-disabled')).toBe('true');
  });

  it('handles loading state', async () => {
    await renderScreen('AnswerSources', {
      params: { product: 'mrfix' },
      answers: { ...answers, 'sample.source_list': stuck },
    });
    expect(await page.findByRole('heading', { level: 1 })).toBeTruthy();
  });

  it('handles empty state', async () => {
    await renderScreen('AnswerSources', {
      params: { product: 'mrfix' },
      answers: {
        ...answers,
        'sample.source_list': ok(sample('sample.source_list', { items: [], next_cursor: null })),
      },
    });
    expect(await page.findByText('No cited sources in this window yet.')).toBeTruthy();
  });

  it('handles refused state', async () => {
    await renderScreen('AnswerSources', {
      params: { product: 'mrfix' },
      answers: { ...answers, 'sample.source_list': refused('not_found', 'Sources unavailable.') },
    });
    expect(await page.findByText('Sources unavailable.')).toBeTruthy();
  });

  it('handles broken state', async () => {
    await renderScreen('AnswerSources', {
      params: { product: 'mrfix' },
      answers: { ...answers, 'sample.source_list': broken },
    });
    expect(await page.findByRole('heading', { level: 1 })).toBeTruthy();
  });

  it('handles offline state', async () => {
    await renderScreen('AnswerSources', {
      params: { product: 'mrfix' },
      answers: { ...answers, 'sample.source_list': away },
    });
    expect(await page.findByRole('heading', { level: 1 })).toBeTruthy();
  });
});
