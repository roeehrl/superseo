/** Looks whether a connection still works. Chapter 21 section 16. */
import { releaseTasks } from '@superseo/api/connections';
import { actOf } from '@superseo/api/domain/release/desk';
import { z } from 'zod';
import { defineJob } from '../define.ts';

export default defineJob({
  kind: 'connection.health_check',
  payload: z.object({ org_id: z.uuid(), connection_id: z.uuid() }),
  async run({ inOrg, ports, log }, { org_id, connection_id }) {
    const state = await ports.connectors.host.check(org_id, connection_id);
    // It works, and its connector is on, or the check would have thrown: what waited for it goes on (21 §4).
    const released =
      state === 'healthy' || state === 'degraded'
        ? await inOrg(org_id, (call) => releaseTasks(actOf(call), connection_id))
        : 0;
    log.info({ connection_id, state, released }, 'A connection');
  },
});
