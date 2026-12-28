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
import { screen as page, within } from '@testing-library/react';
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
        holds: { records: ['products'], from: null, window_days: null, product_id: null },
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
    expect(JSON.stringify(drawn.anchors.read())).not.toContain('whsec_test_once_secret');
    expect(JSON.stringify(drawn.anchors.all().map((a) => a.label))).not.toContain('whsec_test_once_secret');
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

  it('keeps FilesSection under ?part=exports and EventsSection under ?part=webhooks', async () => {
    const exportsView = await draw({}, { part: 'exports' });
    expect(page.getByTestId('exports-card')).not.toBeNull();
    expect(page.getByTestId('files-card')).not.toBeNull();
    expect(page.queryByTestId('webhooks-card')).toBeNull();
    expect(page.queryByTestId('events-card')).toBeNull();
    exportsView.unmount();

    await draw({}, { part: 'webhooks' });
    expect(page.getByTestId('webhooks-card')).not.toBeNull();
    expect(page.getByTestId('events-card')).not.toBeNull();
    expect(page.queryByTestId('files-card')).toBeNull();
  });

  it('shows reporting tables and saved queries even when query history is empty, holds dirty after edits, and neutralizes CSV formulas', async () => {
    const drawn = await draw({
      'org.query_list': ok({
        items: [],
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
              {
                name: 'prompt_body',
                type: 'text',
                hidden: { subject: 'run_trace', level_needed: 'full' },
              },
            ],
          },
        ],
      }),
      'org.query_run': ok({
        columns: ['key', 'formula'],
        rows: [['mrfix', '=SUM(A1)']],
        row_count: 1,
        failure: null,
        is_cut: false,
        how_to_narrow: null,
        duration_ms: 5,
        rows_scanned: 1,
        read_at: now,
        hidden: [],
      }),
    });

    // Tables and saved queries remain visible despite empty history
    expect(page.getByTestId('table-products')).not.toBeNull();
    expect(page.getByTestId(`saved-query-${queryId}`)).not.toBeNull();
    // Placeholder result-row-0 is not a duplicate button
    expect(page.getByTestId('result-row-0').tagName).not.toBe('BUTTON');

    await drawn.user.click(page.getByTestId('table-products'));
    expect(page.getByText(/Run steps and outputs: needs Full/)).not.toBeNull();

    await drawn.user.type(page.getByTestId('query-sql'), 'select 1');
    expect(drawn.engine.holds.has('dirty')).toBe(true);
    await drawn.user.click(page.getByTestId('query-run'));
    await drawn.settle();
    expect(drawn.engine.holds.has('dirty')).toBe(false);

    // Editing SQL again re-engages the dirty hold
    await drawn.user.type(page.getByTestId('query-sql'), ' limit 1');
    expect(drawn.engine.holds.has('dirty')).toBe(true);

    // Download CSV neutralizes spreadsheet formula prefix
    await drawn.user.click(page.getByTestId('query-download-csv'));
    expect(drawn.platform.seen.saved.at(-1)).toMatchObject({
      name: 'query-result.csv',
      text: "key,formula\nmrfix,'=SUM(A1)",
    });
  });

  it('validates export records, shows metric.export failures, confirms file deletion, and retries failed exports', async () => {
    const failedExportId = fixedId('file', 'failed');
    const drawn = await draw({
      'org.export_list': ok({
        items: [{ ...exportRow, file_id: failedExportId, state: 'failed' }],
        next_cursor: null,
      }),
      'metric.export': refused('limit', 'Export throttled.'),
      'org.export_start': ok(exportRow),
      'org.export_schedule_set': ok({ schedule: null, ended_schedule_id: null }),
      'file.get': ok({
        ...fileBase,
        kind: 'export',
        link: 'https://files.example/export.json',
        link_expires_at: now,
      }),
      'file.delete': [
        needsConfirm('Delete Everything Codonic has.'),
        ok({ file_id: exportId, name: 'Everything Codonic has', deleted_at: now }),
      ],
    });

    // Localized file kind and export format
    expect(within(page.getByTestId(`file-${exportId}`)).getByText('Export')).not.toBeNull();
    expect(within(page.getByTestId(`export-${failedExportId}`)).getByText('JSON')).not.toBeNull();

    // metric.export failure is shown
    await drawn.user.click(page.getByTestId('metric-export-button'));
    await drawn.settle();
    expect(page.getByText('Export throttled.')).not.toBeNull();

    // Invalid record names disable start and show error
    const recordsInput = page.getByTestId('export-records');
    await drawn.user.clear(recordsInput);
    await drawn.user.type(recordsInput, 'products, nope_table');
    expect(page.getByText(/Unknown record name: nope_table/)).not.toBeNull();
    expect(page.getByTestId('export-start').getAttribute('aria-disabled')).toBe('true');

    // Fix records and add schedule
    await drawn.user.clear(recordsInput);
    await drawn.user.type(recordsInput, 'products');
    await drawn.user.click(page.getByTestId('export-schedule-add'));
    await drawn.settle();
    expect(drawn.api.callsOf('org.export_schedule_set')).toMatchObject([
      { input: { records: ['products'], format: 'json', every: 'week' } },
    ]);

    // Retry failed export
    await drawn.user.click(page.getByTestId(`export-retry-${failedExportId}`));
    await drawn.settle();
    expect(drawn.api.callsOf('org.export_start')).toMatchObject([{ input: { file_id: failedExportId } }]);

    // file.get and file.delete (DANGER)
    await drawn.user.click(page.getByTestId(`file-get-${exportId}`));
    await drawn.settle();
    expect(drawn.api.callsOf('file.get')).toMatchObject([{ input: { file_id: exportId } }]);

    await drawn.user.click(page.getByTestId(`file-delete-${exportId}`));
    await drawn.settle();
    expect(drawn.api.callsOf('file.delete').map((call) => call.confirm)).toEqual([false]);
    await drawn.user.click(page.getByTestId('confirm-yes'));
    await drawn.settle();
    expect(page.getByText('Everything Codonic has was deleted.')).not.toBeNull();
  });

  it('supports JSONL multi-record exports, warns on CSV multi-record selection, and configures moving-window schedules', async () => {
    const jsonlExportId = fixedId('file', 'jsonl');
    const rollingScheduleId = fixedId('schedule', 'rolling');
    const fixedScheduleId = fixedId('schedule', 'fixed');
    const drawn = await draw({
      'org.export_list': ok({
        items: [
          {
            ...exportRow,
            file_id: jsonlExportId,
            name: 'Multi-table JSONL',
            content_type: 'application/x-ndjson',
            format: 'jsonl',
            holds: { records: ['products', 'drafts'] },
          },
        ],
        next_cursor: null,
      }),
      'org.export_schedule_list': ok({
        items: [
          {
            schedule_id: scheduleId,
            name: 'All kept backup',
            holds: { records: ['products'], from: null, window_days: null, product_id: null },
            format: 'json',
            every: 'week',
            last_run_at: now,
            next_run_at: '2027-01-19T02:00:00.000Z',
            last_file: { file_id: exportId, state: 'ready' },
            set_by: null,
            updated_at: now,
          },
          {
            schedule_id: rollingScheduleId,
            name: 'Rolling 28d backup',
            holds: { records: ['products', 'drafts'], from: null, window_days: 28, product_id: null },
            format: 'jsonl',
            every: 'day',
            last_run_at: null,
            next_run_at: '2027-01-13T02:00:00.000Z',
            last_file: null,
            set_by: null,
            updated_at: now,
          },
          {
            schedule_id: fixedScheduleId,
            name: 'Since January backup',
            holds: { records: ['products'], from: '2027-01-01', window_days: null, product_id: null },
            format: 'csv',
            every: 'month',
            last_run_at: null,
            next_run_at: '2027-02-01T02:00:00.000Z',
            last_file: null,
            set_by: null,
            updated_at: now,
          },
        ],
        next_cursor: null,
      }),
      'org.export_start': ok({
        ...exportRow,
        file_id: jsonlExportId,
        content_type: 'application/x-ndjson',
        format: 'jsonl',
        holds: { records: ['products', 'drafts'] },
      }),
      'org.export_schedule_set': ok({ schedule: null, ended_schedule_id: null }),
    });

    // Exports table and schedules list render format and range tags clearly
    expect(within(page.getByTestId(`export-${jsonlExportId}`)).getByText('JSONL')).not.toBeNull();
    expect(
      within(page.getByTestId(`export-schedule-${scheduleId}`)).getByText('Everything kept'),
    ).not.toBeNull();
    expect(
      within(page.getByTestId(`export-schedule-${rollingScheduleId}`)).getByText('JSONL'),
    ).not.toBeNull();
    expect(
      within(page.getByTestId(`export-schedule-${rollingScheduleId}`)).getByText('Last 28 days'),
    ).not.toBeNull();
    expect(within(page.getByTestId(`export-schedule-${fixedScheduleId}`)).getByText(/From /)).not.toBeNull();

    // Selecting CSV with multiple records warns and disables start and schedule buttons
    const formatSelect = within(page.getByTestId('export-format')).getByRole('combobox');
    await drawn.user.selectOptions(formatSelect, 'csv');
    expect(
      page.getByText('CSV holds one record table at a time. Choose JSON or JSONL, or enter a single record.'),
    ).not.toBeNull();
    expect(page.getByTestId('export-start').getAttribute('aria-disabled')).toBe('true');
    expect(page.getByTestId('export-schedule-add').getAttribute('aria-disabled')).toBe('true');

    // Duplicate of the same single record counts as one table for CSV
    const recordsInput = page.getByTestId('export-records');
    await drawn.user.clear(recordsInput);
    await drawn.user.type(recordsInput, 'products, products');
    expect(
      page.queryByText(
        'CSV holds one record table at a time. Choose JSON or JSONL, or enter a single record.',
      ),
    ).toBeNull();
    expect(page.getByTestId('export-start').getAttribute('aria-disabled')).not.toBe('true');

    // Selecting JSONL allows multiple records for one-off export and moving-window schedule
    await drawn.user.clear(recordsInput);
    await drawn.user.type(recordsInput, 'products, drafts');
    await drawn.user.selectOptions(formatSelect, 'jsonl');
    await drawn.user.click(page.getByTestId('export-start'));
    await drawn.settle();
    expect(drawn.api.callsOf('org.export_start')).toMatchObject([
      { input: { records: ['products', 'drafts'], format: 'jsonl' } },
    ]);

    const rangeSelect = within(page.getByTestId('export-schedule-window')).getByRole('combobox');
    await drawn.user.selectOptions(rangeSelect, '28');
    await drawn.user.click(page.getByTestId('export-schedule-add'));
    await drawn.settle();
    expect(drawn.api.callsOf('org.export_schedule_set').at(-1)?.input).toEqual({
      records: ['products', 'drafts'],
      format: 'jsonl',
      every: 'week',
      window_days: 28,
    });

    // Fixed start date validates input and sends `from` without `window_days`
    await drawn.user.selectOptions(rangeSelect, 'from');
    expect(page.getByTestId('export-schedule-add').getAttribute('aria-disabled')).toBe('true');
    const fromInput = page.getByTestId('export-schedule-from').querySelector('input') as HTMLInputElement;
    await drawn.user.type(fromInput, '2027-01-01');
    expect(page.getByTestId('export-schedule-add').getAttribute('aria-disabled')).not.toBe('true');
    await drawn.user.click(page.getByTestId('export-schedule-add'));
    await drawn.settle();
    expect(drawn.api.callsOf('org.export_schedule_set').at(-1)?.input).toEqual({
      records: ['products', 'drafts'],
      format: 'jsonl',
      every: 'week',
      from: '2027-01-01',
    });
  });

  it('clears trace destination with its own confirm title and cleared message', async () => {
    const drawn = await draw({
      'run.trace_destination_set': [needsConfirm('Stop sending traces.'), ok({ destination: null })],
    });
    await drawn.user.click(page.getByTestId('trace-dest-clear'));
    await drawn.settle();
    expect(drawn.api.callsOf('run.trace_destination_set').map((call) => call.confirm)).toEqual([false]);
    expect(
      within(page.getByTestId('confirm')).getByRole('heading', { name: 'Clear destination' }),
    ).not.toBeNull();
    await drawn.user.click(page.getByTestId('confirm-yes'));
    await drawn.settle();
    expect(page.getByText('Trace destination cleared.')).not.toBeNull();
  });

  it('edits an existing webhook, rotates its signing secret, and holds dialog while secret is shown', async () => {
    const drawn = await draw({
      'event.webhook_save': [
        needsConfirm('Rotate secret for webhook.'),
        ok({ webhook: webhookRow, signing_secret: 'whsec_rotated_secret' }),
      ],
    });
    expect(page.getByText('Delivered')).not.toBeNull();
    await drawn.user.click(page.getByTestId(`webhook-edit-${webhookId}`));
    expect(drawn.engine.holds.has('dirty')).toBe(true);
    expect((page.getByTestId('webhook-url') as HTMLInputElement).value).toBe(webhookRow.url);

    await drawn.user.click(page.getByTestId('webhook-new-secret'));
    await drawn.user.click(page.getByTestId('webhook-save'));
    await drawn.settle();
    await drawn.user.click(page.getByTestId('confirm-yes'));
    await drawn.settle();

    expect(drawn.api.callsOf('event.webhook_save').at(-1)?.input).toMatchObject({
      webhook_id: webhookId,
      url: webhookRow.url,
      events: webhookRow.events,
      new_secret: true,
    });
    expect(drawn.engine.holds.has('dialog')).toBe(true);
    expect(page.getByText('whsec_rotated_secret')).not.toBeNull();
    await drawn.user.click(page.getByRole('button', { name: 'I saved it' }));
    expect(drawn.engine.holds.has('dialog')).toBe(false);
  });

  it('shows missed events notice and next-cursor paging, and clears retention draft on Restore', async () => {
    const drawn = await draw({
      'event.list': [
        ok({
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
          newest: 50,
          more: true,
        }),
        ok({
          missed: true,
          text: 'Cursor expired.',
          events: [],
          cursor: 50,
          newest: 50,
          more: false,
        }),
      ],
      'settings.retention_set': [
        needsConfirm('Restore browser recordings to 90 days.'),
        ok({ kind: 'recordings', name: 'Browser recordings', days: 90, platform_days: 90 }),
      ],
    });
    await drawn.user.click(page.getByTestId('events-load-more'));
    await drawn.settle();
    expect(page.getByTestId('events-missed')).not.toBeNull();
    expect(page.getByText('Cursor expired.')).not.toBeNull();

    const keptInput = page.getByTestId('kept-days-recordings') as HTMLInputElement;
    await drawn.user.clear(keptInput);
    await drawn.user.type(keptInput, '15');
    expect(drawn.engine.holds.has('dirty')).toBe(true);
    await drawn.user.click(page.getByTestId('kept-reset-recordings'));
    await drawn.settle();
    drawn.api.answer({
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
        kept: [{ kind: 'recordings', name: 'Browser recordings', days: 90, platform_days: 90 }],
        level: { ceiling: 'full', own: 'read', subjects: [] },
        autonomy: [],
        breakpoints: [],
        route_overrides: [],
      }),
    });
    await drawn.user.click(page.getByTestId('confirm-yes'));
    await drawn.settle();
    expect(drawn.api.callsOf('settings.retention_set').at(-1)?.input).toEqual({
      kind: 'recordings',
      days: null,
    });
    expect(keptInput.value).toBe('90');
  });

  it('disables data mutations while offline', async () => {
    const drawn = await draw();
    drawn.platform.setOnline(false);
    await drawn.settle();
    expect(page.getByTestId('trace-dest-clear').getAttribute('aria-disabled')).toBe('true');
    expect(page.getByTestId('data-delete-button').getAttribute('aria-disabled')).toBe('true');
  });
});
