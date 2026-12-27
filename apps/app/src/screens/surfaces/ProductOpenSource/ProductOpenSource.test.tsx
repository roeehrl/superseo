import { draftSchema } from '@superseo/api-contract/ops/main/draft';
import { productRowSchema } from '@superseo/api-contract/ops/main/product';
import { auditSchema, findingSchema, installPathSchema } from '@superseo/api-contract/ops/main/source';
import { taskListedSchema } from '@superseo/api-contract/ops/main/task';
import { listingSchema } from '@superseo/api-contract/ops/main/venue';
import { type Answers, broken, fixedId, needsConfirm, ok, refused, stuck } from '@superseo/screens/testing';
import { cleanup, fireEvent, screen as page, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { record, sample } from '../../daily/ApprovalDetail/sample.ts';
import { conformsToList, renderScreen } from '../../testing.generated.ts';

const hopseshId = fixedId('product', 'hopsesh');
const sourceId = fixedId('source', 'repo');
const auditId = fixedId('audit', 'oss1');
const findingId = fixedId('finding', 'social');
const taskId = fixedId('task', 'issue1');
const draftId = fixedId('draft', 'readme');
const listingId = fixedId('listing', 'awesome');
const installId = fixedId('install', 'brew');

const hopseshRow = record(productRowSchema, {
  id: hopseshId,
  key: 'hopsesh',
  name: 'hopsesh',
  type: 'open_source',
  state: 'planned',
  paused: false,
  one_line: 'Move agent sessions across machines.',
  created_at: '2026-10-01T09:00:00.000Z',
});

const baseAnswers: Answers<'main'> = {
  'product.list': ok(sample('product.list', { items: [hopseshRow], next_cursor: null })),
  'metric.query': ok(sample('metric.query', { items: [], next_cursor: null })),
  'metric.annotation_list': ok(sample('metric.annotation_list', { items: [], next_cursor: null })),
  'task.list': ok(
    sample('task.list', {
      items: [
        record(taskListedSchema, {
          id: taskId,
          product_id: hopseshId,
          kind: 'oss.first_issues',
          title: 'Label good first issues',
          state: 'needs_person',
        }),
      ],
      next_cursor: null,
    }),
  ),
  'source.audit_get': ok(
    sample('source.audit_get', {
      audit: record(auditSchema, {
        id: auditId,
        product_id: hopseshId,
        source_id: sourceId,
        engine: 'oss',
        state: 'finished',
        counts: { pass: 6, fail: 1, warn: 2, not_applicable: 0, could_not_check: 0 },
      }),
      estimate: { cost_micros: 50_000, from_audits: 2 },
    }),
  ),
  'source.finding_list': ok(
    sample('source.finding_list', {
      items: [
        record(findingSchema, {
          id: findingId,
          product_id: hopseshId,
          audit_id: auditId,
          engine: 'oss',
          result: 'fail',
          what: 'Missing social preview image',
          task_id: taskId,
        }),
      ],
      next_cursor: null,
    }),
  ),
  'draft.list': ok(
    sample('draft.list', {
      items: [
        record(draftSchema, {
          id: draftId,
          product_id: hopseshId,
          task_id: taskId,
          kind: 'text',
          title: 'Update README',
        }),
      ],
      next_cursor: null,
    }),
  ),
  'standing.list': ok(sample('standing.list', { items: [], next_cursor: null, choices: null })),
  'venue.listing_list': ok(
    sample('venue.listing_list', {
      items: [
        {
          ...record(listingSchema, {
            id: listingId,
            product_id: hopseshId,
            venue: {
              id: fixedId('venue', 'aw'),
              name: 'Awesome AI Tools',
              network: 'github',
              community: null,
            },
            state: 'listed',
          }),
          rule: 'Requires 100 stars',
          gate: { says: '100 stars', state: 'blocked_on', opens_on: null, needs: '77 more stars' },
        },
      ],
      next_cursor: null,
    }),
  ),
  'source.install_list': ok(
    sample('source.install_list', {
      items: [
        {
          ...record(installPathSchema, {
            id: installId,
            product_id: hopseshId,
            kind: 'homebrew_core',
            name: 'Homebrew core',
            install_line: 'brew install hopsesh',
            state: 'planned',
          }),
          rule: 'Needs 225 stars',
          gate: { says: '225 stars', state: 'blocked_on', opens_on: null, needs: '202 more stars' },
        },
      ],
      next_cursor: null,
    }),
  ),
  'source.pull_request_open': needsConfirm('Open a pull request', 0),
  'venue.listing_check': ok(sample('venue.listing_check', {})),
};

describe('ProductOpenSource', () => {
  conformsToList('ProductOpenSource', {
    params: { product: 'hopsesh' },
    answers: baseAnswers,
  });

  it('shows rule and gate on curated lists and install paths, and confirms DANGER pull request open', async () => {
    const drawn = await renderScreen('ProductOpenSource', {
      address: '/p/hopsesh/oss',
      answers: baseAnswers,
    });
    expect(await page.findByTestId(`list-${listingId}`)).toBeTruthy();
    expect(page.getByText('Rule: Requires 100 stars')).toBeTruthy();
    expect(page.getByText('Gate missing: 77 more stars')).toBeTruthy();
    expect(page.getByText('Rule: Needs 225 stars')).toBeTruthy();
    expect(page.getByText('Gate missing: 202 more stars')).toBeTruthy();

    fireEvent.click(page.getByTestId(`open-pr-${findingId}`));
    await waitFor(() => expect(drawn.api.callsOf('source.pull_request_open')).toHaveLength(1));
    expect(drawn.api.callsOf('source.pull_request_open')[0]?.confirm).toBe(false);
    expect(drawn.api.callsOf('source.pull_request_open')[0]?.input).toEqual({ draft_id: draftId });
  });

  it('renders loading, empty, refused, fault states, and refetches on task event', async () => {
    await renderScreen('ProductOpenSource', {
      address: '/p/hopsesh/oss',
      answers: { ...baseAnswers, 'source.finding_list': stuck },
    });
    expect(page.getByRole('heading', { level: 1 })).toBeTruthy();
    cleanup();

    await renderScreen('ProductOpenSource', {
      address: '/p/hopsesh/oss',
      answers: {
        ...baseAnswers,
        'source.finding_list': ok(sample('source.finding_list', { items: [], next_cursor: null })),
      },
    });
    expect(
      await page.findByText(
        'No audit findings yet. Run the audit to inspect the repository as a signed-out visitor.',
      ),
    ).toBeTruthy();
    cleanup();

    await renderScreen('ProductOpenSource', {
      address: '/p/hopsesh/oss',
      answers: { ...baseAnswers, 'source.finding_list': refused('not_found', 'Not found') },
    });
    expect(await page.findByRole('heading', { level: 1 })).toBeTruthy();
    cleanup();

    await renderScreen('ProductOpenSource', {
      address: '/p/hopsesh/oss',
      answers: { ...baseAnswers, 'source.finding_list': broken },
    });
    expect(await page.findByRole('heading', { level: 1 })).toBeTruthy();
    cleanup();

    const live = await renderScreen('ProductOpenSource', {
      address: '/p/hopsesh/oss',
      answers: baseAnswers,
    });
    const before = live.api.callsOf('task.list').length;
    live.event('task.done', { kind: 'tasks', id: taskId });
    await waitFor(() => expect(live.api.callsOf('task.list').length).toBeGreaterThan(before));
  });
});
