/**
 * The pull requests that the platform opened on the organization's own repository, from their opening to their end.
 * Chapter 12 section 5.2, chapter 09 section 5.3, chapter 21 section 9.
 *
 *   merged      the task is done, the page is looked at, and the surface is audited again
 *   closed      the placement is removed, and the task asks the person once why
 *   nobody      after 30 days the platform closes it itself with a note, and the task is `not_posted`
 */
import { actOf, follow } from '@superseo/api/domain/release/desk';
import { recordMerged } from '@superseo/api/domain/sources/pull-requests';
import { ownRepository } from '@superseo/api/domain/sources/repository';
import type { AuditEngine } from '@superseo/api-contract/ops/main/source';
import { sql } from 'kysely';
import type { JobContext } from '../context.ts';
import type { Later } from '../define.ts';
import { HeldError } from '../gate.ts';
import { type OrgCall, type OwnWrite, writeOnce } from '../sending/index.ts';
import type { RepositoryToRead } from './reading.ts';
import { wholeShape } from './threads.ts';

interface OwnPull {
  readonly id: string;
  readonly number: number;
  readonly task_id: string | null;
  readonly venue_id: string;
  readonly pr_close_at: Date | null;
}

const openOnes = ({ ctx, org_id, product_id, repository }: RepositoryToRead): Promise<OwnPull[]> =>
  ctx.inOrg(org_id, async ({ trx }) => {
    const { rows } = await sql<OwnPull>`
      select id, pr_number as number, task_id, venue_id, pr_close_at from placements
      where org_id = ${org_id} and product_id = ${product_id} and route = 'pull_request' and pr_state = 'open'
        and lower(substring(url from 'github\\.com/([^/]+/[^/]+)/pull/')) = ${repository.toLowerCase()}
      order by created_at, id`.execute(trx);
    return rows;
  });

/** The finding that the pull request mends says which of the audits looks again. */
async function engineOf({ trx, orgId }: OrgCall, taskId: string | null): Promise<AuditEngine> {
  if (taskId === null) return 'oss';
  const finding = await trx
    .selectFrom('audit_findings')
    .select('engine')
    .where('org_id', '=', orgId)
    .where('task_id', '=', taskId)
    .limit(1)
    .executeTakeFirst();
  return (finding?.engine as AuditEngine | undefined) ?? 'oss';
}

async function merged(ctx: JobContext, call: OrgCall, productId: string, pull: OwnPull): Promise<void> {
  if (!(await recordMerged(call, pull.id))) return;
  if (pull.task_id !== null) {
    await follow(actOf(call), 'tasks', pull.task_id, {
      from: ['needs_person'],
      to: 'done',
      event: 'task.done',
    });
  }
  const engine = await engineOf(call, pull.task_id);
  await call.enqueue({
    kind: 'placement.check_live',
    payload: { placement_id: pull.id },
    key: `placement.check_live:${pull.id}`,
  });
  await call.enqueue({
    kind: 'run.audit',
    payload: { product_id: productId, engine },
    key: `run.audit:${productId}:${engine}`,
  });
  ctx.log.info({ placement_id: pull.id }, 'A person merged a pull request');
}

/** GitHub shows it closed. False: another run was first. */
async function endPlacement(call: OrgCall, id: string, reason: string, byWhom: string): Promise<boolean> {
  const closed = await call.trx
    .updateTable('placements')
    .set({ pr_state: 'closed', pr_close_at: null, last_checked_at: call.clock.now() })
    .where('org_id', '=', call.orgId)
    .where('id', '=', id)
    .where('pr_state', '=', 'open')
    .returning('id')
    .executeTakeFirst();
  if (closed === undefined) return false;
  await follow(actOf(call), 'placements', id, {
    from: ['recorded', 'live', 'not_found'],
    to: 'removed',
    set: { removed_reason: reason, removed_by_whom: byWhom },
    event: 'placement.removed',
  });
  return true;
}

/** The answer is the reason with which the person skips the task, and the supervisor reads it. */
async function closedByPerson(call: OrgCall, pull: OwnPull): Promise<void> {
  const reason = 'It was closed without a merge.';
  if (!(await endPlacement(call, pull.id, reason, 'A person on the repository'))) return;
  if (pull.task_id === null) return;
  await call.trx
    .updateTable('tasks')
    .set({
      queue_group: 'unblock',
      reason: `Pull request ${pull.number} was closed without a merge. Say why as you skip this task, and it is not proposed again for that reason.`,
    })
    .where('org_id', '=', call.orgId)
    .where('id', '=', pull.task_id)
    .where('state', '=', 'needs_person')
    .execute();
}

const notMerged = 'Nobody merged it within 30 days.';

const closing = (at: RepositoryToRead, pull: OwnPull): OwnWrite<unknown> => ({
  org_id: at.org_id,
  async read(call) {
    const { connection_id, repository } = await ownRepository(
      call,
      at.product_id,
      at.repository,
      'pull_requests.write',
    );
    return {
      from: { product_id: at.product_id, venue_id: pull.venue_id, route: 'pull_request' },
      write: {
        connection_id,
        method: 'pull_request.close',
        args: {
          repository,
          number: pull.number,
          comment:
            'This pull request was open for 30 days, so it is closed. The change can be proposed again.',
        },
        key: `${pull.id}:closed_after_30_days`,
      },
    };
  },
  async record(call) {
    if (!(await endPlacement(call, pull.id, notMerged, 'platform'))) return;
    if (pull.task_id === null) return;
    await follow(actOf(call), 'tasks', pull.task_id, {
      from: ['needs_person'],
      to: 'not_posted',
      set: { not_posted_reason: notMerged },
      event: 'task.not_posted',
    });
  },
  // It stays open with its date, and the next daily run asks again.
  refuse: async (_call, reason) => {
    at.ctx.log.warn({ org_id: at.org_id, placement_id: pull.id, because: reason }, 'It stays open');
  },
});

/** Asks for each one that is open: at most three are (chapter 12 section 5.2). */
export async function followOwnPulls(at: RepositoryToRead): Promise<Later | undefined> {
  const { ctx, org_id, product_id, repository } = at;
  for (const pull of await openOnes(at)) {
    const whole = await at.ask('issue.get', { repository, number: pull.number }, wholeShape);
    if (whole === null) {
      ctx.log.warn({ placement_id: pull.id }, 'GitHub does not show a pull request of ours');
      continue;
    }
    const { state } = whole.thread;
    if (state === 'open' && pull.pr_close_at !== null && pull.pr_close_at <= ctx.clock.now()) {
      try {
        const closed = await writeOnce(ctx, closing(at, pull));
        if (typeof closed !== 'string') return closed;
      } catch (error) {
        // A pause holds what leaves, and never what is read.
        if (!(error instanceof HeldError)) throw error;
        ctx.log.info({ placement_id: pull.id }, 'A pause keeps a pull request open');
      }
      continue;
    }
    await ctx.inOrg(org_id, async (inner) => {
      const call = { ...inner, orgId: org_id };
      if (state === 'merged') await merged(ctx, call, product_id, pull);
      else if (state === 'closed') await closedByPerson(call, pull);
    });
  }
  return undefined;
}
