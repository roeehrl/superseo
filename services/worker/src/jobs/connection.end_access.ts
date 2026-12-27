/**
 * Ends the access of a removed connection at its provider, and deletes the credential that it was kept for. Chapter
 * 21 section 16, chapter 24 section 8. The work is that of the area of the connections. `connection.disconnect` has
 * told the person already that the access ends there, so an outage does not make them do it: a provider that does
 * not confirm the end is asked again at each try. The credential goes with the last one, and a person ends the access.
 */
import { type EndParts, endAccess, endOf, gaveUpEnding } from '@superseo/api/domain/connections/end-access';
import { sql } from 'kysely';
import { z } from 'zod';
import type { JobContext } from '../context.ts';
import { defineJob } from '../define.ts';
import { usual } from '../retry.ts';

interface Job {
  readonly org_id: string;
  readonly connection_id: string;
}

/**
 * Whether a provider that did not confirm the end may confirm it later. Not where its end leaves the access in place
 * anyway, and not where the connection was lost when it was removed: it had refused that credential already.
 */
const mayConfirmLater = (ctx: JobContext, { org_id, connection_id }: Job): Promise<boolean> =>
  ctx.inOrg(org_id, async ({ trx }) => {
    const removal = await trx
      .selectFrom('events')
      .select('state_before')
      .where('org_id', '=', org_id)
      .where('record_kind', '=', 'connection')
      .where('record_id', '=', connection_id)
      .where('name', '=', 'connection.removed')
      .executeTakeFirst();
    if (removal?.state_before === 'lost') return false;
    const row = await trx
      .selectFrom('connections')
      .select(['id', 'provider', 'state', 'external_id'])
      .where('org_id', '=', org_id)
      .where('id', '=', connection_id)
      .executeTakeFirst();
    return row !== undefined && (await endOf({ trx }, row)) === 'ends';
  });

/** The ports, with an end that fails the try, and so keeps the credential for the next one. */
function askedAgain(ctx: JobContext, job: Job): EndParts['ports'] {
  const { connectors } = ctx.ports;
  const { host } = connectors;
  const revoke: typeof host.connect.revoke = async (orgId, connectionId) => {
    const isEnded = await host.connect.revoke(orgId, connectionId);
    if (!isEnded && (await mayConfirmLater(ctx, job))) {
      throw new Error('The provider did not confirm that the access ended');
    }
    return isEnded;
  };
  return { connectors: { ...connectors, host: { ...host, connect: { ...host.connect, revoke } } } };
}

/** Whether the job has something to do. Not once its credential is gone. */
const isWaiting = (ctx: JobContext, { org_id, connection_id }: Job): Promise<boolean> =>
  ctx.inOrg(org_id, async ({ trx }) => {
    const credential = await trx
      .selectFrom('connection_secrets as s')
      .innerJoin('connections as c', (join) =>
        join.onRef('c.org_id', '=', 's.org_id').onRef('c.id', '=', 's.connection_id'),
      )
      .select('s.id')
      .where('s.org_id', '=', org_id)
      .where('s.connection_id', '=', connection_id)
      .where('c.state', '=', 'removed')
      .limit(1)
      .executeTakeFirst();
    return credential !== undefined;
  });

/**
 * Does the work, and says on the log where the access stayed and nobody was asked to end it: a task belongs to a
 * product, and an organization without one has none.
 */
async function noted(ctx: JobContext, job: Job, work: () => Promise<void>): Promise<void> {
  const { org_id, connection_id } = job;
  const wasWaiting = await isWaiting(ctx, job);
  await work();
  if (!wasWaiting) return;
  const unasked = await ctx.inOrg(org_id, async ({ trx }) => {
    const row = await trx
      .selectFrom('connections')
      .select(['id', 'provider', 'state', 'external_id'])
      .where('org_id', '=', org_id)
      .where('id', '=', connection_id)
      .executeTakeFirst();
    if (row === undefined || (await endOf({ trx }, row)) !== 'ends') return null;
    const { rows } = await sql<{ is_unasked: boolean }>`
      select exists (select from audit_log a where a.org_id = ${org_id} and a.record_id = ${connection_id}
          and a.details @> '{"credential_deleted": true, "ended_at_provider": false}')
        and not exists (select from tasks t where t.org_id = ${org_id} and t.record_kind = 'connection'
          and t.record_id = ${connection_id} and t.state = 'needs_person') as is_unasked`.execute(trx);
    return rows[0]?.is_unasked === true ? row.provider : null;
  });
  if (unasked === null) return;
  ctx.log.warn(
    { org_id, connection_id, provider: unasked },
    'The access of a removed connection did not end at its provider, and no product is there for the task',
  );
}

export default defineJob({
  kind: 'connection.end_access',
  payload: z.object({ org_id: z.uuid(), connection_id: z.uuid() }),
  retry: usual,
  async run(ctx, job) {
    const isLastTry = ctx.attempt > usual.waits.length;
    await noted(ctx, job, () =>
      endAccess(
        {
          inOrg: (work) => ctx.inOrg(job.org_id, work),
          ports: isLastTry ? ctx.ports : askedAgain(ctx, job),
        },
        job,
      ),
    );
    return undefined;
  },
  async gaveUp(ctx, job) {
    await noted(ctx, job, () => ctx.inOrg(job.org_id, (call) => gaveUpEnding(call, job.connection_id)));
  },
});
