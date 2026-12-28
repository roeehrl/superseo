import { draftFullSchema, draftVersionSchema } from '@superseo/api-contract/ops/main/draft';
import { linkSchema } from '@superseo/api-contract/ops/main/link';
import { placementSchema } from '@superseo/api-contract/ops/main/placement';
import { taskChangedSchema, taskFullSchema } from '@superseo/api-contract/ops/main/task';
import { venueSchema } from '@superseo/api-contract/ops/main/venue';
import type { DataOf } from '@superseo/screens/define';
import { type Answers, away, broken, fixedId, ok, refused, stuck } from '@superseo/screens/testing';
import { act, screen as page, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { record } from '../../daily/ApprovalDetail/sample.ts';
import { conformsToList, renderScreen } from '../../testing.generated.ts';
import { pad as productId, products } from '../PhoneToday/sample.ts';

type Draft = DataOf<'main', 'draft.get'>;
type Task = DataOf<'main', 'task.get'>;
type Venue = DataOf<'main', 'venue.get'>;
type LinkRecord = DataOf<'main', 'link.get'>;

const draftId = fixedId('draft', 'ipad');
const taskId = fixedId('task', 'ipad');
const venueId = fixedId('venue', 'ripad');
const linkId = fixedId('link', 'ipad');
const threadUrl = 'https://www.reddit.com/r/ipad/comments/abc123';

const place = { id: venueId, name: 'r/ipad', network: 'reddit', community: 'r/ipad' };

const makeDraft = (more: Partial<Draft> = {}): Draft =>
  record(draftFullSchema, {
    id: draftId,
    product_id: productId,
    task_id: taskId,
    venue_id: venueId,
    venue: place,
    link_id: linkId,
    route: 'by_hand',
    kind: 'brief',
    title: 'Answer a question in r/ipad',
    state: 'ready',
    version: 1,
    current_version: 1,
    versions: [
      record(draftVersionSchema, {
        id: fixedId('draft_version', 'ipad1'),
        version: 1,
        is_current: true,
        body: null,
        brief: {
          structure: ['Yes, with pressure. Say which Pencil you tested.', 'Say you make Pad.'],
          timing: 'Best within the next 6 hours.',
          do_not: ['Do not put a link in the first line.'],
          why: 'This community requires your own words.',
        },
      }),
    ],
    ...more,
  });

const makeTask = (more: Partial<Task> = {}): Task =>
  record(taskFullSchema, {
    id: taskId,
    product_id: productId,
    venue_id: venueId,
    venue: place,
    draft_id: draftId,
    title: 'Answer a question in r/ipad',
    reason: 'Direct question about iPad drawing pressure.',
    state: 'needs_person',
    route: 'by_hand',
    text_tier: 'brief_only',
    url: threadUrl,
    minutes: 5,
    due_date: '2027-01-12',
    opportunity: {
      id: fixedId('opportunity', 'ipad'),
      url: threadUrl,
      state: 'queued',
      fit: 86,
      posted_at: '2027-01-12T06:00:00.000Z',
      stale_at: '2027-01-14T06:00:00.000Z',
    },
    ...more,
  });

const makeVenue = (more: Partial<Venue> = {}): Venue =>
  record(venueSchema, {
    ...place,
    url: 'https://www.reddit.com/r/ipad',
    self_promotion: 'limited',
    disclosure_maker: { required: true, how: 'State that you make Pad.' },
    rules: [{ text: 'No link in the first line.', source_url: null }],
    is_paused: false,
    pace_left: {
      community: { most: 2, days: 7, used: 1, left: 1, free_at: null },
      community_links: null,
      accounts: [],
    },
    ...more,
  });

const makeLink = (): LinkRecord =>
  record(linkSchema, {
    id: linkId,
    form: 'tagged',
    tag: 'r-ipad-0112',
    url: 'https://codonic.dev/pad?via=r-ipad-0112',
    destination: 'https://codonic.dev/pad',
  });

const answers: Answers<'main'> = {
  'product.list': ok(products),
  'draft.get': ok(makeDraft()),
  'task.get': ok(makeTask(), {
    outside: [
      {
        from: 'reddit',
        source: threadUrl,
        read_at: '2027-01-12T08:00:00.000Z',
        text: 'Can I use my iPad as a drawing tablet for my PC? Does pressure work?',
      },
    ],
  }),
  'venue.get': ok(makeVenue()),
  'link.get': ok(makeLink()),
  'draft.save': ok(makeDraft({ kind: 'text', version: 2 })),
  'draft.check': ok({
    passes: true,
    problems: [],
    checks: [{ check: 'text_tier', number: 1, name: 'Text tier', state: 'pass', why: null, coverage: 'all' }],
  }),
  'placement.record': ok({
    ...record(placementSchema, { id: fixedId('placement', 'ipad'), venue_id: venueId, place }),
    over_pace: [],
    tasks_held: 0,
  }),
  'task.skip': ok(
    record(taskChangedSchema, {
      id: taskId,
      product_id: productId,
      venue_id: venueId,
      venue: place,
      draft_id: draftId,
      title: 'Answer a question in r/ipad',
      state: 'skipped',
    }),
  ),
};

const draw = (more: Answers<'main'> = {}) =>
  renderScreen('PhonePostByHand', {
    params: { draft: draftId },
    answers: { ...answers, ...more },
    person: 'member',
    onPhone: true,
  });

conformsToList('PhonePostByHand', { params: { draft: draftId }, answers });

describe('PhonePostByHand', () => {
  it('shows the task, outside thread quote, brief points, rules, and tagged link', async () => {
    await draw();
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('Answer a question in r/ipad');
    expect(page.getByTestId('opportunity-outside').textContent).toContain('Does pressure work?');
    expect(page.getByTestId('brief-points').textContent).toContain('Yes, with pressure.');
    expect(page.getByTestId('rules').textContent).toContain('State that you make Pad.');
    expect(page.getByTestId('open-venue').getAttribute('href')).toBe(`/rulebook/${venueId}`);
    expect(page.queryByTestId('open-brief')).toBeNull();
    expect(page.getAllByText(/wider screen/).length).toBeGreaterThan(0);
    expect(page.getByTestId('tagged-link').textContent).toContain('codonic.dev/pad?via=r-ipad-0112');
  });

  it('opens the thread, disables it when gate unmet or pace full (including links and accounts)', async () => {
    const drawn = await draw();
    expect(drawn.api.callsOf('venue.get')).toHaveLength(1);
    await drawn.press('Open the thread');
    expect(drawn.platform.seen.opened).toEqual([threadUrl]);
    drawn.unmount();

    const gated = await draw({
      'task.get': ok(
        makeTask({
          gates: [
            {
              id: fixedId('gate', 'age'),
              key: 'account_age',
              says: 'Account must be 30 days old',
              state: 'not_met',
              needs: 'Wait 5 days',
              opens_on: '2027-01-17',
              value: '30',
              record: null,
              evidence: null,
              checked_at: null,
              answered_by: null,
            },
          ],
        }),
      ),
    });
    expect(page.getByTestId('gate-unmet').textContent).toContain('Account must be 30 days old');
    expect(page.getByTestId('open-thread').getAttribute('aria-disabled')).toBe('true');
    expect(page.getByTestId('open-thread').getAttribute('aria-describedby')).not.toBeNull();
    expect(page.getByText(/Blocked until .*Account must be 30 days old/)).not.toBeNull();
    gated.unmount();

    const communityFull = await draw({
      'venue.get': ok(
        makeVenue({
          pace_left: {
            community: { most: 2, days: 7, used: 2, left: 0, free_at: '2027-01-15T09:00:00.000Z' },
            community_links: null,
            accounts: [],
          },
        }),
      ),
    });
    expect(page.getByTestId('open-thread').getAttribute('aria-disabled')).toBe('true');
    expect(page.getByText(/Pace limit used up until/)).not.toBeNull();
    communityFull.unmount();

    const linksFull = await draw({
      'venue.get': ok(
        makeVenue({
          pace_left: {
            community: { most: 2, days: 7, used: 1, left: 1, free_at: null },
            community_links: { most: 1, days: 14, used: 1, left: 0, free_at: '2027-01-19T10:00:00.000Z' },
            accounts: [],
          },
        }),
      ),
    });
    expect(page.getByTestId('open-thread').getAttribute('aria-disabled')).toBe('true');
    expect(page.getByText(/Link pace limit used up until/)).not.toBeNull();
    linksFull.unmount();

    const accountId = fixedId('account', 'dana');
    await draw({
      'draft.get': ok(makeDraft({ account_id: accountId })),
      'task.get': ok(makeTask({ account_id: accountId })),
      'venue.get': ok(
        makeVenue({
          pace_left: {
            community: { most: 5, days: 7, used: 1, left: 4, free_at: null },
            community_links: null,
            accounts: [
              {
                account: { id: accountId, handle: '@dana', label: 'Dana' },
                per_day: { most: 1, days: 1, used: 1, left: 0, free_at: '2027-01-13T09:00:00.000Z' },
                per_week: { most: 5, days: 7, used: 1, left: 4, free_at: null },
                community: null,
                community_links: null,
                posts_as_you: null,
                gap_until: null,
                share_percent: 10,
                share_percent_most: 20,
              },
            ],
          },
        }),
      ),
    });
    expect(page.getByTestId('open-thread').getAttribute('aria-disabled')).toBe('true');
    expect(page.getByText(/Account pace limit used up until/)).not.toBeNull();
  });

  it('keeps draft content visible when task.get is loading, supports task_id null, and counts extra rules', async () => {
    const taskStuck = await draw({
      'task.get': stuck,
      'venue.get': ok(
        makeVenue({
          rules: [
            { text: 'Rule one.', source_url: null },
            { text: 'Rule two.', source_url: null },
            { text: 'Rule three.', source_url: null },
          ],
        }),
      ),
    });
    expect(page.getByTestId('brief-points')).not.toBeNull();
    expect(page.getByTestId('rules-more').textContent).toContain('+1 more rule');
    taskStuck.unmount();

    await draw({
      'draft.get': ok(makeDraft({ task_id: null })),
    });
    expect(page.getByTestId('no-task')).not.toBeNull();
    expect(page.getByTestId('brief-points')).not.toBeNull();
  });

  it('checks and saves own words, and preserves dirty edits on live events', async () => {
    const drawn = await draw();
    await drawn.press('Write here first');
    const body = page.getByTestId('write-body') as HTMLTextAreaElement;
    await drawn.user.type(body, 'Yes, pressure works well with Apple Pencil. I make Pad.');
    await drawn.event('draft.version_saved');
    expect(body.value).toContain('Apple Pencil');

    await drawn.press('Check');
    expect(drawn.api.callsOf('draft.check')).toMatchObject([
      {
        input: {
          draft_id: draftId,
          task_id: taskId,
          venue_id: venueId,
          body: 'Yes, pressure works well with Apple Pencil. I make Pad.',
        },
      },
    ]);
    expect(page.getByTestId('check-result').textContent).toContain('All code checks passed.');

    await drawn.press('Save version');
    expect(drawn.api.callsOf('draft.save')).toMatchObject([
      {
        input: {
          draft_id: draftId,
          body: 'Yes, pressure works well with Apple Pencil. I make Pad.',
        },
      },
    ]);
  });

  it('records a placement URL, shows over_pace warning, and refuses invalid URL', async () => {
    const drawn = await draw({
      'placement.record': ok({
        ...record(placementSchema, { id: fixedId('placement', 'ipad'), venue_id: venueId, place }),
        over_pace: [{ limit: 'community', says: 'Exceeded weekly community limit.' }],
        tasks_held: 1,
      }),
    });
    await drawn.user.type(page.getByTestId('posted-url'), 'https://www.reddit.com/r/ipad/comments/abc123/1');
    await drawn.press('I posted it');
    expect(drawn.api.callsOf('placement.record')).toMatchObject([
      {
        input: {
          url: 'https://www.reddit.com/r/ipad/comments/abc123/1',
          task_id: taskId,
          draft_id: draftId,
          venue_id: venueId,
          link_id: linkId,
        },
      },
    ]);
    expect(page.getByTestId('posted-done').textContent).toContain('Exceeded weekly community limit.');
    drawn.unmount();

    const invalid = await draw({
      'placement.record': refused('invalid', 'That address is not in r/ipad.'),
    });
    await invalid.user.type(page.getByTestId('posted-url'), 'https://example.com/wrong');
    await invalid.press('I posted it');
    expect(page.getAllByText('That address is not in r/ipad.').length).toBeGreaterThan(0);
  });

  it('skips the task with a typed reason', async () => {
    const drawn = await draw();
    await drawn.press('Skip');
    const dialog = within(page.getByTestId('skip-dialog'));
    await drawn.user.type(dialog.getByTestId('skip-reason'), 'Already answered by someone else.');
    await drawn.user.click(dialog.getByTestId('skip-confirm'));
    await drawn.settle();
    expect(drawn.api.callsOf('task.skip')).toMatchObject([
      { input: { task_id: taskId, reason: 'Already answered by someone else.' } },
    ]);
    expect(page.getByTestId('skip-done')).not.toBeNull();
  });

  it('handles loading, refused, broken, refresh failure, and offline states', async () => {
    const loading = await draw({ 'draft.get': stuck });
    expect(page.queryByTestId('rules')).toBeNull();
    loading.api.answer({ 'draft.get': ok(makeDraft()) });
    await loading.settle();
    expect(page.getByTestId('rules')).not.toBeNull();
    loading.unmount();

    const denied = await draw({ 'draft.get': refused('not_found', 'Draft not found.') });
    expect(page.getByText('Draft not found.')).not.toBeNull();
    denied.unmount();

    const failed = await draw({ 'draft.get': broken });
    expect(page.getByRole('button', { name: 'Retry' })).not.toBeNull();
    failed.unmount();

    const live = await draw();
    live.api.answer({ 'draft.get': away });
    await live.event('draft.ready');
    expect(page.getByTestId('not-refreshed').textContent).toContain('09:00');
    await act(async () => live.platform.setOnline(false));
    await live.settle();
    expect(page.getByTestId('mark-posted').getAttribute('aria-disabled')).toBe('true');
    expect(page.getByTestId('skip-button').getAttribute('aria-disabled')).toBe('true');
  });
});
