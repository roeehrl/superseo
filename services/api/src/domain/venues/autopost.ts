/** "Let the platform post here as me": `venue.autopost_set`. Chapter 13 section 5.13, chapter 28 section 3 (D60). */
import { refuse } from '@superseo/api-contract/ops';
import { json } from '@superseo/db';
import { autopostShape } from '@superseo/guardrails/shapes';
import type { ReadContext, WriteContext } from '../../context.ts';
import { deskOf } from '../release/desk.ts';
import { cancelRow } from '../release/rows.ts';
import { pauseAutopost } from '../release/trips.ts';
import { runwayJob } from '../runway/consumer.ts';
import { type Entry, findEntry, refOf, selfPromotionOf } from './entry.ts';
import { type Held, heldFor, placeOf, placesOf } from './override.ts';
import { accountRef, autopostPace } from './pacing.ts';
import { autopostSite } from './rows.ts';

interface Asked {
  readonly venue_id: string;
  readonly account_id: string;
  readonly is_on: boolean;
}

async function readSwitch(ctx: ReadContext, { venue_id, account_id, is_on }: Asked) {
  const entry = await findEntry(ctx, venue_id);
  const site = autopostSite(entry);
  if (site === undefined)
    throw refuse.state(
      'without the switch',
      `Only Reddit, Hacker News, replies on X and Product Hunt have it, and ${entry.name} is none of them.`,
      'venue.get',
    );
  const account = await ctx.trx
    .selectFrom('accounts as account')
    .innerJoin('venues as place', 'place.id', 'account.venue_id')
    .select([
      'account.id',
      'account.handle',
      'account.label',
      'account.removed_at',
      'place.network',
      'place.name as place_name',
    ])
    .select((eb) =>
      eb
        .exists(
          eb
            .selectFrom('browser_profiles as profile')
            .select('profile.id')
            .whereRef('profile.org_id', '=', 'account.org_id')
            .whereRef('profile.account_id', '=', 'account.id')
            .where('profile.state', '=', 'ready'),
        )
        .as('is_signed_in'),
    )
    .where('account.org_id', '=', ctx.orgId)
    .where('account.id', '=', account_id)
    .executeTakeFirst();
  if (account === undefined) throw refuse.notFound('account');
  if (account.network !== entry.network)
    throw refuse.invalid(
      'account_id',
      `${account.handle} is an account on ${account.place_name}, and ${entry.name} is not there.`,
    );
  // Whatever became of the account, the switch can go off.
  if (is_on && account.removed_at !== null)
    throw refuse.state('removed', `${account.handle} was removed. Name another account.`, 'account.list');
  return { entry, site, account, held: await placeOf(ctx, entry) };
}

/** What the place's own rule says about automated posts, with the day it was read. */
function ruleSaid(
  entry: Pick<Entry, 'automation_rule' | 'automation_rule_read_on' | 'name'>,
  parent: Pick<Entry, 'automation_rule' | 'automation_rule_read_on'> | null,
): string {
  const rule = entry.automation_rule ?? parent?.automation_rule ?? null;
  const on = entry.automation_rule_read_on ?? parent?.automation_rule_read_on ?? null;
  if (rule === null) return `What ${entry.name} says about automated or generated posts was not read yet.`;
  return `${entry.name} says about automated or generated posts: "${rule}"${on === null ? '' : ` (read on ${on})`}.`;
}

/** What the admin reads before the switch. Facts about the place and the account, and nothing else. */
export async function sayAutopost(ctx: ReadContext, asked: Asked): Promise<string> {
  const { entry, site, account, held } = await readSwitch(ctx, asked);
  const parent = entry.is_network
    ? null
    : ((await ctx.trx
        .selectFrom('venues')
        .select(['automation_rule', 'automation_rule_read_on', 'account_risk'])
        .where('network', '=', entry.network)
        .where('is_network', '=', true)
        .executeTakeFirst()) ?? null);
  const { handle } = account;
  const reach = entry.is_network
    ? 'This holds in each of its communities that has no switch of its own.'
    : 'This holds in this community alone, whatever is set for the whole site.';
  if (!asked.is_on)
    return [
      `The platform stops posting on ${entry.name} as ${handle}. The route is By hand again.`,
      reach,
      'What was approved or released for it and has not left does not leave, and a standing approval for it pauses.',
    ].join(' ');
  const { account_per_day, account_per_week, community } = autopostPace(held);
  const risk =
    entry.account_risk ??
    parent?.account_risk ??
    'A post can be removed, and the account can be restricted or banned.';
  return [
    `The platform may post on ${entry.name} as ${handle}, in a browser signed in as that person. This covers: ${site.what.toLowerCase()}.`,
    reach,
    ruleSaid(entry, parent),
    `What the account risks: ${risk}`,
    `Its pace is half of what the place allows, and never more than one post a day: at most ${account_per_day} a day, and ${account_per_week.posts} in ${account_per_week.days} days${community === null ? '' : `, and ${community.posts} in ${community.days} days in this place`}.`,
    'Each post still waits for a yes, for the item or by a standing approval, and passes every check.',
    selfPromotionOf(entry) === 'banned'
      ? `${entry.name} bans self-promotion, and the switch does not change that: no post about the product goes there.`
      : null,
    account.is_signed_in
      ? null
      : `${handle} is not signed in yet. Nothing is posted until a person has signed in once.`,
  ]
    .filter((part) => part !== null)
    .join(' ');
}

/**
 * Where the switch that is turned off here stops holding: the entry itself, and with a whole site each of its
 * communities that has no switch of its own.
 */
async function stopsIn(ctx: ReadContext, held: Held, accountId: string): Promise<Held[]> {
  const { entry } = held;
  const communities = entry.is_network
    ? await ctx.trx
        .selectFrom('venues')
        .selectAll()
        .where('network', '=', entry.network)
        .where('community', 'is not', null)
        .orderBy('id')
        .execute()
    : [];
  const inside = await placesOf(ctx, communities);
  return [held, ...inside.filter(({ switches }) => switches.get(accountId)?.is_of_network === true)].filter(
    ({ posts_as }) => posts_as.has(accountId),
  );
}

/** What waited or had a yes to go out there as this account. Where the route is Browser without it, it stays. */
async function withdraw(ctx: WriteContext, places: readonly Held[], accountId: string): Promise<number> {
  const ids = places
    .filter(({ routes }) => routes.post_route !== 'browser' && routes.reply_route !== 'browser')
    .map(({ entry }) => entry.id);
  if (ids.length === 0) return 0;
  const rows = await ctx.trx
    .selectFrom('approvals')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('venue_id', 'in', ids)
    .where('account_id', '=', accountId)
    .where('route', '=', 'browser')
    .where('state', 'in', ['pending', 'approved'])
    .where('sends_done', '=', 0)
    .where('sending_since', 'is', null)
    .orderBy('created_at')
    .orderBy('id')
    .forUpdate()
    .execute();
  const reason = '"Let the platform post here as me" was switched off';
  for (const row of rows) await cancelRow(deskOf(ctx), row, { reason });
  return rows.length;
}

export async function setAutopost(ctx: WriteContext, asked: Asked) {
  const { entry, account, held } = await readSwitch(ctx, asked);
  const row = await ctx.trx
    .selectFrom('org_venue_overrides')
    .select(['id', 'autopost', 'autopost_off'])
    .where('org_id', '=', ctx.orgId)
    .where('venue_id', '=', entry.id)
    .forUpdate()
    .executeTakeFirst();
  const { [account.id]: on, ...othersOn } = autopostShape.parse(row?.autopost ?? {});
  const { [account.id]: off, ...othersOff } = autopostShape.parse(row?.autopost_off ?? {});
  // A community keeps its own "off", because the site's switch would hold there without it.
  const isSo = asked.is_on ? on !== undefined : on === undefined && (entry.is_network || off !== undefined);
  const standing_paused: string[] = [];
  let requests_withdrawn = 0;
  let drafts_checked_again = 0;
  if (isSo) ctx.unchanged();
  else {
    const by = ctx.who.membership_id;
    if (by === null) throw refuse.role('admin');
    const stopped = asked.is_on ? [] : await stopsIn(ctx, held, account.id);
    const said = { [account.id]: { by, at: ctx.now.toISOString() } };
    const values = {
      autopost: json(asked.is_on ? { ...othersOn, ...said } : othersOn),
      autopost_off: json(asked.is_on || entry.is_network ? othersOff : { ...othersOff, ...said }),
      // Whoever sets it has the entry in front of them.
      review_asked_at: null,
    };
    const { id } = await ctx.trx
      .insertInto('org_venue_overrides')
      .values({ org_id: ctx.orgId, venue_id: entry.id, ...values })
      .onConflict((conflict) => conflict.columns(['org_id', 'venue_id']).doUpdateSet(values))
      .returning('id')
      .executeTakeFirstOrThrow();
    requests_withdrawn = await withdraw(ctx, stopped, account.id);
    for (const place of stopped)
      standing_paused.push(...(await pauseAutopost(deskOf(ctx), place.entry.id, account.id)));
    // Of a whole site it takes the drafts for its communities too.
    ({ drafts: drafts_checked_again } = await ctx.guardrails.sheetChanged(ctx.port, {
      record: { kind: 'org_venue_override', id: entry.id },
      product_id: null,
    }));
    await ctx.enqueue(runwayJob(ctx.orgId));
    ctx.record({ kind: 'org_venue_override', id, name: entry.name });
    ctx.audit({
      details: { venue_id: entry.id, account_id: account.id, is_on: asked.is_on, requests_withdrawn },
    });
  }
  return {
    venue: refOf(entry),
    account: accountRef(account),
    is_on: asked.is_on,
    ...heldFor(await placeOf(ctx, entry), account.id),
    standing_paused,
    requests_withdrawn,
    drafts_checked_again,
  };
}
