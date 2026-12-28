/** The answers of `venue.list` and `venue.get`. Chapter 18b sections 2.7 and 2.8. */
import { autopostSites } from '@superseo/api-contract/manifest/providers';
import type { Venue, VenueRow } from '@superseo/api-contract/ops/main/venue';
import { actorsOf } from '../../actors.ts';
import type { ReadContext } from '../../context.ts';
import { hasUnreadRuleChange } from '../release/standing-stop.ts';
import {
  changedFrom,
  changesSince,
  type Entry,
  gatesOf,
  refOf,
  routesOf,
  ruleListOf,
  rulesOf,
  selfPromotionOf,
  tierOfEntry,
  verificationOf,
} from './entry.ts';
import { actorsOfOverride, type Held, type Named, placesOf, showOverride } from './override.ts';
import { accountRef, accountsOn, autopostPace, paceLeft } from './pacing.ts';
import { reportsOf } from './requests.ts';
import { tiesOf } from './ties.ts';

/** One of the four sites where an admin may let the platform post as a person (13 section 5.13). */
export const autopostSite = ({ network }: Pick<Entry, 'network'>) =>
  autopostSites.find((site) => site.network === network);

/** The standing approvals that wait until a person has read a stricter rule, by the place that they wait for. */
async function unreadRules(ctx: ReadContext, venueIds: readonly string[]) {
  const rows = await ctx.trx
    .selectFrom('standing_approvals')
    .select([
      'id',
      'state',
      'venue_id',
      'trip',
      'trip_record_kind',
      'trip_record_id',
      'pause_reason',
      'rule_read_at',
    ])
    .where('org_id', '=', ctx.orgId)
    .where('state', '=', 'paused')
    .where('rule_read_at', 'is', null)
    .$if(ctx.productId !== null, (query) => query.where('product_id', '=', ctx.productId ?? ''))
    .orderBy('paused_at')
    .orderBy('id')
    .execute();
  const unread = rows.filter((row) => hasUnreadRuleChange(row));
  return new Map(
    venueIds.map((venueId) => [
      venueId,
      unread
        .filter(
          (row) =>
            row.venue_id === venueId || (row.trip_record_kind === 'venue' && row.trip_record_id === venueId),
        )
        .map(({ id }) => id),
    ]),
  );
}

interface Shown {
  readonly rows: VenueRow[];
  readonly held: readonly Held[];
  readonly named: Named;
}

async function read(ctx: ReadContext, entries: readonly Entry[], productId: string | null): Promise<Shown> {
  const held = await placesOf(ctx, entries);
  const ids = entries.map(({ id }) => id);
  const changes = await changesSince(ctx, ids, changedFrom(ctx.now));
  const ties = await tiesOf(ctx, { venue_ids: ids, product_id: productId });
  const unread = await unreadRules(ctx, ids);
  const named = await actorsOf(
    ctx,
    held.flatMap(({ own, switches }) => [
      ...actorsOfOverride(own),
      ...[...switches.values()].map(({ by }) => ({ by })),
    ]),
  );
  const accountIds = held.flatMap(({ posts_as }) => [...posts_as]);
  const accounts = new Map(
    accountIds.length === 0
      ? []
      : (
          await ctx.trx
            .selectFrom('accounts')
            .select(['id', 'handle', 'label'])
            .where('org_id', '=', ctx.orgId)
            .where('id', 'in', accountIds)
            .where('removed_at', 'is', null)
            .execute()
        ).map((row) => [row.id, row] as const),
  );
  const rows = held.map((place): VenueRow => {
    const { entry, own } = place;
    const site = autopostSite(entry);
    const postsAs = [...place.switches].flatMap(([accountId, { is_on, is_of_network, by, at }]) => {
      const account = accounts.get(accountId);
      return account === undefined || !is_on
        ? []
        : [
            {
              account: accountRef(account),
              is_of_network,
              set_by: named({ by }),
              set_at: new Date(at).toISOString(),
            },
          ];
    });
    return {
      ...refOf(entry),
      url: entry.url,
      is_network: entry.is_network,
      ...place.routes,
      text_tier: place.text_tier,
      rulebook: { ...routesOf(entry), text_tier: tierOfEntry(entry) },
      self_promotion: selfPromotionOf(entry),
      rules: ruleListOf(entry),
      pacing: place.limits,
      account_gates: gatesOf(entry),
      verification: verificationOf(entry),
      override: showOverride(own, named),
      is_paused: place.is_paused,
      pause_of: place.pause_of,
      posts_as_you: site === undefined ? null : postsAs.length > 0,
      posts_as: postsAs,
      changes: changes.get(entry.id) ?? [],
      waiting_for_reading: unread.get(entry.id) ?? [],
      ties: ties.get(entry.id) ?? [],
    };
  });
  return { rows, held, named };
}

export const showVenues = async (
  ctx: ReadContext,
  entries: readonly Entry[],
  productId: string | null,
): Promise<VenueRow[]> => (await read(ctx, entries, productId)).rows;

async function lastCheck(ctx: ReadContext, venueId: string): Promise<Venue['last_check']> {
  const row = await ctx.trx
    .selectFrom('venue_verifications')
    .select(['run_id', 'result', 'finished_at'])
    .where('venue_id', '=', venueId)
    .where('finished_at', 'is not', null)
    .where('result', '<>', 'pending')
    .orderBy('finished_at', 'desc')
    .orderBy('id', 'desc')
    .executeTakeFirst();
  if (row === undefined || row.finished_at === null) return null;
  return {
    run_id: row.run_id,
    result: row.result as NonNullable<Venue['last_check']>['result'],
    at: row.finished_at.toISOString(),
  };
}

export async function showVenue(ctx: ReadContext, entry: Entry): Promise<Venue> {
  const { rows, held, named } = await read(ctx, [entry], null);
  const [row] = rows;
  const [place] = held;
  if (row === undefined || place === undefined) throw new Error('The place was read and is not there');
  const accounts = await accountsOn(ctx, entry.network);
  const parent = entry.is_network
    ? null
    : ((await ctx.trx
        .selectFrom('venues')
        .select([
          'automation_rule',
          'automation_rule_read_on',
          'account_risk',
          'disclosure_maker',
          'disclosure_ai',
        ])
        .where('network', '=', entry.network)
        .where('is_network', '=', true)
        .executeTakeFirst()) ?? null);
  const rules = rulesOf(entry, parent);
  const site = autopostSite(entry);
  return {
    ...row,
    ...rules,
    version: entry.version,
    last_check: await lastCheck(ctx, entry.id),
    pace_left: await paceLeft(ctx, place, accounts),
    autopost:
      site === undefined
        ? null
        : {
            what: site.what,
            accounts: accounts.map((account) => {
              const set = place.switches.get(account.id);
              return {
                account: accountRef(account),
                is_on: set?.is_on ?? false,
                is_of_network: set?.is_of_network ?? false,
                set_by: set === undefined ? null : named({ by: set.by }),
                set_at: set === undefined ? null : new Date(set.at).toISOString(),
              };
            }),
            automation_rule: rules.automation_rule,
            automation_rule_read_on: rules.automation_rule_read_on,
            account_risk: rules.account_risk,
            pace: autopostPace(place),
          },
    reports: await reportsOf(ctx, entry),
  };
}
