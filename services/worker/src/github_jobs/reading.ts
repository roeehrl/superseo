/**
 * How a job reads a repository of the organization for which nobody makes a row of `metric_sources`: its activity,
 * its community profile and its scorecard. Chapter 12 section 4.2. Such a reading starts from the repository of the
 * product, has no row of `collector_runs`, and what fails is in the log of the job. Its raw answers are not kept: no row
 * would name them, so nothing would remove them after their time.
 */
import { seenRepository } from '@superseo/api/sources';
import { isConnectorError } from '@superseo/connectors';
import { z } from 'zod';
import { UnreadableError } from '../collecting/index.ts';
import type { JobContext } from '../context.ts';
import { GiveUpError, type Later, later } from '../define.ts';

export const repositoryPayload = z.object({ org_id: z.uuid(), product_source_id: z.uuid() });
export type RepositoryPayload = z.infer<typeof repositoryPayload>;

export interface Asks {
  /** One read of a provider. The answer is held against `shape`. */
  ask<Answer>(method: string, args: unknown, shape: z.ZodType<Answer>): Promise<Answer>;
}

export interface RepositoryToRead extends Asks {
  readonly ctx: JobContext;
  readonly org_id: string;
  readonly product_id: string;
  readonly source_id: string;
  /** As GitHub writes it. */
  readonly repository: string;
  readonly connection_id: string;
  readonly added_at: Date;
}

/**
 * What this provider answers over this connection, in the form that is expected. `keep_raw: false` is for a reader
 * that writes the key of the raw answer on no row, because whatever removes such a file after its time goes by the rows.
 */
export function asksOf(
  ctx: JobContext,
  orgId: string,
  {
    keep_raw = false,
    ...from
  }: { readonly provider: string; readonly connection_id: string | null; readonly keep_raw?: boolean },
): Asks {
  return {
    async ask(method, args, shape) {
      const { answer } = await ctx.ports.connectors.host.read(orgId, {
        ...from,
        method,
        args,
        keep_raw,
        onRaw: ({ key }) => ctx.log.debug({ method, raw_file_key: key }, 'A raw answer is kept'),
        signal: ctx.signal,
      });
      const read = shape.safeParse(answer);
      if (read.success) return read.data;
      const where = read.error.issues[0]?.path.join('.') ?? '';
      throw new UnreadableError(`The answer has another form than expected${where && `, at ${where}`}`);
    },
  };
}

/** After these no other try can work before somebody acts: the connection says so by itself. */
const lost: ReadonlySet<string> = new Set([
  'credential_refused',
  'app_refused',
  'forbidden',
  'not_connected',
  'connection_lost',
  'paused',
  'read_only',
  'connector_off',
  'budget_spent',
]);
/** A provider that takes calls again only after this is read by the next run of the schedule. */
const waitsAtMostMs = 24 * 3_600_000;

/**
 * Tells the failures apart. A provider that names a time is waited for without using up a try, what only a person
 * can mend ends the tries, and anything else is tried again.
 */
export async function orWait(
  ctx: JobContext,
  work: () => Promise<Later | undefined>,
): Promise<Later | undefined> {
  try {
    return await work();
  } catch (error) {
    if (!isConnectorError(error)) throw error;
    if (lost.has(error.kind)) throw new GiveUpError(error.message);
    if (error.retry_at === null) {
      if (error.kind === 'rate_limited' || error.kind === 'quota_spent') {
        return later(new Date(ctx.clock.now().getTime() + 10 * 60_000), error.message);
      }
      throw error;
    }
    if (error.retry_at.getTime() - ctx.clock.now().getTime() <= waitsAtMostMs) {
      return later(error.retry_at, error.message);
    }
    throw new GiveUpError(error.message);
  }
}

/** Reads one repository. A source that was removed, or that no connection may read, has nothing to be read. */
export async function readRepository(
  ctx: JobContext,
  { org_id, product_source_id }: RepositoryPayload,
  work: (repository: RepositoryToRead) => Promise<Later | undefined>,
): Promise<Later | undefined> {
  const found = await ctx.inOrg(org_id, async ({ trx }) => {
    const source = await trx
      .selectFrom('product_sources as s')
      .innerJoin('products as p', (join) =>
        join.onRef('p.org_id', '=', 's.org_id').onRef('p.id', '=', 's.product_id'),
      )
      .select(['s.id', 's.product_id', 's.repository', 's.created_at'])
      .where('s.org_id', '=', org_id)
      .where('s.id', '=', product_source_id)
      .where('s.kind', '=', 'repository')
      .where('s.removed_at', 'is', null)
      .where('p.state', '!=', 'archived')
      .executeTakeFirst();
    if (source === undefined || source.repository === null) return null;
    const seen = await seenRepository(trx, org_id, source.repository);
    return seen === null ? null : { source, seen };
  });
  if (found === null) {
    ctx.log.info({ product_source_id }, 'No connection reads this repository');
    return undefined;
  }
  const { source, seen } = found;
  const { connection_id, repository } = seen;
  return orWait(ctx, () =>
    work({
      ctx,
      org_id,
      product_id: source.product_id,
      source_id: source.id,
      repository,
      connection_id,
      added_at: source.created_at,
      ...asksOf(ctx, org_id, { provider: 'github', connection_id, keep_raw: false }),
    }),
  );
}
