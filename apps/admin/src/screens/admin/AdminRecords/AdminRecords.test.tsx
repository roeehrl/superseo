import { type Answers, broken, fixedId, ok, refused, stuck } from '@superseo/screens/testing';
import { screen as page } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { conformsToList, renderScreen } from '../../testing.generated.ts';
import type { AuditList, ReleaseList } from './parts/records.ts';

const codonic = fixedId('organization', 'codonic');
const rowId = fixedId('audit', 'one');
const secId = fixedId('security', 'one');
const loginId = fixedId('login', 'one');
const releaseId = fixedId('release', 'one');

const auditList: AuditList = {
  items: [
    {
      id: rowId,
      at: '2027-01-12T08:50:00.000Z',
      operation: 'switch.set',
      effect: 'DANGER',
      outcome: 'ok',
      caller: {
        kind: 'person',
        name: 'Ada Berg',
        identity_id: fixedId('identity', 'ada'),
        client: null,
        login_id: null,
        job_kind: null,
        support_session_id: null,
      },
      channel: 'app',
      organization: { id: codonic, name: 'Codonic' },
      record: { kind: 'switch', id: null, name: 'cloud_signed_in' },
      refusal: null,
      reason: 'Enable cloud sessions for internal org.',
      details: {},
    },
  ],
  next_cursor: null,
  counts: { total: 1, writes: 0, dangers: 1, named: 1 },
};

const releaseItem: ReleaseList['items'][number] = {
  id: releaseId,
  kind: 'server',
  version: '0.21.0',
  commit_sha: 'abcdef1234567',
  images: [{ name: 'api', digest: `sha256:${'a'.repeat(64)}` }],
  migrations: ['0010_tenancy.sql'],
  notes: 'Added admin records view.',
  is_rollback: false,
  standing: 'live',
  released_at: '2027-01-11T12:00:00.000Z',
  released_by: 'Ada Berg',
  runner: null,
};

const releaseList: ReleaseList = {
  items: [releaseItem],
  next_cursor: null,
  live: [{ id: releaseId, kind: 'server', version: '0.21.0', released_at: '2027-01-11T12:00:00.000Z' }],
};

const loginItem = {
  id: loginId,
  client: { id: fixedId('client', 'claude'), name: 'Claude Desktop', is_verified: true },
  person: { identity_id: fixedId('identity', 'ada'), name: 'Ada Berg', role: 'owner' },
  level: 'read_only' as const,
  state: 'active' as const,
  approved_at: '2027-01-12T07:00:00.000Z',
  renewed_at: null,
  expires_at: '2027-01-12T15:00:00.000Z',
  renews: false,
  ended: null,
  calls: { total: 4, refused: 0 },
  last_call: null,
};

const answers: Answers<'admin'> = {
  'audit.list': ok(auditList),
  'audit.security_list': ok({
    items: [
      {
        id: secId,
        at: '2027-01-12T08:00:00.000Z',
        kind: 'runner_new_address',
        organization: { id: codonic, name: 'Codonic' },
        record: { kind: 'runner', id: fixedId('runner', 'office') },
        person: null,
        login_id: null,
        run_id: null,
      },
    ],
    next_cursor: null,
    counts: { total: 1, by_kind: [{ kind: 'runner_new_address', count: 1 }] },
  }),
  'switch.history': ok({ items: [], next_cursor: null }),
  'audit.login_list': ok({
    items: [{ ...loginItem, server: 'admin', organization: null }],
    next_cursor: null,
  }),
  'mcp.login_list': ok({
    items: [loginItem],
    next_cursor: null,
  }),
  'audit.call_list': ok({ items: [], next_cursor: null, counts: { total: 0, refused: 0, waiting: 0 } }),
  'approval.list': ok({ items: [], next_cursor: null }),
  'support.view_as_list': ok({
    items: [],
    next_cursor: null,
    open: [],
    counts: { all: 0, read_only: 0, with_writes: 0 },
  }),
  'release.list': ok(releaseList),
  'release.get': ok({
    ...releaseItem,
    signature: null,
    previous: null,
  }),
};

const draw = (
  more: Answers<'admin'> = {},
  options: Omit<NonNullable<Parameters<typeof renderScreen<'AdminRecords'>>[1]>, 'answers'> = {},
) => renderScreen('AdminRecords', { ...options, answers: { ...answers, ...more } });

conformsToList('AdminRecords', { params: { part: 'audit', range: '28d' }, answers });

describe('AdminRecords', () => {
  it('shows audit log counts, security events, and filters', async () => {
    await draw();
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe(
      'Every change is on record, with both identities.',
    );
    expect(page.getByTestId(`row-${rowId}`)).not.toBeNull();
    expect(page.getByTestId(`row-${secId}`)).not.toBeNull();
    expect(page.getByText('switch.set')).not.toBeNull();
  });

  it('switches to logins tab and ends caller login', async () => {
    const drawn = await draw(
      { 'mcp.login_end': ok({ login_id: loginId, ended_at: '2027-01-12T09:00:00.000Z' }) },
      { params: { part: 'logins' } },
    );
    expect(page.getAllByTestId(`login-${loginId}`).length).toBeGreaterThan(0);
    await drawn.press('End login for Claude Desktop');
    expect(drawn.api.callsOf('mcp.login_end')).toMatchObject([{ input: { login_id: loginId } }]);
  });

  it('opens release details drawer', async () => {
    const drawn = await draw({}, { params: { part: 'releases' } });
    expect(page.getByTestId(`release-${releaseId}`)).not.toBeNull();
    await drawn.press('View release 0.21.0');
    expect(page.getByTestId('release-drawer')).not.toBeNull();
    expect(page.getByText('0010_tenancy.sql')).not.toBeNull();
  });

  it('exports audit log for Admin and blocks Support', async () => {
    const drawn = await draw({
      'audit.export': ok({
        file_id: fixedId('file', 'export'),
        name: 'audit-2027.csv',
        format: 'csv',
        state: 'preparing',
        from: '2026-12-15',
        to: '2027-01-12',
        row_count: 1,
        path: '/v1/audit/exports/1',
      }),
    });
    await drawn.press('Export');
    await drawn.press('Prepare export');
    expect(drawn.api.callsOf('audit.export')).toHaveLength(1);
    drawn.unmount();

    const support = await draw({}, { person: 'support' });
    await support.press('Export');
    expect(page.getByTestId('export-submit').getAttribute('aria-disabled')).toBe('true');
  });

  it('handles loading, empty, part, refused, and broken states', async () => {
    const loading = await draw({ 'audit.list': stuck });
    expect(loading.container).not.toBeNull();
    loading.unmount();

    const empty = await draw({
      'audit.list': ok({
        items: [],
        next_cursor: null,
        counts: { total: 0, writes: 0, dangers: 0, named: 0 },
      }),
    });
    expect(page.getByText('No audit row was recorded in this range.')).not.toBeNull();
    empty.unmount();

    const part = await draw({
      'audit.list': ok(auditList, { part: { n: 1, of: 50, narrow: 'Use search.' } }),
    });
    expect(page.getByTestId('part').textContent).toContain('50');
    part.unmount();

    const ref = await draw({ 'audit.list': refused('scope', 'Not allowed.') });
    expect(page.getByText('Not allowed.')).not.toBeNull();
    ref.unmount();

    await draw({ 'audit.list': broken });
    expect(page.getByRole('button', { name: 'Retry' })).not.toBeNull();
  });
});
