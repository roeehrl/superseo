/**
 * The job `notify.settle`. It ends a notice whose record waits no more, for a change that no event told of.
 * And 5 minutes after each step of a stop it sees whether push or email carried it to anybody. When neither
 * did, that is an alarm to the platform's operator (25 section 9.1).
 */
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { type Delivery, fallBack, reachedAfter, wasSent } from './deliveries.ts';
import { lockNotice } from './nudge.ts';
import { inOrg, type NotifierParts } from './parts.ts';
import type { NoticeRow } from './rows.ts';
import { endNotice, isOpen, stillWaits } from './settle.ts';

export async function settle(
  parts: NotifierParts,
  orgId: string,
  notificationId: string,
): Promise<Date | null> {
  const seen = await inOrg(parts, 'notify.settle', orgId, async (call) => {
    const notice = await lockNotice(call.trx, notificationId);
    if (notice === undefined || !isOpen(notice)) return null;
    if (notice.urgency !== 'fyi' && !(await stillWaits(call.trx, notice))) {
      await endNotice(call, parts.machines, notice, null);
      return null;
    }
    return notice.urgency === 'stop' && notice.state !== 'snoozed' ? lastStep(call, notice) : null;
  });
  if (seen === null) return null;
  if ('again' in seen) return seen.again;
  await parts.alerts.page({
    key: `stop_reached_nobody:${notificationId}:${seen.since.toISOString()}`,
    kind: 'stop_reached_nobody',
    org_id: orgId,
    organization: seen.organization,
    event: seen.event,
  });
  return null;
}

type Seen =
  { readonly again: Date } | { readonly organization: string; readonly event: string; readonly since: Date };

async function lastStep(call: PortCall<Trx>, notice: NoticeRow): Promise<Seen | null> {
  const now = call.clock.now();
  const all = await call.trx
    .selectFrom('notification_deliveries')
    .selectAll()
    .where('notification_id', '=', notice.id)
    .orderBy('created_at', 'desc')
    .execute();
  const newest = all[0]?.created_at ?? notice.created_at;
  const isOfStep = (row: Delivery) => newest.getTime() - row.created_at.getTime() <= reachedAfter;
  const rows = all.filter((row) => isOfStep(row) && (row.channel === 'push' || row.channel === 'email'));

  // A bounce comes back after the mail was taken. Whoever it was for gets the other channel.
  let isNew = false;
  for (const row of rows) {
    if (row.failed_reason !== null && (await fallBack(call, notice, row))) isNew = true;
  }
  if (rows.some(wasSent)) return isNew ? { again: new Date(now.getTime() + reachedAfter) } : null;
  if (isNew) return { again: new Date(now.getTime() + reachedAfter) };
  const { name } = await call.trx
    .selectFrom('organizations')
    .select('name')
    .where('id', '=', notice.org_id)
    .executeTakeFirstOrThrow();
  return { organization: name, event: notice.event, since: newest };
}
