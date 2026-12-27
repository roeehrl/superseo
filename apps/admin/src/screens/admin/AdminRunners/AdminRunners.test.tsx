import {
  type Answers,
  away,
  broken,
  fixedId,
  needsConfirm,
  ok,
  refused,
  stuck,
} from '@superseo/screens/testing';
import { screen as page } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { conformsToList, renderScreen } from '../../testing.generated.ts';
import type { ReleaseList, RunnerDetail, RunnerList, RunnerPolicy } from './parts/runners.ts';

const codonic = fixedId('organization', 'codonic');
const office = fixedId('runner', 'office');
const relId = fixedId('release', 'runner094');

const runner: RunnerList['items'][number] = {
  id: office,
  label: 'Office Mac mini',
  org_id: codonic,
  org_name: 'Codonic',
  health: 'online',
  gets_work: true,
  no_work: null,
  image_kind: 'container',
  version: '0.9.4',
  newest_version: '0.9.4',
  is_current: true,
  update_channel: 'stable',
  release: {
    digest: `sha256:${'b'.repeat(64)}`,
    signing_key_id: 'k1',
    signature_ok: true,
    released_at: '2027-01-06T09:00:00.000Z',
    installed_at: '2027-01-06T10:00:00.000Z',
  },
  last_update: null,
  last_seen_at: '2027-01-12T08:59:00.000Z',
  online_since: '2027-01-12T06:00:00.000Z',
  offline_since: null,
  round_trip_ms: 42,
  reported: {},
  key_fingerprint: 'fp-office-1',
  enrolled_at: '2026-12-01T09:00:00.000Z',
  refused: null,
  revoked_at: null,
  sessions_today: { total: 6, running: 1, held: 1, finished: 4, stopped: 0, failed: 0 },
  sessions_waiting: 0,
};

const detail: RunnerDetail = {
  ...runner,
  range: '7d',
  heartbeats: {
    from: '2027-01-05T09:00:00.000Z',
    until: '2027-01-12T09:00:00.000Z',
    online_percent: 99,
    off: [],
  },
  sessions: [
    {
      session_id: fixedId('session', 'one'),
      kind: 'signed_in',
      state: 'running',
      started_at: '2027-01-12T08:40:00.000Z',
      ended_at: null,
      length_seconds: 120,
      bot_checks: 0,
    },
  ],
  sessions_in_range: { total: 1, running: 1, held: 0, finished: 0, stopped: 0, failed: 0, challenged: 0 },
};

const policy: RunnerPolicy = {
  oldest_release: '0.9.0',
  most_releases_behind: 3,
  most_days_behind: 60,
  early_days: 7,
  offline_after_seconds: 60,
  cloud_after_minutes: 5,
  pass_seconds: 120,
  changed: null,
};

const releaseItem: ReleaseList['items'][number] = {
  id: relId,
  kind: 'runner',
  version: '0.9.4',
  commit_sha: 'abcdef1234567',
  images: [{ name: 'container', digest: `sha256:${'b'.repeat(64)}` }],
  migrations: [],
  notes: 'Stable runner release.',
  is_rollback: false,
  standing: 'offered',
  released_at: '2027-01-06T09:00:00.000Z',
  released_by: 'Ada Berg',
  runner: { channel: 'stable', signing_key_id: 'k1', runners: 1, withdrawn_at: null, withdrawn_by: null },
};

const releases: ReleaseList = {
  items: [releaseItem],
  next_cursor: null,
  live: [{ id: relId, kind: 'runner', version: '0.9.4', released_at: '2027-01-06T09:00:00.000Z' }],
};

const answers: Answers<'admin'> = {
  'runner.list': ok({
    items: [runner],
    next_cursor: null,
    counts: { enrolled: 1, online: 1, off: 0, refused: 0, revoked: 0, current: 1, refused_for_age: 0 },
  }),
  'runner.get': ok(detail),
  'runner.policy_get': ok(policy),
  'release.list': ok(releases),
};

const draw = (
  more: Answers<'admin'> = {},
  options: Omit<NonNullable<Parameters<typeof renderScreen<'AdminRunners'>>[1]>, 'answers'> = {},
) => renderScreen('AdminRunners', { ...options, answers: { ...answers, ...more } });

conformsToList('AdminRunners', { params: { runner: office, range: '7d' }, answers });

describe('AdminRunners', () => {
  it('shows runners, releases, policy, and platform walls', async () => {
    await draw();
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('The one enrolled runner is online.');
    expect(page.getByTestId(`runner-${office}`)).not.toBeNull();
    expect(page.getByTestId(`release-${relId}`)).not.toBeNull();
    expect(page.getByText(/cloud profile is separate/i)).not.toBeNull();
  });

  it('requires DANGER confirm before refusing a runner or withdrawing a release', async () => {
    const drawn = await draw(
      {
        'runner.refuse': [
          needsConfirm('Stop sending work to Office Mac mini.'),
          ok({
            ...runner,
            health: 'refused',
            refused: { by: 'Ada Berg', at: '2027-01-12T09:00:00.000Z', reason: 'Maintenance' },
          }),
        ],
        'release.runner_withdraw': [
          needsConfirm('Withdraw 0.9.4.'),
          ok({ ...releaseItem, standing: 'withdrawn' }),
        ],
      },
      { params: { runner: office } },
    );
    await drawn.user.type(page.getByTestId('refuse-reason'), 'Maintenance');
    await drawn.press('Refuse work');
    expect(drawn.api.callsOf('runner.refuse').map((c) => c.confirm)).toEqual([false]);
    await drawn.user.click(page.getByTestId('confirm-yes'));
    await drawn.settle();
    expect(drawn.api.callsOf('runner.refuse')).toMatchObject([
      { confirm: false },
      { confirm: true, input: { org_id: codonic, runner_id: office, refused: true, reason: 'Maintenance' } },
    ]);

    await drawn.press('Withdraw release 0.9.4');
    expect(drawn.api.callsOf('release.runner_withdraw').map((c) => c.confirm)).toEqual([false]);
    await drawn.user.click(page.getByTestId('confirm-yes'));
    await drawn.settle();
    expect(drawn.api.callsOf('release.runner_withdraw')).toMatchObject([
      { confirm: false },
      { confirm: true, input: { release_id: relId } },
    ]);
  });

  it('handles loading, empty, refused, broken, and refresh failure', async () => {
    const loading = await draw({ 'runner.list': stuck });
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('Runners');
    loading.unmount();

    const empty = await draw({
      'runner.list': ok({
        items: [],
        next_cursor: null,
        counts: { enrolled: 0, online: 0, off: 0, refused: 0, revoked: 0, current: 0, refused_for_age: 0 },
      }),
    });
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('No runner is enrolled yet.');
    empty.unmount();

    const ref = await draw({ 'runner.list': refused('scope', 'Not allowed.') });
    expect(page.getByText('Not allowed.')).not.toBeNull();
    ref.unmount();

    const fail = await draw({ 'runner.list': broken });
    expect(page.getByRole('button', { name: 'Retry' })).not.toBeNull();
    fail.unmount();

    const stale = await draw({
      'runner.policy_set': [needsConfirm('Update runner policy.'), ok(policy)],
    });
    stale.api.answer({ 'runner.list': away });
    await stale.user.clear(page.getByTestId('policy-behind'));
    await stale.user.type(page.getByTestId('policy-behind'), '2');
    await stale.press('Save rules');
    await stale.user.click(page.getByTestId('confirm-yes'));
    await stale.settle();
    expect(page.getByTestId('not-refreshed')).not.toBeNull();
  });

  it('enforces role guards on admin and owner controls', async () => {
    const drawn = await draw({}, { params: { runner: office }, person: 'support' });
    expect(drawn.api.callsOf('runner.get')).toMatchObject([
      { input: { org_id: codonic, runner_id: office, range: '7d' } },
    ]);
    expect(page.getByTestId('channel-save').getAttribute('aria-disabled')).toBe('true');
    expect(page.getByTestId('refuse-submit').getAttribute('aria-disabled')).toBe('true');
    expect(page.getByTestId('policy-save').getAttribute('aria-disabled')).toBe('true');
  });

  it('passes org_id to runner.get and renders signed release, challenged count, and translated enums', async () => {
    const drawn = await draw(
      {
        'runner.list': ok({
          items: [
            {
              ...runner,
              is_current: false,
              gets_work: false,
              no_work: { reason: 'too_old', text: 'Release too old' },
            },
          ],
          next_cursor: null,
          counts: { enrolled: 1, online: 1, off: 0, refused: 0, revoked: 0, current: 0, refused_for_age: 1 },
        }),
        'runner.get': ok({
          ...detail,
          sessions_in_range: { ...detail.sessions_in_range, challenged: 2 },
        }),
      },
      { params: { runner: office, range: '7d' } },
    );
    expect(drawn.api.callsOf('runner.get')).toMatchObject([
      { input: { org_id: codonic, runner_id: office, range: '7d' } },
    ]);
    expect(page.getByTestId('runner-release')).not.toBeNull();
    expect(page.getByText('Verified')).not.toBeNull();
    expect(page.getByText(/2 challenged by bot checks/)).not.toBeNull();
    expect(page.getByText('Outdated')).not.toBeNull();
    expect(page.getByText(/No work: Release too old/)).not.toBeNull();
    expect(page.getByText('Running')).not.toBeNull();
    expect(page.getAllByText('Stable').length).toBeGreaterThan(0);
  });

  it('validates refuse min(3), cleared policy numbers, and PublishModal malformed images & new_key', async () => {
    const oneDrawn = await draw({}, { params: { runner: office } });
    await oneDrawn.user.type(page.getByTestId('refuse-reason'), 'No');
    expect(page.getByTestId('refuse-submit').getAttribute('aria-disabled')).toBe('true');
    await oneDrawn.user.type(page.getByTestId('refuse-reason'), 'w');
    expect(page.getByTestId('refuse-submit').getAttribute('aria-disabled')).toBeNull();
    oneDrawn.unmount();

    const mainDrawn = await draw();
    await mainDrawn.user.clear(page.getByTestId('policy-behind'));
    expect(page.getByTestId('policy-save').getAttribute('aria-disabled')).toBe('true');

    await mainDrawn.press('Publish signed release');
    await mainDrawn.user.type(page.getByTestId('publish-images'), 'bad-line-without-equals');
    expect(page.getByText(/Bad image line/)).not.toBeNull();
    expect(page.getByTestId('publish-submit').getAttribute('aria-disabled')).toBe('true');
    await mainDrawn.user.click(page.getByTestId('publish-new-key-toggle'));
    expect(page.getByTestId('publish-new-public-key')).not.toBeNull();
  });

  it('shows ChangedNote on ChannelCard only when update_channel changes concurrently', async () => {
    const drawn = await draw({}, { params: { runner: office } });
    const select = page.getByTestId('channel-select').querySelector('select');
    if (select === null) throw new Error('Missing channel-select');
    await drawn.user.selectOptions(select, 'early');
    drawn.api.answer({
      'runner.get': ok({ ...detail, last_seen_at: '2027-01-12T09:15:00.000Z' }),
    });
    await drawn.engine.cache.queries.refetchQueries();
    await drawn.settle();
    expect(page.queryByTestId('changed-while-editing')).toBeNull();

    drawn.api.answer({
      'runner.get': ok({ ...detail, update_channel: 'pinned' }),
    });
    await drawn.engine.cache.queries.refetchQueries();
    await drawn.settle();
    expect(page.getByTestId('changed-while-editing')).not.toBeNull();
  });
});
