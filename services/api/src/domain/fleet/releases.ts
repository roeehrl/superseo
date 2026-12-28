/** The rows of `releases` as records of an answer. Chapter 25 section 6, chapter 27 section 18. */
import type { Wire } from '@superseo/api-contract/ops';
import type { ReleaseKind, releaseSchema } from '@superseo/api-contract/ops/admin/release';
import type { Releases } from '@superseo/db';
import { type Selectable, sql } from 'kysely';
import { z } from 'zod';
import type { ReadContext } from '../../context.ts';
import { staffNames } from './names.ts';
import { compareVersions } from './versions.ts';

export type ReleaseRow = Selectable<Releases>;
export type ReleaseShown = Wire<z.output<typeof releaseSchema>>;

const imagesSchema = z.record(z.string(), z.string());

/** The releases of the servers and the apps that run now, and those that a rollback took away again. */
async function standings(ctx: ReadContext): Promise<ReadonlyMap<string, 'live' | 'rolled_back'>> {
  const { rows } = await sql<{ id: string; is_newest: boolean; next_is_rollback: boolean | null }>`
    select * from (
      select id, is_rollback, row_number() over newest = 1 as is_newest, lag(is_rollback) over newest as next_is_rollback
      from releases where kind <> 'runner'
      window newest as (partition by kind order by released_at desc, id desc)
    ) r where is_newest or next_is_rollback`.execute(ctx.trx);
  return new Map(rows.map((row) => [row.id, row.is_newest ? 'live' : 'rolled_back']));
}

/** How many enrolled runners run each version. A number, so it is the same for a scoped admin. */
async function runnersOn(
  ctx: ReadContext,
  versions: readonly string[],
): Promise<ReadonlyMap<string, number>> {
  if (versions.length === 0) return new Map();
  const rows = await ctx.trx
    .selectFrom('runners')
    .select(['version', sql<number>`count(*)::integer`.as('count')])
    .where('state', '=', 'enrolled')
    .where('version', 'in', [...versions])
    .groupBy('version')
    .execute();
  return new Map(rows.map(({ version, count }) => [version ?? '', count]));
}

export async function showReleases(ctx: ReadContext, rows: readonly ReleaseRow[]): Promise<ReleaseShown[]> {
  if (rows.length === 0) return [];
  const standing = await standings(ctx);
  const staff = await staffNames(
    ctx,
    rows.flatMap(({ released_by, withdrawn_by }) => [released_by, withdrawn_by]),
  );
  const runners = await runnersOn(
    ctx,
    rows.filter(({ kind }) => kind === 'runner').map(({ version }) => version),
  );
  return rows.map((row) => ({
    id: row.id,
    kind: row.kind as ReleaseKind,
    version: row.version,
    commit_sha: row.commit_sha,
    images: Object.entries(imagesSchema.parse(row.images)).map(([name, digest]) => ({ name, digest })),
    migrations: row.migrations,
    notes: row.notes,
    is_rollback: row.is_rollback,
    standing:
      row.kind === 'runner' ? (row.state as 'offered' | 'withdrawn') : (standing.get(row.id) ?? 'earlier'),
    released_at: row.released_at,
    released_by: staff.get(row.released_by ?? '') ?? null,
    runner:
      row.kind === 'runner'
        ? {
            channel: row.channel ?? '',
            signing_key_id: row.signing_key_id,
            runners: runners.get(row.version) ?? 0,
            withdrawn_at: row.withdrawn_at,
            withdrawn_by: staff.get(row.withdrawn_by ?? '') ?? null,
          }
        : null,
  }));
}

/** What runs now: the newest of each kind, and of the runner the newest version offered on `stable`. */
export async function liveReleases(ctx: ReadContext) {
  const rows = await ctx.trx
    .selectFrom('releases')
    .select(['id', 'kind', 'version', 'released_at'])
    .distinctOn('kind')
    .where('kind', '<>', 'runner')
    .orderBy('kind')
    .orderBy('released_at', 'desc')
    .orderBy('id', 'desc')
    .execute();
  const offered = await ctx.trx
    .selectFrom('releases')
    .select(['id', 'kind', 'version', 'released_at'])
    .where('kind', '=', 'runner')
    .where('state', '=', 'offered')
    .where('channel', '=', 'stable')
    .execute();
  const newest = offered.sort((a, b) => compareVersions(b.version, a.version)).slice(0, 1);
  return [...rows, ...newest].map((row) => ({ ...row, kind: row.kind as ReleaseKind }));
}
