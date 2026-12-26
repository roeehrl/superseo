/** Runs the release step again for what waits inside a standing approval that became active. 21 section 8.1. */
import { z } from 'zod';
import { deskFor, recheckWaiting } from '../api.ts';
import { defineJob } from '../define.ts';

export default defineJob({
  kind: 'release.recheck',
  payload: z.object({ org_id: z.uuid(), standing_approval_id: z.uuid() }),
  async run({ inOrg, ports, hard, log }, { org_id, standing_approval_id }) {
    const { asked } = await inOrg(org_id, (call) =>
      recheckWaiting(deskFor(call, ports.machines, hard), standing_approval_id),
    );
    log.info({ asked, standing_approval_id }, 'Looked again at what waits');
  },
});
