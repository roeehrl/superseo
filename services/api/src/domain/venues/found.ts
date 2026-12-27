/** A person adds a conversation, or dismisses one. Chapter 13 section 5.1, chapter 21 section 25.1. */
import { refuse } from '@superseo/api-contract/ops';
import { sql } from 'kysely';
import type { ReadContext, WriteContext } from '../../context.ts';
import { findProduct, mustBeInUse } from '../products/index.ts';
import { dataOf } from '../sources/reach.ts';
import { openStates } from '../tasks_drafts/tasks.ts';
import { type Address, hostOf, isKnownNetwork, readAddress } from './conversation.ts';
import { type Entry, findEntry } from './entry.ts';
import { findOpportunity } from './opportunities.ts';
import { queueCheckOf } from './requests.ts';

const hour = 3_600_000;

export interface Added {
  readonly product_id: string;
  readonly url: string;
  readonly venue_id?: string | undefined;
  readonly title?: string | undefined;
  readonly text?: string | undefined;
  readonly posted_at?: string | undefined;
  readonly language?: string | undefined;
}

const unknownPlace = (host: string) =>
  refuse.state(
    'not in the rulebook',
    `The rulebook has no place for ${host}. Name the place with venue_id, or ask for it to be added.`,
    'venue.request_add',
  );

/** The entry with this host, and the site before a part of it. */
const placeOfHost = (ctx: ReadContext, host: string): Promise<Entry | undefined> =>
  ctx.trx
    .selectFrom('venues')
    .selectAll()
    .where(
      sql<boolean>`(${host} = any (hosts)
        or regexp_replace(lower(split_part(split_part(url, '://', 2), '/', 1)), '^www\\.', '') = ${host})`,
    )
    .orderBy('is_network', 'desc')
    .orderBy('created_at')
    .limit(1)
    .executeTakeFirst();

/** The place of an address: the community where the address says it, and else the network. */
async function placeFor(
  ctx: ReadContext,
  { network, community }: Address,
  url: string,
): Promise<Entry | null> {
  if (network !== null) {
    const entries = await ctx.trx
      .selectFrom('venues')
      .selectAll()
      .where('network', '=', network)
      .where((eb) =>
        eb.or([
          eb('community', 'is', null),
          ...(community === null
            ? []
            : [eb(eb.fn<string>('lower', ['community']), '=', community.toLowerCase())]),
        ]),
      )
      .execute();
    const site = entries.find(({ is_network }) => is_network);
    if (site === undefined) throw unknownPlace(hostOf(url));
    return community === null ? site : (entries.find(({ is_network }) => !is_network) ?? null);
  }
  const host = hostOf(url);
  const entry = await placeOfHost(ctx, host);
  if (entry === undefined) throw unknownPlace(host);
  return entry;
}

/** Every host that an entry says is its own. */
const hostsOf = ({ hosts, url }: Pick<Entry, 'hosts' | 'url'>): string[] => [
  ...hosts.map((host) => host.toLowerCase().replace(/^www\./, '')),
  ...(url === null ? [] : [hostOf(url)]),
];

/**
 * A place that is named does not contradict what the address says. Its rules, its pace and its route would be held
 * to otherwise, and the answer would go out somewhere else. A person names one freely where nothing says it: the
 * community of a short address, or a chat that has no address in the rulebook.
 */
async function assertThere(
  ctx: ReadContext,
  named: Entry,
  { network, community }: Address,
  url: string,
): Promise<void> {
  const wrong = (where: string) =>
    refuse.invalid('venue_id', `This address is ${where}, and not on ${named.name}. Leave venue_id out.`);
  const host = hostOf(url);
  if (network !== null) {
    if (named.network !== network) throw wrong(`on ${host}`);
    // The site's own entry is another place too: the community has rules of its own.
    if (community !== null && named.community?.toLowerCase() !== community.toLowerCase())
      throw wrong(`in ${community}`);
    return;
  }
  if (hostsOf(named).some((one) => host === one || host.endsWith(`.${one}`))) return;
  // A conversation of these networks has an address that says so.
  if (isKnownNetwork(named.network)) throw wrong(`on ${host}`);
  const other = await placeOfHost(ctx, host);
  if (other !== undefined && other.network !== named.network) throw wrong(`on ${other.name}`);
}

/** A community that the rulebook does not have gets an entry by hand, and its rules are read (13 section 5.2). */
async function provisional(ctx: WriteContext, { network, community }: Address): Promise<Entry> {
  const { rows } = await sql<{ id: string }>`
    select app.venue_provisional(${network}, ${community}) as id`.execute(ctx.trx);
  const entry = await findEntry(ctx, rows[0]?.id ?? '');
  await queueCheckOf(ctx, entry.id);
  return entry;
}

/** Answers the id of the conversation. One that is there already is left as it stands. */
export async function addConversation(ctx: WriteContext, asked: Added): Promise<string> {
  const product = await findProduct(ctx, asked.product_id);
  mustBeInUse(product);
  const address = readAddress(asked.url);
  const known = await ctx.trx
    .selectFrom('opportunities')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', product.id)
    .where('conversation_key', '=', address.key)
    .executeTakeFirst();
  if (known !== undefined) {
    ctx.unchanged();
    return known.id;
  }
  const posted = asked.posted_at === undefined ? null : new Date(asked.posted_at);
  if (posted !== null && posted > ctx.now) throw refuse.invalid('posted_at', 'This day has not come yet.');
  const named = asked.venue_id === undefined ? null : await findEntry(ctx, asked.venue_id);
  if (named !== null) await assertThere(ctx, named, address, asked.url);
  const entry = named ?? (await placeFor(ctx, address, asked.url)) ?? (await provisional(ctx, address));
  const stale = posted === null ? null : new Date(posted.getTime() + entry.stale_after_hours * hour);
  if (stale !== null && stale <= ctx.now)
    throw refuse.state(
      'over',
      `An answer on ${entry.name} is worth writing for ${entry.stale_after_hours} hours after the post.`,
    );
  const row = await ctx.trx
    .insertInto('opportunities')
    .values({
      org_id: ctx.orgId,
      product_id: product.id,
      venue_id: entry.id,
      url: asked.url,
      conversation_key: address.key,
      origin: 'added',
      title: asked.title ?? '',
      extract: asked.text ?? '',
      language: asked.language ?? null,
      posted_at: posted,
      seen_at: ctx.now,
      stale_at: stale,
      added_by: ctx.who.membership_id,
      added_via_login_id: ctx.who.login_id,
    })
    // Two people who add it at once add it once.
    .onConflict((conflict) => conflict.columns(['org_id', 'product_id', 'conversation_key']).doNothing())
    .returning('id')
    .executeTakeFirst();
  if (row === undefined)
    throw refuse.state('there already', 'Somebody added it at this moment.', 'venue.opportunity_list');
  const { id } = row;
  await ctx.created({ table: 'opportunities', id, state: 'new', product_id: product.id });
  await ctx.enqueue({
    kind: 'listen.conversation',
    payload: { opportunity_id: id },
    key: `listen.conversation:${id}`,
  });
  ctx.record({ kind: 'opportunity', id, name: `A conversation on ${entry.name}`, product_id: product.id });
  return id;
}

/** The task that was made for it ends with it: nobody answers a conversation that was dismissed. */
export async function dismissConversation(
  ctx: WriteContext,
  asked: { readonly opportunity_id: string; readonly reason: string; readonly note?: string | undefined },
) {
  const row = await findOpportunity(ctx, asked.opportunity_id, true);
  if (row.state !== 'new' && row.state !== 'queued')
    throw refuse.state(row.state, 'Only a conversation that is new or queued can be dismissed.');
  const words = asked.reason.replaceAll('_', ' ');
  const open = await ctx.trx
    .selectFrom('tasks')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('opportunity_id', '=', row.id)
    .where('state', 'in', [...openStates])
    .execute();
  for (const { id } of open)
    dataOf(
      await ctx.call('task.cancel', { task_id: id, reason: `Its conversation was dismissed: ${words}` }),
    );
  await ctx.transition({
    table: 'opportunities',
    id: row.id,
    to: 'dismissed',
    set: { dismissal_reason: asked.reason, dismissal_note: asked.note ?? null },
    params: { reason: asked.reason },
  });
  const entry = await findEntry(ctx, row.venue_id);
  ctx.record({
    kind: 'opportunity',
    id: row.id,
    name: `A conversation on ${entry.name}`,
    product_id: row.product_id,
  });
  ctx.audit({ details: { reason: asked.reason, task_id: open[0]?.id ?? null } });
  const query = row.listening_query_id;
  const { count } =
    query === null
      ? { count: null }
      : await ctx.trx
          .selectFrom('opportunities')
          .select(sql<number>`count(*)::int`.as('count'))
          .where('org_id', '=', ctx.orgId)
          .where('product_id', '=', row.product_id)
          .where('listening_query_id', '=', query)
          .where('state', '=', 'dismissed')
          .where('dismissal_reason', '=', asked.reason)
          .executeTakeFirstOrThrow();
  return { task_cancelled: open[0]?.id ?? null, dismissed_for_this: count };
}
