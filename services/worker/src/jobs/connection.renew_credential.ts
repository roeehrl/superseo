/** Renews a token before it ends, where the platform can do that by itself. Chapter 04 section 1. */
import { z } from 'zod';
import { defineJob } from '../define.ts';

export default defineJob({
  kind: 'connection.renew_credential',
  payload: z.object({ org_id: z.uuid(), connection_id: z.uuid() }),
  async run({ ports }, { org_id, connection_id }) {
    await ports.connectors.host.renewCredentials(org_id, connection_id);
  },
});
