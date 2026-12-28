/**
 * The place of a signed-in session, by the account's `runs_on` and the sign-ins that are ready. Chapter 04 section
 * 7.1 and chapter 21 section 14.1. The opening of a session answers from it, and the placing starts by it, so that
 * a session never waits for something else than what it was said to wait for.
 */
import { type RunsOn, sessionPlace } from '@superseo/api-contract/manifest/machines/browser_session';
import type { Trx } from '@superseo/db';
import { type RunnerPolicyRow, readRunnerPolicy } from '../fleet/policy.ts';
import { noWork, type RunnerRelease, type RunnerStanding, readRunnerReleases } from '../fleet/versions.ts';

const minute = 60_000;
const day = 24 * 60 * minute;

export interface Fleet extends RunnerPolicyRow {
  readonly releases: readonly RunnerRelease[];
}
export const readFleet = async (trx: Trx): Promise<Fleet> => ({
  ...(await readRunnerPolicy(trx)),
  releases: await readRunnerReleases(trx),
});

export async function profilesOf(trx: Trx, orgId: string, accountId: string) {
  return trx
    .selectFrom('browser_profiles as profile')
    .leftJoin('runners as runner', (join) =>
      join.onRef('runner.id', '=', 'profile.runner_id').onRef('runner.org_id', '=', 'profile.org_id'),
    )
    .select([
      'profile.id',
      'profile.place',
      'profile.runner_id',
      'profile.state as profile_state',
      'profile.revision',
      'profile.reset_revision',
      'profile.signed_in_at',
      'profile.signed_in_origins',
      'profile.file_key',
      'profile.wrapped_key',
      'runner.state',
      'runner.refused_at',
      'runner.refused_reason',
      'runner.version',
      'runner.update_channel',
      'runner.online_since',
      'runner.offline_since',
    ])
    .where('profile.org_id', '=', orgId)
    .where('profile.account_id', '=', accountId)
    .orderBy('profile.last_used_at', (order) => order.desc().nullsLast())
    .orderBy('profile.id')
    .execute();
}
export type ProfileOf = Awaited<ReturnType<typeof profilesOf>>[number];

/** Since when the platform gives it nothing, though it may be connected. Null: it gives it some. */
function refusedSince(runner: RunnerStanding, { policy, changed, releases }: Fleet, now: Date): Date | null {
  const reason = noWork(runner, policy, releases, now)?.reason ?? null;
  if (reason === null) return null;
  if (reason === 'refused') return runner.refused_at;
  // It is too old from the moment that somebody named an oldest release.
  if (reason === 'too_old') return changed?.at ?? new Date(0);
  if (reason !== 'behind') return new Date(0);
  // It fell behind with one release too many, or on the day on which it had one for too long.
  const steps = releases
    .flatMap(({ released_at }) => [
      released_at.getTime(),
      released_at.getTime() + (policy.most_days_behind + 1) * day,
    ])
    .filter((at) => at <= now.getTime())
    .sort((a, b) => a - b);
  const wasBehind = (at: number) =>
    noWork(
      runner,
      policy,
      releases.filter(({ released_at }) => released_at.getTime() <= at),
      new Date(at),
    ) !== null;
  return new Date(steps.find(wasBehind) ?? now.getTime());
}

/**
 * Since when the runner of a profile takes no work: it is off, the platform refused it, or it fell behind. Null: it
 * is there and gets some. One that was never heard of has been away for longer than any wait.
 */
export function awaySince(profile: ProfileOf, fleet: Fleet, now: Date): Date | null {
  const { state, refused_at, refused_reason, version, update_channel, online_since, offline_since } = profile;
  const standing: RunnerStanding = {
    state: state ?? 'revoked',
    refused_at,
    refused_reason,
    version,
    update_channel: update_channel ?? 'stable',
  };
  const off = online_since === null ? (offline_since ?? new Date(0)) : null;
  const refused = refusedSince(standing, fleet, now);
  if (off === null || refused === null) return off ?? refused;
  return new Date(Math.min(off.getTime(), refused.getTime()));
}

export type Where =
  | { readonly is: 'runner'; readonly profile: ProfileOf }
  | { readonly is: 'cloud'; readonly profile: ProfileOf; readonly since: Date | null }
  | { readonly is: 'waits'; readonly since: Date | null }
  /** Only the switch of the platform keeps it from the one place where it is signed in. */
  | { readonly is: 'switched_off' }
  | { readonly is: 'nowhere' };

/**
 * Where the account may run now. While the platform's switch is off "every account behaves as `runner_only`"
 * (04 section 7.1), whatever it is set to.
 */
export const effectiveRunsOn = (runs_on: string, cloudIsOn: boolean): RunsOn =>
  cloudIsOn ? (runs_on as RunsOn) : 'runner_only';

export interface AboutAccount {
  readonly runs_on: string;
  readonly cloudIsOn: boolean;
  readonly profiles: readonly ProfileOf[];
  readonly fleet: Fleet;
  readonly now: Date;
  /** Whether that runner can take one more at this moment. Left out: it can. */
  readonly takes?: (profile: ProfileOf) => boolean;
}

export function whereSignedIn(about: AboutAccount): Where {
  const { runs_on, cloudIsOn, fleet, now, takes = () => true } = about;
  const ready = about.profiles.filter(({ profile_state }) => profile_state === 'ready');
  const cloud = ready.find(({ place }) => place === 'cloud');
  const rule = sessionPlace(effectiveRunsOn(runs_on, cloudIsOn));
  const usesRunners = rule.runner_online.order[0] === 'runner';
  const mayUseCloud = [...rule.runner_online.order, ...rule.runner_offline.order].includes('cloud');
  const runners = usesRunners
    ? ready
        .filter(({ place, state }) => place === 'runner' && state === 'enrolled')
        .map((profile) => ({ profile, away: awaySince(profile, fleet, now) }))
    : [];
  if (runners.length === 0) {
    if (cloud !== undefined && mayUseCloud) return { is: 'cloud', profile: cloud, since: null };
    // It may have been opened while the switch was on, and is signed in nowhere else.
    return {
      is: cloud !== undefined && !cloudIsOn && runs_on !== 'runner_only' ? 'switched_off' : 'nowhere',
    };
  }
  const there = runners.filter(({ away }) => away === null);
  const free = there.find(({ profile }) => takes(profile));
  if (free !== undefined) return { is: 'runner', profile: free.profile };
  // One that is there and full, or that dials in again, is waited for.
  if (there.length > 0) return { is: 'waits', since: null };
  const last = Math.max(...runners.map(({ away }) => away?.getTime() ?? 0));
  const since = last === 0 ? null : new Date(last);
  const isLong = now.getTime() - last >= fleet.policy.cloud_after_minutes * minute;
  return isLong && cloud !== undefined && rule.runner_offline.order[0] === 'cloud'
    ? { is: 'cloud', profile: cloud, since }
    : { is: 'waits', since };
}
