/** Works out until when each product and the organization run alone. Chapter 21 section 28. */

import { computeRunway } from '@superseo/api/runway';
import { z } from 'zod';
import { defineJob } from '../define.ts';
import { keepRunwayRun } from '../health/notices.ts';

export default defineJob({
  kind: 'runway.compute',
  payload: z.object({ org_id: z.uuid() }),
  async run({ inOrg, asPlatform, hard, log, clock }, { org_id }) {
    const { first_stop, runs_alone_until } = await inOrg(org_id, (call) => computeRunway(call, hard));
    await asPlatform(({ trx }) => keepRunwayRun(trx, org_id, clock.now()));
    log.info({ first_stop_at: first_stop?.end.at ?? null, runs_alone_until }, 'Runs alone until');
  },
});
