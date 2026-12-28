/** A runner as its own organization sees it: what stays on it, and what it works on. */
import type { Wire } from '@superseo/api-contract/ops';
import type { runnerSchema } from '@superseo/api-contract/ops/main/runner';
import { type RawBuilder, sql } from 'kysely';
import type { z } from 'zod';
import { actorsOf } from '../../actors.ts';
import type { ReadContext } from '../../context.ts';
import { readRunnerPolicy } from './policy.ts';
import { heartbeats, type RunnerRead, runnerColumns, showRunner } from './runners.ts';
import { readRunnerReleases } from './versions.ts';

export type OwnRunner = Wire<z.output<typeof runnerSchema>>;

export const week = 7 * 24 * 60 * 60_000;

/** The states in which a session is on its runner. */
export const liveStates = ['starting', 'running', 'handoff', 'closing'] as const;

/** Every query of the organization's runners starts here. */
export const ownRunners = ({ trx, orgId }: ReadContext) =>
  trx.selectFrom('runners').select(runnerColumns).where('org_id', '=', orgId);

/**
 * Whether the session `s` waits for this runner. It has no place yet, so it waits for each one that holds a
 * sign-in of its account. Only a sign-in names its place from the start, and waits for that one alone. The
 * admin app counts by the same rule, in `app.runner_sessions` of migration 0211.
 */
export const waitsFor = (runnerId: RawBuilder<unknown>): RawBuilder<boolean> => sql<boolean>`(
  s.state = 'queued' and s.waits_for = 'runner' and (s.runner_id is null or s.runner_id = ${runnerId})
  and exists (select from browser_profiles p
    where p.org_id = s.org_id and p.account_id = s.account_id and p.runner_id = ${runnerId}))`;

interface Counts {
  runner_id: string;
  profiles: number;
  vault_entries: number;
  recordings: number;
  sessions_live: number;
  sessions_waiting: number;
}

async function countsOf(ctx: ReadContext, ids: readonly string[]): Promise<Map<string, Counts>> {
  const { trx, orgId, productId } = ctx;
  const { rows } = await sql<Counts>`
    select r.id as runner_id,
      (select count(*) from browser_profiles p
        where p.org_id = r.org_id and p.runner_id = r.id)::integer as profiles,
      (select count(*) from vault_entries v
        where v.org_id = r.org_id and v.runner_id = r.id)::integer as vault_entries,
      (select count(*) from recordings c
        where c.org_id = r.org_id and c.runner_id = r.id and c.state in ('recording', 'stored'))::integer
        as recordings,
      (select count(*) from browser_sessions s
        where s.org_id = r.org_id and s.runner_id = r.id and s.state = any (${[...liveStates]}::text[])
          and (${productId}::uuid is null or s.product_id = ${productId}::uuid))::integer as sessions_live,
      (select count(*) from browser_sessions s
        where s.org_id = r.org_id and ${waitsFor(sql`r.id`)}
          and (${productId}::uuid is null or s.product_id = ${productId}::uuid))::integer
        as sessions_waiting
    from runners r where r.org_id = ${orgId} and r.id = any (${[...ids]}::uuid[])`.execute(trx);
  return new Map(rows.map((row) => [row.runner_id, row]));
}

/** The runners as records of an answer, in the order they were given. */
export async function showOwn(ctx: ReadContext, rows: readonly RunnerRead[]): Promise<OwnRunner[]> {
  if (rows.length === 0) return [];
  const { policy } = await readRunnerPolicy(ctx.trx);
  const releases = await readRunnerReleases(ctx.trx);
  const counts = await countsOf(
    ctx,
    rows.map(({ id }) => id),
  );
  const enrolledBy = (row: RunnerRead) => ({ by: row.enroll_started_by });
  const revokedBy = (row: RunnerRead) => ({ by: row.revoked_by, via: row.revoked_via_login_id });
  const named = await actorsOf(ctx, [...rows.map(enrolledBy), ...rows.map(revokedBy)]);
  return rows.map((row) => {
    const { runner_id: _, sessions_live = 0, sessions_waiting = 0, ...holds } = counts.get(row.id) ?? {};
    const from = new Date(ctx.now.getTime() - week);
    return {
      ...showRunner(row, policy, releases, ctx.now),
      enrolled: row.enrolled_at === null ? null : { by: named(enrolledBy(row)), at: row.enrolled_at },
      code_expires_at: row.state === 'enrolling' ? row.enroll_expires_at : null,
      revoked: row.revoked_at === null ? null : { by: named(revokedBy(row)), at: row.revoked_at },
      online_percent_7d: heartbeats(row, from, ctx.now).online_percent,
      holds: { profiles: 0, vault_entries: 0, recordings: 0, ...holds },
      sessions_live,
      sessions_waiting,
    };
  });
}
