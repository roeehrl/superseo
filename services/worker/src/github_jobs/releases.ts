/**
 * The releases of a repository: their downloads as numbers, and what follows from a new one. Chapter 12 sections 3,
 * 4.2, 5.3 and 5.5. The daily numbers and the notices both read them, and whichever sees a tag first does the rest.
 */
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { sql } from 'kysely';
import { z } from 'zod';
import type { Point } from '../collecting/index.ts';
import type { JobContext } from '../context.ts';
import type { Asks } from './reading.ts';

export const releaseShape = z.object({
  tag: z.string(),
  is_draft: z.boolean(),
  is_prerelease: z.boolean(),
  published_at: z.string().nullable(),
  assets: z.array(z.object({ name: z.string(), downloads: z.number() })),
});
export type Release = z.infer<typeof releaseShape>;
const pageShape = z.object({ releases: z.array(releaseShape), next_cursor: z.string().nullable() });

/** Every release, or the newest ones alone. */
export async function readReleases(asks: Asks, repository: string, which: 'all' | 'newest') {
  const found: Release[] = [];
  let cursor: string | null = null;
  do {
    const answer: z.infer<typeof pageShape> = await asks.ask(
      'repository_releases',
      { repository, cursor },
      pageShape,
    );
    found.push(...answer.releases);
    cursor = which === 'all' ? answer.next_cursor : null;
  } while (cursor !== null);
  // A release that is published while the pages are read moves the others down, and one is read twice.
  return [...new Map(found.map((release) => [release.tag, release])).values()];
}

const isPublished = ({ is_draft, published_at }: Release): boolean => !is_draft && published_at !== null;
/** What the gate `release_tagged` asks for: published, no draft and no pre-release. */
const isStable = (release: Release): boolean => isPublished(release) && !release.is_prerelease;

/**
 * The running total of each file, for each release. GitHub gives no count of a day: what it grew by is worked out
 * where it is read. A product may have more than one repository, and both may have a `v1.0.0`. A release with no file has a row of its own, because the gates look for its tag.
 */
export const releasePoints = (repository: string, releases: readonly Release[], day: string): Point[] =>
  releases.filter(isPublished).flatMap(({ tag, is_prerelease, assets }) => {
    const of = { repository, release: tag, ...(is_prerelease ? { prerelease: 'true' } : {}) };
    const metric = 'github.release_downloads';
    if (assets.length === 0) return [{ metric, day, value: 0, dimensions: of }];
    return assets.map(({ name, downloads }) => ({
      metric,
      day,
      value: downloads,
      dimensions: { ...of, file: name },
    }));
  });

type Call = PortCall<Trx> & { readonly orgId: string };

/** One repository of a product, by its name as the numbers have it. */
export interface RepositoryOf {
  readonly product_id: string;
  readonly repository: string;
}

/** What a row says of its repository, whose capitals nobody looks at. */
export const isOfRepository = (repository: string) =>
  sql<boolean>`lower(dimensions ->> 'repository') = ${repository.toLowerCase()}`;

/**
 * The stable releases that nobody saw before and that came out since the repository is read. Ask before the rows of
 * this reading are written. Of a repository that is read for the first time, no release is new.
 */
export async function newReleases(
  { trx, orgId }: Call,
  { product_id, repository }: RepositoryOf,
  releases: readonly Release[],
): Promise<string[]> {
  const { rows } = await sql<{ since: Date | null; tags: string[] | null }>`
    select min(fetched_at) as since, array_agg(distinct dimensions ->> 'release')
      filter (where dimensions ->> 'release' is not null
        and dimensions ->> 'prerelease' is distinct from 'true') as tags
    from metric_snapshots
    where org_id = ${orgId} and product_id = ${product_id} and source = 'github'
      and ${isOfRepository(repository)}
      and metric_key in ('github.release_downloads', 'github.stars', 'github.outside_issues')`.execute(trx);
  const since = rows[0]?.since ?? null;
  if (since === null) return [];
  const known = new Set(rows[0]?.tags ?? []);
  return releases.flatMap((release) =>
    isStable(release) && !known.has(release.tag) && Date.parse(release.published_at ?? '') > since.getTime()
      ? [release.tag]
      : [],
  );
}

/**
 * What a release sets off in the transaction that stores it: the repository is audited again, the result of its
 * install test is read, the coding agents try it, and the task of its notes is done, because publishing them was what
 * it waited for. A notice may have asked for the same: each of these jobs finds then that it has nothing left to do.
 */
export async function followReleases(
  ctx: JobContext,
  call: Call,
  {
    product_id,
    product_source_id,
  }: { readonly product_id: string; readonly product_source_id: string | null },
  tags: readonly string[],
): Promise<void> {
  if (tags.length === 0) return;
  for (const tag of tags) {
    if (product_source_id !== null) {
      await call.enqueue({
        kind: 'collect.install_test',
        payload: { product_source_id, tag },
        key: `collect.install_test:${product_source_id}:${tag}`,
      });
    }
    await call.enqueue({
      kind: 'trial.run',
      payload: { product_id, release_tag: tag },
      key: `trial.run:${product_id}:${tag}`,
    });
  }
  await call.enqueue({
    kind: 'run.audit',
    payload: { product_id, engine: 'oss' },
    key: `run.audit:${product_id}:oss`,
  });
  const { rows } = await sql<{ id: string }>`
    select t.id from tasks t where t.org_id = ${call.orgId} and t.product_id = ${product_id}
      and t.kind = 'oss.release_notes' and t.state = 'needs_person'
      and exists (select from drafts d where d.org_id = t.org_id and d.task_id = t.id
        and d.repository_state = 'done' and d.release_tag = any(${[...tags]}::text[]))
    order by t.id for update of t`.execute(call.trx);
  for (const { id } of rows) {
    await ctx.ports.machines.transition(call, { table: 'tasks', id, from: ['needs_person'], to: 'done' });
  }
}

/** The tasks that wait for a release look at their gates again now, and not only in the next sweep. */
export async function lookAtGates(ctx: JobContext, org_id: string, product_id: string): Promise<void> {
  const waiting = await ctx.inOrg(org_id, async ({ trx }) => {
    const { rows } = await sql<{ id: string }>`
      select t.id from tasks t where t.org_id = ${org_id} and t.product_id = ${product_id}
        and t.state in ('scheduled', 'preparing', 'needs_person', 'held')
        and exists (select from jsonb_array_elements(t.gates) g
          where g ->> 'key' = 'release_tagged' and g ->> 'state' is distinct from 'met')
      order by t.id`.execute(trx);
    return rows;
  });
  for (const { id } of waiting) {
    const answer = await ctx.routes.asSystem({ org_id, kind: ctx.kind }, 'task.gate_check', {
      task_id: id,
      answers: [],
    });
    if (answer.status !== 'ok') ctx.log.warn({ task_id: id }, 'The gates of a task could not be looked at');
  }
}
