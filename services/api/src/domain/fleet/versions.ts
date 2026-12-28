/**
 * What the releases of the runner say of one runner: whether it is on the newest one, and why it gets no work.
 * Chapter 24 section 11: work is refused to one that is more than two releases or 30 days behind.
 */
import type { RunnerPolicy } from '@superseo/api-contract/ops/admin/runner';
import type { NoWork } from '@superseo/api-contract/ops/main/runner';
import type { Trx } from '@superseo/db';

const day = 24 * 60 * 60_000;

/** Below zero: `a` is the older one. A version with a suffix, 1.2.0-rc.1, comes before the one without. */
export function compareVersions(a: string, b: string): number {
  const [left, right] = [a, b].map((version) => {
    const at = version.indexOf('-');
    const numbers = (at < 0 ? version : version.slice(0, at))
      .split('.')
      .map((part) => Number.parseInt(part, 10) || 0);
    return { numbers, suffix: at < 0 ? null : version.slice(at + 1) };
  }) as [{ numbers: number[]; suffix: string | null }, { numbers: number[]; suffix: string | null }];
  for (let place = 0; place < Math.max(left.numbers.length, right.numbers.length); place += 1) {
    const difference = (left.numbers[place] ?? 0) - (right.numbers[place] ?? 0);
    if (difference !== 0) return difference;
  }
  if (left.suffix === right.suffix) return 0;
  if (left.suffix === null) return 1;
  if (right.suffix === null) return -1;
  return left.suffix.localeCompare(right.suffix, 'en', { numeric: true });
}

export interface RunnerRelease {
  readonly version: string;
  readonly channel: string;
  readonly state: 'offered' | 'withdrawn';
  readonly released_at: Date;
}

export async function readRunnerReleases(trx: Trx): Promise<RunnerRelease[]> {
  const rows = await trx
    .selectFrom('releases')
    .select(['version', 'channel', 'state', 'released_at'])
    .where('kind', '=', 'runner')
    .orderBy('released_at', 'desc')
    .orderBy('id', 'desc')
    .execute();
  return rows.map((row) => ({
    version: row.version,
    channel: row.channel ?? '',
    state: row.state === 'offered' ? 'offered' : 'withdrawn',
    released_at: row.released_at,
  }));
}

/**
 * What a runner of this channel is offered, the newest version first. One on `early` also gets what is on
 * `stable`. One that is pinned is offered nothing, and is measured against `stable`.
 */
function offeredTo(channel: string, releases: readonly RunnerRelease[]): RunnerRelease[] {
  const channels = channel === 'early' ? ['early', 'stable'] : ['stable'];
  return releases
    .filter((release) => release.state === 'offered' && channels.includes(release.channel))
    .sort((a, b) => compareVersions(b.version, a.version));
}

export const newestFor = (channel: string, releases: readonly RunnerRelease[]): RunnerRelease | undefined =>
  offeredTo(channel, releases)[0];

export interface RunnerStanding {
  readonly state: string;
  readonly refused_at: Date | null;
  readonly refused_reason: string | null;
  readonly version: string | null;
  readonly update_channel: string;
}

const counted = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`;

/** Why the runner gets no work. Null: it gets some. */
export function noWork(
  runner: RunnerStanding,
  policy: RunnerPolicy,
  releases: readonly RunnerRelease[],
  now: Date,
): NoWork | null {
  if (runner.state === 'revoked') {
    return { reason: 'revoked', text: 'It was revoked. To use the machine again, enrol it again.' };
  }
  if (runner.state === 'enrolling') {
    return { reason: 'enrolling', text: 'Its one-time code has not been used on the machine yet.' };
  }
  if (runner.refused_at !== null) {
    return { reason: 'refused', text: `The platform gives it no work: ${runner.refused_reason ?? ''}` };
  }
  const { version } = runner;
  if (version === null) return null;
  const offered = offeredTo(runner.update_channel, releases);
  const update = offered[0] === undefined ? 'Update it.' : `Update it to ${offered[0].version}.`;
  const oldest = policy.oldest_release;
  if (oldest !== null && compareVersions(version, oldest) < 0) {
    return {
      reason: 'too_old',
      text: `It runs ${version}, and work goes to ${oldest} and newer. ${update}`,
    };
  }
  const newer = offered.filter((release) => compareVersions(release.version, version) > 0);
  const behind = new Set(newer.map((release) => release.version)).size;
  if (behind === 0) return null;
  // It is as many days behind as the first release that it did not take has been out.
  const since = Math.min(...newer.map((release) => release.released_at.getTime()));
  const days = Math.floor((now.getTime() - since) / day);
  if (behind <= policy.most_releases_behind && days <= policy.most_days_behind) return null;
  return {
    reason: 'behind',
    text: `It runs ${version}, which is ${counted(behind, 'release')} and ${counted(days, 'day')} behind. ${update}`,
  };
}
