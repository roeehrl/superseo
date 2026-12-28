/**
 * What a new standing approval may name, so that a person proposes one from nothing: each place and account or mailbox
 * that a kind can cover today, and what its scope may say for each product. Chapter 18a section 8.10, chapter 28
 * section 2.2.
 */
import { storeListingRules, type TextTier } from '@superseo/api-contract/manifest/guardrails';
import {
  type StandingKind,
  standingKind,
  standingKinds,
} from '@superseo/api-contract/manifest/standing-kinds';
import type { TaskKind } from '@superseo/api-contract/manifest/task-kinds';
import type { MainData, Wire } from '@superseo/api-contract/ops';
import { sql } from 'kysely';
import type { ReadContext } from '../../context.ts';
import { capCeiling, type Place, postsAs, readPlaces, tierOn } from '../release/index.ts';
import { storeName } from '../stores/names.ts';
import { textKindOf } from '../tasks_drafts/save-target.ts';
import { disconnected, takes } from './held-by.ts';

type Choices = NonNullable<Wire<MainData<'standing.list'>>['choices']>;
type Choice = Choices['from'][number];
type OfProduct = Choices['products'][number];

const refOf = ({ id, name, network, community }: Place): Choice['place'] => ({
  id,
  name,
  network,
  community,
});
const byName = (a: Place, b: Place): number => a.name.localeCompare(b.name) || (a.id < b.id ? -1 : 1);

const stores = new Set<string>(storeListingRules.map(({ key }) => key));
const isStore = ({ network }: Pick<Place, 'network'>): boolean => stores.has(network);

/** The accounts and the mailboxes that something can leave from, and the places that they reach. */
async function sourcesOf(ctx: ReadContext) {
  const accounts = await ctx.trx
    .selectFrom('accounts')
    .innerJoin('venues', 'venues.id', 'accounts.venue_id')
    .select(['accounts.id', 'accounts.handle', 'accounts.label', 'accounts.venue_id', 'venues.network'])
    .where('accounts.org_id', '=', ctx.orgId)
    .where('accounts.removed_at', 'is', null)
    .orderBy('accounts.handle')
    .orderBy('accounts.id')
    .execute();
  const mailboxes = await ctx.trx
    .selectFrom('mailboxes')
    .select(['id', 'address', 'cap_ceiling'])
    .where('org_id', '=', ctx.orgId)
    .where('state', 'not in', [...disconnected])
    .orderBy('address')
    .orderBy('id')
    .execute();
  const networks = [
    ...new Set([...accounts.map(({ network }) => network), ...(mailboxes.length === 0 ? [] : ['email'])]),
  ];
  const venues =
    networks.length === 0
      ? []
      : await ctx.trx.selectFrom('venues').select('id').where('network', 'in', networks).execute();
  const places = [
    ...(
      await readPlaces(
        ctx.trx,
        ctx.orgId,
        venues.map(({ id }) => id),
      )
    ).values(),
  ].sort(byName);
  return { accounts, mailboxes, places };
}
type Sources = Awaited<ReturnType<typeof sourcesOf>>;
type Account = Sources['accounts'][number];

/** Whether the kind can leave from the account in the place by the route. The same as `checkScope` and `takes` ask. */
function canLeave(kind: StandingKind, route: string, place: Place, account: Account): boolean {
  const { place_tier } = standingKind(kind);
  if (place_tier !== null && tierOn(place, account.id, 'own_channel') !== place_tier) return false;
  switch (kind) {
    case 'browser_post':
      return postsAs(place, account.id, 'post') || postsAs(place, account.id, 'reply');
    case 'review_reply':
      return isStore(place) && takes(kind, route, place);
    case 'listing_change':
      return (isStore(place) || place.directory_kind !== null) && takes(kind, route, place);
    // A post goes to where people read: what a store or a directory shows is its listing.
    default:
      return !isStore(place) && place.directory_kind === null && takes(kind, route, place);
  }
}

function waysOut({ accounts, mailboxes, places }: Sources): Choice[] {
  const found: Choice[] = [];
  for (const { key: kind, from, names_venue, routes, place_tier } of standingKinds) {
    if (from === 'mailbox') {
      for (const place of places) {
        // First emails go to the kinds of lead whose mail is Draft ok, and their answers under the same entries.
        if (place.network !== 'email' || place.community === null || place.text_tier !== place_tier) continue;
        for (const { id, address, cap_ceiling } of mailboxes) {
          found.push({
            kind,
            route: 'api',
            place: refOf(place),
            text_tier: place.text_tier,
            account: null,
            mailbox: { id, address },
            cap_ceiling: capCeiling(kind, place, cap_ceiling),
            directory_kind: null,
            lead_kind: place.community,
          });
        }
      }
      continue;
    }
    for (const account of accounts) {
      const { id, handle, label } = account;
      const from = { account: { id, handle, label }, mailbox: null, lead_kind: null };
      if (!names_venue) {
        const home = places.find((place) => place.id === account.venue_id);
        if (home === undefined || home.directory_kind === null || isStore(home)) continue;
        found.push({
          ...from,
          kind,
          route: 'browser',
          place: null,
          text_tier: null,
          cap_ceiling: null,
          directory_kind: home.directory_kind,
        });
        continue;
      }
      for (const place of places) {
        if (place.network !== account.network) continue;
        for (const route of routes) {
          if (!canLeave(kind, route, place, account)) continue;
          found.push({
            ...from,
            kind,
            route,
            place: refOf(place),
            text_tier: tierOn(place, id, 'own_channel') as TextTier,
            cap_ceiling: capCeiling(kind, place, null),
            directory_kind: null,
          });
        }
      }
    }
  }
  return found;
}

const wordsOfTasks = (kinds: readonly StandingKind[]): string[] =>
  kinds.flatMap((kind) => standingKind(kind).task_kinds.map((task) => textKindOf(task as TaskKind)));
const sorted = (words: readonly string[]): string[] => [...new Set(words)].sort();
const startOfPosts = wordsOfTasks(['post_api']);
const startOfReplies = wordsOfTasks(['reply_api']);

/** What a scope may say of each product that is asked about. */
async function scopesOf(ctx: ReadContext, productId: string | null): Promise<OfProduct[]> {
  const { trx, orgId } = ctx;
  const products = await trx
    .selectFrom('products')
    .select(['id', 'name'])
    .where('org_id', '=', orgId)
    .where('state', '!=', 'archived')
    .$if(productId !== null, (query) => query.where('id', '=', productId))
    .orderBy('name')
    .orderBy('id')
    .execute();
  const ids = products.map(({ id }) => id);
  if (ids.length === 0) return [];
  const { rows: texts } = await sql<{ product_id: string; text_kind: string; is_reply: boolean }>`
    select distinct d.product_id, d.text_kind, d.answers_url is not null or d.text_kind = 'reply' as is_reply
    from drafts d join venues v on v.id = d.venue_id
    where d.org_id = ${orgId} and d.product_id = any (${ids}::uuid[]) and d.text_kind is not null
      and d.mail_thread_id is null and d.lead_person_id is null
      and v.directory_kind is null and d.route is distinct from 'pull_request'`.execute(trx);
  const campaigns = await trx
    .selectFrom('campaigns')
    .select(['id', 'name', 'audience_id', 'product_id'])
    .where('org_id', '=', orgId)
    .where('product_id', 'in', ids)
    .where('state', 'in', ['proposed', 'active', 'paused'])
    .orderBy('name')
    .orderBy('id')
    .execute();
  const audiences = await trx
    .selectFrom('audiences')
    .select(['id', 'name', 'traits', 'roles', 'disqualifiers', 'product_id'])
    .where('org_id', '=', orgId)
    .where('product_id', 'in', ids)
    .where('state', '!=', 'removed')
    .orderBy('name')
    .orderBy('id')
    .execute();
  const { rows: listings } = await sql<{
    product_id: string;
    product_source_id: string;
    store: string;
    name: string | null;
    locales: string[] | null;
    fields: string[] | null;
  }>`
    select s.product_id, s.id as product_source_id, s.store, s.store_item_id as name, l.locales, l.fields
    from product_sources s
    left join lateral (
      select array_agg(distinct held.locale order by held.locale) as locales,
        array_agg(distinct key order by key) as fields
      from store_listings held left join lateral jsonb_object_keys(held.fields) as key on true
      where held.org_id = s.org_id and held.product_id = s.product_id and held.store = s.store
        and (held.product_source_id is null or held.product_source_id = s.id)) l on true
    where s.org_id = ${orgId} and s.product_id = any (${ids}::uuid[]) and s.store is not null
      and s.removed_at is null
    order by s.store, s.id`.execute(trx);
  const { rows: approved } = await sql<{ product_id: string; draft_version_id: string; title: string }>`
    select distinct on (d.product_id, v.id) d.product_id, v.id as draft_version_id, d.title
    from approvals a
    join draft_versions v on v.org_id = a.org_id and v.id = a.draft_version_id
    join drafts d on d.org_id = v.org_id and d.id = v.draft_id
    join venues place on place.id = d.venue_id
    where a.org_id = ${orgId} and d.product_id = any (${ids}::uuid[]) and a.kind in ('item', 'breakpoint')
      and a.decided_by is not null and a.state in ('approved', 'used') and place.directory_kind is not null
      and place.network <> all (${[...stores]}::text[])
    order by d.product_id, v.id`.execute(trx);
  const of = <Row extends { readonly product_id: string }>(rows: readonly Row[], id: string) =>
    rows.filter((row) => row.product_id === id);
  return products.map(({ id, name }) => {
    const used = of(texts, id);
    const kinds = (isReply: boolean) =>
      used.filter(({ is_reply }) => is_reply === isReply).map(({ text_kind }) => text_kind);
    return {
      product_id: id,
      name,
      text_kinds: {
        posts: sorted([...startOfPosts, ...kinds(false)]),
        replies: sorted([...startOfReplies, ...kinds(true)]),
      },
      campaigns: of(campaigns, id).map(({ product_id: _, ...campaign }) => campaign),
      audiences: of(audiences, id).map(({ product_id: _, ...audience }) => audience),
      listings: of(listings, id).map(({ store, product_source_id, ...listing }) => ({
        store,
        product_source_id,
        name: listing.name === null ? storeName(store) : `${storeName(store)}, ${listing.name}`,
        locales: listing.locales ?? [],
        fields: listing.fields ?? [],
      })),
      listing_texts: of(approved, id).map(({ draft_version_id, title }) => ({ draft_version_id, title })),
    };
  });
}

export async function choicesFor(ctx: ReadContext, productId: string | null): Promise<Choices> {
  return { from: waysOut(await sourcesOf(ctx)), products: await scopesOf(ctx, productId) };
}
