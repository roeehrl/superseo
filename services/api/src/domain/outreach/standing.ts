/** The standing approvals for first emails, as a sequence meets them. Chapter 14 section 6.7. */
import type { ReadContext } from '../../context.ts';
import type { SequenceRow } from './sequence.ts';

/** The kinds of lead that a standing approval for first emails can cover: chapter 28 section 2.2. */
export const standingKindFor = (leadKind: string) =>
  leadKind === 'buyer' || leadKind === 'partner' ? 'email_first' : null;

/** The active standing approval for the campaign, the kind of lead and the mailbox of a sequence. */
export async function coveringNow(
  ctx: ReadContext,
  row: Pick<SequenceRow, 'product_id' | 'campaign_id' | 'lead_kind' | 'mailbox_id'>,
): Promise<{ readonly id: string; readonly ends_at: Date } | null> {
  if (standingKindFor(row.lead_kind) === null || row.campaign_id === null || row.mailbox_id === null) {
    return null;
  }
  const rows = await ctx.trx
    .selectFrom('standing_approvals')
    .select(['id', 'ends_at', 'scope'])
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', row.product_id)
    .where('kind', '=', 'email_first')
    .where('state', '=', 'active')
    .where('mailbox_id', '=', row.mailbox_id)
    .where('ends_at', '>', ctx.now)
    .orderBy('ends_at', 'desc')
    .execute();
  const found = rows.find(({ scope }) => {
    const { campaign, lead_kind } = scope as { campaign?: unknown; lead_kind?: unknown };
    return campaign === row.campaign_id && lead_kind === row.lead_kind;
  });
  return found === undefined ? null : { id: found.id, ends_at: found.ends_at };
}
