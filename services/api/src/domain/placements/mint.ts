/** The one tagged link of a placement, a short link, or the token of a store's channel. Chapter 15 section 9. */
import { randomInt } from 'node:crypto';
import { storeTokens, tagRules, type UtmMedium } from '@superseo/api-contract/manifest/metrics';
import { type InputOf, refuse } from '@superseo/api-contract/ops';
import type contracts from '@superseo/api-contract/ops/main/link';
import { json } from '@superseo/db';
import { venueRuleShape } from '@superseo/guardrails/shapes';
import { sql } from 'kysely';
import { z } from 'zod';
import type { WriteContext } from '../../context.ts';
import { keyOfName } from '../products/index.ts';
import { listingAddress } from '../sources/index.ts';
import { findTask } from '../tasks_drafts/tasks.ts';
import { selectLinks } from './links.ts';
import { findPlacement } from './placements.ts';

type MintInput = InputOf<(typeof contracts)['operations']['link.mint']>;

/** Without the letters and digits that are mixed up when a person types a short link. */
const letters = 'abcdefghjkmnpqrstuvwxyz23456789';
const suffix = (): string =>
  Array.from({ length: tagRules.suffix_characters }, () => letters[randomInt(letters.length)]).join('');
const mostTries = 5;

interface About {
  readonly product: { readonly id: string; readonly key: string };
  readonly task_id: string | null;
  readonly placement_id: string | null;
  readonly campaign_id: string | null;
  readonly venue_id: string | null;
  /** The engine of the task: mail has no place that a post stands in. */
  readonly engine: string | null;
}

async function productOf(ctx: WriteContext, id: string | null) {
  if (id === null)
    throw refuse.invalid('product_id', 'Name the product, or the task or the placement of the link.');
  ctx.inScope(id);
  const product = await ctx.trx
    .selectFrom('products')
    .select(['id', 'key'])
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .executeTakeFirst();
  if (product === undefined) throw refuse.notFound('product');
  return product;
}

/** The task or the placement is locked, so that two calls for one of them make one link. */
async function aboutOf(ctx: WriteContext, input: MintInput): Promise<About> {
  const placement =
    input.placement_id === undefined ? null : await findPlacement(ctx, input.placement_id, true);
  const taskId = input.task_id ?? placement?.task_id ?? null;
  const task = taskId === null ? null : await findTask(ctx, taskId, true);
  if (placement !== null && input.task_id !== undefined && placement.task_id !== input.task_id)
    throw refuse.invalid('task_id', 'This placement belongs to another task.');
  const known = task?.product_id ?? placement?.product_id ?? null;
  if (known !== null && input.product_id !== undefined && input.product_id !== known)
    throw refuse.invalid('product_id', 'The task or the placement belongs to another product.');
  const product = await productOf(ctx, known ?? input.product_id ?? null);
  return {
    product,
    task_id: task?.id ?? null,
    placement_id: placement?.id ?? null,
    campaign_id: input.campaign_id ?? task?.campaign_id ?? placement?.campaign_id ?? null,
    venue_id: input.venue_id ?? task?.venue_id ?? placement?.venue_id ?? null,
    engine: task?.engine ?? null,
  };
}

/** The campaign's short name, and its name in the same form where it has none. */
async function campaignName(ctx: WriteContext, { campaign_id, product }: About): Promise<string | null> {
  if (campaign_id === null) return null;
  const campaign = await ctx.trx
    .selectFrom('campaigns')
    .select(['name', 'short_name'])
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', campaign_id)
    .where('product_id', '=', product.id)
    .executeTakeFirst();
  if (campaign === undefined) throw refuse.notFound('campaign');
  return (campaign.short_name ?? keyOfName(campaign.name)).toLowerCase();
}

async function placeOf(ctx: WriteContext, id: string) {
  const venue = await ctx.trx
    .selectFrom('venues')
    .select(['name', 'network', 'directory_kind', 'rules'])
    .where('id', '=', id)
    .executeTakeFirst();
  if (venue === undefined) throw refuse.notFound('place');
  return venue;
}
type Place = Awaited<ReturnType<typeof placeOf>>;

/** The networks where one's own channel is followed. Everywhere else people meet around a subject. */
const social = new Set(['x', 'linkedin', 'bluesky', 'mastodon', 'youtube']);

function mediumOf(place: Place): UtmMedium {
  if (place.directory_kind !== null) return 'directory';
  return social.has(place.network) ? 'social' : 'community';
}

/** The organization's analytics take `HackerNews` and `hackernews` for two sources. */
const sourceName = (network: string): string => network.toLowerCase().replace(/[^a-z0-9.-]/g, '');

/** The entry says so in its rules: a place that bans shortened links gets the real address. */
const bansShort = (rules: unknown): boolean =>
  z
    .array(z.unknown())
    .catch([])
    .parse(rules)
    .some((value) => {
      const rule = venueRuleShape.safeParse(value);
      if (!rule.success) return false;
      const text = typeof rule.data === 'string' ? rule.data : rule.data.text;
      return /\bshort(?:ened|ener|eners)?[ -](?:links?|urls?)\b|\b(?:link|url)[ -]shorten/i.test(text);
    });

/** What a reader opens, without the parameters that the platform adds. */
function bare(address: string): string {
  const url = new URL(address);
  for (const name of [...url.searchParams.keys()]) if (/^utm_/i.test(name)) url.searchParams.delete(name);
  return url.href;
}

function withParameters(address: string, parameters: Readonly<Record<string, string>>): string {
  const url = new URL(address);
  for (const [name, value] of Object.entries(parameters)) url.searchParams.set(name, value);
  return url.href;
}

/** A name that a whole country registers under, such as `co.uk`, is nobody's own domain. */
const isPublicSuffix = (domain: string): boolean =>
  !domain.includes('.') || /^(?:co|com|org|net|gov|ac|edu)\.[a-z]{2}$/.test(domain);

/** The subdomain that the organization points at the platform. It is one of its own site's domain. */
async function shortHost(ctx: WriteContext, asked: string | undefined): Promise<string> {
  const last = async () =>
    (
      await ctx.trx
        .selectFrom('links')
        .select('short_host')
        .where('org_id', '=', ctx.orgId)
        .where('form', '=', 'short')
        .orderBy('created_at', 'desc')
        .orderBy('id', 'desc')
        .limit(1)
        .executeTakeFirst()
    )?.short_host ?? null;
  const host = asked ?? (await last());
  if (host === null)
    throw refuse.invalid(
      'short_host',
      'Name the subdomain of your own site that points at SuperSEO, such as go.example.com.',
    );
  const isOwn = (await ownHosts(ctx)).some((site) => {
    const parent = site.split('.').slice(1).join('.');
    return (
      host !== site && (host.endsWith(`.${site}`) || (!isPublicSuffix(parent) && host.endsWith(`.${parent}`)))
    );
  });
  if (!/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.){2,}[a-z]{2,}$/.test(host) || !isOwn)
    throw refuse.invalid(
      'short_host',
      `${host} is not a subdomain of a site of your products. Add the site first, or name one of its subdomains.`,
    );
  return host;
}

async function ownHosts(ctx: WriteContext): Promise<string[]> {
  const sites = await ctx.trx
    .selectFrom('product_sources')
    .select('url')
    .where('org_id', '=', ctx.orgId)
    .where('kind', '=', 'site')
    .where('removed_at', 'is', null)
    .execute();
  return sites.flatMap(({ url }) =>
    url === null || !URL.canParse(url) ? [] : [new URL(url).hostname.replace(/^www\./, '')],
  );
}

const minted = (ctx: WriteContext) => ({
  minted_by: ctx.who.membership_id,
  minted_via_login_id: ctx.who.login_id,
  minted_run_id: ctx.who.run_id,
});

function recorded(ctx: WriteContext, link: { id: string; tag: string }, productId: string): string {
  ctx.record({ kind: 'link', id: link.id, name: link.tag, product_id: productId });
  return link.id;
}

/** The link that the task or the placement has already. It is the same one for the same address. */
async function theOne(ctx: WriteContext, { task_id, placement_id }: About, input: MintInput) {
  if (task_id === null && placement_id === null) return null;
  const found = await selectLinks(ctx.trx, ctx.orgId)
    .where('links.form', '!=', 'store_token')
    .where('links.retired_at', 'is', null)
    .where((eb) =>
      eb.or([
        eb('links.placement_id', '=', placement_id),
        eb.and([
          eb('links.task_id', '=', task_id),
          ...(placement_id === null ? [] : [eb('links.placement_id', 'is', null)]),
        ]),
      ]),
    )
    .orderBy('links.created_at', 'desc')
    .limit(1)
    .executeTakeFirst();
  if (found === undefined) return null;
  const isSame =
    found.form === input.form &&
    (input.destination === undefined || bare(found.destination) === bare(input.destination));
  if (!isSame)
    throw refuse.state(
      'minted',
      `Its one link is ${found.url}. A post has one link, so use that one.`,
      'link.get',
    );
  return found;
}

/** The text of a post that is out does not change, so a link that was retired in it is not followed by another. */
async function assertNoneRetired(ctx: WriteContext, placementId: string): Promise<void> {
  const link = await ctx.trx
    .selectFrom('links')
    .select('url')
    .where('org_id', '=', ctx.orgId)
    .where('placement_id', '=', placementId)
    .where('retired_at', 'is not', null)
    .executeTakeFirst();
  if (link !== undefined)
    throw refuse.state('retired', `The post carries ${link.url}. A post has one link.`, 'link.get');
}

/** A link of the task that the placement did not carry yet is its link from now on. */
async function carry(ctx: WriteContext, link: { id: string; tag: string }, about: About): Promise<string> {
  await ctx.trx
    .updateTable('links')
    .set({ placement_id: about.placement_id })
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', link.id)
    .execute();
  return recorded(ctx, link, about.product.id);
}

async function mintTagged(ctx: WriteContext, input: MintInput, about: About): Promise<string> {
  const isShort = input.form === 'short';
  const found = await theOne(ctx, about, input);
  if (found !== null) {
    if (about.placement_id !== null && found.placement_id === null) return carry(ctx, found, about);
    ctx.unchanged();
    return found.id;
  }
  if (about.placement_id !== null) await assertNoneRetired(ctx, about.placement_id);
  if (input.destination === undefined) throw refuse.invalid('destination', 'Say where the link leads.');
  const isMail = about.engine === 'outreach' || input.medium === 'email';
  if (about.venue_id === null && !isMail)
    throw refuse.invalid(
      'venue_id',
      'Name the place it is written in: the link says where a visit came from.',
    );
  const place = about.venue_id === null || isMail ? null : await placeOf(ctx, about.venue_id);
  if (isShort && isMail)
    throw refuse.invalid('form', 'In a mail the reader sees where a link goes. Take the form tagged.');
  if (isShort && place !== null && bansShort(place.rules))
    throw refuse.invalid('form', `${place.name} takes no shortened links. Take the form tagged.`);
  const short_host = isShort ? await shortHost(ctx, input.short_host) : null;
  if (!isShort && input.short_host !== undefined)
    throw refuse.invalid('short_host', 'Only a short link has a host of its own.');
  const campaign = await campaignName(ctx, about);

  for (let n = 0; n < mostTries; n += 1) {
    const tag = `${about.product.key}-${suffix()}`;
    const parameters = {
      utm_source: place === null ? 'email' : sourceName(place.network),
      utm_medium: input.medium ?? (place === null ? 'email' : mediumOf(place)),
      ...(campaign === null ? {} : { utm_campaign: campaign }),
      utm_content: tag,
    };
    const whole = withParameters(bare(input.destination), parameters);
    const link = await ctx.trx
      .insertInto('links')
      .values({
        id: ctx.ids.next(),
        org_id: ctx.orgId,
        product_id: about.product.id,
        campaign_id: about.campaign_id,
        task_id: about.task_id,
        placement_id: about.placement_id,
        form: input.form,
        tag,
        // The redirect sends a visitor to the destination as it stands here (`app.short_link`).
        destination: isShort ? whole : bare(input.destination),
        parameters: json(parameters),
        url: isShort ? `https://${short_host}/${tag}` : whole,
        short_host,
        ...minted(ctx),
      })
      .onConflict((oc) => oc.doNothing())
      .returning(['id', 'tag'])
      .executeTakeFirst();
    if (link !== undefined) return recorded(ctx, link, about.product.id);
  }
  throw new Error('No free tag was found');
}

/* -------------------------------------------------------------------------------------- store tokens */

type Store = NonNullable<MintInput['store']>;

/** The listing of the product in the store, from the source that a person gave. */
async function listingOf(ctx: WriteContext, store: Store, productId: string): Promise<string | null> {
  const source = await ctx.trx
    .selectFrom('product_sources')
    .select(['store_item_id', 'storefront', 'url'])
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', productId)
    .where('store', '=', store)
    .where('store_item_id', 'is not', null)
    .where('removed_at', 'is', null)
    .orderBy('created_at')
    .limit(1)
    .executeTakeFirst();
  if (source === undefined || source.store_item_id === null) return null;
  return listingAddress(store, source.store_item_id, source.storefront);
}

/** `pt`, the same in every link of one App Store Connect account. */
async function providerToken(ctx: WriteContext, given: string | undefined): Promise<string> {
  if (given !== undefined) return given;
  const before = await ctx.trx
    .selectFrom('links')
    .select('parameters')
    .where('org_id', '=', ctx.orgId)
    .where('form', '=', 'store_token')
    .where('store', '=', 'app_store')
    .orderBy('created_at', 'desc')
    .limit(1)
    .executeTakeFirst();
  const pt = z.object({ pt: z.string() }).safeParse(before?.parameters);
  if (pt.success) return pt.data.pt;
  throw refuse.invalid(
    'provider_token',
    'Give the number after pt= in a campaign link of App Store Connect. It is asked for once.',
  );
}

async function storeParameters(
  ctx: WriteContext,
  { store, provider_token }: MintInput,
  channel: string,
  campaign: string | null,
): Promise<{ kept: Record<string, string>; added: Record<string, string> }> {
  if (store === 'app_store') {
    const own = { pt: await providerToken(ctx, provider_token), ct: channel };
    // Without `mt=8` the App Store does not count the campaign of an app.
    return { kept: own, added: { ...own, mt: '8' } };
  }
  const utm = { utm_source: channel, ...(campaign === null ? {} : { utm_campaign: campaign }) };
  if (store === 'chrome_web_store') return { kept: utm, added: utm };
  const referrer = new URLSearchParams(utm).toString();
  return { kept: { referrer, ...utm }, added: { referrer } };
}

async function mintToken(ctx: WriteContext, input: MintInput, about: About): Promise<string> {
  const { store, channel } = input;
  if (store === undefined) throw refuse.invalid('store', 'Name the store.');
  if (channel === undefined)
    throw refuse.invalid('channel', 'Name the channel: reddit, creators, email, site.');
  if (input.task_id !== undefined || input.placement_id !== undefined)
    throw refuse.invalid('form', 'A store token belongs to a channel, never to one post.');
  if (input.short_host !== undefined)
    throw refuse.invalid('short_host', 'Only a short link has a host of its own.');
  const { product } = about;
  // Two calls for one channel take turns, and the second finds the token of the first.
  await sql`select pg_advisory_xact_lock(hashtextextended(${`store token ${product.id} ${store} ${channel}`}, 0))`.execute(
    ctx.trx,
  );
  const found = await ctx.trx
    .selectFrom('links')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', product.id)
    .where('form', '=', 'store_token')
    .where('store', '=', store)
    .where('channel', '=', channel)
    .where('retired_at', 'is', null)
    .executeTakeFirst();
  if (found !== undefined) {
    ctx.unchanged();
    return found.id;
  }
  const destination = input.destination ?? (await listingOf(ctx, store, product.id));
  if (destination === null)
    throw refuse.invalid('destination', 'This product has no listing in that store. Give its address.');
  const { kept, added } = await storeParameters(ctx, input, channel, await campaignName(ctx, about));
  const most = storeTokens.find((entry) => entry.store === store)?.max_length ?? null;
  const token = kept.referrer ?? channel;
  if (most !== null && token.length > most)
    throw refuse.invalid('channel', `The store takes ${most} characters, and this makes ${token.length}.`);
  const link = await ctx.trx
    .insertInto('links')
    .values({
      id: ctx.ids.next(),
      org_id: ctx.orgId,
      product_id: product.id,
      campaign_id: about.campaign_id,
      form: 'store_token',
      tag: channel,
      destination: bare(destination),
      parameters: json(kept),
      url: withParameters(bare(destination), added),
      store,
      channel,
      ...minted(ctx),
    })
    .returning(['id', 'tag'])
    .executeTakeFirstOrThrow();
  return recorded(ctx, link, product.id);
}

export async function mintLink(ctx: WriteContext, input: MintInput): Promise<string> {
  if (input.form !== 'store_token') {
    for (const field of ['store', 'channel', 'provider_token'] as const)
      if (input[field] !== undefined)
        throw refuse.invalid(field, 'Only a store token has it. Ask for the form store_token.');
  }
  const about = await aboutOf(ctx, input);
  return input.form === 'store_token' ? mintToken(ctx, input, about) : mintTagged(ctx, input, about);
}
