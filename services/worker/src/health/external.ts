/**
 * Health metrics for mailboxes, external connections, forgetting sources, provider quotas, PostgreSQL health,
 * security events, and worker R2 file store requests (25 section 9).
 */
import type { FileStore } from '@superseo/api-contract/ports';
import type { Database } from '@superseo/db';
import { sql } from 'kysely';
import type pg from 'pg';
import { organizationIds } from '../context.ts';
import { type Counter, formatLabels, type Gauge, toSeconds } from './format.ts';

/** Exact kinds from `security_events_kind_check` in `services/db/migrations/0160_mcp_events_platform.sql`. */
export const securityEventKinds = [
  'refresh_token_reuse',
  'approval_hash_mismatch',
  'policy_refusal',
  'runner_pass_refused',
  'possible_injection',
  'standing_release_invalid',
  'failed_sign_ins',
  'runner_new_address',
  'admin_name_public',
  'secret_in_log',
] as const;

const hourMs = 3_600_000;
const r2NetworkMethods: ReadonlySet<string> = new Set([
  'head',
  'put',
  'get',
  'remove',
  'removeArea',
  'removeOrganization',
]);

export interface FileStoreCounts {
  readonly ok: number;
  readonly failed: number;
}

export interface FileStoreCounter {
  record(outcome: 'ok' | 'failed'): void;
  snapshot(): FileStoreCounts;
}

export function createFileStoreCounter(): FileStoreCounter {
  let ok = 0;
  let failed = 0;
  return {
    record(outcome) {
      if (outcome === 'ok') ok += 1;
      else failed += 1;
    },
    snapshot: () => ({ ok, failed }),
  };
}

/** Wraps R2-facing `FileStore` methods so every call increments `superseo_worker_file_store_requests_total`. */
export function instrumentWorkerFileStore<T extends FileStore>(files: T, counter: FileStoreCounter): T {
  return new Proxy(files, {
    get(target, property, receiver) {
      const value: unknown = Reflect.get(target, property, receiver);
      if (typeof property !== 'string' || !r2NetworkMethods.has(property) || typeof value !== 'function') {
        return value;
      }
      return async (...args: unknown[]) => {
        try {
          const result: unknown = await (value as (...inner: unknown[]) => unknown).apply(target, args);
          counter.record('ok');
          return result;
        } catch (error) {
          counter.record('failed');
          throw error;
        }
      };
    },
  });
}

export interface ExternalNumbers {
  readonly mailbox_complaints_day: readonly { readonly org_id: string; readonly complaints: number }[];
  readonly mailboxes: readonly { readonly org_id: string; readonly state: string; readonly count: number }[];
  readonly connections: readonly {
    readonly org_id: string;
    readonly provider: string;
    readonly state: string;
    readonly count: number;
  }[];
  readonly forgetting_sources: readonly {
    readonly org_id: string;
    readonly source: string;
    readonly age_ms: number;
  }[];
  readonly provider_quotas: readonly { readonly provider: string; readonly ratio: number }[];
  readonly database_connections: number;
  readonly database_connections_most: number;
  readonly database_longest_transaction_ms: number;
  readonly security_events_last_hour: Readonly<Record<(typeof securityEventKinds)[number], number>>;
  readonly file_store_requests: FileStoreCounts;
}

interface QuotaShape {
  readonly used?: unknown;
  readonly resets_at?: unknown;
  readonly paid?: {
    readonly month?: unknown;
    readonly spent_micros?: unknown;
  };
}

function quotaRatioOf(
  quota: unknown,
  connectionBudgetMicros: number | undefined,
  now: Date,
  currentMonth: string,
): number | null {
  if (quota === null || typeof quota !== 'object') return null;
  const parsed = quota as QuotaShape;
  const ratios: number[] = [];
  if (typeof parsed.used === 'number' && Number.isFinite(parsed.used)) {
    const resetAt = typeof parsed.resets_at === 'string' ? Date.parse(parsed.resets_at) : Number.NaN;
    if (Number.isNaN(resetAt) || resetAt > now.getTime()) {
      ratios.push(Math.max(0, Math.min(1, parsed.used)));
    }
  }
  if (
    connectionBudgetMicros !== undefined &&
    connectionBudgetMicros > 0 &&
    parsed.paid !== undefined &&
    parsed.paid.month === currentMonth &&
    typeof parsed.paid.spent_micros === 'number' &&
    Number.isFinite(parsed.paid.spent_micros)
  ) {
    ratios.push(Math.max(0, Math.min(1, parsed.paid.spent_micros / connectionBudgetMicros)));
  }
  return ratios.length === 0 ? null : Math.max(...ratios);
}

export async function readExternalNumbers(
  {
    pool,
    app,
    admin,
    system,
    fileStore,
  }: {
    readonly pool: pg.Pool;
    readonly app: Database;
    readonly admin: Database;
    readonly system: Database;
    readonly fileStore?: FileStoreCounter | undefined;
  },
  now: Date,
): Promise<ExternalNumbers> {
  const hourAgo = new Date(now.getTime() - hourMs);
  const currentMonth = now.toISOString().slice(0, 7);

  const [orgIds, complaintsResult, mailboxesResult, forgettingResult, securityResult, dbResult] =
    await Promise.all([
      organizationIds(system),
      admin.transaction(
        { kind: 'job', app: 'admin' },
        (trx) =>
          sql<{ org_id: string; complaints: number }>`
          select h.org_id, coalesce(sum(h.complaints), 0)::integer as complaints
          from mail_health h
          join organizations o on o.id = h.org_id
          where h.day >= ((${now}::timestamptz at time zone o.time_zone)::date - 1)
            and h.day <= (${now}::timestamptz at time zone o.time_zone)::date
          group by h.org_id
          order by h.org_id`.execute(trx),
        { readOnly: true },
      ),
      admin.transaction(
        { kind: 'job', app: 'admin' },
        (trx) =>
          sql<{ org_id: string; state: string; count: number }>`
          select org_id, state, count(*)::integer as count
          from mailboxes
          where state <> 'removed'
          group by org_id, state
          order by org_id, state`.execute(trx),
        { readOnly: true },
      ),
      admin.transaction(
        { kind: 'job', app: 'admin' },
        (trx) =>
          sql<{ org_id: string; source: string; oldest_at: Date }>`
          select org_id, source, min(coalesce(last_ok_at, created_at)) as oldest_at
          from metric_sources
          where is_on and expires_after_days is not null
          group by org_id, source
          order by org_id, source`.execute(trx),
        { readOnly: true },
      ),
      admin.transaction(
        { kind: 'job', app: 'admin' },
        (trx) =>
          sql<{ kind: string; count: number }>`
          select kind, count(*)::integer as count
          from security_events
          where at > ${hourAgo} and at <= ${now}
          group by kind`.execute(trx),
        { readOnly: true },
      ),
      pool.query<{ connections: number; max_connections: number; longest_ms: number }>(
        `select
           (select count(*)::integer from pg_stat_activity where backend_type = 'client backend') as connections,
           current_setting('max_connections')::integer as max_connections,
           coalesce((
             select max(extract(epoch from now() - xact_start) * 1000)::float8
             from pg_stat_activity
             where xact_start is not null
               and state <> 'idle'
               and usename is distinct from 'superseo_backup'
               and pid <> pg_backend_pid()
           ), 0)::float8 as longest_ms`,
      ),
    ]);

  const connections: ExternalNumbers['connections'][number][] = [];
  const quotaByProvider = new Map<string, number>();
  for (const orgId of orgIds) {
    const found = await app.transaction(
      { kind: 'job', app: 'app', orgId },
      async (trx) => {
        const [grouped, quotaRows, budgetRows] = await Promise.all([
          sql<{ provider: string; state: string; count: number }>`
            select provider, state, count(*)::integer as count
            from connections
            where org_id = ${orgId} and state <> 'removed'
            group by provider, state
            order by provider, state`.execute(trx),
          trx
            .selectFrom('connections')
            .select(['id', 'provider', 'quota'])
            .where('org_id', '=', orgId)
            .where('state', '!=', 'removed')
            .where('quota', 'is not', null)
            .execute(),
          trx
            .selectFrom('budgets')
            .select(['connection_id', 'amount_micros'])
            .where('org_id', '=', orgId)
            .where('subject', '=', 'connection')
            .where('period', '=', 'month')
            .execute(),
        ]);
        return { grouped: grouped.rows, quotaRows, budgetRows };
      },
      { readOnly: true },
    );
    for (const row of found.grouped) {
      connections.push({ org_id: orgId, ...row });
    }
    const budgetsByConnection = new Map(
      found.budgetRows.flatMap((row) =>
        row.connection_id === null ? [] : [[row.connection_id, Number(row.amount_micros)] as const],
      ),
    );
    for (const row of found.quotaRows) {
      const ratio = quotaRatioOf(row.quota, budgetsByConnection.get(row.id), now, currentMonth);
      if (ratio === null) continue;
      const prev = quotaByProvider.get(row.provider);
      if (prev === undefined || ratio > prev) quotaByProvider.set(row.provider, ratio);
    }
  }

  const securityCounts = Object.fromEntries(securityEventKinds.map((kind) => [kind, 0])) as Record<
    (typeof securityEventKinds)[number],
    number
  >;
  for (const row of securityResult.rows) {
    if ((securityEventKinds as readonly string[]).includes(row.kind)) {
      securityCounts[row.kind as (typeof securityEventKinds)[number]] = row.count;
    }
  }
  const db = dbResult.rows[0] ?? { connections: 0, max_connections: 0, longest_ms: 0 };

  return {
    mailbox_complaints_day: complaintsResult.rows,
    mailboxes: mailboxesResult.rows,
    connections,
    forgetting_sources: forgettingResult.rows.map((row) => ({
      org_id: row.org_id,
      source: row.source,
      age_ms: Math.max(0, now.getTime() - row.oldest_at.getTime()),
    })),
    provider_quotas: [...quotaByProvider.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([provider, ratio]) => ({ provider, ratio: Math.round(ratio * 10_000) / 10_000 })),
    database_connections: db.connections,
    database_connections_most: db.max_connections,
    database_longest_transaction_ms: Math.max(0, db.longest_ms),
    security_events_last_hour: securityCounts,
    file_store_requests: fileStore?.snapshot() ?? { ok: 0, failed: 0 },
  };
}

export function renderExternal(
  gauge: Gauge,
  counter: Counter,
  external: ExternalNumbers,
  overrideFileStore?: FileStoreCounts,
): void {
  const fileStore = overrideFileStore ?? external.file_store_requests;
  gauge(
    'mailbox_complaints_day',
    'Complaints about a mailbox today and yesterday.',
    external.mailbox_complaints_day.map((row) => [
      formatLabels({ organization: row.org_id }),
      row.complaints,
    ]),
  );
  gauge(
    'mailboxes',
    'Mailboxes by state, excluding removed.',
    external.mailboxes.map((row) => [
      formatLabels({ organization: row.org_id, state: row.state }),
      row.count,
    ]),
  );
  gauge(
    'connections',
    'Connections by provider and state, excluding removed.',
    external.connections.map((row) => [
      formatLabels({ organization: row.org_id, provider: row.provider, state: row.state }),
      row.count,
    ]),
  );
  gauge(
    'forgetting_source_age_seconds',
    'Seconds since a forgetting metric source was last collected or created.',
    external.forgetting_sources.map((row) => [
      formatLabels({ organization: row.org_id, source: row.source }),
      toSeconds(row.age_ms),
    ]),
  );
  gauge(
    'provider_quota_used_ratio',
    'Largest share used of a quota or paid credit at a provider.',
    external.provider_quotas.map((row) => [formatLabels({ provider: row.provider }), row.ratio]),
  );
  gauge('database_connections', 'Connections to the database in use.', [['', external.database_connections]]);
  gauge('database_connections_most', 'max_connections of the database.', [
    ['', external.database_connections_most],
  ]);
  gauge(
    'database_longest_transaction_seconds',
    'How long the oldest open transaction has been open, excluding backups.',
    [['', toSeconds(external.database_longest_transaction_ms)]],
  );
  gauge(
    'security_events_last_hour',
    'Rows of security_events in the last hour by kind.',
    securityEventKinds.map((kind) => [formatLabels({ kind }), external.security_events_last_hour[kind]]),
  );
  counter('file_store_requests_total', 'Requests of the worker to R2: ok or failed.', [
    [formatLabels({ outcome: 'ok' }), fileStore.ok],
    [formatLabels({ outcome: 'failed' }), fileStore.failed],
  ]);
}
