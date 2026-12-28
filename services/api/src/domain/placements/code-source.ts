/** Shared eligibility lookups for reading sign-in codes from a venue's known sender and connected mailbox. */
import type { Trx } from '@superseo/db';
import { browserRuleShape } from '@superseo/guardrails/shapes';

/** Reads the venue name and effective `code_sender`, falling back to its parent network entry. */
export async function codeSenderForVenue(
  trx: Trx,
  venueId: string,
): Promise<{ readonly name: string; readonly sender: string | null }> {
  const venue = await trx
    .selectFrom('venues')
    .leftJoin('venues as net', (join) =>
      join
        .onRef('net.network', '=', 'venues.network')
        .on('net.is_network', '=', true)
        .on('venues.is_network', '=', false),
    )
    .select(['venues.name', 'venues.browser_rule', 'net.browser_rule as network_browser_rule'])
    .where('venues.id', '=', venueId)
    .executeTakeFirstOrThrow();
  const rule = browserRuleShape.safeParse(venue.browser_rule);
  const netRule = browserRuleShape.safeParse(venue.network_browser_rule ?? {});
  const sender =
    (rule.success ? rule.data.code_sender : null) ?? (netRule.success ? netRule.data.code_sender : null);
  return { name: venue.name, sender: typeof sender === 'string' && sender.trim() !== '' ? sender : null };
}

/** Healthy/degraded Gmail connections eligible to read sign-in codes for an account owner. */
export async function codeMailboxesForOwner(
  trx: Trx,
  orgId: string,
  ownerId: string | null,
): Promise<readonly { readonly id: string }[]> {
  return trx
    .selectFrom('connections as c')
    .leftJoin('mailboxes as m', (join) =>
      join.onRef('m.org_id', '=', 'c.org_id').onRef('m.connection_id', '=', 'c.id'),
    )
    .select('c.id')
    .where('c.org_id', '=', orgId)
    .where('c.provider', '=', 'gmail')
    .where('c.state', 'in', ['healthy', 'degraded'])
    .where((eb) => eb.or([eb('m.id', 'is', null), eb('m.state', 'not in', ['reconnect_needed', 'removed'])]))
    .$if(ownerId !== null, (query) =>
      query.where('m.id', 'is not', null).where('m.owner_member_id', '=', ownerId ?? ''),
    )
    .orderBy('c.connected_at')
    .execute();
}
