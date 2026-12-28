/**
 * The task of a mailbox that paused itself: chapter 14 section 4.4, chapter 21 section 13, chapter 23 section 18. It is
 * for the member whose mailbox it is, once for each pause, and an open one is not doubled.
 */
import { raiseTask } from '@superseo/api/machines';
import { sql } from 'kysely';
import type { WriteContext } from '../api.ts';

const kind = 'outreach.reconnect';

/**
 * Called where a pause is made here, and by each reading of the mailbox: a send and the Sorter pause it too. An
 * organization with no product has nobody's work in the mailbox, and is told by the notice alone.
 */
export async function askAboutPause(ctx: WriteContext, mailboxId: string): Promise<void> {
  const { rows } = await sql<{
    address: string;
    state_reason: string | null;
    owner_member_id: string;
    product_id: string;
  }>`
    select m.address, m.state_reason, m.owner_member_id, p.product_id from mailboxes m
      join lateral (select p.id as product_id from products p where p.org_id = m.org_id and p.state <> 'archived'
        order by exists (select from sequences s where s.org_id = p.org_id and s.product_id = p.id
            and s.mailbox_id = m.id and s.state in ('running', 'paused', 'paused_itself')) desc, p.created_at, p.id
        limit 1) p on true
    where m.org_id = ${ctx.orgId} and m.id = ${mailboxId} and m.state = 'paused_itself'
      and not exists (select from tasks t where t.org_id = m.org_id and t.record_kind = 'mailbox'
        and t.record_id = m.id and t.kind = ${kind} and t.created_at >= m.paused_at)`.execute(ctx.trx);
  const [mailbox] = rows;
  if (mailbox === undefined) return;
  const id = await raiseTask(ctx.port, {
    product_id: mailbox.product_id,
    kind,
    title: `Look at why ${mailbox.address} paused itself`,
    reason: [
      mailbox.state_reason,
      'Nothing leaves this mailbox until the person whose mailbox it is, or an organization owner, resumes it.',
    ]
      .filter(Boolean)
      .join(' '),
    record: { kind: 'mailbox', id: mailboxId },
  });
  if (id === null) return;
  await ctx.trx
    .updateTable('tasks')
    .set({ owner_id: mailbox.owner_member_id })
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .execute();
}
