/**
 * Every number that a rule or a dashboard reads: what it is, and which program gives it out (25 sections 9 to 11).
 * `check.ts` holds the rules and the dashboards against this list, and the list against the programs' own source.
 */

export type Type = 'gauge' | 'counter' | 'histogram';

export interface NumberOf {
  readonly type: Type;
  readonly labels: readonly string[];
  /** Whether it is there from the first minute on, with no organization yet. A rule warns when one of these is not. */
  readonly always: boolean;
  readonly means: string;
}

/** What gives numbers out, with the start of their names and the folder of its source. */
export const programs = {
  worker: { prefix: 'superseo_worker_', source: 'services/worker/src' },
  // The API and the admin API are one program. The label `job` tells them apart.
  api: { prefix: 'superseo_api_', source: 'services/api/src' },
  broker: { prefix: 'superseo_broker_', source: 'services/broker/src' },
  // host/superseo-watch, and what a script says through host/superseo-say.
  server: { prefix: 'superseo_', source: 'infra/metrics/host' },
} as const;
export type Program = keyof typeof programs;

type Numbers = Readonly<Record<string, NumberOf>>;
const gauge = (labels: readonly string[], means: string, always = false): NumberOf => ({
  type: 'gauge',
  labels,
  always,
  means,
});
const counter = (labels: readonly string[], means: string, always = false): NumberOf => ({
  ...gauge(labels, means, always),
  type: 'counter',
});

const worker: Numbers = {
  info: gauge(['release'], 'The release that runs', true),
  oldest_waiting_job_seconds: gauge(['class'], 'How long the oldest job that is due has waited', true),
  waiting_jobs: gauge(['class'], 'Jobs that are due and not taken', true),
  running_jobs: gauge(['class'], 'Jobs that run', true),
  dispatcher_lag_seconds: gauge([], 'How long the oldest unpublished event has waited', true),
  sweep_age_seconds: gauge([], 'Since the sweep of stored times last finished', true),
  failed_jobs: gauge([], 'Jobs that failed for good and were not looked at', true),
  failed_jobs_last_hour: gauge([], 'Jobs that failed for good in the last hour', true),
  partitions_missing: gauge([], 'Tables with no partition for the next month', true),

  // ---------------------------------------------------------------------------------- section 9.1, the notifier
  notice_first_delivery_seconds: gauge(
    ['organization', 'urgency', 'of'],
    'From the event to the first push, email or digest, for the notices of the last day',
  ),
  notice_deliveries: gauge(
    ['organization', 'urgency', 'channel', 'outcome'],
    'Deliveries of the last day, delivered or failed',
  ),
  notice_nudges: gauge(['organization', 'urgency'], 'Nudges of the last day'),
  notice_escalations: gauge(['organization', 'urgency', 'to'], 'Notices of the last day that were passed on'),
  open_stop_notices: gauge(['organization'], 'Stops that wait for a person'),
  oldest_open_stop_seconds: gauge(['organization'], 'How long the oldest of them has waited'),
  notice_act_hours: gauge(['organization', 'urgency', 'of'], 'From the notice to the act, in the last week'),
  snoozed_notices: gauge(['organization', 'urgency'], 'Notices left with "Leave it until"'),
  digest_late_seconds: gauge(['organization'], 'How long the earliest digest that is due has waited'),
  runway_age_seconds: gauge(['organization'], 'Since runway.compute last finished'),

  // ------------------------------------------------------------------------- the platform's own mail, and push
  platform_mail_day: gauge(
    ['outcome'],
    "The platform's own messages of the last 24 hours. outcome: sent (all that left), bounced, complained (marked as spam). All three are there, with 0",
    true,
  ),
  platform_mail_unreported_seconds: gauge(
    [],
    'How long the oldest message of the last 24 hours that left has been without any delivery report of the mail service. 0: none waits',
    true,
  ),
  platform_mail_failing_seconds: gauge(
    [],
    'Since the first try that the mail service refused or did not answer, with no message taken since. 0: the last try was taken',
    true,
  ),
  push_tokens_refused_day: gauge([], 'Device tokens that a push service refused in the last 24 hours', true),
  push_failing_seconds: gauge(
    ['service'],
    'Since the first push that failed, with none taken since, by service: expo and web. A refused token is no failure. 0: the last push was taken. Both are there',
    true,
  ),

  // ----------------------------------------------------------- section 9.1, working alone: counts and never text
  streams_ending_soon: gauge(
    ['organization'],
    'Running streams whose date is less than 2 days away, as runway.compute last found them',
  ),
  runs_alone_days: gauge(
    ['organization'],
    'ops.runway_days of the organization: whole days until "Runs alone until"',
  ),
  standing_approvals: gauge(
    ['organization', 'kind', 'state'],
    'Rows of standing_approvals by kind and by state (proposed, active, paused, ended)',
  ),
  standing_approvals_tripped: gauge(
    ['organization', 'trip'],
    'Standing approvals in the state paused that paused themselves, by trip',
  ),
  released_standing: gauge(
    ['organization', 'days'],
    'ops.released_standing: items that left under a standing approval in the last 7 and 28 days (days="7", days="28")',
  ),
  held_for_person: gauge(
    ['organization', 'days'],
    'ops.held_for_person: items inside the scope of an active standing approval that were held for a person, in the last 7 and 28 days. 0 is said, so that the share can be worked out',
  ),
  decided_by_default: gauge(
    ['organization', 'days'],
    'ops.decided_by_default: decisions taken by default in the last 7 and 28 days',
  ),
  request_wait_hours: gauge(
    ['organization', 'days'],
    'ops.request_wait_hours: the median hours that a request waited for a person, in the last 7 and 28 days. No line where none was answered',
  ),
  requests_answered: gauge(
    ['organization', 'days'],
    'The count that ops.request_wait_hours always comes with: the requests that were approved or sent back in those days',
  ),
  switches_on: gauge(
    ['switch'],
    'The stop switches of section 12 that are on now, 1 for each: kill.outbound, kill.org_agents, kill.browser, switch.set read_only, and the hard forms OUTBOUND, AGENTS and MCP. None: no line',
  ),

  // ------------------------------------------------------------------------------------ the runner and the broker
  runner_offline_seconds: gauge(
    ['organization', 'runner'],
    'How long an enrolled runner has been offline (runners.offline_since), by the id of the runner. 0: online',
  ),
  screen_only_days_missed: gauge(
    ['organization', 'source'],
    'How many days on its schedule a screen-only reading has been missed one after the other. 0: the last one was read',
  ),
  cloud_session_wait_seconds: gauge(
    [],
    "How long the oldest browser session that waits for a slot of the cloud broker has waited (state queued, waits_for = 'cloud_slot')",
    true,
  ),
  browser_sessions_without_progress_last_hour: gauge(
    [],
    'Browser sessions closed in the last hour with end_reason no_progress',
    true,
  ),
  browser_sessions_day: gauge(
    ['site', 'place'],
    'Browser sessions that ended in the last 24 hours, by the site (first host of the allow list) and by place: cloud or runner',
  ),
  browser_sessions_challenged_day: gauge(
    ['site', 'place'],
    'Those of them that met a challenge (challenge_count > 0). There for each pair of the number before, with 0',
  ),
  browser_sessions_succeeded_day: gauge(
    ['site', 'place'],
    'Those of them that succeeded. There for each pair of browser_sessions_day, with 0',
  ),
  browser_sessions_false_completion_day: gauge(
    ['site', 'place'],
    'Those of them recorded as false completions (is_false_completion). There for each pair of browser_sessions_day, with 0',
  ),

  // ------------------------------------------------------------------------------- model providers and spending
  model_calls_10m: gauge(
    ['provider', 'outcome'],
    'Calls to a provider in the last 10 minutes, without shadow and batch: ok or failed (overloaded, timeout, auth, bad_request, rate_limited). Both are there for each enabled provider',
  ),
  model_pairs_down: gauge(
    ['provider'],
    'Pairs of an enabled provider that are marked down by the rule of packages/llm/src/health.ts: five failures in a minute, then a minute of rest. Worked out from model_calls, since each process has a memory of its own',
  ),
  model_route_failing_seconds: gauge(
    ['task'],
    'For each active route that was called in the last hour: since the first call that failed on every pair, with none answered since. 0: the last one was answered',
  ),
  model_tasks_last_hour: gauge(
    ['task', 'served_by'],
    'Calls that were answered in the last hour, by whether the first pair of the route served or a fallback. Both are there for each task that was called',
  ),
  budget_used_ratio: gauge(
    ['organization', 'subject', 'period'],
    'The largest share spent of a budget of this subject in its present period, from 0. More than 1 is over',
  ),
  platform_budget_used_ratio: gauge(
    ['provider'],
    "The share spent of the platform's own budget at a provider in its present period (ai_providers.budget_micros)",
  ),
  model_cost_last_hour_micros: gauge(
    [],
    'Cost of all model calls of the last hour, in millionths of a dollar',
    true,
  ),
  model_cost_usual_hour_micros: gauge(
    [],
    'The usual cost of an hour: the mean over the hours of the last 7 days, this one left out, in which there was a call. Not there before 24 such hours',
  ),
  model_cost_month_micros: gauge(
    ['payer', 'agent'],
    'Cost of model calls since the first of the month. payer: organization or platform. agent: the agent type, chat for the answers in a chat, or none',
  ),
  paid_reads_month_micros: gauge(
    ['provider'],
    'Cost of paid reads since the first of the month, by provider (collector_runs.cost_micros and what the connectors write)',
  ),

  // ------------------------------------------------------------- mailboxes, connections, sources and the database
  mailbox_complaints_day: gauge(
    ['organization'],
    'Complaints about a mailbox today and yesterday (mail_health)',
  ),
  mailboxes: gauge(['organization', 'state'], 'Mailboxes by state, without those that were removed'),
  connections: gauge(
    ['organization', 'provider', 'state'],
    'Connections by provider and state, without those that were removed',
  ),
  forgetting_source_age_seconds: gauge(
    ['organization', 'source'],
    'Since a source that forgets (metric_sources.expires_after_days is set, is_on) was last collected, or since it was made. The oldest of the sources of one name',
  ),
  provider_quota_used_ratio: gauge(
    ['provider'],
    'The largest share used of a quota or of a paid credit at a provider, from 0 to 1 (connections.quota), without quotas that have started again since',
  ),
  database_connections: gauge([], 'Connections to the database in use', true),
  database_connections_most: gauge([], 'max_connections of the database', true),
  database_longest_transaction_seconds: gauge(
    [],
    'How long the oldest open transaction of a program has been open, without the backup. The role of the worker needs pg_read_all_stats to see those of the others',
    true,
  ),
  security_events_last_hour: gauge(
    ['kind'],
    'Rows of security_events of the last hour, for each kind of its check, with 0',
    true,
  ),
  file_store_requests_total: counter(
    ['outcome'],
    'Requests of the worker to R2: ok or failed. Both begin at 0',
    true,
  ),
};

const api: Numbers = {
  info: gauge(['release'], 'The release that runs', true),
  ready: gauge(
    ['part'],
    'Whether the database and Redis answer, tried when it is asked: part is database or redis, 1 or 0',
    true,
  ),
  requests_total: counter(
    ['outcome'],
    'Requests that were answered: ok, refused (every answer below 500) or failed (500 and above). Without /healthz, /readyz and /version. All three begin at 0',
    true,
  ),
  request_duration_seconds: {
    type: 'histogram',
    labels: ['le'],
    always: true,
    means:
      'How long a request took. Buckets at 0.05, 0.1, 0.25, 0.5, 1, 2, 3, 5 and 10 seconds. Without event streams, live views, /mcp streams, uploads and downloads',
  },
  file_store_requests_total: counter(
    ['outcome'],
    'Requests of the API to R2: ok or failed. Both begin at 0',
    true,
  ),
};

/** superseo-watch asks the broker for these: the store is on no network with it. */
const broker: Numbers = {
  info: gauge(['release'], 'The release that runs'),
  connected: gauge([], 'Whether the line to the API is up'),
  sessions: gauge([], 'Browser sessions now'),
  sessions_most: gauge([], 'How many it takes at once'),
  memory_bytes: gauge([], 'Memory of the container'),
  memory_limit_bytes: gauge([], 'Its limit'),
  session_memory_most_bytes: gauge([], 'The most that one session held'),
  sessions_failed_total: counter([], 'Sessions that crashed or never came up'),
};

const server: Numbers = {
  host_watch_last_seconds: gauge([], 'When superseo-watch last finished', true),
  container_healthy: gauge(
    ['service'],
    'Whether a container that stays runs and passes its health check',
    true,
  ),
  container_memory_bytes: gauge(['service'], 'Memory that a container uses', true),
  container_memory_limit_bytes: gauge(['service'], 'Its limit', true),
  container_restarts_total: counter(
    ['service'],
    'Restarts that Docker made by the rule of the container',
    true,
  ),
  container_out_of_memory_total: counter(
    ['service'],
    'Times that something in it was killed for memory',
    true,
  ),
  certificate_ends_seconds: gauge(
    ['host', 'by'],
    'When a certificate ends. by: outside, or the authority of the server itself',
    true,
  ),
  log_alert_last_seconds: gauge(
    ['service', 'alert', 'level', 'organization', 'event'],
    'When a program last raised an alarm in its log, with the field `alert`',
  ),
  log_secret_last_seconds: gauge(
    ['service', 'shape'],
    'When something shaped like a secret was last in a log',
  ),
  log_lines_total: counter(['service', 'level'], 'Lines of the log'),
  backup_last_success_seconds: gauge([], 'When the last good backup ended'),
  restore_drill_last_success_seconds: gauge([], 'When a restore drill last passed'),
};

export const numbers: Readonly<Record<Program, Numbers>> = { worker, api, broker, server };

/** What the store works out of others in its own rules, and what the exporter and Grafana give out themselves. */
export const others: readonly RegExp[] = [
  /^superseo:/,
  /^node_/,
  /^prometheus_/,
  /^grafana_/,
  /^process_/,
  /^(?:up|ALERTS)$/,
];

export interface Given extends NumberOf {
  readonly name: string;
  readonly program: Program;
}

export const all: readonly Given[] = Object.entries(numbers).flatMap(([program, list]) =>
  Object.entries(list).map(([name, given]) => ({
    ...given,
    program: program as Program,
    name: `${programs[program as Program].prefix}${name}`,
  })),
);
