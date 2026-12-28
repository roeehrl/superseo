/**
 * Opens the pull request that a draft waits for on the organization's own repository. Chapter 09 sections 5.3 and
 * 11, chapter 12 section 5.2, chapter 19 section 7.
 *
 * The connector host looks for the branch at GitHub before it writes a second time, so no second one is opened. The
 * older pull request of the same task is closed once the new one is recorded, and what GitHub refuses for good
 * stands on the draft.
 */
import { ownRepository } from '@superseo/api/domain/sources/repository';
import {
  pullRequestToOpen,
  recordPullRequest,
  recordReplaced,
  refuseRepository,
} from '@superseo/api/sources';
import { sql } from 'kysely';
import { z } from 'zod';
import type { JobContext } from '../context.ts';
import { defineJob, type Later } from '../define.ts';
import { type OrgCall, type OwnWrite, refuseWrite, writeOnce } from '../sending/index.ts';

interface Payload {
  readonly org_id: string;
  readonly draft_id: string;
}
interface Opened {
  readonly number: number;
  readonly url: string;
}

const opening = (ctx: JobContext, { org_id, draft_id }: Payload): OwnWrite<Opened> => ({
  org_id,
  read: (call) => pullRequestToOpen(call, draft_id),
  record: async (call, opened) => void (await recordPullRequest(call, ctx.ports.machines, draft_id, opened)),
  refuse: (call, reason) => refuseRepository(call, draft_id, reason),
});

interface Replaced {
  readonly id: string;
  readonly number: number;
  readonly repository: string;
  readonly product_id: string;
  readonly venue_id: string;
  readonly by: number;
  readonly by_url: string;
}

/**
 * The older ones that are still open beside a newer one of the same task or draft, read from what is recorded: a job
 * that was cut after it opened the new one finds them again.
 */
async function replacedOf({ trx, orgId }: OrgCall, draftId: string): Promise<Replaced[]> {
  const { rows } = await sql<Replaced>`
    with own as (
      select p.id, p.pr_number, p.pr_state, p.url, p.product_id, p.venue_id, p.created_at
      from placements p
        left join draft_versions v on v.org_id = p.org_id and v.id = p.draft_version_id
        join drafts d on d.org_id = p.org_id and d.id = ${draftId}
      where p.org_id = ${orgId} and p.route = 'pull_request' and p.posted_by_kind = 'platform'
        and p.pr_number is not null and (v.draft_id = d.id or p.task_id = d.task_id)
    ), newest as (select * from own order by created_at desc, pr_number desc limit 1)
    select o.id, o.pr_number as number, substring(o.url from 'github\\.com/([^/]+/[^/]+)/pull/') as repository,
      o.product_id, o.venue_id, n.pr_number as by, n.url as by_url
    from own o cross join newest n
    where o.id <> n.id and o.pr_state = 'open' and n.pr_state = 'open' and o.product_id is not null
    order by o.created_at, o.pr_number`.execute(trx);
  return rows;
}

const closing = (ctx: JobContext, orgId: string, older: Replaced): OwnWrite<unknown> => ({
  org_id: orgId,
  async read(call) {
    const { id, number, product_id, venue_id, by, by_url } = older;
    const { connection_id, repository } = await ownRepository(
      call,
      product_id,
      older.repository,
      'pull_requests.write',
    );
    return {
      from: { product_id, venue_id, route: 'pull_request' },
      write: {
        connection_id,
        method: 'close_pull_request',
        args: { repository, number, comment: `Pull request ${by} takes the place of this one: ${by_url}` },
        key: `${id}:closed_for:${by}`,
      },
    };
  },
  record: (call) => recordReplaced(call, ctx.ports.machines, older.id, older.by),
  // It stays open, and its own date closes it (12 section 5.2). The new one stands all the same.
  refuse: async (_call, reason) => {
    ctx.log.warn({ org_id: orgId, placement_id: older.id, because: reason }, 'The older one stays open');
  },
});

export default defineJob<Payload>({
  kind: 'send.pull_request',
  payload: z.object({ org_id: z.uuid(), draft_id: z.uuid() }),
  async run(ctx, payload): Promise<Later | undefined> {
    const opened = await writeOnce(ctx, opening(ctx, payload));
    if (typeof opened !== 'string') return opened;
    const { org_id, draft_id } = payload;
    const older = await ctx.inOrg(org_id, (call) => replacedOf({ ...call, orgId: org_id }, draft_id));
    for (const one of older) {
      const closed = await writeOnce(ctx, closing(ctx, org_id, one));
      if (typeof closed !== 'string') return closed;
    }
    return undefined;
  },
  gaveUp: (ctx, payload, error) => refuseWrite(ctx, opening(ctx, payload), error),
});
