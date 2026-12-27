/**
 * Carries out an approved deletion: one class of data, or the whole organization. Chapter 19 section 24. The rows go
 * last, so a run that was cut short is taken up by the next: they still say what else there is. The
 * do-not-contact list is in no class of data, and goes with the organization alone.
 *
 * Before an organization goes, its paid plan and the access at its providers are ended, because nobody could do
 * either afterwards. The plan has to be: until the provider has answered, the organization stays. A provider of a
 * connection is asked for some of the tries, and what stays there then is written down for a person.
 */
import { carryOutDeletion, checkNothingRuns } from '@superseo/api/domain/org_data/deletion';
import { RefusedError } from '@superseo/api-contract/ops';
import { z } from 'zod';
import type { JobContext } from '../context.ts';
import { defineJob, type Later, later } from '../define.ts';
import { contextFor } from '../operation-context.ts';
import { type EndedAccess, endAccess, loseEnded } from '../platform_upkeep_jobs/access.ts';
import { logDeletion } from '../platform_upkeep_jobs/deletion-log.ts';
import { type AskedDeletion, askedDeletion, noteDeletion } from '../platform_upkeep_jobs/deletions.ts';
import { endPaidPlan, untilAnswered } from '../platform_upkeep_jobs/payments.ts';

const waitsMs = 10 * 60_000;
/** After these an outage is no passing one, and the deletion goes on: 36 minutes. */
const triesForAccess = 4;

interface Job {
  readonly org_id: string;
  readonly approval_id: string;
}

/** A sequence that was started since the yes writes to the leads that would go. A person stops it. */
async function whileItRuns(ctx: JobContext, job: Job, asked: AskedDeletion): Promise<Later | null> {
  const { of } = asked;
  if (of === 'organization') return null;
  try {
    await ctx.inOrg(job.org_id, (call) => checkNothingRuns(contextFor(call, ctx), of));
    return null;
  } catch (error) {
    if (!(error instanceof RefusedError)) throw error;
    await logDeletion(ctx, job, asked, {
      step: 'waits',
      details: { waits_for: 'sequence', why: error.message },
    });
    return later(new Date(ctx.clock.now().getTime() + waitsMs), error.message);
  }
}

/** What can only be done while the organization is there. A `Later`: not all of it is done. */
async function endOutside(ctx: JobContext, job: Job, asked: AskedDeletion): Promise<EndedAccess | Later> {
  const plan = await endPaidPlan(ctx, job);
  if (plan.state === 'waits') {
    await logDeletion(ctx, job, asked, {
      step: 'waits',
      details: { waits_for: plan.for, why: plan.until.because },
    });
    return plan.until;
  }
  // The tries that the payment provider used up are not those of the others.
  if (plan.state === 'ended' && ctx.attempt > 1) return later(ctx.clock.now(), 'The paid plan is ended');
  await noteDeletion(ctx, job, asked);
  const access = await endAccess(ctx, job.org_id);
  if (access.unconfirmed > 0 && ctx.attempt < triesForAccess) {
    throw new Error(`The end of the access is not confirmed for ${access.unconfirmed} connections`);
  }
  if (access.stays.length > 0) {
    // On the platform's side: the log of the organization goes with it.
    const details = { access_stays: access.stays.length, providers: [...new Set(access.stays)].sort() };
    await logDeletion(ctx, job, asked, { step: 'access_stays', details }, true);
  }
  return access;
}

export default defineJob({
  kind: 'data.delete',
  payload: z.object({ org_id: z.uuid(), approval_id: z.uuid() }),
  // It was approved, so it is not left undone after one night.
  retry: untilAnswered,
  async run(ctx, job) {
    const { app, admin, system, ports, jobs, ids, clock, signal, log } = ctx;
    const asked = await askedDeletion(ctx, job);
    if (asked === null) {
      log.warn({ approval_id: job.approval_id }, 'Nobody approved this deletion');
      return;
    }
    const wait = await whileItRuns(ctx, job, asked);
    if (wait !== null) return wait;
    let access: EndedAccess | null = null;
    if (asked.of === 'organization') {
      const outside = await endOutside(ctx, job, asked);
      if ('later' in outside) return outside;
      access = outside;
    } else {
      await noteDeletion(ctx, job, asked);
    }
    const { files, browser } = ports;
    const done = await carryOutDeletion(
      { database: app, admin, system, files, browser, jobs, ids, clock, signal },
      job,
    );
    if (asked.of !== 'organization') {
      const { rows, files: removed, not_reached } = done;
      await logDeletion(ctx, job, asked, {
        step: 'deleted',
        details: { data_class: asked.of, rows, files: removed, not_reached },
      });
    }
    log.info({ approval_id: job.approval_id, of: asked.of, ...done, access }, 'A deletion is carried out');
    return;
  },
  async gaveUp(ctx, job) {
    const asked = await askedDeletion(ctx, job);
    if (asked === null) return;
    const details = asked.of === 'organization' ? {} : { data_class: asked.of };
    await logDeletion(ctx, job, asked, { step: 'failed', details });
    if (asked.of === 'organization') await loseEnded(ctx, job.org_id);
  },
});
