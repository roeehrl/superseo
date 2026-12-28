/**
 * When a member's role changes or a member leaves an organization that tracks a billing contact, queue
 * `billing.read` so NimerPay's mail moves promptly to an active owner (D47, plan §4.5).
 */
import { type EventConsumer, jobCall } from '../api.ts';
import { defineConsumer } from '../define.ts';

const memberChanges: ReadonlySet<string> = new Set(['member.role_set', 'member.remove']);

export default defineConsumer(
  ({ jobs, clock, ids }): EventConsumer => ({
    name: 'billing contact',
    async take(trx, orgId, events) {
      if (orgId === null) return;
      if (!events.some(({ name }) => memberChanges.has(name))) return;
      const org = await trx
        .selectFrom('organizations')
        .select('billing_contact')
        .where('id', '=', orgId)
        .executeTakeFirst();
      if (org?.billing_contact == null) return;
      const call = jobCall({ trx, jobKind: 'event.dispatch', orgId, clock, ids, jobs });
      await call.enqueue({
        kind: 'billing.read',
        payload: { org_id: orgId },
        key: `billing.read:${orgId}`,
      });
    },
  }),
);
