import { draftSchema } from '@superseo/api-contract/ops/main/draft';
import { metricValueSchema } from '@superseo/api-contract/ops/main/metric';
import { productRowSchema } from '@superseo/api-contract/ops/main/product';
import { auditSchema, findingSchema, installPathSchema } from '@superseo/api-contract/ops/main/source';
import { standingApprovalSchema } from '@superseo/api-contract/ops/main/standing';
import { taskFullSchema, taskListedSchema } from '@superseo/api-contract/ops/main/task';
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
  'task.get': ok(
    record(taskFullSchema, {
      id: fixedId('task', 'rel1'),
      product_id: hopseshId,
      kind: 'oss.release_notes',
      title: 'Draft v0.9 notes',
      gates: [],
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
          route: 'pull_request',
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
    await live.event('task.done', { kind: 'tasks', id: taskId });
    await waitFor(() => expect(live.api.callsOf('task.list').length).toBeGreaterThan(before));
    await live.settle();
  });

  it('confirms PR open through confirm: true, renders outside blocks, package installs & views/referrers', async () => {
    const drawn = await renderScreen('ProductOpenSource', {
      address: '/p/hopsesh/oss',
      answers: {
        ...baseAnswers,
        'metric.query': ok(
          sample('metric.query', {
            items: [
              {
                ...record(metricValueSchema, { metric: 'github.views', value: 420, state: 'ok' }),
                series: null,
              },
              {
                ...record(metricValueSchema, { metric: 'pkg.downloads', value: 980, state: 'ok' }),
                series: null,
              },
              {
                ...record(metricValueSchema, { metric: 'github.referrers', value: 7, state: 'ok' }),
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
          {
            outside: [
              {
                from: 'GitHub',
                source: `finding ${findingId}, README.md`,
                read_at: '2027-01-12T09:00:00.000Z',
                text: 'og:image meta tag absent',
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
          {
            outside: [
              {
                from: 'Awesome AI Tools',
                source: `venue_listing:${listingId}#description`,
                read_at: '2027-01-12T09:00:00.000Z',
                text: 'Excerpt from curated list',
              },
            ],
          },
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
                  state: 'broken',
                }),
                rule: 'Needs 225 stars',
                gate: { says: '225 stars', state: 'blocked_on', opens_on: null, needs: '202 more stars' },
              },
            ],
            next_cursor: null,
          }),
          {
            outside: [
              {
                from: 'The install test',
                source: `Install path ${installId} on macos`,
                read_at: '2027-01-12T09:00:00.000Z',
                text: 'Error: formula not found',
              },
            ],
          },
        ),
        'source.pull_request_open': (_input: unknown, opts?: { confirm?: boolean }) =>
          opts?.confirm === true
            ? ok(sample('source.pull_request_open', { number: 42 }))
            : needsConfirm('Open a pull request', 0),
      },
    });
    expect(await page.findByText('og:image meta tag absent')).toBeTruthy();
    expect(page.getByText('Excerpt from curated list')).toBeTruthy();
    expect(page.getByText('Error: formula not found')).toBeTruthy();
    expect(page.getByText('420')).toBeTruthy();
    expect(page.getByText('980')).toBeTruthy();
    expect(page.getByText('7')).toBeTruthy();

    fireEvent.click(page.getByTestId(`open-pr-${findingId}`));
    fireEvent.click(await page.findByTestId('confirm-yes'));
    await waitFor(() => expect(drawn.api.callsOf('source.pull_request_open')).toHaveLength(2));
    expect(drawn.api.callsOf('source.pull_request_open')[1]?.confirm).toBe(true);
  });

  it('paginates draft.list, classifies release tasks by kind, supports LabelsDialog multi-issue & DANGER confirm, and gates Viewer', async () => {
    const releaseTaskId = fixedId('task', 'rel1');
    const trickyIssueId = fixedId('task', 'tricky');
    const drawn = await renderScreen('ProductOpenSource', {
      address: '/p/hopsesh/oss',
      answers: {
        ...baseAnswers,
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
              record(taskListedSchema, {
                id: trickyIssueId,
                product_id: hopseshId,
                kind: 'oss.issue_reply',
                title: 'Question about release timeline',
                state: 'needs_person',
              }),
              record(taskListedSchema, {
                id: releaseTaskId,
                product_id: hopseshId,
                kind: 'oss.release_notes',
                title: 'Draft v0.9 notes',
                state: 'needs_person',
              }),
            ],
            next_cursor: null,
          }),
        ),
        'draft.list': (input: { cursor?: string }) =>
          input.cursor
            ? ok(
                sample('draft.list', {
                  items: [
                    record(draftSchema, {
                      id: draftId,
                      product_id: hopseshId,
                      task_id: taskId,
                      kind: 'text',
                      route: 'pull_request',
                      title: 'Update README',
                    }),
                  ],
                  next_cursor: null,
                }),
              )
            : ok(
                sample('draft.list', {
                  items: [
                    record(draftSchema, {
                      id: fixedId('draft', 'page1'),
                      product_id: hopseshId,
                      task_id: releaseTaskId,
                      kind: 'text',
                      title: 'Release notes',
                    }),
                  ],
                  next_cursor: 'cur-2',
                }),
              ),
        'source.label_set': (_input: unknown, opts?: { confirm?: boolean }) =>
          opts?.confirm === true
            ? ok(
                sample('source.label_set', { task_id: taskId, repository: 'o/r', state: 'done', issues: [] }),
              )
            : needsConfirm('Set labels on GitHub', 0),
      },
    });
    // Release task card holds only oss.release_notes; tricky issue stays in issues table
    const releaseCard = await page.findByTestId('release');
    expect(releaseCard.textContent).toContain('Draft v0.9 notes');
    expect(releaseCard.textContent).not.toContain('Question about release timeline');
    // Page-2 draft still links open-pr button
    expect(await page.findByTestId(`open-pr-${findingId}`)).toBeTruthy();

    fireEvent.click(page.getByTestId(`set-labels-${taskId}`));
    const numInput = (await page.findByTestId('labels-issue-number')) as HTMLInputElement;
    expect(numInput.value).toBe('');
    fireEvent.change(numInput, { target: { value: '12' } });
    fireEvent.change(page.getByTestId('labels-add'), { target: { value: 'help wanted' } });
    fireEvent.click(page.getByTestId('labels-submit'));
    await waitFor(() => expect(drawn.api.callsOf('source.label_set')).toHaveLength(1));
    expect(drawn.api.callsOf('source.label_set')[0]?.confirm).toBe(false);
    fireEvent.click(await page.findByTestId('confirm-yes'));
    await waitFor(() => expect(drawn.api.callsOf('source.label_set')).toHaveLength(2));
    expect(drawn.api.callsOf('source.label_set')[1]?.confirm).toBe(true);
    cleanup();

    await renderScreen('ProductOpenSource', {
      address: '/p/hopsesh/oss',
      person: 'viewer',
      answers: baseAnswers,
    });
    expect((await page.findByTestId('open-release-draft')).getAttribute('aria-disabled')).toBe('true');
    expect(page.getByTestId('add-install').getAttribute('aria-disabled')).toBe('true');
    expect(page.getAllByText('Needs a member').length).toBeGreaterThan(0);
  });

  it('shows active reply_api standing status, launch gates checklist, and trailing 14-day cloners title', async () => {
    const standingId = fixedId('standing', 'reply');
    const relTaskId = fixedId('task', 'rel1');
    await renderScreen('ProductOpenSource', {
      address: '/p/hopsesh/oss',
      answers: {
        ...baseAnswers,
        'standing.list': ok(
          sample('standing.list', {
            items: [
              record(standingApprovalSchema, {
                id: standingId,
                product_id: hopseshId,
                kind: 'reply_api',
                state: 'active',
                venue_id: null,
              }),
            ],
            next_cursor: null,
            choices: null,
          }),
        ),
        'task.list': ok(
          sample('task.list', {
            items: [
              record(taskListedSchema, {
                id: relTaskId,
                product_id: hopseshId,
                kind: 'oss.release_notes',
                title: 'Draft v0.9 notes',
                state: 'needs_person',
              }),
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
        'task.get': ok(
          record(taskFullSchema, {
            id: relTaskId,
            product_id: hopseshId,
            kind: 'oss.release_notes',
            title: 'Draft v0.9 notes',
            gates: [
              {
                id: fixedId('gate', 'tag'),
                key: 'release_tagged',
                says: 'Release v0.9 tagged',
                state: 'met',
                needs: 'Tag v0.9',
                opens_on: null,
                value: 'v0.9.0',
                record: null,
                evidence: null,
                checked_at: null,
                answered_by: null,
              },
              {
                id: fixedId('gate', 'demo'),
                key: 'demo_recorded',
                says: 'Demo recorded',
                state: 'not_met',
                needs: 'Record demo GIF',
                opens_on: null,
                value: null,
                record: null,
                evidence: null,
                checked_at: null,
                answered_by: null,
              },
            ],
          }),
        ),
      },
    });
    expect(
      (await page.findAllByText('Assisted draft · waits for a yes for each item')).length,
    ).toBeGreaterThan(0);
    expect(page.queryByTestId(`issue-standing-${taskId}`)).toBeNull();
    expect(page.queryByText('Answers go out by themselves under an active standing approval.')).toBeNull();
    expect(page.getByTestId('launch-gate-release_tagged').textContent).toContain('Gate met');
    expect(page.getByTestId('launch-gate-demo_recorded').textContent).toContain('Record demo GIF');
    expect(page.getByText('Unique cloners (14-day trailing)')).toBeTruthy();
  });
});
