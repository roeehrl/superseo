/**
 * Takes away what is past its kept-for period, each night. The rows of the tables that are kept by month go
 * as `superseo_system`, whole partitions at a time. The rest goes one organization at a time, under its own
 * policies. Chapter 02 section 5, chapter 27 section 20.
 */
import { z } from 'zod';
import { expireEvents } from '../api.ts';
import { defineJob } from '../define.ts';
import { purgeOrganization } from '../retention/organization.ts';
import { errorText } from '../runner.ts';

export default defineJob({
  kind: 'retention.purge',
  payload: z.object({}),
  async run(ctx) {
    const { system, clock, organizationIds, signal, log } = ctx;
    for (const { table, rows, partitions } of await expireEvents(system, clock)) {
      log.info({ table, rows, partitions }, 'Past its period');
    }
    let failed = 0;
    for (const orgId of await organizationIds()) {
      signal.throwIfAborted();
      try {
        const purged = await purgeOrganization(ctx, orgId);
        log.info({ org_id: orgId, ...purged }, 'Past its period');
      } catch (error) {
        // One organization that fails holds no other back.
        failed += 1;
        log.error(
          { org_id: orgId, error: errorText(error) },
          'An organization’s old records are still there',
        );
      }
    }
    if (failed > 0) throw new Error(`${failed} organizations still have records past their period`);
  },
});
