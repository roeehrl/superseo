/**
 * What holds everything that leaves: the organization's pauses and the platform's switches. The release
 * step reads them, and the sender reads them again as an item leaves. Chapter 25 section 12.
 */
import { askSupport, featureSwitches } from '@superseo/api-contract/ops';
import type { Trx } from '@superseo/db';
import type { HardSwitches } from '../../pipeline/switches.ts';

export interface LeavesFrom {
  readonly product_id: string | null;
  readonly venue_id: string | null;
  readonly account_id: string | null;
  readonly mailbox_id: string | null;
  readonly route: string | null;
  readonly campaign_id?: string | null;
}

/** The switches that hold an item when they are on. A new one that stops everything is in it by itself. */
const holding = featureSwitches.filter(
  ({ on_means, stops }) =>
    on_means === 'stopped' &&
    (stops === 'outbound' || stops === 'everything' || stops === 'browser' || stops === 'changes'),
);

/** Why nothing may leave now. Null: no pause is on. A query that fails lets nothing out: it fails the call. */
export async function pauseOn(
  trx: Trx,
  orgId: string,
  hard: HardSwitches,
  from: LeavesFrom,
): Promise<string | null> {
  if (!hard.outbound) return `All sending is stopped by the platform. ${askSupport}`;
  const on = await trx
    .selectFrom('feature_switches')
    .select(['key', 'mailbox_id'])
    .where('is_on', '=', true)
    .where(
      'key',
      'in',
      holding.map(({ key }) => key),
    )
    .where((eb) => eb.or([eb('org_id', 'is', null), eb('org_id', '=', orgId)]))
    .execute();
  const stopped = on.find(({ key, mailbox_id }) => {
    if (mailbox_id !== null) return mailbox_id === from.mailbox_id;
    const stops = holding.find((entry) => entry.key === key)?.stops;
    return stops !== 'browser' || from.route === 'browser';
  });
  if (stopped !== undefined) return `Sending is stopped by the platform. ${askSupport}`;

  const settings = await trx
    .selectFrom('org_settings')
    .select('outbound_paused')
    .where('org_id', '=', orgId)
    .executeTakeFirstOrThrow();
  if (settings.outbound_paused) return 'All outbound work of the organization is paused.';
  if (from.product_id !== null) {
    const product = await trx
      .selectFrom('products')
      .select(['name', 'paused'])
      .where('org_id', '=', orgId)
      .where('id', '=', from.product_id)
      .executeTakeFirst();
    if (product?.paused === true) return `${product.name} is paused.`;
  }
  if (from.campaign_id != null) {
    const campaign = await trx
      .selectFrom('campaigns')
      .select(['name', 'state'])
      .where('org_id', '=', orgId)
      .where('id', '=', from.campaign_id)
      .executeTakeFirst();
    if (campaign?.state === 'paused') return `The campaign "${campaign.name}" is paused.`;
  }
  if (from.venue_id !== null) {
    // The pause of a whole site holds in each community of it (13 section 5.2).
    const place = await trx
      .selectFrom('venues as place')
      .innerJoin('venues as entry', 'entry.network', 'place.network')
      .innerJoin('org_venue_overrides as own', 'own.venue_id', 'entry.id')
      .select('own.id')
      .where('own.org_id', '=', orgId)
      .where('own.paused_at', 'is not', null)
      .where('place.id', '=', from.venue_id)
      .where((eb) => eb.or([eb('entry.id', '=', from.venue_id), eb('entry.is_network', '=', true)]))
      .executeTakeFirst();
    if (place !== undefined) return 'The place is paused.';
  }
  return null;
}
