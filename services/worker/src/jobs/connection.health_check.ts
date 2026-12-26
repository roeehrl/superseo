/** Looks whether a connection still works. Chapter 21 section 16. */
import { z } from 'zod';
import { defineJob } from '../define.ts';

export default defineJob({
  kind: 'connection.health_check',
  payload: z.object({ org_id: z.uuid(), connection_id: z.uuid() }),
  async run({ ports, log }, { org_id, connection_id }) {
    const state = await ports.connectors.host.check(org_id, connection_id);
    log.info({ connection_id, state }, 'A connection');
  },
});
