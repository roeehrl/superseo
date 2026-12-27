/** One stop that is live, one request that waits, one that nobody answered, and one thing that went out by itself. */
import { buildConnection } from '../../../../packages/testing/src/builders/connections_browser.ts';
import { buildApproval } from '../../../../packages/testing/src/builders/draft.ts';
import {
  buildNotification,
  buildNotificationDelivery,
} from '../../../../packages/testing/src/builders/tenancy.ts';
import { codonic, days, type Fill, hours, people } from '../support/index.ts';

const fill: Fill = async ({ app: { build } }) => {
  const org_id = codonic.id;
  const dana = people.dana.membershipId;
  const lost = await buildConnection(build, {
    org_id,
    provider: 'bing_webmaster',
    kind: 'numbers',
    credential_kind: 'api_key',
    label: 'Bing Webmaster Tools',
    owner_id: dana,
    connected_by: dana,
    state: 'lost',
  });
  const asked = await buildApproval(build, { org_id });
  const expired = await buildApproval(build, {
    org_id,
    state: 'expired',
    expires_at: build.at(-hours(2)),
    expired_at: build.at(-hours(2)),
  });
  const notices = [
    { event: 'connection.lost', urgency: 'stop', record_kind: 'connection', record_id: lost.id, ago: 15 },
    {
      event: 'approval.requested',
      urgency: 'needs_you',
      record_kind: 'approval',
      record_id: asked.id,
      ends_at: build.at(days(2)),
      ago: 1,
    },
    {
      event: 'approval.requested',
      urgency: 'needs_you',
      record_kind: 'approval',
      record_id: expired.id,
      state: 'closed',
      closed_at: build.at(-hours(2)),
      closed_event: 'approval.expired',
      ends_at: build.at(-hours(2)),
      ago: 20,
    },
  ] as const;
  for (const { ago, ...values } of notices) {
    const { id } = await buildNotification(build, { org_id, ...values, created_at: build.at(-hours(ago)) });
    await buildNotificationDelivery(build, {
      org_id,
      notification_id: id,
      membership_id: dana,
      due_at: build.at(-hours(ago)),
      sent_at: build.at(-hours(ago)),
      ...('closed_at' in values ? { opened_at: build.at(-hours(2)) } : {}),
    });
  }
};
export default fill;
