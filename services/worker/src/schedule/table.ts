/**
 * When each recurring job runs. The jobs manifest says it in words, and this says it to the worker: a cron
 * expression in UTC, and what one run is queued for. `job.schedule_set` changes a time without a release.
 *
 * The other half of the recurring work has a stored time of its own on its record, such as
 * `metric_sources.next_run_at`, and is queued by the sweep. The test of this file proves that every kind that
 * the manifest gives a schedule is on one side or the other.
 */
import { type JobKind, jobs } from '@superseo/api-contract/manifest/jobs';
import {
  accounts,
  auditSurfaces,
  connectors,
  type FindPlatformTargets,
  type FindTargets,
  mailboxes,
  openExperiments,
  openPullRequests,
  organization,
  ownPosts,
  payers,
  products,
  repliesDue,
  repositories,
  scanPairs,
  sites,
  storeListings,
  storeTerms,
  unembeddedKnowledge,
  venueListings,
  webQueries,
} from './targets.ts';

export interface Schedule {
  readonly kind: JobKind;
  /** Minute, hour, day of the month, month, day of the week, in UTC. */
  readonly cron: string;
  /** The records of each organization that it is queued for. */
  readonly each?: FindTargets;
  /** For a job of the platform with more than one run: what each of them is for. */
  readonly platform?: FindPlatformTargets;
}

/** The job that the queue's own clock starts. Everything else on a schedule hangs on it. */
export const minuteJob = 'sweep.timers' satisfies JobKind;

export const schedules: readonly Schedule[] = [
  // The platform's own upkeep, in the quiet hours and away from the backup at 03:15.
  { kind: 'worker.heartbeat', cron: '*/5 * * * *' },
  { kind: 'audit.hash_day', cron: '20 0 * * *' },
  { kind: 'db.create_partitions', cron: '40 0 * * *' },
  { kind: 'retention.purge', cron: '10 2 * * *' },
  { kind: 'metric.ops_snapshot', cron: '55 23 * * *', each: organization },
  { kind: 'collect.search_status', cron: '15 4 * * *' },
  { kind: 'billing.catalogue', cron: '25 4 * * *' },
  { kind: 'billing.read', cron: '40 4 * * *', each: payers },

  { kind: 'connector.health_check', cron: '*/10 * * * *', platform: connectors },
  { kind: 'knowledge.embed', cron: '15 * * * *', platform: unembeddedKnowledge },
  { kind: 'playbook.watch', cron: '30 5 * * *' },

  // Agents.
  { kind: 'run.analyst_daily', cron: '30 4 * * *', each: products },
  { kind: 'run.audit', cron: '0 3 * * *', each: auditSurfaces },
  { kind: 'research.scan', cron: '45 1 * * *', platform: async (_trx, now) => scanPairs(now) },
  // The date of an item and of an entry is the sweep's. This is the round over what stayed open after it.
  { kind: 'research.verify', cron: '15 1 * * *' },
  { kind: 'trial.run', cron: '0 2 1 * *', each: products },

  // Collectors with no stored time.
  { kind: 'collect.google_postmaster', cron: '5 5 * * *', each: mailboxes },
  { kind: 'mail.watch_renew', cron: '25 1 * * *', each: mailboxes },
  { kind: 'collect.site_crawl', cron: '35 2 * * *', each: sites },
  { kind: 'collect.store_reviews', cron: '10 */4 * * *', each: storeListings },
  { kind: 'collect.store_listing', cron: '50 4 * * *', each: storeListings },
  { kind: 'collect.store_ratings', cron: '55 4 * * *', each: storeListings },
  { kind: 'store.experiment_follow', cron: '0 5 * * *', each: openExperiments },
  { kind: 'collect.github_activity', cron: '20 5 * * *', each: repositories },
  { kind: 'collect.community_profile', cron: '30 5 * * 1', each: repositories },
  { kind: 'collect.security_scorecard', cron: '35 5 * * 1', each: repositories },
  { kind: 'collect.list_pull_request', cron: '40 5 * * *', each: openPullRequests },
  { kind: 'collect.venue_listing', cron: '25 5 * * *', each: venueListings },
  { kind: 'collect.account_activity', cron: '45 5 * * *', each: accounts },
  { kind: 'collect.post_numbers', cron: '50 5 * * *', each: ownPosts },
  { kind: 'placement.read_replies', cron: '*/5 * * * *', each: repliesDue },
  { kind: 'sample.web_search', cron: '15 6 * * *', each: webQueries },
  { kind: 'sample.store_search', cron: '15 6 * * 2,5', each: storeTerms },
];

export const scheduleOf = (kind: JobKind): Schedule | undefined =>
  schedules.find((entry) => entry.kind === kind);

/**
 * Kinds with a schedule in the manifest that the sweep queues, from a stored time or an organization's own time
 * of day (services/api/src/domain/machines/finders.ts). A collector that reads a `metric_sources` row runs at
 * the time of that row.
 */
export const queuedBySweep: readonly JobKind[] = [
  'connection.health_check',
  'mail.check_sending',
  'mail.full_check',
  'mail.sync',
  'research.watch',
  'run.orchestrator_turn',
  'run.supervisor_turn',
  'runway.compute',
  'sample.round_plan',
  ...jobs
    .filter(({ key, payload }) => {
      const fields: readonly string[] = payload;
      return key.startsWith('collect.') && fields.includes('metric_source_id');
    })
    .map(({ key }) => key),
];
