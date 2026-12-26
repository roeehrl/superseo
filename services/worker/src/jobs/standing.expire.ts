/** Says that a standing approval ends in 3 days, and ends it on its date. Chapter 21 section 28. */
import { z } from 'zod';
import { deskFor, expireStanding } from '../api.ts';
import { defineJob } from '../define.ts';
import { never } from '../retry.ts';

export default defineJob({
  kind: 'standing.expire',
  payload: z.object({ org_id: z.uuid(), standing_approval_id: z.uuid() }),
  // Its times are stored, so the first sweep after a failure acts on it.
  retry: never,
  async run({ inOrg, ports, hard, log }, { org_id, standing_approval_id }) {
    const outcome = await inOrg(org_id, (call) =>
      expireStanding(deskFor(call, ports.machines, hard), standing_approval_id),
    );
    log.info({ outcome, standing_approval_id }, 'A standing approval');
  },
});
