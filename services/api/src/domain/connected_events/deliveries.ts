/** What was sent to whom, by which channel, and what became of it. Chapter 27 section 2, chapter 18b section 3.6. */
import type { NoticeChannel } from '@superseo/api-contract/manifest/notices';
import type { NotificationDeliveries } from '@superseo/db';
import { type RawBuilder, type Selectable, sql } from 'kysely';
import { actorsOf } from '../../actors.ts';
import type { MailFailure } from '../../auth/mail/report.ts';
import type { ReadContext } from '../../context.ts';
import { showNotices } from './notices.ts';
import type { NoticeReader } from './reader.ts';

export type NoticeDelivery = Selectable<NotificationDeliveries>;
export type NoticeDeliveryState = 'sent' | 'waiting' | 'dropped' | 'failed';

/** `failed_reason` of a row that was not sent because there was nothing left to say. The notifier's words. */
const dropped: Readonly<Record<string, string>> = {
  ended: 'It was acted on, or had ended, before it was due.',
  snoozed: 'It was left until a later date.',
  in_digest: 'The digest had told it already.',
  moved: 'The thing ends at another time now.',
  left: 'The person is no longer a member.',
};
/** The reasons of a channel that could not deliver it, from the notifier and from the mail service. */
const failed: Readonly<Record<MailFailure | 'no_device' | 'address_fails', string>> = {
  no_device: 'No device of the person takes a push.',
  address_fails: 'The address takes no mail from SuperSEO.',
  not_sent: 'The service did not take it.',
  hard_bounce: 'The address does not exist.',
  complaint: 'The person marked an email from SuperSEO as spam.',
  soft_bounce: 'The mailbox did not take it.',
  suppressed: 'The mail service sends nothing to this address.',
};

const whyNot = (reason: string): string =>
  dropped[reason] ??
  (Object.hasOwn(failed, reason)
    ? failed[reason as keyof typeof failed]
    : 'The channel could not deliver it.');

/** The state of the delivery `alias`, for a query to filter by. */
export const deliveryState = (alias: string): RawBuilder<NoticeDeliveryState> => sql<NoticeDeliveryState>`case
  when ${sql.ref(`${alias}.failed_reason`)} = any(${Object.keys(dropped)}::text[]) then 'dropped'
  when ${sql.ref(`${alias}.failed_reason`)} is not null then 'failed'
  when ${sql.ref(`${alias}.sent_at`)} is not null then 'sent' else 'waiting' end`;

export async function showNoticeDeliveries(
  ctx: ReadContext,
  reader: NoticeReader,
  rows: readonly (NoticeDelivery & { readonly state: NoticeDeliveryState })[],
) {
  if (rows.length === 0) return [];
  const notices = await ctx.trx
    .selectFrom('notifications')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('id', 'in', [...new Set(rows.map((row) => row.notification_id))])
    .execute();
  const shown = await showNotices(
    ctx,
    reader,
    notices.map((row) => ({ ...row, opened_at: null, is_new: false })),
  );
  const noticeOf = new Map(shown.map((notice) => [notice.id, notice] as const));
  const named = await actorsOf(
    ctx,
    rows.map((row) => ({ by: row.membership_id })),
  );
  return rows.map((row) => {
    const notice = noticeOf.get(row.notification_id);
    const to = named({ by: row.membership_id });
    if (notice === undefined || to === null) throw new Error(`Delivery ${row.id} has no notice or no person`);
    const { id, event, urgency, state, product, record, opens, text, left, acted, closed } = notice;
    const why = row.failed_reason;
    return {
      id: row.id,
      notice: { id, event, urgency, state, product, record, opens, text, left, acted, closed },
      to,
      channel: row.channel as NoticeChannel,
      step: row.step as 'first' | 'nudge' | 'escalation',
      state: row.state,
      due_at: row.due_at,
      sent_at: row.sent_at,
      opened_at: row.opened_at,
      why_not: why === null ? null : whyNot(why),
    };
  });
}
