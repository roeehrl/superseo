/** What the organization and the platform both see of a runner. Chapter 24 section 11. */
import { createHash } from 'node:crypto';
import type { Wire } from '@superseo/api-contract/ops';
import type { RunnerPolicy } from '@superseo/api-contract/ops/admin/runner';
import {
  lastUpdateSchema,
  offPeriodSchema,
  type RunnerHealth,
  runnerFields,
  type UpdateChannel,
} from '@superseo/api-contract/ops/main/runner';
import type { Runners } from '@superseo/db';
import type { Selectable } from 'kysely';
import { z } from 'zod';
import { compareVersions, newestFor, noWork, type RunnerRelease } from './versions.ts';

export type RunnerRow = Selectable<Runners>;

/** The columns that an answer is made of. The hash of the code and the last address are in no answer. */
export const runnerColumns = [
  'id',
  'org_id',
  'label',
  'state',
  'enroll_expires_at',
  'enroll_started_by',
  'enrolled_at',
  'public_key',
  'image_kind',
  'version',
  'release_digest',
  'release_key_id',
  'signature_ok',
  'release_installed_at',
  'update_channel',
  'last_update',
  'last_seen_at',
  'online_since',
  'offline_since',
  'offline_periods',
  'health',
  'round_trip_ms',
  'refused_at',
  'refused_by',
  'refused_reason',
  'revoked_at',
  'revoked_by',
  'revoked_via_login_id',
  'created_at',
] as const satisfies readonly (keyof RunnerRow)[];
export type RunnerRead = Pick<RunnerRow, (typeof runnerColumns)[number]>;

const fieldsSchema = z.strictObject(runnerFields);
const reportedSchema = z.record(z.string(), z.unknown());

export const fingerprint = (key: Buffer): string =>
  `sha256:${createHash('sha256').update(key).digest('hex')}`;

export function healthOf(runner: Pick<RunnerRow, 'state' | 'refused_at' | 'online_since'>): RunnerHealth {
  if (runner.state === 'enrolling' || runner.state === 'revoked') return runner.state;
  if (runner.refused_at !== null) return 'refused';
  return runner.online_since === null ? 'off' : 'online';
}

export function showRunner(
  row: RunnerRead,
  policy: RunnerPolicy,
  releases: readonly RunnerRelease[],
  now: Date,
): Wire<z.output<typeof fieldsSchema>> {
  const newest = newestFor(row.update_channel, releases);
  const release = releases.find(({ version }) => version === row.version);
  const no_work = noWork(row, policy, releases, now);
  // Numbers and short words. Anything else that a runner writes there is no health, and is left out.
  const reported = Object.entries(reportedSchema.parse(row.health)).filter(
    (entry): entry is [string, string | number | boolean] =>
      typeof entry[1] === 'number' ||
      typeof entry[1] === 'boolean' ||
      (typeof entry[1] === 'string' && entry[1].length <= 100),
  );
  return {
    id: row.id,
    label: row.label,
    health: healthOf(row),
    gets_work: no_work === null,
    no_work,
    image_kind: row.image_kind as 'container' | 'vm' | null,
    version: row.version,
    newest_version: newest?.version ?? null,
    is_current:
      row.version === null || newest === undefined ? null : compareVersions(row.version, newest.version) >= 0,
    update_channel: row.update_channel as UpdateChannel,
    release: {
      digest: row.release_digest,
      signing_key_id: row.release_key_id,
      signature_ok: row.signature_ok,
      released_at: release?.released_at ?? null,
      installed_at: row.release_installed_at,
    },
    last_update: row.last_update === null ? null : lastUpdateSchema.parse(row.last_update),
    last_seen_at: row.last_seen_at,
    online_since: row.online_since,
    offline_since: row.offline_since,
    round_trip_ms: row.round_trip_ms,
    reported: Object.fromEntries(reported),
    key_fingerprint: row.public_key === null ? null : fingerprint(row.public_key),
    enrolled_at: row.enrolled_at,
  };
}

/* ------------------------------------------------------------------------------------------ heartbeats */

export interface OffPeriod {
  readonly from: Date;
  /** Null: it is still off. */
  readonly until: Date | null;
}

/** When it was off between two moments, the oldest first, and the share of the time that it was online. */
export function heartbeats(
  row: Pick<RunnerRow, 'enrolled_at' | 'revoked_at' | 'online_since' | 'offline_since' | 'offline_periods'>,
  from: Date,
  until: Date,
): { off: OffPeriod[]; online_percent: number | null } {
  if (row.enrolled_at === null) return { off: [], online_percent: null };
  const begins = Math.max(from.getTime(), row.enrolled_at.getTime());
  const ends = Math.min(until.getTime(), row.revoked_at?.getTime() ?? Number.POSITIVE_INFINITY);
  if (ends <= begins) return { off: [], online_percent: null };
  const kept: { from: Date; until: Date | null }[] = z
    .array(offPeriodSchema)
    .parse(row.offline_periods)
    .map((period) => ({
      from: new Date(period.from),
      until: period.until === null ? null : new Date(period.until),
    }));
  // One that has never come online since it was enrolled is off from then on.
  const offSince = row.online_since === null ? (row.offline_since ?? row.enrolled_at) : null;
  const all = offSince === null ? kept : [...kept, { from: offSince, until: null }];
  const off = all
    .map((period) => ({
      from: Math.max(period.from.getTime(), begins),
      until: Math.min(period.until?.getTime() ?? ends, ends),
      goesOn: period.until === null && row.revoked_at === null,
    }))
    .filter((period) => period.until > period.from)
    .sort((a, b) => a.from - b.from);
  let offTime = 0;
  let countedTo = begins;
  for (const period of off) {
    offTime += Math.max(0, period.until - Math.max(period.from, countedTo));
    countedTo = Math.max(countedTo, period.until);
  }
  return {
    off: off.map((period) => ({
      from: new Date(period.from),
      until: period.goesOn ? null : new Date(period.until),
    })),
    online_percent: Math.round((1 - offTime / (ends - begins)) * 1000) / 10,
  };
}
