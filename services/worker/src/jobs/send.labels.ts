/**
 * Sets the labels that the maintainer accepted on the issues of the organization's own repository. Chapter 12
 * section 5.1. Each issue is one write, so what GitHub refuses stands with its issue and the others go on.
 */
import { labelChangesOf, labelsToSet, recordLabels, taskIsOpen } from '@superseo/api/sources';
import { z } from 'zod';
import type { JobContext } from '../context.ts';
import { defineJob } from '../define.ts';
import { metadataWrite } from '../github_jobs/metadata.ts';
import { type OrgCall, type OwnWrite, refuseWrite, writeOnce } from '../sending/index.ts';

interface Payload {
  readonly metadata_request?: string | undefined;
  readonly org_id: string;
  readonly task_id: string;
}

/** The issues that nothing was said of yet. */
async function leftOf({ trx, orgId }: OrgCall, taskId: string): Promise<number[]> {
  const task = await trx
    .selectFrom('tasks')
    .select(['label_changes', 'labels_state'])
    .where('org_id', '=', orgId)
    .where('id', '=', taskId)
    .executeTakeFirst();
  if (task === undefined || task.labels_state !== 'queued') return [];
  const { issues = [] } = labelChangesOf(task) ?? {};
  return issues.filter(({ labels, error }) => labels === null && error === null).map(({ number }) => number);
}

/** Those of a task that is done go out: it is the one whose list the maintainer accepted. */
const calledOff: readonly string[] = ['skipped', 'cancelled', 'not_posted'];

/** A pause may have held the labels while a person called their task off. None goes out then, and each issue says why. */
async function isStillWanted(call: OrgCall, task_id: string): Promise<void> {
  const { state } = await call.trx
    .selectFrom('tasks')
    .select('state')
    .where('org_id', '=', call.orgId)
    .where('id', '=', task_id)
    .forUpdate()
    .executeTakeFirstOrThrow();
  if (calledOff.includes(state)) await taskIsOpen(call, { task_id }, true);
}

/** One issue. What is no answer about it, such as a repository that is not connected, is the end of all of them. */
function setting(
  ctx: JobContext,
  { org_id, task_id }: Payload,
  number: number,
): OwnWrite<{ readonly labels: readonly string[] }> {
  let isAsked = false;
  const { machines } = ctx.ports;
  return {
    org_id,
    async read(call) {
      const found = await labelsToSet(call, task_id);
      const one = found?.writes.find((each) => each.number === number);
      if (found === null || one === undefined) return null;
      await isStillWanted(call, task_id);
      isAsked = true;
      return { write: one.write, from: { product_id: found.product_id } };
    },
    record: (call, { labels }) => recordLabels(call, machines, task_id, new Map([[number, { labels }]])),
    async refuse(call, reason) {
      const numbers = isAsked ? [number] : await leftOf(call, task_id);
      await recordLabels(call, machines, task_id, new Map(numbers.map((each) => [each, { error: reason }])));
    },
  };
}

export default defineJob<Payload>({
  kind: 'send.labels',
  payload: z.object({ org_id: z.uuid(), task_id: z.uuid(), metadata_request: z.uuid().optional() }),
  async run(ctx, payload) {
    const { org_id, task_id } = payload;
    if (payload.metadata_request) {
      const outcome = await writeOnce(ctx, metadataWrite(org_id, task_id, payload.metadata_request));
      return typeof outcome === 'string' ? undefined : outcome;
    }
    const numbers = await ctx.inOrg(org_id, (call) => leftOf({ ...call, orgId: org_id }, task_id));
    for (const number of numbers) {
      const set = await writeOnce(ctx, setting(ctx, payload, number));
      if (typeof set !== 'string') return set;
    }
    return undefined;
  },
  gaveUp: (ctx, payload, error) =>
    refuseWrite(
      ctx,
      payload.metadata_request
        ? metadataWrite(payload.org_id, payload.task_id, payload.metadata_request)
        : setting(ctx, payload, 0),
      error,
    ),
});
