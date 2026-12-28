import { metricValueSchema } from '@superseo/api-contract/ops/main/metric';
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
const findingId1 = fixedId('finding', 'crawler1');
const findingId2 = fixedId('finding', 'crawler2');
const knowledgeId = fixedId('knowledge', 'k1');

const mrfixRow = record(productRowSchema, {
  id: mrfix,
  key: 'mrfix',
  name: 'MrFix',
  type: 'business_platform',
  state: 'planned',
  paused: false,
  one_line: 'Second reader for plan sets.',
});

const sharePooled = record(sampleShareSchema, {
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
});

const shareChatgpt = record(sampleShareSchema, {
  ...sharePooled,
  engine: 'chatgpt',
  engine_name: 'ChatGPT',
});

const sharePerplexity = record(sampleShareSchema, {
  ...sharePooled,
  engine: 'perplexity',
  engine_name: 'Perplexity',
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
          kind: 'review_directory',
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
            kind: 'directory',
            state: 'out_of_date',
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
  'sample.share': ok(sample('sample.share', { items: [sharePooled, shareChatgpt, sharePerplexity] })),
  'source.audit_get': ok(
    sample('source.audit_get', { audit: null, findings: [], findings_total: 0, speed: [] }),
  ),
  'metric.query': ok(sample('metric.query', { items: [], next_cursor: null })),
  'source.finding_list': ok(
    sample('source.finding_list', {
      items: [
        record(findingSchema, {
          id: findingId1,
          engine: 'answers',
          check: 'gptbot',
          result: 'fail',
          what: 'GPTBot is blocked in robots.txt.',
        }),
        record(findingSchema, {
          id: findingId2,
          engine: 'answers',
          check: 'gptbot',
          result: 'could_not_check',
          what: 'Second check could not complete.',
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
          knowledge_item_ids: [knowledgeId],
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

  it('shows cited sources with translated kinds, listings, mechanisms, unique crawler anchors, and left-out tactics', async () => {
    const drawn = await renderScreen('AnswerSources', { params: { product: 'mrfix' }, answers });
    expect(await page.findByRole('heading', { level: 1, name: /9 cited sources/i })).toBeTruthy();
    expect(page.getByText('Top drawing checking tools for studios')).toBeTruthy();
    expect(page.getByText('Review directory')).toBeTruthy();
    expect(page.getByText('AEC Directory')).toBeTruthy();
    expect(page.getAllByText('Directory').length).toBeGreaterThanOrEqual(1);
    expect(page.getByText('Out of date')).toBeTruthy();
    expect(page.getByText('$49/month')).toBeTruthy();
    expect(page.getByText('Could not check')).toBeTruthy();
    expect(page.getByTestId(`crawler-${findingId1}`)).toBeTruthy();
    expect(page.getByTestId(`crawler-${findingId2}`)).toBeTruthy();
    expect(page.getByText('Paid listicle placement')).toBeTruthy();
    // Server-side plan filtering
    expect(drawn.api.callsOf('plan.get')[0]?.input).toEqual({
      product_id: mrfix,
      surface: 'answers',
      states: ['proposed'],
    });
    // Engine selector renders options
    expect(page.getByTestId('engine')).toBeTruthy();
  });

  it('exports citations using rowsFileSchema.link and surfaces export errors', async () => {
    const drawn = await renderScreen('AnswerSources', {
      params: { product: 'mrfix' },
      answers: {
        ...answers,
        'sample.source_export': ok(
          sample('sample.source_export', {
            name: 'sources.csv',
            content_type: 'text/csv',
            link: 'https://files.superseo.test/sources.csv',
            link_expires_at: '2027-01-13T09:00:00.000Z',
          }),
        ),
      },
    });
    fireEvent.click(await page.findByTestId('export-sources'));
    await waitFor(() => {
      expect(drawn.api.callsOf('sample.source_export')).toHaveLength(1);
    });
    expect(drawn.platform.seen.saved).toEqual([
      {
        name: 'sources.csv',
        link: 'https://files.superseo.test/sources.csv',
        text: null,
      },
    ]);
    expect(await page.findByText('Citations exported.')).toBeTruthy();
  });

  it('shows refusal error when sample.source_export fails', async () => {
    await renderScreen('AnswerSources', {
      params: { product: 'mrfix' },
      answers: {
        ...answers,
        'sample.source_export': refused('limit', 'Export quota reached.'),
      },
    });
    fireEvent.click(await page.findByTestId('export-sources'));
    expect(await page.findByText('Export quota reached.')).toBeTruthy();
  });

  it('opens SourceDrawer with way_in fields and recent answers', async () => {
    const drawn = await renderScreen('AnswerSources', {
      params: { product: 'mrfix' },
      answers: {
        ...answers,
        'sample.source_get': ok(
          sample('sample.source_get', {
            source: record(citedSourceSchema, {
              id: sourceId,
              product_id: mrfix,
              url: 'https://aec-reviews.example/best-tools',
              host: 'aec-reviews.example',
            }),
            way_in: {
              way: 'form',
              says: 'Submit via vendor form.',
              task_kind: null,
              routes: ['by_hand'],
              text_tiers: ['draft_ok'],
              effort: '15 min',
              venue: {
                id: fixedId('venue', '1'),
                name: 'AEC Reviews',
                network: 'directory',
                post_route: 'by_hand',
                reply_route: 'by_hand',
                text_tier: 'draft_ok',
              },
              listing: { id: listingId, state: 'out_of_date', url: 'https://aec-reviews.example/mrfix' },
            },
            prompts: [{ prompt_id: fixedId('prompt', '1'), text: 'Best checker?', count: 5, base: 10 }],
            answers: [
              {
                sample_id: fixedId('sample', '1'),
                engine: 'chatgpt',
                engine_name: 'ChatGPT',
                asked_at: '2027-01-12T08:00:00.000Z',
                named: true,
                position: 2,
              },
            ],
          }),
        ),
      },
    });
    fireEvent.click(await page.findByTestId(`source-details-${sourceId}`));
    await waitFor(() => {
      expect(drawn.api.callsOf('sample.source_get')).toHaveLength(1);
    });
    expect(await page.findByTestId('source-drawer')).toBeTruthy();
    expect(page.getByText('Submit via vendor form.')).toBeTruthy();
    expect(page.getByText('15 min')).toBeTruthy();
    expect(page.getByText('Best checker?')).toBeTruthy();
    expect(page.getByText('Position 2')).toBeTruthy();
  });

  it('renders LevelPlaceholder for withheld fields in KnowledgeDrawer', async () => {
    await renderScreen('AnswerSources', {
      params: { product: 'mrfix' },
      answers: {
        ...answers,
        'knowledge.get': ok(
          sample('knowledge.get', {
            title: { subject: 'knowledge_title', level_needed: 'read' },
            summary: 'Visible summary',
            statement: { subject: 'knowledge_statement', level_needed: 'read' },
            works_when: 'Small teams',
            fails_when: { subject: 'knowledge_fails', level_needed: 'read' },
          }),
        ),
      },
    });
    fireEvent.click(await page.findByTestId(`knowledge-${itemId}`));
    expect(await page.findByTestId('knowledge-drawer')).toBeTruthy();
    expect(page.getByTestId('hidden-knowledge_title')).toBeTruthy();
    expect(page.getByTestId('hidden-knowledge_statement')).toBeTruthy();
    expect(page.getByTestId('hidden-knowledge_fails')).toBeTruthy();
    expect(page.getByText('Visible summary')).toBeTruthy();
  });

  it('queues source re-read, listing check, and plan item accept', async () => {
    const drawn = await renderScreen('AnswerSources', {
      params: { product: 'mrfix' },
      answers: {
        ...answers,
        'sample.source_check': ok(sample('sample.source_check', { source_id: sourceId, reading: 'queued' })),
        'venue.listing_check': ok(
          sample('venue.listing_check', {
            listing: record(listingSchema, { id: listingId, product_id: mrfix }),
          }),
        ),
        'plan.item_accept': ok(
          sample('plan.item_accept', {
            id: itemId,
            product_id: mrfix,
            state: 'accepted',
          }),
        ),
      },
    });
    fireEvent.click(await page.findByTestId(`source-check-${sourceId}`));
    await waitFor(() => {
      expect(drawn.api.callsOf('sample.source_check')).toHaveLength(1);
    });
    fireEvent.click(page.getByTestId(`listing-check-${listingId}`));
    await waitFor(() => {
      expect(drawn.api.callsOf('venue.listing_check')).toHaveLength(1);
    });
    fireEvent.click(page.getByTestId(`accept-task-${itemId}`));
    await waitFor(() => {
      expect(drawn.api.callsOf('plan.item_accept')).toHaveLength(1);
    });
  });

  it('shows from-memory note when answers had no search', async () => {
    await renderScreen('AnswerSources', {
      params: { product: 'mrfix' },
      answers: {
        ...answers,
        'sample.source_list': ok(
          sample('sample.source_list', {
            items: [],
            summary: {
              answers: 20,
              searched: 0,
              from_memory: 20,
              citations: 0,
              sources: 0,
              naming_us: 0,
              answers_naming_us: { count: 0, base: 20, value: 0, low: 0, high: 0.1, state: 'ok' },
              own: [],
              unsorted: 0,
            },
            next_cursor: null,
          }),
        ),
      },
    });
    expect(await page.findByText(/Engines answered from memory/i)).toBeTruthy();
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

  it('handles loading state without fake zero counts', async () => {
    await renderScreen('AnswerSources', {
      params: { product: 'mrfix' },
      answers: { ...answers, 'sample.source_list': stuck },
    });
    expect(
      await page.findByRole('heading', { level: 1, name: /What the engines read for MrFix/i }),
    ).toBeTruthy();
    expect(page.queryByText(/0 cited sources/i)).toBeNull();
  });

  it('handles part state', async () => {
    await renderScreen('AnswerSources', {
      params: { product: 'mrfix' },
      answers: {
        ...answers,
        'sample.source_list': ok(sample('sample.source_list', { items: [], next_cursor: null }), {
          part: { n: 1, of: 3, narrow: 'Pick an engine.' },
        }),
      },
    });
    expect(await page.findByTestId('part')).toBeTruthy();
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

  it('handles broken state with fault UI', async () => {
    await renderScreen('AnswerSources', {
      params: { product: 'mrfix' },
      answers: { ...answers, 'sample.source_list': broken },
    });
    expect(await page.findByTestId('fault')).toBeTruthy();
    expect(page.getByRole('button', { name: 'Retry' })).toBeTruthy();
  });

  it('handles could not refresh keeping last reading', async () => {
    const drawn = await renderScreen('AnswerSources', { params: { product: 'mrfix' }, answers });
    expect(await page.findByText('Top drawing checking tools for studios')).toBeTruthy();
    drawn.api.answer({ 'sample.source_list': broken });
    await drawn.event('round.closed', { kind: 'sample_rounds', id: fixedId('round', '1') });
    expect(await page.findByTestId('not-refreshed')).toBeTruthy();
    expect(page.getByText('Top drawing checking tools for studios')).toBeTruthy();
  });

  it('handles offline state showing fault UI', async () => {
    await renderScreen('AnswerSources', {
      params: { product: 'mrfix' },
      answers: { ...answers, 'sample.source_list': away },
    });
    expect(await page.findByTestId('fault')).toBeTruthy();
  });

  it('refetches on round.*, venue.*, and plan_item.* events', async () => {
    const drawn = await renderScreen('AnswerSources', { params: { product: 'mrfix' }, answers });
    await page.findByText('Top drawing checking tools for studios');
    const sourcesBefore = drawn.api.callsOf('sample.source_list').length;
    const listingsBefore = drawn.api.callsOf('venue.listing_list').length;
    const planBefore = drawn.api.callsOf('plan.get').length;
    await drawn.event('round.closed', { kind: 'sample_rounds', id: fixedId('round', '1') });
    await drawn.event('venue.updated', { kind: 'venues', id: fixedId('venue', '1') });
    await drawn.event('plan_item.updated', { kind: 'plan_items', id: itemId });
    await waitFor(() => {
      expect(drawn.api.callsOf('sample.source_list').length).toBeGreaterThan(sourcesBefore);
      expect(drawn.api.callsOf('venue.listing_list').length).toBeGreaterThan(listingsBefore);
      expect(drawn.api.callsOf('plan.get').length).toBeGreaterThan(planBefore);
    });
  });

  it('shows site.ai_fetches counts per crawler and avoids falling back to robotsFindings[0]', async () => {
    await renderScreen('AnswerSources', {
      params: { product: 'mrfix' },
      answers: {
        ...answers,
        'metric.query': ok(
          sample('metric.query', {
            items: [
              {
                ...record(metricValueSchema, {
                  metric: 'site.ai_fetches',
                  value: 342,
                  dimensions: { agent: 'OAI-SearchBot' },
                  state: 'ok',
                }),
                series: null,
              },
            ],
            next_cursor: null,
          }),
        ),
        'source.finding_list': ok(
          sample('source.finding_list', {
            items: [
              record(findingSchema, {
                id: findingId1,
                engine: 'answers',
                check: 'robots',
                result: 'fail',
                what: 'GPTBot is disallowed in robots.txt.',
              }),
            ],
            next_cursor: null,
          }),
        ),
      },
    });
    expect(await page.findByText('342')).toBeTruthy();
    // Only GPTBot matches the single robots fail finding; other crawlers remain Not checked yet.
    expect(page.getAllByText('Blocked')).toHaveLength(1);
    expect(page.getAllByText('Not checked yet').length).toBeGreaterThan(0);
  });
});
