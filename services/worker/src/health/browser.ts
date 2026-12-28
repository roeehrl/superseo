/** Health metrics for enrolled runners, screen-only readings, and cloud/runner browser sessions. */
import type { Database } from '@superseo/db';
import { sql } from 'kysely';
import { organizationIds } from '../context.ts';
import { formatLabels, type Gauge, toSeconds } from './format.ts';

const hourMs = 3_600_000;
const dayMs = 24 * hourMs;
const screenOnlySources = ['console_screen'] as const;

export interface BrowserSiteNumbers {
  readonly site: string;
  readonly place: string;
  readonly total: number;
  readonly succeeded: number;
  readonly failed: number;
  readonly false_completions: number;
  readonly challenged: number;
}

export interface BrowserNumbers {
  readonly runners: readonly {
    readonly org_id: string;
    readonly runner_id: string;
    readonly offline_ms: number;
  }[];
  readonly screen_only_missed: readonly {
    readonly org_id: string;
    readonly source: string;
    readonly days_missed: number;
  }[];
  readonly cloud_session_wait_ms: number;
  readonly without_progress_last_hour: number;
  readonly sessions_day: readonly BrowserSiteNumbers[];
}

function scheduleIntervalDays(schedule: unknown, source: string): number {
  if (schedule !== null && typeof schedule === 'object') {
    const every = (schedule as { every?: unknown }).every;
    if (every === 'day') return 1;
    if (every === 'week') return 7;
  }
  return source === 'console_screen' ? 7 : 1;
}

function missedScheduledDays(
  row: {
    last_ok_at: Date | null;
    created_at: Date;
    next_run_at: Date | null;
    schedule: unknown;
    source: string;
  },
  now: Date,
): number {
  if (row.next_run_at !== null && row.next_run_at > now) return 0;
  const intervalDays = scheduleIntervalDays(row.schedule, row.source);
  const intervalMs = intervalDays * dayMs;
  const anchor = row.next_run_at ?? new Date((row.last_ok_at ?? row.created_at).getTime() + intervalMs);
  if (anchor > now) return 0;
  const overdueMs = now.getTime() - anchor.getTime();
  return Math.floor(overdueMs / intervalMs) + 1;
}

function siteOfAllowList(allowList: readonly string[]): string {
  const first = allowList[0]?.trim();
  if (first === undefined || first === '') return 'unknown';
  try {
    return new URL(first.includes('://') ? first : `https://${first}`).hostname || first;
  } catch {
    return first;
  }
}

export async function readBrowserNumbers(
  { app, admin, system }: { readonly app: Database; readonly admin: Database; readonly system: Database },
  now: Date,
): Promise<BrowserNumbers> {
  const [orgIds, runnersResult, sourcesResult] = await Promise.all([
    organizationIds(system),
    admin.transaction(
      { kind: 'job', app: 'admin' },
      (trx) =>
        trx
          .selectFrom('runners')
          .select(['org_id', 'id', 'offline_since'])
          .where('state', '=', 'enrolled')
          .orderBy('org_id')
          .orderBy('id')
          .execute(),
      { readOnly: true },
    ),
    admin.transaction(
      { kind: 'job', app: 'admin' },
      (trx) =>
        trx
          .selectFrom('metric_sources')
          .select(['org_id', 'source', 'schedule', 'last_ok_at', 'next_run_at', 'created_at'])
          .where('is_on', '=', true)
          .where('source', 'in', [...screenOnlySources])
          .orderBy('org_id')
          .orderBy('source')
          .execute(),
      { readOnly: true },
    ),
  ]);

  const hourAgo = new Date(now.getTime() - hourMs);
  const dayAgo = new Date(now.getTime() - dayMs);
  let oldestWaitMs = 0;
  let withoutProgress = 0;
  const siteCounts = new Map<
    string,
    {
      site: string;
      place: string;
      total: number;
      succeeded: number;
      failed: number;
      false_completions: number;
      challenged: number;
    }
  >();

  for (const orgId of orgIds) {
    const found = await app.transaction(
      { kind: 'job', app: 'app', orgId },
      async (trx) => {
        const [summary, ended] = await Promise.all([
          sql<{ oldest_queued: Date | null; no_progress: number }>`
            select
              min(queued_at) filter (where state = 'queued' and waits_for = 'cloud_slot') as oldest_queued,
              count(*) filter (
                where end_reason = 'no_progress' and ended_at > ${hourAgo} and ended_at <= ${now}
              )::integer as no_progress
            from browser_sessions
            where org_id = ${orgId}`.execute(trx),
          sql<{
            allow_list: string[];
            place: string;
            state: string;
            is_false_completion: boolean;
            challenge_count: number;
          }>`
            select allow_list, place, state, is_false_completion, challenge_count
            from browser_sessions
            where org_id = ${orgId}
              and place is not null
              and ended_at > ${dayAgo}
              and ended_at <= ${now}`.execute(trx),
        ]);
        return { summary: summary.rows[0], ended: ended.rows };
      },
      { readOnly: true },
    );
    const oldestQueued = found.summary?.oldest_queued ?? null;
    if (oldestQueued !== null) {
      const waited = Math.max(0, now.getTime() - oldestQueued.getTime());
      if (waited > oldestWaitMs) oldestWaitMs = waited;
    }
    withoutProgress += found.summary?.no_progress ?? 0;
    for (const row of found.ended) {
      const site = siteOfAllowList(row.allow_list);
      const key = `${site}\0${row.place}`;
      const existing = siteCounts.get(key) ?? {
        site,
        place: row.place,
        total: 0,
        succeeded: 0,
        failed: 0,
        false_completions: 0,
        challenged: 0,
      };
      existing.total += 1;
      if (row.is_false_completion) existing.false_completions += 1;
      else if (row.state === 'finished') existing.succeeded += 1;
      else if (row.state === 'stopped' || row.state === 'failed') existing.failed += 1;
      if (row.challenge_count > 0) existing.challenged += 1;
      siteCounts.set(key, existing);
    }
  }

  const missedByOrgSource = new Map<string, { org_id: string; source: string; days_missed: number }>();
  for (const row of sourcesResult) {
    const missed = missedScheduledDays(row, now);
    const key = `${row.org_id}\0${row.source}`;
    const existing = missedByOrgSource.get(key);
    if (existing === undefined || missed > existing.days_missed) {
      missedByOrgSource.set(key, { org_id: row.org_id, source: row.source, days_missed: missed });
    }
  }

  return {
    runners: runnersResult.map((row) => ({
      org_id: row.org_id,
      runner_id: row.id,
      offline_ms: row.offline_since === null ? 0 : Math.max(0, now.getTime() - row.offline_since.getTime()),
    })),
    screen_only_missed: [...missedByOrgSource.values()],
    cloud_session_wait_ms: oldestWaitMs,
    without_progress_last_hour: withoutProgress,
    sessions_day: [...siteCounts.values()].sort(
      (a, b) => a.site.localeCompare(b.site) || a.place.localeCompare(b.place),
    ),
  };
}

export function renderBrowser(gauge: Gauge, browser: BrowserNumbers): void {
  gauge(
    'runner_offline_seconds',
    'How long an enrolled runner has been offline. 0 means online.',
    browser.runners.map((row) => [
      formatLabels({ organization: row.org_id, runner: row.runner_id }),
      toSeconds(row.offline_ms),
    ]),
  );
  gauge(
    'screen_only_days_missed',
    'Consecutive scheduled readings missed for a screen-only metric source.',
    browser.screen_only_missed.map((row) => [
      formatLabels({ organization: row.org_id, source: row.source }),
      row.days_missed,
    ]),
  );
  gauge(
    'cloud_session_wait_seconds',
    'How long the oldest browser session waiting for a cloud slot has waited.',
    [['', toSeconds(browser.cloud_session_wait_ms)]],
  );
  gauge(
    'browser_sessions_without_progress_last_hour',
    'Browser sessions closed in the last hour with end_reason no_progress.',
    [['', browser.without_progress_last_hour]],
  );
  gauge(
    'browser_sessions_day',
    'Browser sessions that ended in the last 24 hours by site and place.',
    browser.sessions_day.map((row) => [formatLabels({ site: row.site, place: row.place }), row.total]),
  );
  gauge(
    'browser_sessions_succeeded_day',
    'Browser sessions that finished cleanly in the last 24 hours by site and place.',
    browser.sessions_day.map((row) => [formatLabels({ site: row.site, place: row.place }), row.succeeded]),
  );
  gauge(
    'browser_sessions_failed_day',
    'Browser sessions that stopped or failed in the last 24 hours by site and place.',
    browser.sessions_day.map((row) => [formatLabels({ site: row.site, place: row.place }), row.failed]),
  );
  gauge(
    'browser_sessions_false_completion_day',
    'Browser sessions in the last 24 hours later marked as false completions by site and place.',
    browser.sessions_day.map((row) => [
      formatLabels({ site: row.site, place: row.place }),
      row.false_completions,
    ]),
  );
  gauge(
    'browser_sessions_challenged_day',
    'Browser sessions of the last 24 hours that met a challenge by site and place.',
    browser.sessions_day.map((row) => [formatLabels({ site: row.site, place: row.place }), row.challenged]),
  );
}
