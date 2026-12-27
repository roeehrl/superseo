/**
 * Takes away what a removal leaves outside the database: the film of a recording in the file store, and a sign-in, a
 * secret or a film on the machine of a runner or with the cloud broker. Chapter 24 sections 4, 8 and 10. A machine
 * that is off is told when it dials in, so the job is done then too. One that is on, and did not delete it, is asked
 * again at the next try.
 */
import { forgottenKinds } from '@superseo/api/domain/removals/forget';
import { z } from 'zod';
import { defineJob, later } from '../define.ts';
import { forget } from '../removals_jobs/machine.ts';
import { type RetryRule, usual } from '../retry.ts';

const minute = 60_000;
const day = 1_440 * minute;
/** Nothing else removes a film from the store, or tells a machine that stays connected: two weeks after the night. */
const forTwoWeeks: RetryRule = { waits: [...usual.waits, ...Array.from({ length: 14 }, () => day)] };

export default defineJob({
  kind: 'browser.forget',
  payload: z.object({
    org_id: z.uuid(),
    record_kind: z.enum(forgottenKinds),
    record_id: z.uuid(),
    runner_id: z.uuid().nullable(),
    file_key: z.string().min(1).nullable(),
  }),
  retry: forTwoWeeks,
  async run(ctx, { org_id, ...gone }) {
    const answer = await forget(ctx, org_id, gone);
    const { record_kind, record_id, runner_id } = gone;
    ctx.log.info({ record_kind, record_id, runner_id, answer }, 'Something that was removed');
    return answer === 'in_use'
      ? later(new Date(ctx.now.getTime() + 5 * minute), 'A session holds the sign-in that was reset')
      : undefined;
  },
});
