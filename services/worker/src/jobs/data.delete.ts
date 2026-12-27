/**
 * Carries out an approved deletion: one class of data, or the whole organization. Chapter 19 section 24. The rows go
 * last, so a run that was cut short is taken up by the next: they still say what else there is. The
 * do-not-contact list is in no class of data, and goes with the organization alone.
 */
import { carryOutDeletion, checkNothingRuns } from '@superseo/api/domain/org_data/deletion';
import { RefusedError } from '@superseo/api-contract/ops';
import { z } from 'zod';
import type { JobContext } from '../context.ts';
import { defineJob, type Later, later } from '../define.ts';
import { contextFor } from '../operation-context.ts';
import { endAccess } from '../platform_upkeep_jobs/access.ts';
import { type AskedDeletion, askedDeletion, noteDeletion } from '../platform_upkeep_jobs/deletions.ts';

const waitsMs = 10 * 60_000;

/** A sequence that was started since the yes writes to the leads that would go. A person stops it. */
async function whileItRuns(ctx: JobContext, orgId: string, asked: AskedDeletion): Promise<Later | null> {
  const { of } = asked;
  if (of === 'organization') return null;
  try {
    await ctx.inOrg(orgId, (call) => checkNothingRuns(contextFor(call, ctx), of));
    return null;
  } catch (error) {
    if (!(error instanceof RefusedError)) throw error;
    return later(new Date(ctx.clock.now().getTime() + waitsMs), error.message);
  }
}

export default defineJob({
  kind: 'data.delete',
  payload: z.object({ org_id: z.uuid(), approval_id: z.uuid() }),
  async run(ctx, job) {
    const { app, admin, system, ports, jobs, ids, clock, signal, log } = ctx;
    const asked = await askedDeletion(ctx, job);
    if (asked === null) {
      log.warn({ approval_id: job.approval_id }, 'Nobody approved this deletion');
      return;
    }
    const wait = await whileItRuns(ctx, job.org_id, asked);
    if (wait !== null) return wait;
    await noteDeletion(ctx, job, asked);
    const access = asked.of === 'organization' ? await endAccess(ctx, job.org_id) : null;
    const { files, browser } = ports;
    const done = await carryOutDeletion(
      { database: app, admin, system, files, browser, jobs, ids, clock, signal },
      job,
    );
    log.info({ approval_id: job.approval_id, of: asked.of, ...done, access }, 'A deletion is carried out');
    return;
  },
});
