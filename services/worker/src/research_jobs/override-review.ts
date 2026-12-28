/**
 * An entry that is not verified any more, in one organization. Chapter 16 section 12: "The organization's admin is
 * told that the entry under the override changed or is unverified, with a task to look again." That it changed is
 * carried by `carryChange` of the API, which begins at the row of a change. Here there is none.
 */
import { raiseTask } from '@superseo/api/domain/machines/raise-task';
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { sql } from 'kysely';

/** Answers how many overrides an admin is asked about. A second call finds that they were asked about. */
export async function askAboutUnverified(
  call: PortCall<Trx>,
  { venue_id, since }: { readonly venue_id: string; readonly since: Date },
): Promise<number> {
  const now = call.clock.now();
  const { rows } = await sql<{ id: string; name: string; product_id: string | null }>`
    update org_venue_overrides own set review_asked_at = ${now}
      from venues place, venues changed
     where own.org_id = ${call.orgId}::uuid and place.id = own.venue_id and changed.id = ${venue_id}::uuid
       -- Verified again before this job ran: there is nothing to look at any more.
       and changed.verify_state = 'unverified'
       and (place.id = changed.id or (changed.is_network and place.network = changed.network))
       and (own.listen_route is not null or own.post_route is not null or own.reply_route is not null
         or own.text_tier is not null or own.pacing is not null or own.paused_at is not null
         or own.autopost <> '{}' or own.autopost_off <> '{}')
       and (own.review_asked_at is null or own.review_asked_at < ${since})
       -- An admin who set it after that saw that the entry is not verified.
       and greatest(own.route_set_at, own.tightened_at, own.paused_at, own.created_at) <= ${since}
    returning own.id, changed.name, coalesce(
      (select tie.product_id from product_venues tie join products p on p.org_id = tie.org_id and p.id = tie.product_id
        where tie.org_id = own.org_id and tie.venue_id = own.venue_id and p.state <> 'archived'
        order by tie.created_at limit 1),
      (select p.id from products p where p.org_id = own.org_id and p.state <> 'archived'
        order by p.created_at limit 1)) as product_id`.execute(call.trx);
  for (const { id, name, product_id } of rows) {
    if (product_id === null) continue;
    await raiseTask(call, {
      product_id,
      kind: 'knowledge.override_review',
      title: `Look at your own rule for ${name}`,
      reason:
        'The rulebook’s entry could not be verified, and your organization has a rule of its own on top of it.',
      record: { kind: 'org_venue_override', id },
      minutes: 3,
    });
  }
  return rows.length;
}
