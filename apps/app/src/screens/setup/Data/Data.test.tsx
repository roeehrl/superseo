import type { DataOf } from '@superseo/screens/define';
import {
  type Answers,
  away,
  broken,
  fixedId,
  needsConfirm,
  ok,
  refused,
  stuck,
  waits,
} from '@superseo/screens/testing';
import { screen as page } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { conformsToList, renderScreen } from '../../testing.generated.ts';

const now = '2027-01-12T09:00:00.000Z';
const exportId = fixedId('file', 'export');
const webhookId = fixedId('webhook', 'main');
const queryId = fixedId('query', 'placements');
const scheduleId = fixedId('schedule', 'weekly');
const deliveryId = fixedId('delivery', 'one');
const runId = fixedId('run', 'balance');

const exportRow: DataOf<'main', 'org.export_list'>['items'][number] = {
  file_id: exportId,
  name: 'Everything Codonic has',
  state: 'ready',
  content_type: 'application/json',
  size_bytes: 18400,
  product_id: null,
  holds: { records: ['products'] },
  made_by: null,
  run_id: null,
  schedule: null,
  created_at: now,
  ready_at: now,
  expires_at: '2027-01-19T09:00:00.000Z',
  failed_reason: null,
  format: 'json',
};

const webhookRow: DataOf<'main', 'event.webhook_list'>['items'][number] = {
  id: webhookId,
  url: 'https://hooks.codonic.dev/superseo',
  events: ['approval.requested', 'handoff.opened'],
  state: 'paused',
  signing_secret_set_at: now,
  failing_since: null,
  paused_at: now,
  left: null,
  last_ok_at: now,
  last_event_number: 42,
  read_missed_after: 40,
  last_delivery: null,
  last_7_days: { tries: 12, arrived: 10 },
  made: { by: null, at: now },
  resumed: null,
};

const { format: _exportFormat, ...fileBase } = exportRow;

const answers: Answers<'main'> = {
  'org.query_list': ok({
    items: [
      {
        id: fixedId('query_run', 'one'),
        at: now,
        sql: 'select * from products',
        ran_by: null,
        row_count: 3,
        duration_ms: 12,
      },
    ],
    next_cursor: null,
    saved: [
      {
        query_id: queryId,
        name: 'All products',
        sql: 'select key, name from products',
        saved_by: null,
        created_at: now,
        updated_at: now,
      },
    ],
    tables: [
      {
        name: 'products',
        what: 'Your products',
        row_count: 3,
        columns: [
          { name: 'key', type: 'text', hidden: null },
          { name: 'name', type: 'text', hidden: null },
        ],
      },
    ],
  }),
  'org.export_list': ok({ items: [exportRow], next_cursor: null }),
  'org.export_schedule_list': ok({
    items: [
      {
        schedule_id: scheduleId,
        name: 'Weekly backup',
        holds: { records: ['products'], from: null, product_id: null },
        format: 'json',
        every: 'week',
        last_run_at: now,
        next_run_at: '2027-01-19T02:00:00.000Z',
        last_file: { file_id: exportId, state: 'ready' },
        set_by: null,
        updated_at: now,
      },
    ],
    next_cursor: null,
  }),
  'file.list': ok({
    items: [
      {
        ...fileBase,
        kind: 'export',
      },
    ],
    next_cursor: null,
  }),
  'run.trace_destination_get': ok({
    destination: {
      url: 'https://otel.codonic.dev/v1/traces',
      carries: 'time_and_cost',
      header_set_at: now,
      set_by: null,
      set_at: now,
    },
  }),
  'event.webhook_list': ok({ items: [webhookRow], next_cursor: null }),
  'event.webhook_delivery_list': ok({
    items: [
      {
        id: deliveryId,
        webhook_id: webhookId,
        event_number: 42,
        event_name: 'handoff.opened',
        is_test: false,
        state: 'delivered',
        try: 1,
        response_code: 200,
        duration_ms: 85,
        at: now,
        next_try_at: null,
      },
    ],
    next_cursor: null,
  }),
  'event.cursor_get': ok({ cursor: 42 }),
  'event.list': ok({
    missed: false,
    text: null,
    events: [
      {
        number: 42,
        at: now,
        name: 'handoff.opened',
        record: { kind: 'handoffs', id: fixedId('handoff', 'one') },
        product_id: null,
        state_before: null,
        state_after: 'open',
        by: null,
        operation: null,
        params: {},
        placeholder: null,
      },
    ],
    cursor: 42,
    newest: 42,
    more: false,
  }),
  'settings.get': ok({
    general: {
      time_zone: 'UTC',
      default_language: 'en',
      other_languages: [],
      reminder_times: [],
      lesson_review: 'review',
      share_lessons: false,
    },
    approver_rule: 'any_member',
    approval_expiry_days: 7,
    default_wait_hours: 24,
    backup_person: null,
    signin_from_vault: true,
    kept: [{ kind: 'recordings', name: 'Browser recordings', days: 30, platform_days: 90 }],
    level: { ceiling: 'full', own: 'read', subjects: [] },
    autonomy: [],
    breakpoints: [],
    route_overrides: [],
  }),
};

const draw = (
  more: Answers<'main'> = {},
  params: { part?: 'query' | 'exports' | 'traces' | 'webhooks' | 'kept' } = {},
) => renderScreen('Data', { params, answers: { ...answers, ...more } });

conformsToList('Data', { answers });

describe('Data screen', () => {
  it('renders query console, exports, traces, files, events, webhooks, and retention', async () => {
    await draw();
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe(
      'Ask your own data. Nothing on this page can change it.',
    );
    expect(page.getByTestId(`export-${exportId}`)).not.toBeNull();
    expect(page.getByTestId(`webhook-${webhookId}`)).not.toBeNull();
    expect(page.getByTestId('kept-recordings')).not.toBeNull();
    expect(page.getByTestId('result-row-0')).not.toBeNull();
  });

  it('runs a query, shows results, handles failure and dirty state', async () => {
    const drawn = await draw({
      'org.query_run': ok({
        columns: ['key', 'name'],
        rows: [['mrfix', 'MrFix']],
        row_count: 1,
        failure: null,
        is_cut: false,
        how_to_narrow: null,
        duration_ms: 14,
        rows_scanned: 3,
        read_at: now,
        hidden: [],
      }),
    });
    await drawn.user.type(page.getByTestId('query-sql'), 'select key, name from products');
    expect(drawn.engine.holds.has('dirty')).toBe(true);
    await drawn.user.click(page.getByTestId('query-run'));
    await drawn.settle();
    expect(drawn.api.callsOf('org.query_run')).toMatchObject([
      { input: { sql: 'select key, name from products' } },
    ]);
    expect(page.getByText('MrFix')).not.toBeNull();
    expect(page.getByTestId('result-row-0')).not.toBeNull();
  });

  it('shows nothing ran when query is refused as invalid', async () => {
    const drawn = await draw({
      'org.query_run': ok({
        columns: [],
        rows: [],
        row_count: null,
        failure: { reason: 'invalid', text: 'Only SELECT statements are allowed.' },
        is_cut: false,
        how_to_narrow: null,
        duration_ms: 1,
        rows_scanned: 0,
        read_at: now,
        hidden: [],
      }),
    });
    await drawn.user.type(page.getByTestId('query-sql'), 'delete from products');
    await drawn.user.click(page.getByTestId('query-run'));
    await drawn.settle();
    expect(page.getByText('Nothing ran.')).not.toBeNull();
  });

  it('saves a webhook (DANGER), shows the signing secret once, and resumes a paused webhook', async () => {
    const drawn = await draw({
      'event.webhook_save': [
        needsConfirm('Send events to https://new.codonic.dev/hook.'),
        ok({ webhook: webhookRow, signing_secret: 'whsec_test_once_secret' }),
      ],
      'event.webhook_resume': ok({
        webhook: { ...webhookRow, state: 'active' },
        read_missed_after: 40,
        sends_after: 42,
      }),
    });
    await drawn.user.type(page.getByTestId('webhook-url'), 'https://new.codonic.dev/hook');
    await drawn.user.click(page.getByTestId('webhook-save'));
    await drawn.settle();
    expect(drawn.api.callsOf('event.webhook_save').map((call) => call.confirm)).toEqual([false]);
    await drawn.user.click(page.getByTestId('confirm-yes'));
    await drawn.settle();
    expect(page.getByTestId('webhook-secret-once')).not.toBeNull();
    expect(page.getByText('whsec_test_once_secret')).not.toBeNull();
    await drawn.user.click(page.getByRole('button', { name: 'I saved it' }));
    expect(page.queryByTestId('webhook-secret-once')).toBeNull();

    await drawn.user.click(page.getByTestId(`webhook-resume-${webhookId}`));
    await drawn.settle();
    expect(drawn.api.callsOf('event.webhook_resume')).toMatchObject([{ input: { webhook_id: webhookId } }]);
  });

  it('handles trace destination secret header and trace export', async () => {
    const drawn = await draw({
      'run.trace_destination_set': [
        needsConfirm('Send traces to https://otel.codonic.dev/v1/traces.'),
        ok({
          destination: {
            url: 'https://otel.codonic.dev/v1/traces',
            carries: 'content',
            header_set_at: now,
            set_by: null,
            set_at: now,
          },
        }),
      ],
      'run.trace_export': ok({
        to: 'file',
        files: [{ run_id: runId, file_id: exportId, expires_at: null }],
        destination: null,
      }),
    });
    await drawn.user.type(page.getByTestId('trace-dest-header'), 'Bearer secret-token');
    await drawn.user.click(page.getByTestId('trace-dest-save'));
    await drawn.settle();
    expect(drawn.api.callsOf('run.trace_destination_set').map((call) => call.confirm)).toEqual([false]);
    await drawn.user.click(page.getByTestId('confirm-yes'));
    await drawn.settle();
    expect((page.getByTestId('trace-dest-header') as HTMLInputElement).value).toBe('');

    await drawn.user.type(page.getByTestId('trace-export-runs'), runId);
    await drawn.user.click(page.getByTestId('trace-export-button'));
    await drawn.settle();
    expect(drawn.api.callsOf('run.trace_export')).toMatchObject([
      { input: { run_ids: [runId], to: 'file' } },
    ]);
  });

  it('handles retention update (DANGER), data delete (person), and reading states', async () => {
    const drawn = await draw({
      'settings.retention_set': [
        needsConfirm('Shorten browser recordings to 14 days.'),
        ok({ kind: 'recordings', name: 'Browser recordings', days: 14, platform_days: 90 }),
      ],
      'org.data_delete': waits(fixedId('approval', 'del')),
    });
    await drawn.user.clear(page.getByTestId('kept-days-recordings'));
    await drawn.user.type(page.getByTestId('kept-days-recordings'), '14');
    await drawn.user.click(page.getByTestId('kept-save-recordings'));
    await drawn.settle();
    expect(drawn.api.callsOf('settings.retention_set').map((call) => call.confirm)).toEqual([false]);
    await drawn.user.click(page.getByTestId('confirm-yes'));
    await drawn.settle();
    expect(drawn.api.callsOf('settings.retention_set').map((call) => call.confirm)).toEqual([false, true]);

    await drawn.user.click(page.getByTestId('data-delete-button'));
    await drawn.settle();
    expect(page.getByTestId('waits')).not.toBeNull();
  });

  it('handles loading, empty, refused, broken, and away states', async () => {
    const drawn = await draw({
      'org.export_list': ok({ items: [], next_cursor: null }),
      'event.webhook_list': refused('role', 'Needs an Admin.'),
      'run.trace_destination_get': broken,
      'event.cursor_get': stuck,
    });
    expect(page.getByText('No exports yet.')).not.toBeNull();
    expect(page.getByText('Needs an Admin.')).not.toBeNull();
    expect(page.getByTestId('fault')).not.toBeNull();
    drawn.api.answer({ 'event.webhook_list': away });
    await drawn.event('webhook.paused_itself', { kind: 'webhooks', id: webhookId });
  });
});
