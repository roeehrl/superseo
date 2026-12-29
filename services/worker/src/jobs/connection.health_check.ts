/** Looks whether a connection still works. Chapter 21 section 16. */
import { releaseTasks } from '@superseo/api/connections';
import { actOf } from '@superseo/api/domain/release/desk';
import { isConnectorError } from '@superseo/connectors';
import { z } from 'zod';
import { defineJob } from '../define.ts';
import { announceCheck } from '../platform_upkeep_jobs/connectors.ts';

export default defineJob({
  kind: 'connection.health_check',
  payload: z.object({ org_id: z.uuid(), connection_id: z.uuid() }),
  async run(ctx, { org_id, connection_id }) {
    const { inOrg, ports, log } = ctx;
    const before = await inOrg(org_id, ({ trx }) =>
      trx
        .selectFrom('connections')
        .select(['kind', 'state'])
        .where('org_id', '=', org_id)
        .where('id', '=', connection_id)
        .executeTakeFirst(),
    );
    let state: string | null;
    try {
      state = await ports.connectors.host.check(org_id, connection_id);
    } catch (error) {
      if (!isConnectorError(error, 'connector_off')) throw error;
      // The platform's team switched it off, so nothing failed. What waits behind it is let go by
      // `connector.hold_tasks` when it is on again (19 §20), and the sweep asks for the next check.
      state = 'connector_off';
    }
    const released =
      state === 'healthy' || state === 'degraded'
        ? // It works, and its connector is on: what waited for it goes on (21 §4).
          await inOrg(org_id, async (call) => {
            const count = await releaseTasks(actOf(call), connection_id);
            if (before?.kind === 'mail' && before.state === 'connecting' && state === 'healthy') {
              const mailboxes = await call.trx
                .selectFrom('mailboxes')
                .select('id')
                .where('org_id', '=', org_id)
                .where('connection_id', '=', connection_id)
                .where('state', '=', 'connecting')
                .execute();
              for (const mailbox of mailboxes) {
                await call.enqueue({
                  kind: 'mail.check_sending',
                  payload: { mailbox_id: mailbox.id },
                  key: `mail.check_sending:${mailbox.id}`,
                  queue: `mailbox:${mailbox.id}`,
                  run_at: call.clock.now(),
                });
              }
            }
            return count;
          })
        : 0;
    await announceCheck(ctx, org_id, { kind: 'connection', id: connection_id });
    log.info({ connection_id, state, released }, 'A connection');
  },
});
