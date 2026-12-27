/**
 * What a provider said about mail that the platform sent: its kind and its day, and never a word of a message.
 * `abuse.notice_list` shows them. Chapter 27 section 18, chapter 18b section 5.3.
 */
import type { Trx } from '@superseo/db';

export interface ProviderNotice {
  readonly provider: string;
  readonly kind: string;
  readonly at: Date;
  /** The provider's own id of it, by which a second copy is known. */
  readonly ref: string;
  /** Null: the notice names no organization. */
  readonly org_id: string | null;
  readonly mailbox_id?: string;
}

export async function keepNotice(trx: Trx, notice: ProviderNotice): Promise<void> {
  const { provider, kind, at, ref, org_id, mailbox_id = null } = notice;
  await trx
    .insertInto('provider_notices')
    .values({
      provider,
      kind,
      noticed_on: at.toISOString().slice(0, 10),
      provider_ref: ref,
      org_id,
      mailbox_id,
    })
    .onConflict((conflict) => conflict.columns(['provider', 'provider_ref']).doNothing())
    .execute();
}
