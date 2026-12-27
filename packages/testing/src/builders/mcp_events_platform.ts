/**
 * The logs, the events, the outside addresses and the records of the platform. Chapter 27 sections 17 and 18.
 * Sessions, agent logins and tokens are in access.ts, and the platform's staff in tenancy.ts.
 */
import { createHash, randomUUID } from 'node:crypto';
import type {
  AbuseFlags,
  AccessLog,
  AiProviders,
  AuditLog,
  CustomerNotes,
  EventCounters,
  Events,
  ExportSchedules,
  FeatureSwitches,
  Files,
  IdempotencyKeys,
  JobAcks,
  McpCalls,
  ModelRoutes,
  Models,
  PlanLimits,
  PlatformApprovals,
  PlatformSettings,
  Prices,
  ProviderNotices,
  QueryRuns,
  Releases,
  SavedQueries,
  SecurityEvents,
  ShadowCalls,
  ShadowRuns,
  SupportSessions,
  TraceDestinations,
  WebhookDeliveries,
  Webhooks,
} from '@superseo/db';
import type { Build, Given } from './build.ts';

const minute = 60_000;
const day = 86_400_000;

const hashOf = (value: string): Buffer => createHash('sha256').update(value).digest();
const dayOf = (at: Date): string => at.toISOString().slice(0, 10);

/** Open, and it only reads. An identity has one open session: a second one takes `ended_at` and `how_ended`. */
export const buildSupportSession = (build: Build, values: Given<SupportSessions, 'identity_id' | 'org_id'>) =>
  build.row('support_sessions', {
    org_name: `Organization ${build.next()}`,
    reads_as_role: 'owner',
    reason: 'A question from the customer',
    started_at: build.at(),
    ends_at: build.at(30 * minute),
    ...values,
  });

/** A call of the main server. One of the admin server takes `server: 'admin'` and `org_id: null`. */
export const buildMcpCall = (build: Build, values: Given<McpCalls, 'org_id'>) =>
  build.row('mcp_calls', {
    at: build.at(),
    server: 'main',
    client_name: 'A coding agent',
    level: 'operate',
    tool: 'read',
    operation: 'fact.list',
    effect: 'READ',
    outcome: 'ok',
    duration_ms: 12,
    ...values,
  });

/** The trigger of `events` writes these rows. This one is for an organization that has had no event. */
export const buildEventCounter = (build: Build, values: Given<EventCounters, 'org_id'>) =>
  build.row('event_counters', { last_number: 1, ...values });

/** The database gives the number. */
export const buildEvent = (build: Build, values: Given<Events, 'org_id'>) =>
  build.row('events', {
    at: build.at(),
    name: 'task.done',
    record_kind: 'task',
    record_id: randomUUID(),
    caller_kind: 'person',
    ...values,
  });

export const buildAuditEntry = (build: Build, values: Given<AuditLog, 'org_id'>) =>
  build.row('audit_log', {
    at: build.at(),
    operation: 'fact.confirm',
    effect: 'WRITE',
    caller_kind: 'person',
    channel: 'app',
    outcome: 'ok',
    ...values,
  });

export const buildAccessEntry = (build: Build, values: Given<AccessLog, 'org_id'>) =>
  build.row('access_log', {
    at: build.at(),
    kind: 'repository_file',
    subject: 'README.md',
    caller_kind: 'person',
    ...values,
  });

export const buildSecurityEvent = (build: Build, values: Given<SecurityEvents, 'org_id'>) =>
  build.row('security_events', { at: build.at(), kind: 'refresh_token_reuse', ...values });

export function buildIdempotencyKey(build: Build, values: Given<IdempotencyKeys, 'org_id'>) {
  const n = build.next();
  return build.row('idempotency_keys', {
    app: 'app',
    caller: `person:${randomUUID()}`,
    key: `key-${n}`,
    operation: 'fact.confirm',
    body_hash: hashOf(`body-${n}`),
    answer: {},
    expires_at: build.at(day),
    ...values,
  });
}

export const buildExportSchedule = (build: Build, values: Given<ExportSchedules, 'org_id'>) =>
  build.row('export_schedules', {
    name: `Export ${build.next()}`,
    holds: { records: ['drafts'], window_days: 28 },
    format: 'csv',
    every: 'week',
    next_run_at: build.at(7 * day),
    ...values,
  });

/** An export that is being prepared. With `org_id: null` it is a file of the platform. */
export function buildFile(build: Build, values: Given<Files, 'org_id'>) {
  const n = build.next();
  const prefix = values.org_id ? `org/${values.org_id}` : 'platform';
  return build.row('files', {
    kind: 'export',
    state: 'preparing',
    name: `export-${n}.csv`,
    r2_key: `${prefix}/export-${n}.csv`,
    content_type: 'text/csv',
    ...values,
  });
}

export const buildWebhook = (build: Build, values: Given<Webhooks, 'org_id'>) =>
  build.row('webhooks', {
    url: `https://hooks.example/${build.next()}`,
    events: ['approval.approved'],
    state: 'active',
    ...values,
  });

/** A first try that arrived. */
export const buildWebhookDelivery = (
  build: Build,
  values: Given<WebhookDeliveries, 'org_id' | 'webhook_id'>,
) =>
  build.row('webhook_deliveries', {
    at: build.at(),
    event_number: build.next(),
    try: 1,
    response_code: 200,
    duration_ms: 120,
    state: 'delivered',
    ...values,
  });

export const buildSavedQuery = (build: Build, values: Given<SavedQueries, 'org_id'>) =>
  build.row('saved_queries', {
    name: `Query ${build.next()}`,
    query: 'select name from products',
    ...values,
  });

export const buildQueryRun = (build: Build, values: Given<QueryRuns, 'org_id' | 'ran_by'>) =>
  build.row('query_runs', {
    at: build.at(),
    query: 'select name from products',
    row_count: 3,
    duration_ms: 8,
    ...values,
  });

/** An organization has one. */
export const buildTraceDestination = (build: Build, values: Given<TraceDestinations, 'org_id'>) =>
  build.row('trace_destinations', { url: `https://traces.example/${build.next()}`, ...values });

export function buildAiProvider(build: Build, values: Given<AiProviders> = {}) {
  const n = build.next();
  return build.row('ai_providers', { key: `provider-${n}`, name: `Provider ${n}`, ...values });
}

export const buildModel = (build: Build, values: Given<Models, 'provider_id'>) =>
  build.row('models', {
    key: `model-${build.next()}`,
    tier: 'balanced',
    capabilities: {
      tools: true,
      structured_output: true,
      context_tokens: 200_000,
      max_output_tokens: 16_000,
    },
    ...values,
  });

/**
 * A route of the platform that is neither active nor a draft. One of an organization takes its `org_id`.
 * `pairs` and `rules` are given as JSON text.
 */
export function buildModelRoute(build: Build, values: Given<ModelRoutes> = {}) {
  const n = build.next();
  return build.row('model_routes', {
    task: `task.sample_${n}`,
    version: n,
    kind: 'fixed',
    pairs: JSON.stringify([{ provider: 'anthropic', model: 'sample' }]),
    deadline_ms: 30_000,
    ...values,
  });
}

/** An input price. Each call starts it a day earlier, so two of one model do not collide. */
export const buildPrice = (build: Build, values: Given<Prices, 'model_id'>) =>
  build.row('prices', {
    token_kind: 'input',
    starts_on: dayOf(build.at(-build.next() * day)),
    price_per_million_micros: 3_000_000,
    ...values,
  });

/**
 * A running trial of a route. One of an instruction or playbook version takes `candidate_route_id: null`
 * and that version's id.
 */
export const buildShadowRun = (build: Build, values: Given<ShadowRuns, 'candidate_route_id'>) =>
  build.row('shadow_runs', {
    task: 'draft.write',
    cost_ceiling_micros: 5_000_000,
    started_at: build.at(),
    ends_at: build.at(2 * day),
    ...values,
  });

/** A sampled call that the candidate has not been asked yet. */
export const buildShadowCall = (build: Build, values: Given<ShadowCalls, 'shadow_run_id'>) =>
  build.row('shadow_calls', { live_call_id: randomUUID(), live_call_at: build.at(), ...values });

/** A switch that is off, for everyone. */
export const buildFeatureSwitch = (build: Build, values: Given<FeatureSwitches> = {}) =>
  build.row('feature_switches', {
    key: `sample.switch_${build.next()}`,
    is_on: false,
    set_at: build.at(),
    ...values,
  });

/**
 * A limit that an organization was given of its own. A plan's takes `source: 'plan'`, a `plan` and
 * `org_id: null`.
 */
export const buildPlanLimit = (build: Build, values: Given<PlanLimits, 'org_id'>) =>
  build.row('plan_limits', { source: 'own', key: `limit_${build.next()}`, value: 10, ...values });

export const buildCustomerNote = (build: Build, values: Given<CustomerNotes, 'added_by' | 'org_id'>) =>
  build.row('customer_notes', { note: `Note ${build.next()}`, ...values });

/** Open. An organization has one open flag of each kind for each mailbox. */
export const buildAbuseFlag = (build: Build, values: Given<AbuseFlags, 'org_id'>) =>
  build.row('abuse_flags', {
    kind: 'bounces',
    counts: { sent: 100, bounced: 9 },
    level_passed: { bounce_rate: 0.05 },
    raised_at: build.at(),
    ...values,
  });

/** A pending request to delete an organization. */
export function buildPlatformApproval(build: Build, values: Given<PlatformApprovals, 'asked_by'>) {
  const n = build.next();
  return build.row('platform_approvals', {
    operation: 'customer.delete',
    input: { sample: n },
    input_hash: hashOf(`platform-approval-${n}`),
    asked_at: build.at(),
    expires_at: build.at(7 * day),
    ...values,
  });
}

/** `job_id` is the queue's number of the failed job. Without one, the row names a job of its own. */
export function buildJobAck(build: Build, values: Given<JobAcks, 'acked_by'>) {
  const n = build.next();
  return build.row('job_acks', { job_id: n, note: 'Looked at', acked_at: build.at(), ...values });
}

export const buildPlatformSetting = (build: Build, values: Given<PlatformSettings> = {}) =>
  build.row('platform_settings', {
    key: `sample.setting_${build.next()}`,
    value: JSON.stringify({}),
    changed_at: build.at(),
    ...values,
  });

export function buildProviderNotice(build: Build, values: Given<ProviderNotices> = {}) {
  const n = build.next();
  return build.row('provider_notices', {
    provider: 'google',
    kind: 'spam_rate',
    noticed_on: dayOf(build.at()),
    provider_ref: `notice-${n}`,
    ...values,
  });
}

/** A release of the servers. One of the runner takes `version`, `channel`, `signature` and `state`. */
export function buildRelease(build: Build, values: Given<Releases> = {}) {
  const n = build.next();
  return build.row('releases', {
    kind: 'server',
    version: `1.0.${n}`,
    commit_sha: createHash('sha1').update(`release-${n}`).digest('hex'),
    released_at: build.at(),
    ...values,
  });
}
