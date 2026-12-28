/**
 * The dashboards of chapter 25 sections 9 and 9.1, written as the files that Grafana reads.
 *
 *   node infra/metrics/dashboards.ts            writes grafana/provisioning/dashboards/json
 *   node infra/metrics/dashboards.ts --check    fails where a file there is not what this makes
 *
 * They show counts, times and ids. No number of the store holds a text, a recipient or a name.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const source = { type: 'prometheus', uid: 'metrics' };

interface Target {
  readonly expr: string;
  /** What a line is called: Grafana's own {{label}}. */
  readonly name?: string;
}
type Lines = readonly (readonly [value: number, colour: 'orange' | 'red'])[];

interface Panel {
  readonly title: string;
  /** One sentence that says how to read it. */
  readonly about?: string;
  readonly kind: 'stat' | 'lines' | 'table' | 'switches';
  readonly targets: readonly Target[];
  readonly unit?: string;
  /** Where the rules warn and page. */
  readonly over?: Lines;
  readonly wide?: number;
  readonly high?: number;
  readonly most?: number;
  /** For a table: the columns to leave out, and new names for others. */
  readonly without?: readonly string[];
  readonly named?: Readonly<Record<string, string>>;
}

const thresholds = (over: Lines = []) => ({
  mode: 'absolute',
  steps: [
    { color: over.length === 0 ? 'text' : 'green', value: null },
    ...over.map(([value, color]) => ({ color, value })),
  ],
});

const queries = ({ targets }: Panel, instant: boolean) =>
  targets.map(({ expr, name }, index) => ({
    datasource: source,
    refId: String.fromCharCode(65 + index),
    expr,
    ...(name === undefined ? {} : { legendFormat: name }),
    instant,
    range: !instant,
    ...(instant ? { format: 'table' } : {}),
  }));

function draw(panel: Panel, id: number, gridPos: object): object {
  const { kind, title, about, unit = 'short', over, most } = panel;
  const base = {
    id,
    title,
    ...(about === undefined ? {} : { description: about }),
    datasource: source,
    gridPos,
  };
  const defaults = {
    unit,
    min: 0,
    ...(most === undefined ? {} : { max: most }),
    thresholds: thresholds(over),
    noValue: 'No number',
  };
  if (kind === 'lines') {
    return {
      ...base,
      type: 'timeseries',
      targets: queries(panel, false),
      fieldConfig: {
        defaults: {
          ...defaults,
          color: { mode: 'palette-classic' },
          custom: {
            drawStyle: 'line',
            lineWidth: 2,
            fillOpacity: 0,
            showPoints: 'never',
            spanNulls: false,
            thresholdsStyle: { mode: over === undefined ? 'off' : 'dashed' },
          },
        },
        overrides: [],
      },
      options: {
        legend: { displayMode: 'list', placement: 'bottom', showLegend: true },
        tooltip: { mode: 'multi', sort: 'desc' },
      },
    };
  }
  if (kind === 'table') {
    const { without = [], named = {} } = panel;
    return {
      ...base,
      type: 'table',
      targets: queries(panel, true),
      fieldConfig: { defaults: { ...defaults, custom: { align: 'auto' } }, overrides: [] },
      options: { showHeader: true, cellHeight: 'sm' },
      transformations: [
        ...(panel.targets.length > 1 ? [{ id: 'merge', options: {} }] : []),
        {
          id: 'organize',
          options: {
            excludeByName: Object.fromEntries(
              ['Time', '__name__', 'job', 'instance', ...without].map((column) => [column, true]),
            ),
            renameByName: named,
          },
        },
      ],
    };
  }
  return {
    ...base,
    type: 'stat',
    targets: queries(panel, true).map((target) => ({ ...target, format: 'time_series' })),
    fieldConfig: {
      defaults: {
        ...defaults,
        ...(kind === 'switches'
          ? {
              mappings: [
                {
                  type: 'value',
                  options: { 0: { text: 'Down', color: 'red' }, 1: { text: 'Up', color: 'green' } },
                },
              ],
            }
          : {}),
      },
      overrides: [],
    },
    options: {
      reduceOptions: { calcs: ['lastNotNull'], fields: '', values: false },
      colorMode: over === undefined && kind === 'stat' ? 'none' : 'value',
      graphMode: 'none',
      justifyMode: 'auto',
      textMode: 'auto',
      orientation: 'auto',
    },
  };
}

function dashboard(uid: string, title: string, about: string, rows: readonly [string, readonly Panel[]][]) {
  const panels: object[] = [];
  let y = 0;
  let id = 1;
  for (const [heading, list] of rows) {
    panels.push({
      id: id++,
      type: 'row',
      title: heading,
      collapsed: false,
      panels: [],
      gridPos: { x: 0, y, w: 24, h: 1 },
    });
    y += 1;
    let x = 0;
    let tallest = 0;
    for (const panel of list) {
      const w = panel.wide ?? (panel.kind === 'stat' ? 6 : 12);
      const h = panel.high ?? (panel.kind === 'stat' || panel.kind === 'switches' ? 4 : 8);
      if (x + w > 24) {
        x = 0;
        y += tallest;
        tallest = 0;
      }
      panels.push(draw(panel, id++, { x, y, w, h }));
      x += w;
      tallest = Math.max(tallest, h);
    }
    y += tallest;
  }
  return {
    uid,
    title,
    description: about,
    tags: ['superseo'],
    editable: false,
    schemaVersion: 41,
    timezone: 'utc',
    refresh: '1m',
    time: { from: 'now-24h', to: 'now' },
    links: [
      {
        type: 'dashboards',
        title: 'The others',
        tags: ['superseo'],
        asDropdown: true,
        includeVars: false,
        keepTime: true,
      },
    ],
    panels,
  };
}

const minute = 60;
const hour = 3600;
const usd = 'currencyUSD';

const files: Readonly<Record<string, object>> = {
  platform: dashboard(
    'superseo-platform',
    'The platform',
    'What fires now, the programs, the queue and the server. The lines are where the rules warn and page.',
    [
      [
        'Now',
        [
          {
            title: 'Alerts that fire',
            about:
              'A page has gone to the phone. A warning is in the summary of the day. Empty: nothing fires',
            kind: 'table',
            targets: [{ expr: 'ALERTS{alertstate="firing"}' }],
            wide: 24,
            high: 9,
            without: ['alertstate', 'Value', 'instance'],
            named: { alertname: 'Alert', level: 'Level', says: 'What it says', runbook: 'Runbook' },
          },
          {
            title: 'Containers',
            about: 'Whether each runs and passes its check',
            kind: 'switches',
            targets: [{ expr: 'superseo_container_healthy', name: '{{service}}' }],
            wide: 24,
          },
          {
            title: 'The release that runs',
            kind: 'table',
            targets: [{ expr: 'superseo_worker_info or superseo_api_info or superseo_broker_info' }],
            wide: 12,
            high: 6,
            without: ['Value'],
            named: { release: 'Release' },
          },
          {
            title: 'Stop switches that are on',
            about: 'Empty: none is on. What a switch stops waits, and is not dropped',
            kind: 'table',
            targets: [{ expr: 'superseo_worker_switches_on == 1' }],
            wide: 12,
            high: 6,
            without: ['Value'],
            named: { switch: 'Switch' },
          },
        ],
      ],
      [
        'Requests',
        [
          {
            title: 'Requests a second, by what became of them',
            kind: 'lines',
            unit: 'reqps',
            targets: [
              {
                expr: 'sum by (job, outcome) (rate(superseo_api_requests_total[5m]))',
                name: '{{job}}, {{outcome}}',
              },
            ],
          },
          {
            title: 'Share that failed in the server',
            kind: 'lines',
            unit: 'percentunit',
            over: [
              [0.01, 'orange'],
              [0.05, 'red'],
            ],
            targets: [
              {
                expr: 'sum by (job) (rate(superseo_api_requests_total{outcome="failed"}[5m])) / sum by (job) (rate(superseo_api_requests_total[5m]))',
                name: '{{job}}',
              },
            ],
          },
          {
            title: 'The slowest twentieth takes longer than',
            kind: 'lines',
            unit: 's',
            over: [
              [1, 'orange'],
              [3, 'red'],
            ],
            targets: [{ expr: 'superseo:request_slowest_twentieth_seconds', name: '{{job}}' }],
          },
          {
            title: 'The event dispatcher is behind by',
            kind: 'lines',
            unit: 's',
            over: [
              [10, 'orange'],
              [60, 'red'],
            ],
            targets: [{ expr: 'superseo_worker_dispatcher_lag_seconds', name: 'dispatcher' }],
          },
        ],
      ],
      [
        'The queue',
        [
          {
            title: 'The oldest job that waits, by class',
            about:
              'Warn and page at: agents 5 and 30 minutes, mail 10 and 60, notices 2 and 10, collectors 30 minutes and 6 hours',
            kind: 'lines',
            unit: 's',
            targets: [{ expr: 'superseo_worker_oldest_waiting_job_seconds', name: '{{class}}' }],
          },
          {
            title: 'Jobs that wait, by class',
            kind: 'lines',
            targets: [{ expr: 'superseo_worker_waiting_jobs', name: '{{class}}' }],
          },
          {
            title: 'Jobs that run, by class',
            kind: 'lines',
            targets: [{ expr: 'superseo_worker_running_jobs', name: '{{class}}' }],
          },
          {
            title: 'Failed for good and not looked at',
            kind: 'stat',
            over: [[1, 'orange']],
            targets: [{ expr: 'superseo_worker_failed_jobs' }],
          },
          {
            title: 'Failed for good in the last hour',
            kind: 'stat',
            over: [
              [1, 'orange'],
              [11, 'red'],
            ],
            targets: [{ expr: 'superseo_worker_failed_jobs_last_hour' }],
          },
          {
            title: 'Since the last sweep of stored timers',
            kind: 'stat',
            unit: 's',
            over: [
              [5 * minute, 'orange'],
              [15 * minute, 'red'],
            ],
            targets: [{ expr: 'superseo_worker_sweep_age_seconds' }],
          },
        ],
      ],
      [
        'The server',
        [
          {
            title: 'Memory of the server',
            kind: 'lines',
            unit: 'percentunit',
            most: 1,
            over: [[0.85, 'red']],
            targets: [{ expr: 'superseo:memory_used_ratio', name: 'in use' }],
          },
          {
            title: 'Memory of each container, as a share of its limit',
            kind: 'lines',
            unit: 'percentunit',
            most: 1,
            targets: [
              {
                expr: 'superseo_container_memory_bytes / superseo_container_memory_limit_bytes',
                name: '{{service}}',
              },
            ],
          },
          {
            title: 'Disks',
            about: 'server is its own disk, database the attached volume',
            kind: 'lines',
            unit: 'percentunit',
            most: 1,
            over: [
              [0.7, 'orange'],
              [0.85, 'red'],
            ],
            targets: [{ expr: 'superseo:disk_used_ratio', name: '{{disk}}' }],
          },
          {
            title: 'Connections of the database in use',
            kind: 'lines',
            unit: 'percentunit',
            most: 1,
            over: [
              [0.8, 'orange'],
              [0.95, 'red'],
            ],
            targets: [{ expr: 'superseo:database_connections_ratio', name: 'in use' }],
          },
          {
            title: 'Since the last good backup',
            kind: 'stat',
            unit: 's',
            over: [[26 * hour, 'red']],
            targets: [{ expr: 'time() - superseo_backup_last_success_seconds' }],
          },
          {
            title: 'Since the last passed restore drill',
            kind: 'stat',
            unit: 's',
            over: [[35 * 24 * hour, 'orange']],
            targets: [{ expr: 'time() - superseo_restore_drill_last_success_seconds' }],
          },
          {
            title: 'Certificates end in',
            kind: 'table',
            unit: 's',
            targets: [{ expr: 'superseo_certificate_ends_seconds - time()' }],
            wide: 12,
            high: 7,
            named: { host: 'Name', by: 'Signed by', Value: 'Ends in' },
          },
          {
            title: 'Security events of the last hour',
            kind: 'table',
            targets: [{ expr: 'superseo_worker_security_events_last_hour > 0' }],
            wide: 12,
            high: 7,
            named: { kind: 'Kind', Value: 'Events' },
          },
          {
            title: 'Warnings and errors in the logs, an hour',
            kind: 'lines',
            targets: [
              {
                expr: 'sum by (service, level) (increase(superseo_log_lines_total{level=~"warn|error"}[1h]))',
                name: '{{service}}, {{level}}',
              },
            ],
            high: 7,
          },
          {
            title: 'Alarms in the logs, since',
            kind: 'table',
            unit: 's',
            targets: [{ expr: 'time() - superseo_log_alert_last_seconds' }],
            wide: 12,
            high: 7,
            named: { service: 'Program', alert: 'Alarm', level: 'Level', Value: 'Ago' },
          },
        ],
      ],
    ],
  ),

  notices: dashboard(
    'superseo-notices',
    'The notifier',
    'Whether people are reached (chapter 25 section 9.1), by organization and by urgency. Counts and times, and never a text.',
    [
      [
        'Is a stop sent at once',
        [
          {
            title: 'Stop notices open now',
            kind: 'stat',
            targets: [{ expr: 'superseo_worker_open_stop_notices', name: '{{organization}}' }],
          },
          {
            title: 'The oldest of them',
            kind: 'stat',
            unit: 's',
            over: [
              [4 * hour, 'orange'],
              [24 * hour, 'red'],
            ],
            targets: [{ expr: 'superseo_worker_oldest_open_stop_seconds', name: '{{organization}}' }],
          },
          {
            title: 'A digest is late by',
            kind: 'stat',
            unit: 's',
            over: [[hour, 'orange']],
            targets: [{ expr: 'superseo_worker_digest_late_seconds', name: '{{organization}}' }],
          },
          {
            title: 'Since runway.compute last ran',
            kind: 'stat',
            unit: 's',
            over: [[26 * hour, 'orange']],
            targets: [{ expr: 'superseo_worker_runway_age_seconds', name: '{{organization}}' }],
          },
          {
            title: 'From the event to the first delivery, the longest of the last day',
            kind: 'lines',
            unit: 's',
            targets: [
              {
                expr: 'superseo_worker_notice_first_delivery_seconds{of="longest"}',
                name: '{{urgency}}, {{organization}}',
              },
            ],
          },
          {
            title: 'Share of notices delivered, by channel',
            about: 'Of the last day. A channel that fails for everyone, or for one person',
            kind: 'lines',
            unit: 'percentunit',
            most: 1,
            targets: [
              {
                expr: 'sum by (channel) (superseo_worker_notice_deliveries{outcome="delivered"}) / sum by (channel) (superseo_worker_notice_deliveries)',
                name: '{{channel}}',
              },
            ],
          },
        ],
      ],
      [
        'Are people reached the first time',
        [
          {
            title: 'Nudges sent in the last day',
            about: 'Many mean that the first notice does not land',
            kind: 'lines',
            targets: [{ expr: 'superseo_worker_notice_nudges', name: '{{urgency}}, {{organization}}' }],
          },
          {
            title: 'Passed on in the last day, to the backup person and to the owners',
            kind: 'lines',
            targets: [
              {
                expr: 'sum by (organization, to) (superseo_worker_notice_escalations)',
                name: '{{to}}, {{organization}}',
              },
            ],
          },
          {
            title: 'Hours from a notice to an act, the average of a week',
            kind: 'lines',
            unit: 'h',
            targets: [
              {
                expr: 'superseo_worker_notice_act_hours{of="average"}',
                name: '{{urgency}}, {{organization}}',
              },
            ],
          },
          {
            title: 'Left with "Leave it until"',
            kind: 'lines',
            targets: [{ expr: 'superseo_worker_snoozed_notices', name: '{{urgency}}, {{organization}}' }],
          },
        ],
      ],
      [
        "The platform's own mail, and push",
        [
          {
            title: 'Messages of the last day, by what became of them',
            kind: 'lines',
            targets: [{ expr: 'superseo_worker_platform_mail_day', name: '{{outcome}}' }],
          },
          {
            title: 'Without a delivery report since',
            kind: 'stat',
            unit: 's',
            over: [[30 * minute, 'orange']],
            targets: [{ expr: 'superseo_worker_platform_mail_unreported_seconds' }],
          },
          {
            title: 'The mail service fails since',
            kind: 'stat',
            unit: 's',
            over: [[10 * minute, 'red']],
            targets: [{ expr: 'superseo_worker_platform_mail_failing_seconds' }],
          },
          {
            title: 'A push service fails since',
            kind: 'stat',
            unit: 's',
            over: [[15 * minute, 'red']],
            targets: [{ expr: 'superseo_worker_push_failing_seconds', name: '{{service}}' }],
          },
          {
            title: 'Device tokens refused in a day',
            kind: 'stat',
            over: [[1, 'orange']],
            targets: [{ expr: 'superseo_worker_push_tokens_refused_day' }],
          },
        ],
      ],
    ],
  ),

  alone: dashboard(
    'superseo-alone',
    'Working alone',
    'Standing approvals and what the platform did with nobody there, by organization: counts, and never a scope, an example, an item or its text (chapter 25 section 9.1).',
    [
      [
        'Each organization',
        [
          {
            title: 'Days it runs alone',
            kind: 'stat',
            unit: 'd',
            targets: [{ expr: 'superseo_worker_runs_alone_days', name: '{{organization}}' }],
            wide: 8,
          },
          {
            title: 'Stop notices open',
            kind: 'stat',
            over: [[1, 'orange']],
            targets: [{ expr: 'superseo_worker_open_stop_notices', name: '{{organization}}' }],
            wide: 8,
          },
          {
            title: 'Streams that stop in under 2 days',
            kind: 'stat',
            over: [[1, 'orange']],
            targets: [{ expr: 'superseo_worker_streams_ending_soon', name: '{{organization}}' }],
            wide: 8,
          },
        ],
      ],
      [
        'Standing approvals',
        [
          {
            title: 'By kind and by state',
            kind: 'table',
            targets: [{ expr: 'superseo_worker_standing_approvals' }],
            named: { organization: 'Organization', kind: 'Kind', state: 'State', Value: 'How many' },
          },
          {
            title: 'Paused themselves, by trip',
            about: 'Empty: none',
            kind: 'table',
            targets: [{ expr: 'superseo_worker_standing_approvals_tripped > 0' }],
            named: { organization: 'Organization', trip: 'Trip', Value: 'How many' },
          },
        ],
      ],
      [
        'The last 7 and 28 days',
        [
          {
            title: 'Items that left, by themselves',
            kind: 'table',
            targets: [{ expr: 'superseo_worker_released_standing' }],
            wide: 8,
            named: { organization: 'Organization', days: 'Days', Value: 'Items' },
          },
          {
            title: 'Items held for a person',
            kind: 'table',
            targets: [{ expr: 'superseo_worker_held_for_person' }],
            wide: 8,
            named: { organization: 'Organization', days: 'Days', Value: 'Items' },
          },
          {
            title: 'Decisions taken by default',
            kind: 'table',
            targets: [{ expr: 'superseo_worker_decided_by_default' }],
            wide: 8,
            named: { organization: 'Organization', days: 'Days', Value: 'Decisions' },
          },
          {
            title: 'Hours a request waited for a person, the median',
            kind: 'table',
            targets: [{ expr: 'superseo_worker_request_wait_hours' }],
            wide: 12,
            named: { organization: 'Organization', days: 'Days', Value: 'Hours' },
          },
          {
            title: 'How many requests that is',
            kind: 'table',
            targets: [{ expr: 'superseo_worker_requests_answered' }],
            wide: 12,
            named: { organization: 'Organization', days: 'Days', Value: 'Requests' },
          },
        ],
      ],
    ],
  ),

  browsers: dashboard(
    'superseo-browsers',
    'Browsers and what goes outward',
    'The cloud broker, the runners, the mailboxes, the connections and the sources.',
    [
      [
        'The cloud broker: a browser is what outgrows the server first',
        [
          {
            title: 'Memory of the broker',
            kind: 'lines',
            unit: 'bytes',
            targets: [
              { expr: 'superseo_broker_memory_bytes', name: 'in use' },
              { expr: 'superseo_broker_memory_limit_bytes', name: 'its limit' },
              { expr: 'superseo_broker_session_memory_most_bytes', name: 'the most of one session' },
            ],
          },
          {
            title: 'Sessions',
            kind: 'lines',
            targets: [
              { expr: 'superseo_broker_sessions', name: 'now' },
              { expr: 'superseo_broker_sessions_most', name: 'at once at most' },
            ],
          },
          {
            title: 'The line to the API',
            kind: 'switches',
            targets: [{ expr: 'superseo_broker_connected' }],
            wide: 6,
          },
          {
            title: 'The oldest session waits for a slot since',
            kind: 'stat',
            unit: 's',
            over: [
              [30 * minute, 'orange'],
              [2 * hour, 'red'],
            ],
            targets: [{ expr: 'superseo_worker_cloud_session_wait_seconds' }],
          },
          {
            title: 'Closed for no progress in an hour',
            kind: 'stat',
            over: [[3, 'orange']],
            targets: [{ expr: 'superseo_worker_browser_sessions_without_progress_last_hour' }],
          },
          {
            title: 'Sessions that failed in a day',
            kind: 'stat',
            targets: [{ expr: 'increase(superseo_broker_sessions_failed_total[1d])' }],
          },
          {
            title: 'Share of sessions with a challenge, by site and place',
            about: 'Of the last day. From 30% it is a warning',
            kind: 'table',
            unit: 'percentunit',
            targets: [
              {
                expr: 'superseo_worker_browser_sessions_challenged_day / superseo_worker_browser_sessions_day',
              },
            ],
            named: { site: 'Site', place: 'From', Value: 'Challenged' },
          },
          {
            title: 'Session outcomes, by site and place',
            about: 'Of the last day: succeeded and false completions',
            kind: 'table',
            targets: [
              { expr: 'superseo_worker_browser_sessions_succeeded_day' },
              { expr: 'superseo_worker_browser_sessions_false_completion_day' },
            ],
            named: {
              site: 'Site',
              place: 'From',
              'Value #A': 'Succeeded',
              'Value #B': 'False completions',
            },
          },
          {
            title: 'Runners offline since',
            about: '0: online',
            kind: 'table',
            unit: 's',
            targets: [{ expr: 'superseo_worker_runner_offline_seconds' }],
            named: { organization: 'Organization', runner: 'Runner', Value: 'Offline since' },
          },
        ],
      ],
      [
        'Mailboxes, connections and sources',
        [
          {
            title: 'Mailboxes by state',
            kind: 'table',
            targets: [{ expr: 'superseo_worker_mailboxes > 0' }],
            wide: 8,
            named: { organization: 'Organization', state: 'State', Value: 'Mailboxes' },
          },
          {
            title: 'Connections by state',
            kind: 'table',
            targets: [{ expr: 'superseo_worker_connections > 0' }],
            wide: 8,
            named: {
              organization: 'Organization',
              provider: 'Provider',
              state: 'State',
              Value: 'Connections',
            },
          },
          {
            title: 'Sources that forget, last collected',
            about: 'Warn at 2 days, page at 5',
            kind: 'table',
            unit: 's',
            targets: [{ expr: 'superseo_worker_forgetting_source_age_seconds' }],
            wide: 8,
            named: { organization: 'Organization', source: 'Source', Value: 'Ago' },
          },
          {
            title: 'Quota or paid credit used, by provider',
            kind: 'lines',
            unit: 'percentunit',
            over: [[0.8, 'orange']],
            targets: [{ expr: 'superseo_worker_provider_quota_used_ratio', name: '{{provider}}' }],
          },
          {
            title: 'Requests to R2 that failed',
            kind: 'lines',
            unit: 'percentunit',
            over: [[0.01, 'orange']],
            targets: [
              {
                expr: 'sum(rate({__name__=~"superseo_(api|worker)_file_store_requests_total", outcome="failed"}[5m])) / sum(rate({__name__=~"superseo_(api|worker)_file_store_requests_total"}[5m]))',
                name: 'failed',
              },
            ],
          },
        ],
      ],
    ],
  ),

  models: dashboard(
    'superseo-models',
    'Models and what they cost',
    'The model providers, the fallbacks and the spending. infra/metrics/monthly-cost.csv is the estimate to hold it against.',
    [
      [
        'The providers',
        [
          {
            title: 'Share of calls that failed, by provider',
            about: 'Of 10 minutes',
            kind: 'lines',
            unit: 'percentunit',
            over: [[0.1, 'orange']],
            targets: [
              {
                expr: 'superseo_worker_model_calls_10m{outcome="failed"} / ignoring (outcome) sum without (outcome) (superseo_worker_model_calls_10m)',
                name: '{{provider}}',
              },
            ],
          },
          {
            title: 'Pairs marked down, by provider',
            kind: 'lines',
            targets: [{ expr: 'superseo_worker_model_pairs_down', name: '{{provider}}' }],
          },
          {
            title: 'Share served by a fallback, by task',
            about: 'Of an hour',
            kind: 'lines',
            unit: 'percentunit',
            over: [[0.3, 'orange']],
            targets: [
              {
                expr: 'superseo_worker_model_tasks_last_hour{served_by="fallback"} / ignoring (served_by) sum without (served_by) (superseo_worker_model_tasks_last_hour)',
                name: '{{task}}',
              },
            ],
          },
          {
            title: 'Routes with every pair down, since',
            kind: 'lines',
            unit: 's',
            over: [[5 * minute, 'red']],
            targets: [{ expr: 'superseo_worker_model_route_failing_seconds > 0', name: '{{task}}' }],
          },
        ],
      ],
      [
        'Spending',
        [
          {
            title: 'Cost of an hour, and three times the usual',
            kind: 'lines',
            unit: usd,
            targets: [
              { expr: 'superseo_worker_model_cost_last_hour_micros / 1e6', name: 'the last hour' },
              {
                expr: '3 * superseo_worker_model_cost_usual_hour_micros / 1e6',
                name: 'three times the usual',
              },
            ],
          },
          {
            title: 'Budgets used',
            kind: 'lines',
            unit: 'percentunit',
            over: [
              [0.8, 'orange'],
              [1, 'red'],
            ],
            targets: [
              {
                expr: 'superseo_worker_budget_used_ratio',
                name: '{{subject}}, {{period}}, {{organization}}',
              },
              { expr: 'superseo_worker_platform_budget_used_ratio', name: 'the platform at {{provider}}' },
            ],
          },
          {
            title: 'Models this month, by who pays and by agent',
            kind: 'table',
            unit: usd,
            targets: [{ expr: 'superseo_worker_model_cost_month_micros / 1e6' }],
            named: { payer: 'Paid by', agent: 'Agent', Value: 'Dollars' },
          },
          {
            title: 'Paid reads this month, by provider',
            kind: 'table',
            unit: usd,
            targets: [{ expr: 'superseo_worker_paid_reads_month_micros / 1e6' }],
            named: { provider: 'Provider', Value: 'Dollars' },
          },
        ],
      ],
    ],
  ),
};

const folder = fileURLToPath(new URL('grafana/provisioning/dashboards/json/', import.meta.url));
const checks = process.argv.includes('--check');
mkdirSync(folder, { recursive: true });
let stale = false;
for (const [name, content] of Object.entries(files)) {
  const path = `${folder}${name}.json`;
  // A list of one word stands on one line, as Biome writes it.
  const text = `${JSON.stringify(content, null, 2).replace(/\[\n\s+("[^"\n]*")\n\s+\]/g, '[$1]')}\n`;
  if (!checks) writeFileSync(path, text);
  else if (readFileSync(path, 'utf8') !== text) {
    stale = true;
    process.stderr.write(
      `${name}.json is not what dashboards.ts makes. Run: node infra/metrics/dashboards.ts\n`,
    );
  }
}
process.exitCode = stale ? 1 : 0;
