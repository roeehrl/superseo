/**
 * Whether a person may act on the thing that a notice is about, and so may answer "Leave it until". Chapter 05
 * section 6.2, chapter 21 section 27: whoever may do what ends the notice today. A notice can reach somebody
 * who may not, such as a backup person, and the approver rule can change after it was sent.
 */
import { mainRoleReaches } from '@superseo/api-contract/manifest/access';
import type { NoticeEventName } from '@superseo/api-contract/manifest/notices';
import { type MainOperationName, mainOperation } from '@superseo/api-contract/registry';
import { sql } from 'kysely';
import type { ReadContext } from '../../context.ts';
import { mayNotApprove } from '../release/index.ts';
import type { NoticeReader } from './reader.ts';
import type { NoticeRow } from './records.ts';

export interface MayNotAct {
  readonly needs: string;
  readonly text: string;
}

type Act =
  /** The approver rule in force decides, for the account or the mailbox that the record names. */
  | { readonly by: 'rule'; readonly table: string; readonly operation?: MainOperationName }
  /** The person whose mailbox it is, or an owner of the organization (14 section 4.4). */
  | { readonly by: 'mailbox' }
  /** The role of the operation that ends it, whoever the notice belongs to. */
  | { readonly by: 'line'; readonly operation: MainOperationName };

/** An event that is not here is a decision, which the approver rule covers with no account of its own. */
const acts: Readonly<Partial<Record<NoticeEventName, Act>>> = {
  'standing.paused': { by: 'rule', table: 'standing_approvals', operation: 'standing.resume' },
  'standing.proposed': { by: 'rule', table: 'standing_approvals', operation: 'standing.give' },
  'standing.ending_soon': { by: 'rule', table: 'standing_approvals', operation: 'standing.renew' },
  'approval.requested': { by: 'rule', table: 'approvals', operation: 'approval.give' },
  'thread.reply_sorted': { by: 'rule', table: 'mail_threads', operation: 'approval.give' },
  'thread.needs_reading': { by: 'rule', table: 'mail_threads', operation: 'approval.give' },
  'mailbox.paused_itself': { by: 'mailbox' },
  // Its owner may resume it, and cannot renew the consent: that is a change to a connection (21 section 13).
  'mailbox.access_lost': { by: 'line', operation: 'connection.reconnect' },
  'sequence.paused_itself': { by: 'line', operation: 'outreach.sequence_resume' },
  'handoff.opened': { by: 'line', operation: 'browser.handoff_take' },
  'handoff.lapsed': { by: 'line', operation: 'browser.handoff_take' },
  'connection.lost': { by: 'line', operation: 'connection.reconnect' },
  'webhook.paused_itself': { by: 'line', operation: 'event.webhook_resume' },
  'pause.started': { by: 'line', operation: 'org.outbound_resume' },
};

const needsRole = (needs: string): MayNotAct => ({ needs, text: `This needs the role ${needs}.` });

/** Null: the reader may act on it. */
export async function mayNotAct(
  ctx: ReadContext,
  reader: Pick<NoticeReader, 'membership_id' | 'role'>,
  notice: Pick<NoticeRow, 'event' | 'record_id'>,
): Promise<MayNotAct | null> {
  const { trx, orgId } = ctx;
  const { membership_id: id, role } = reader;
  const act = acts[notice.event as NoticeEventName];

  if (act?.by === 'mailbox') {
    const mailbox = await trx
      .selectFrom('mailboxes')
      .select('owner_member_id')
      .where('org_id', '=', orgId)
      .where('id', '=', notice.record_id)
      .executeTakeFirst();
    if (role === 'owner') return null;
    if (mailbox?.owner_member_id !== id) {
      return {
        needs: 'owner',
        text: 'Only the person whose mailbox it is or an organization owner may do this.',
      };
    }
    return mainRoleReaches(role, 'member') ? null : needsRole('member');
  }
  if (act?.by === 'line') {
    const needs = mainOperation(act.operation).role;
    return mainRoleReaches(role, needs as typeof role) ? null : needsRole(needs);
  }
  let about: { account_id: string | null; mailbox_id: string | null } | undefined;
  if (act !== undefined) {
    // Not each of these tables has both columns.
    const { rows } = await sql<{ account_id: string | null; mailbox_id: string | null }>`
      select to_jsonb(r) ->> 'account_id' as account_id, to_jsonb(r) ->> 'mailbox_id' as mailbox_id
      from ${sql.table(act.table)} r
      where r.org_id = ${orgId}::uuid and r.id = ${notice.record_id}::uuid`.execute(trx);
    about = rows[0];
  }
  return mayNotApprove(
    trx,
    orgId,
    { id, role },
    {
      account_id: about?.account_id ?? null,
      mailbox_id: about?.mailbox_id ?? null,
      ...(act?.operation === undefined ? {} : { operation: act.operation }),
    },
  );
}
