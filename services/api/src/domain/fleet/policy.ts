/**
 * The rules that hold for every runner: the row `runner.policy` of `platform_settings`, which
 * `runner.policy_set` writes. What it leaves out stands as here. Chapter 24 section 11, chapter 21 section
 * 14.1, chapter 24 section 10.3, and the screen AdminRunners for the timings that no chapter gives. That screen
 * also has a time after which the organization is told that its runner is off. It is no rule here: chapter 28
 * section 8 and chapter 21 section 27 say what a notice is made for, and a runner that is off is not there.
 * Accounts says it (chapter 25 section 12).
 */
import { timer } from '@superseo/api-contract/manifest/timers';
import { refuse } from '@superseo/api-contract/ops';
import { type RunnerPolicy, runnerPolicySchema } from '@superseo/api-contract/ops/admin/runner';
import type { Trx } from '@superseo/db';
import { compareVersions, type RunnerRelease } from './versions.ts';

export const runnerPolicyKey = 'runner.policy';

export const firstRunnerPolicy: RunnerPolicy = {
  oldest_release: null,
  most_releases_behind: 2,
  most_days_behind: 30,
  early_days: 7,
  offline_after_seconds: 30,
  cloud_after_minutes: timer('runner_offline').lasts?.counts[0] ?? 5,
  pass_seconds: 60,
};

export interface RunnerPolicyRow {
  readonly policy: RunnerPolicy;
  /** Null: nobody has changed it. */
  readonly changed: { readonly by: string | null; readonly at: Date } | null;
}

export async function readRunnerPolicy(trx: Trx): Promise<RunnerPolicyRow> {
  const row = await trx
    .selectFrom('platform_settings')
    .select(['value', 'changed_by', 'changed_at'])
    .where('key', '=', runnerPolicyKey)
    .executeTakeFirst();
  if (row === undefined) return { policy: firstRunnerPolicy, changed: null };
  return {
    policy: { ...firstRunnerPolicy, ...runnerPolicySchema.partial().parse(row.value) },
    changed: { by: row.changed_by, at: row.changed_at },
  };
}

export type PolicyChange = { readonly [Rule in keyof RunnerPolicy]?: RunnerPolicy[Rule] | undefined };

/** The rules after a change. Refuses rules that cannot hold together, or that no runner could meet. */
export function withChange(
  before: RunnerPolicy,
  change: PolicyChange,
  releases: readonly RunnerRelease[],
): RunnerPolicy {
  const named = Object.entries(change).filter(([, rule]) => rule !== undefined);
  const after = runnerPolicySchema.parse({ ...before, ...Object.fromEntries(named) });
  const oldest = after.oldest_release;
  // Only a release on `stable` reaches the runners that have to update.
  const canUpdate = releases.some(
    ({ state, channel, version }) =>
      state === 'offered' && channel === 'stable' && oldest !== null && compareVersions(version, oldest) >= 0,
  );
  if (oldest !== null && oldest !== before.oldest_release && !canUpdate) {
    throw refuse.invalid(
      'oldest_release',
      `Nothing on stable is as new as ${oldest}, so no runner could update to it. Offer it there first.`,
    );
  }
  if (after.cloud_after_minutes * 60 < after.offline_after_seconds) {
    throw refuse.invalid(
      change.offline_after_seconds === undefined ? 'cloud_after_minutes' : 'offline_after_seconds',
      `A runner counts as off after ${after.offline_after_seconds} seconds, and cloud_after_minutes would be over before that.`,
    );
  }
  return after;
}
