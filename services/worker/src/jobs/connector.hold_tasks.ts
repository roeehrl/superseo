/**
 * A connector was switched off, or on again: the tasks that post through it wait, or go on, in every organization.
 * Chapter 19 section 20, chapter 21 section 4. It makes true what the switch says now, so neither the order of
 * the events nor a second run matters.
 */
import { holdTasks, releaseTasks } from '@superseo/api/connections';
import { actOf } from '@superseo/api/domain/release/desk';
import { z } from 'zod';
import { defineJob } from '../define.ts';
import { reachedThrough, readApps } from '../platform_upkeep_jobs/connectors.ts';
import { errorText } from '../runner.ts';

export default defineJob({
  kind: 'connector.hold_tasks',
  payload: z.object({ connector_id: z.uuid() }),
  async run(ctx, { connector_id }) {
    const { signal, log } = ctx;
    const apps = await readApps(ctx);
    const app = apps.find(({ id }) => id === connector_id);
    if (app === undefined) return;
    const reached = new Map((await reachedThrough(app, apps)).map((one) => [one.provider, one]));
    if (reached.size === 0) return;
    let held = 0;
    let released = 0;
    let failed = 0;
    for (const orgId of await ctx.organizationIds()) {
      signal.throwIfAborted();
      try {
        const done = await ctx.inOrg(orgId, async (call) => {
          const desk = actOf(call);
          const counts = { held: 0, released: 0 };
          const connections = await call.trx
            .selectFrom('connections')
            .select(['id', 'provider', 'host'])
            .where('org_id', '=', orgId)
            .where('provider', 'in', [...reached.keys()])
            // One that is paused, lost or removed holds its tasks for a reason of its own.
            .where('state', 'in', ['healthy', 'degraded'])
            .orderBy('id')
            .execute();
          for (const { id, provider, host } of connections) {
            const through = reached.get(provider);
            if (through === undefined || (through.host !== null && through.host !== host)) continue;
            if (through.isOff(host)) counts.held += await holdTasks(desk, id, 'switched_off');
            else counts.released += await releaseTasks(desk, id);
          }
          return counts;
        });
        held += done.held;
        released += done.released;
      } catch (error) {
        // One organization holds up no other. The next try finds the others done.
        failed += 1;
        log.error(
          { org_id: orgId, error: errorText(error) },
          'The tasks behind a connector stay as they are',
        );
      }
    }
    log.info({ connector_id, provider: app.provider, held, released }, 'The tasks behind a connector');
    if (failed > 0) throw new Error(`The tasks of ${failed} organizations could not be changed`);
  },
});
