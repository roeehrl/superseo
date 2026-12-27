/** Runners as the platform's team sees them: health, versions and counts, never a site or an account (D47). */
import type { Wire } from '@superseo/api-contract/ops';
import type { platformRunnerSchema, RunnerPolicy } from '@superseo/api-contract/ops/admin/runner';
import { type RawBuilder, sql } from 'kysely';
import type { z } from 'zod';
import type { ReadContext } from '../../context.ts';
import { orgNames, staffNames } from './names.ts';
import { readRunnerPolicy } from './policy.ts';
import { type RunnerRead, runnerColumns, showRunner } from './runners.ts';
import { noWork, type RunnerRelease, readRunnerReleases } from './versions.ts';

export type PlatformRunner = Wire<z.output<typeof platformRunnerSchema>>;

/** Every query of the platform over runners starts here: a scoped admin sees those of the scope alone. */
export const allRunners = ({ trx, scopeOrgIds }: ReadContext) =>
  trx
    .selectFrom('runners')
    .select(runnerColumns)
    .$if(scopeOrgIds !== null, (query) =>
      query.where(sql<boolean>`runners.org_id = any (${[...(scopeOrgIds ?? [])]}::uuid[])`),
    );

/** Left out everywhere: a code that ran out with nobody using it. */
export const isUsable = (now: Date): RawBuilder<boolean> =>
  sql<boolean>`(runners.state <> 'enrolling' or runners.enroll_expires_at > ${now})`;

/** Runners by what decides how they stand, over everything the caller may see. */
export const runnerGroups = ({ trx, scopeOrgIds }: ReadContext) =>
  trx
    .selectFrom('runners')
    .select([
      'state',
      'version',
      'update_channel',
      sql<boolean>`refused_at is not null`.as('is_refused'),
      sql<boolean>`online_since is not null`.as('is_online'),
      sql<number>`count(*)::integer`.as('count'),
    ])
    .where('state', '<>', 'enrolling')
    .$if(scopeOrgIds !== null, (query) =>
      query.where(sql<boolean>`org_id = any (${[...(scopeOrgIds ?? [])]}::uuid[])`),
    )
    .groupBy(['state', 'version', 'update_channel', 'is_refused', 'is_online'])
    .execute();
export type RunnerGroup = Awaited<ReturnType<typeof runnerGroups>>[number];

/** Whether an enrolled runner that nobody refused gets no work because its release is too old. */
export const isTooOld = (
  group: RunnerGroup,
  policy: RunnerPolicy,
  releases: readonly RunnerRelease[],
  now: Date,
): boolean =>
  group.state === 'enrolled' &&
  !group.is_refused &&
  noWork({ ...group, refused_at: null, refused_reason: null }, policy, releases, now) !== null;

export interface SessionSeen {
  readonly runner_id: string;
  readonly session_id: string;
  readonly kind: string;
  readonly state: string;
  readonly waits_for: string | null;
  readonly queued_at: Date;
  /** Null: it waits. */
  readonly starting_at: Date | null;
  readonly ended_at: Date | null;
  readonly challenge_count: number;
}

/** The sessions that started on these runners in a stretch of time or are still open, and those that wait. */
export async function sessionsOn(
  ctx: ReadContext,
  runnerIds: readonly string[],
  from: Date,
): Promise<SessionSeen[]> {
  if (runnerIds.length === 0) return [];
  const { rows } = await sql<SessionSeen>`
    select * from app.runner_sessions(${[...runnerIds]}::uuid[], ${from}, 'infinity')
      order by starting_at desc nulls last, session_id`.execute(ctx.trx);
  return rows;
}

export function countSessions(sessions: readonly SessionSeen[]) {
  const started = sessions.filter(({ starting_at }) => starting_at !== null);
  const among = (...states: string[]) => started.filter(({ state }) => states.includes(state)).length;
  return {
    total: started.length,
    running: among('starting', 'running', 'closing'),
    held: among('handoff'),
    finished: among('finished'),
    stopped: among('stopped'),
    failed: among('failed'),
  };
}

export function startOfDay(now: Date): Date {
  const day = new Date(now);
  day.setUTCHours(0, 0, 0, 0);
  return day;
}

export async function showPlatform(ctx: ReadContext, rows: readonly RunnerRead[]): Promise<PlatformRunner[]> {
  if (rows.length === 0) return [];
  const { policy } = await readRunnerPolicy(ctx.trx);
  const releases = await readRunnerReleases(ctx.trx);
  const orgs = await orgNames(
    ctx,
    rows.map(({ org_id }) => org_id),
  );
  const staff = await staffNames(
    ctx,
    rows.map(({ refused_by }) => refused_by),
  );
  const seen = await sessionsOn(
    ctx,
    rows.map(({ id }) => id),
    startOfDay(ctx.now),
  );
  return rows.map((row) => {
    const own = seen.filter(({ runner_id }) => runner_id === row.id);
    return {
      ...showRunner(row, policy, releases, ctx.now),
      org_id: row.org_id,
      org_name: orgs.get(row.org_id) ?? '',
      refused:
        row.refused_at === null
          ? null
          : {
              by: staff.get(row.refused_by ?? '') ?? null,
              at: row.refused_at,
              reason: row.refused_reason ?? '',
            },
      revoked_at: row.revoked_at,
      sessions_today: countSessions(own),
      sessions_waiting: own.filter(({ starting_at }) => starting_at === null).length,
    };
  });
}
