/**
 * The pull requests that the platform opened on the organization's own repository, from their opening to their end.
 * Chapter 12 section 5.2, chapter 09 section 5.3, chapter 21 section 9.
 *
 *   merged      the task is done, the page is looked at, and the surface is audited again
 *   closed      the placement is removed, and the task asks the person once why
 *   nobody      after 30 days the platform closes it itself with a note, and the task is `not_posted`
 */
import { actOf, follow } from '@superseo/api/domain/release/desk';
import { recordMerged, recordReplaced } from '@superseo/api/domain/sources/pull-requests';
import { ownRepository } from '@superseo/api/domain/sources/repository';
import type { AuditEngine } from '@superseo/api-contract/ops/main/source';
import { isConnectorError } from '@superseo/connectors';
import { changedFileShape } from '@superseo/guardrails/shapes';
import { sql } from 'kysely';
import { z } from 'zod';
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
  readonly draft_version_id: string | null;
  readonly venue_id: string;
  readonly pr_close_at: Date | null;
}

const closesAfterMs = 30 * 24 * 3_600_000;
const titleMost = 256;
const mergeableShape = z.object({ is_mergeable: z.boolean().nullable() }).nullable();
const changeSetSchema = z.array(changedFileShape);

const openOnes = ({ ctx, org_id, product_id, repository }: RepositoryToRead): Promise<OwnPull[]> =>
  ctx.inOrg(org_id, async ({ trx }) => {
    const { rows } = await sql<OwnPull>`
      select id, pr_number as number, task_id, draft_version_id, venue_id, pr_close_at from placements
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
        method: 'close_pull_request',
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

interface ReplacementTarget {
  readonly draft_id: string;
  readonly version_id: string;
  readonly product_id: string;
  readonly campaign_id: string | null;
  readonly task_id: string | null;
  readonly venue_id: string;
  readonly title: string;
  readonly body: string;
  readonly repository_asked_by: string | null;
  readonly repository_asked_via_login_id: string | null;
  readonly files: readonly { readonly path: string; readonly after: string | null }[];
}

async function replacementFor(
  call: OrgCall,
  pull: OwnPull,
  repository: string,
): Promise<ReplacementTarget | null> {
  if (pull.draft_version_id === null) return null;
  const row = await call.trx
    .selectFrom('draft_versions as v')
    .innerJoin('drafts as d', (join) =>
      join.onRef('d.org_id', '=', 'v.org_id').onRef('d.id', '=', 'v.draft_id'),
    )
    .select([
      'd.id as draft_id',
      'v.id as version_id',
      'd.product_id',
      'd.campaign_id',
      'd.task_id',
      'd.venue_id',
      'd.title',
      'v.body',
      'v.change_set',
      'd.repository_asked_by',
      'd.repository_asked_via_login_id',
    ])
    .where('v.org_id', '=', call.orgId)
    .where('v.id', '=', pull.draft_version_id)
    .executeTakeFirst();
  if (row === undefined) return null;
  // Skip if a newer open PR already exists for the same draft or task.
  const { rows: newer } = await sql<{ id: string }>`
    select p.id from placements p
    left join draft_versions v on v.org_id = p.org_id and v.id = p.draft_version_id
    where p.org_id = ${call.orgId}
      and p.route = 'pull_request'
      and p.pr_state = 'open'
      and p.id <> ${pull.id}
      and (v.draft_id = ${row.draft_id} or (${row.task_id}::uuid is not null and p.task_id = ${row.task_id}))
      and lower(substring(p.url from 'github\\.com/([^/]+/[^/]+)/pull/')) = ${repository.toLowerCase()}
    limit 1`.execute(call.trx);
  if (newer.length > 0) return null;
  const parsed = changeSetSchema.safeParse(row.change_set ?? []);
  if (!parsed.success || parsed.data.length === 0) return null;
  return {
    draft_id: row.draft_id,
    version_id: row.version_id,
    product_id: row.product_id,
    campaign_id: row.campaign_id,
    task_id: row.task_id,
    venue_id: row.venue_id,
    title: row.title,
    body: row.body ?? '',
    repository_asked_by: row.repository_asked_by,
    repository_asked_via_login_id: row.repository_asked_via_login_id,
    files: parsed.data.map(({ path, after }) => ({ path, after })),
  };
}

interface OpenedPull {
  readonly number: number;
  readonly url: string;
}

const openingReplacement = (
  at: RepositoryToRead,
  pull: OwnPull,
  target: ReplacementTarget,
  openedRef: { value: OpenedPull | null },
): OwnWrite<OpenedPull> => ({
  org_id: at.org_id,
  async read(call) {
    const { connection_id, repository, source } = await ownRepository(
      call,
      target.product_id,
      at.repository,
      'pull_requests.write',
    );
    const title = target.title.slice(0, titleMost);
    const branch = `superseo/${target.task_id ?? target.draft_id}-r${pull.number}`;
    return {
      from: { product_id: target.product_id, venue_id: target.venue_id, route: 'pull_request' },
      write: {
        connection_id,
        method: 'open_pull_request',
        args: {
          repository,
          title,
          body: target.body,
          branch,
          ...(source.pr_base_branch === null ? {} : { base: source.pr_base_branch }),
          commit_message: title,
          files: target.files.map(({ path, after }) => ({
            path,
            ...(after === null ? { is_deleted: true } : { text: after }),
          })),
        },
        key: `${pull.id}:replace_conflict:${target.version_id}`,
      },
    };
  },
  async record(call, opened) {
    openedRef.value = opened;
    const now = call.clock.now();
    const closesAt = new Date(now.getTime() + closesAfterMs);
    const made = await call.trx
      .insertInto('placements')
      .values({
        org_id: call.orgId,
        product_id: target.product_id,
        campaign_id: target.campaign_id,
        task_id: target.task_id,
        draft_version_id: target.version_id,
        venue_id: target.venue_id,
        route: 'pull_request',
        url: opened.url,
        is_promotional: false,
        posted_by_kind: 'platform',
        posted_at: now,
        recorded_by: target.repository_asked_by,
        recorded_via_login_id: target.repository_asked_via_login_id,
        pr_number: opened.number,
        pr_state: 'open',
        pr_close_at: closesAt,
      })
      .onConflict((oc) => oc.columns(['org_id', 'url']).where('is_shared_url', '=', false).doNothing())
      .returning('id')
      .executeTakeFirst();
    if (made !== undefined) {
      await at.ctx.ports.machines.created(call, {
        table: 'placements',
        id: made.id,
        state: 'recorded',
        product_id: target.product_id,
      });
    }
  },
  refuse: async (_call, reason) => {
    at.ctx.log.warn(
      { org_id: at.org_id, placement_id: pull.id, because: reason },
      'A conflicting pull request was not replaced',
    );
  },
});

const closingConflict = (at: RepositoryToRead, pull: OwnPull, opened: OpenedPull): OwnWrite<unknown> => ({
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
        method: 'close_pull_request',
        args: {
          repository,
          number: pull.number,
          comment: `Pull request ${opened.number} replaces this conflicting pull request: ${opened.url}`,
        },
        key: `${pull.id}:closed_for_conflict:${opened.number}`,
      },
    };
  },
  record: (call) => recordReplaced(call, at.ctx.ports.machines, pull.id, opened.number),
  refuse: async (_call, reason) => {
    at.ctx.log.warn(
      { org_id: at.org_id, placement_id: pull.id, because: reason },
      'The conflicting pull request stays open',
    );
  },
});

/** Asks for each one that is open: at most three are (chapter 12 section 5.2). */
export async function followOwnPulls(at: RepositoryToRead): Promise<Later | undefined> {
  const { ctx, org_id, product_id, repository } = at;
  for (const pull of await openOnes(at)) {
    const whole = await at.ask('issue', { repository, number: pull.number }, wholeShape);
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
    if (state === 'open') {
      let isMergeable = whole.thread.is_mergeable ?? null;
      if (whole.thread.is_mergeable === undefined) {
        try {
          isMergeable =
            (await at.ask('pull_request', { repository, number: pull.number }, mergeableShape))
              ?.is_mergeable ?? null;
        } catch (error) {
          if (isConnectorError(error) && (error.kind === 'forbidden' || error.kind === 'not_found')) {
            ctx.log.info({ placement_id: pull.id }, 'Could not check mergeability of a pull request');
          } else {
            throw error;
          }
        }
      }
      if (isMergeable === false) {
        const target = await ctx.inOrg(org_id, (inner) =>
          replacementFor({ ...inner, orgId: org_id }, pull, repository),
        );
        if (target !== null) {
          try {
            const openedRef: { value: OpenedPull | null } = { value: null };
            const opened = await writeOnce(ctx, openingReplacement(at, pull, target, openedRef));
            if (typeof opened !== 'string') return opened;
            if (openedRef.value !== null) {
              const closed = await writeOnce(ctx, closingConflict(at, pull, openedRef.value));
              if (typeof closed !== 'string') return closed;
            }
          } catch (error) {
            if (!(error instanceof HeldError)) throw error;
            ctx.log.info({ placement_id: pull.id }, 'A pause keeps a conflicting pull request open');
          }
          continue;
        }
      }
    }
    await ctx.inOrg(org_id, async (inner) => {
      const call = { ...inner, orgId: org_id };
      if (state === 'merged') await merged(ctx, call, product_id, pull);
      else if (state === 'closed') await closedByPerson(call, pull);
    });
  }
  return undefined;
}
