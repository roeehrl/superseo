/** A post that a person made by hand, from its address on. Chapter 13 section 5.8, chapter 21 section 9. */
import type { TaskKind } from '@superseo/api-contract/manifest/task-kinds';
import { type InputOf, refuse } from '@superseo/api-contract/ops';
import type contracts from '@superseo/api-contract/ops/main/placement';
import { sql } from 'kysely';
import type { ReadContext, WriteContext } from '../../context.ts';
import { nextPlacementCheck } from '../machines/side-fields.ts';
import { actOf, follow } from '../release/desk.ts';
import { cancelAbout } from '../release/requests.ts';
import { type DraftView, findDraft } from '../tasks_drafts/drafts.ts';
import { heldOverPace } from '../tasks_drafts/hold-reasons.ts';
import { launchesNotMade, releaseFollowers } from '../tasks_drafts/let-go.ts';
import { findTask, type TaskView } from '../tasks_drafts/tasks.ts';
import { findAccount, mustBeKept } from './accounts.ts';
import { assertNew, postAddress } from './address.ts';
import { findLink, type LinkView } from './links.ts';
import { type OverPace, overPace } from './over-pace.ts';
import { findPlacement } from './placements.ts';

export type RecordInput = InputOf<(typeof contracts)['operations']['placement.record']>;

/** The thread under a placement is read for so long. Chapter 13 section 5.10. */
export const replyDays = 14;
const day = 86_400_000;

const words = (state: string): string => state.replaceAll('_', ' ');

const isOnHost = (host: string, named: string): boolean => {
  const own = named
    .toLowerCase()
    .replace(/^\*\./, '')
    .replace(/^www\./, '');
  return host === own || host.endsWith(`.${own}`);
};

async function venueOf(ctx: ReadContext, id: string) {
  const venue = await ctx.trx
    .selectFrom('venues as v')
    .leftJoin('venues as n', (join) =>
      join.onRef('n.network', '=', 'v.network').on('n.community', 'is', null),
    )
    .select(['v.id', 'v.name', 'v.network', 'v.hosts', 'n.id as network_id', 'n.hosts as network_hosts'])
    .where('v.id', '=', id)
    .executeTakeFirst();
  if (venue === undefined) throw refuse.notFound('place');
  return venue;
}

/** A place that names no host takes any address: the live check reads what is there. */
export function assertOnHost(
  url: URL,
  venue: { readonly name: string; readonly hosts: string[]; readonly network_hosts: string[] | null },
): void {
  const hosts = venue.hosts.length > 0 ? venue.hosts : (venue.network_hosts ?? []);
  if (hosts.length === 0 || hosts.some((host) => isOnHost(url.hostname, host))) return;
  throw refuse.invalid('url', `A post in ${venue.name} is on ${hosts.join(' or ')}, not on ${url.hostname}.`);
}

/** Only what waits for the person is closed by the person's post. */
function assertOpen(task: TaskView): void {
  if (task.state === 'needs_person') return;
  if (task.state === 'sending')
    throw refuse.state(
      'sending',
      'The platform is about to post it. Stop that first, or it goes out twice.',
      'approval.cancel',
    );
  const mayReopen = task.state === 'skipped' || task.state === 'not_posted';
  throw refuse.state(
    words(task.state),
    'Record the post without the task: name the product and the place.',
    mayReopen ? 'task.reopen' : 'task.get',
  );
}

/** What the caller names has to be what the task or the draft says. */
function agreed(field: string, given: string | undefined, known: (string | null)[]): string | null {
  const said = known.find((id) => id !== null) ?? null;
  if (given !== undefined && said !== null && given !== said)
    throw refuse.invalid(field, 'The task or the draft names another one. Leave it out.');
  return said ?? given ?? null;
}

interface Origin {
  readonly task: TaskView | null;
  readonly draft: DraftView | null;
  readonly product_id: string;
  readonly venue_id: string;
}

/** The task is locked first, then its draft, as every change of both does it. */
async function originOf(ctx: WriteContext, input: RecordInput): Promise<Origin> {
  const named = input.draft_id === undefined ? null : await findDraft(ctx, input.draft_id);
  const taskId = agreed('task_id', input.task_id, [named?.task_id ?? null]);
  const task = taskId === null ? null : await findTask(ctx, taskId, true);
  if (task !== null) assertOpen(task);
  const draftId = named?.id ?? task?.draft_id ?? null;
  const draft = draftId === null ? null : await findDraft(ctx, draftId, true);
  if (draft !== null && ['sent', 'discarded'].includes(draft.state) && input.draft_id !== undefined)
    throw refuse.state(draft.state, 'Name the draft that was posted, or none.', 'draft.get');
  const product_id = agreed('product_id', input.product_id, [
    task?.product_id ?? null,
    draft?.product_id ?? null,
  ]);
  const venue_id = agreed('venue_id', input.venue_id, [task?.venue_id ?? null, draft?.venue_id ?? null]);
  if (product_id === null)
    throw refuse.invalid('task_id', 'Name the task, or the product and the place of the post.');
  if (venue_id === null) throw refuse.invalid('venue_id', 'Name the place it was posted in.');
  if (task === null) await assertProduct(ctx, product_id);
  return { task, draft, product_id, venue_id };
}

async function assertProduct(ctx: ReadContext, id: string): Promise<void> {
  const product = await ctx.trx
    .selectFrom('products')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .executeTakeFirst();
  if (product === undefined) throw refuse.notFound('product');
}

/** The account that was named, that of the task, or the person's own on the network. */
async function accountOf(
  ctx: WriteContext,
  input: RecordInput,
  { task, draft }: Origin,
  venue: { readonly network: string; readonly network_id: string | null },
): Promise<string | null> {
  const id = input.account_id ?? task?.account_id ?? draft?.account_id ?? null;
  if (id !== null) {
    const account = await findAccount(ctx, id);
    if (input.account_id !== undefined) mustBeKept(account);
    if (account.venue_id !== venue.network_id)
      throw refuse.invalid('account_id', `This account is not one on ${venue.network}.`);
    return id;
  }
  if (venue.network_id === null || ctx.who.membership_id === null) return null;
  const own = await ctx.trx
    .selectFrom('accounts')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('venue_id', '=', venue.network_id)
    .where('owner_id', '=', ctx.who.membership_id)
    .where('is_brand_account', '=', false)
    .where('removed_at', 'is', null)
    .executeTakeFirst();
  return own?.id ?? null;
}

/** The link that was named, or the one that was minted for the task or put into the draft. */
async function linkOf(ctx: WriteContext, input: RecordInput, origin: Origin): Promise<LinkView | null> {
  if (input.link_id !== undefined) {
    const link = await findLink(ctx, input.link_id, true);
    if (link.product_id !== origin.product_id)
      throw refuse.invalid('link_id', 'This link belongs to another product.');
    if (link.form === 'store_token')
      throw refuse.invalid('link_id', 'A store token belongs to a channel and to no single post.');
    if (link.placement_id !== null)
      throw refuse.state('used', 'Another post carries this link. One link is for one post.', 'link.get');
    return link;
  }
  const found = await ctx.trx
    .selectFrom('links')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('form', '!=', 'store_token')
    .where('placement_id', 'is', null)
    .where('product_id', '=', origin.product_id)
    .where((eb) =>
      eb.or([eb('id', '=', origin.draft?.link_id ?? null), eb('task_id', '=', origin.task?.id ?? null)]),
    )
    .orderBy(sql`id = ${origin.draft?.link_id ?? null}::uuid`, (order) => order.desc().nullsLast())
    .orderBy('created_at', 'desc')
    .limit(1)
    .executeTakeFirst();
  return found === undefined ? null : findLink(ctx, found.id, true);
}

/** The post of ours under which it is an answer: the one named, or the one that the task answers. */
async function parentOf(ctx: WriteContext, input: RecordInput, { task, venue_id }: Origin) {
  if (input.parent_placement_id !== undefined) {
    const parent = await findPlacement(ctx, input.parent_placement_id);
    if (parent.venue_id !== venue_id)
      throw refuse.invalid('parent_placement_id', 'That post is in another place.');
    return parent.id;
  }
  if (task === null || task.opportunity_id === null) return null;
  const conversation = await ctx.trx
    .selectFrom('opportunities')
    .select('placement_id')
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', task.opportunity_id)
    .where('origin', '=', 'reply')
    .executeTakeFirst();
  return conversation?.placement_id ?? null;
}

/** It names the product or carries its link (23 section 8). With no text of ours to read, it counts as one. */
async function promotes(ctx: ReadContext, input: RecordInput, origin: Origin, link: LinkView | null) {
  if (input.is_promotional !== undefined) return input.is_promotional;
  const { draft } = origin;
  if (link !== null || draft === null || draft.kind !== 'text' || draft.version_id === null) return true;
  const { rows } = await sql<{ names: boolean }>`
    select strpos(lower(concat_ws(E'\n', v.body, v.fields::text)), lower(p.name)) > 0 as names
    from draft_versions v join products p on p.org_id = v.org_id and p.id = ${origin.product_id}
    where v.org_id = ${ctx.orgId} and v.id = ${draft.version_id}`.execute(ctx.trx);
  return rows[0]?.names ?? true;
}

/** An entry on a curated list that the person asked for from their own account (12 section 5). */
function pullRequestOf(url: URL): { pr_number: number; pr_state: 'open' } | null {
  if (url.hostname.replace(/^www\./, '') !== 'github.com') return null;
  const [, number] = /^\/[^/]+\/[^/]+\/pull\/(\d{1,9})(?:\/|$)/.exec(url.pathname) ?? [];
  return number === undefined || Number(number) === 0
    ? null
    : { pr_number: Number(number), pr_state: 'open' };
}

const listingKinds: Partial<Record<TaskKind, string>> = {
  'oss.list_submission': 'curated_list',
  'oss.registry_listing': 'registry',
  'answers.agent_directory_submission': 'assistant_directory',
  'communities.directory_submission': 'directory',
};

/** The product's row in a directory, a registry or a list says that its entry was sent (12 section 5.4). */
async function submitListing(ctx: WriteContext, { task, product_id, venue_id }: Origin): Promise<void> {
  const kind = listingKinds[(task?.kind ?? '') as TaskKind];
  if (kind === undefined) return;
  // A place that nobody looked at yet has no row: it did not show the product, and then an entry was sent.
  await ctx.trx
    .insertInto('venue_listings')
    .values({ org_id: ctx.orgId, product_id, venue_id, kind })
    .onConflict((oc) => oc.columns(['org_id', 'product_id', 'venue_id']).doNothing())
    .execute();
  const { id } = await ctx.trx
    .selectFrom('venue_listings')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', product_id)
    .where('venue_id', '=', venue_id)
    .executeTakeFirstOrThrow();
  await follow(actOf(ctx.port), 'venue_listings', id, { from: ['absent', 'rejected'], to: 'submitted' });
}

/** The request that waited is withdrawn, the draft is out, the task is done and the conversation answered. */
async function closeOrigin(ctx: WriteContext, { task, draft }: Origin): Promise<number> {
  const desk = actOf(ctx.port);
  const reason = 'The person posted it by hand';
  const withdrawn = [
    ...(task === null ? [] : await cancelAbout(desk, { task_id: task.id }, { reason })),
    ...(draft === null ? [] : await cancelAbout(desk, { draft_id: draft.id }, { reason })),
  ];
  if (draft !== null) await follow(desk, 'drafts', draft.id, { from: ['ready'], to: 'sent' });
  if (task !== null) {
    await follow(desk, 'tasks', task.id, { from: ['needs_person'], to: 'done', event: 'task.done' });
    if (task.opportunity_id !== null)
      await follow(desk, 'opportunities', task.opportunity_id, {
        from: ['queued'],
        to: 'answered',
        event: 'opportunity.answered',
      });
  }
  return withdrawn.length;
}

/** The limits were left by a person, whom nothing could stop. The next posts there wait (23 section 8). */
async function markOver(ctx: WriteContext, accountId: string, venueId: string): Promise<number> {
  await ctx.trx
    .updateTable('accounts')
    .set({ over_pace_at: ctx.now })
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', accountId)
    .execute();
  const others = await ctx.trx
    .selectFrom('tasks')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('account_id', '=', accountId)
    .where('venue_id', '=', venueId)
    .where('state', 'in', ['scheduled', 'preparing'])
    .orderBy('due_date')
    .orderBy('id')
    .execute();
  for (const { id } of others)
    await follow(actOf(ctx.port), 'tasks', id, {
      from: ['scheduled', 'preparing'],
      to: 'held',
      set: { held_reason: heldOverPace },
      event: 'task.held',
    });
  return others.length;
}

export interface Recorded {
  readonly id: string;
  readonly over_pace: OverPace[];
  readonly tasks_held: number;
}

export async function recordPlacement(ctx: WriteContext, input: RecordInput): Promise<Recorded> {
  const posted_at = input.posted_at === undefined ? ctx.now : new Date(input.posted_at);
  if (posted_at > ctx.now) throw refuse.invalid('posted_at', 'Give a time that has passed.');
  const url = postAddress(input.url);
  const origin = await originOf(ctx, input);
  const { task, draft, product_id, venue_id } = origin;
  const venue = await venueOf(ctx, venue_id);
  assertOnHost(url, venue);
  await assertNew(ctx, url);
  const account_id = await accountOf(ctx, input, origin, venue);
  const link = await linkOf(ctx, input, origin);
  const parent_placement_id = await parentOf(ctx, input, origin);
  const is_promotional = await promotes(ctx, input, origin, link);

  const made = await ctx.trx
    .insertInto('placements')
    .values({
      id: ctx.ids.next(),
      org_id: ctx.orgId,
      product_id,
      campaign_id: task?.campaign_id ?? draft?.campaign_id ?? link?.campaign_id ?? null,
      task_id: task?.id ?? null,
      draft_version_id: draft?.version_id ?? null,
      venue_id,
      account_id,
      parent_placement_id,
      route: 'by_hand',
      url: url.href,
      is_promotional,
      posted_by_kind: 'person',
      posted_by: ctx.who.membership_id,
      posted_at,
      recorded_by: ctx.who.membership_id,
      recorded_via_login_id: ctx.who.login_id,
      replies_until: new Date(posted_at.getTime() + replyDays * day),
      ...pullRequestOf(url),
    })
    .onConflict((oc) => oc.columns(['org_id', 'url']).where('is_shared_url', '=', false).doNothing())
    .returning('id')
    .executeTakeFirst();
  if (made === undefined)
    throw refuse.state('recorded', 'This address is a placement already.', 'placement.list');
  await ctx.created({ table: 'placements', id: made.id, state: 'recorded', product_id });
  // The looks count from the moment it is known (21 section 9): one that was posted last week gets its first now.
  await ctx.trx
    .updateTable('placements')
    .set({ next_check_at: nextPlacementCheck(ctx.now, ctx.now) })
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', made.id)
    .execute();

  if (link !== null)
    await ctx.trx
      .updateTable('links')
      .set({ placement_id: made.id, ...(link.task_id === null ? { task_id: task?.id ?? null } : {}) })
      .where('org_id', '=', ctx.orgId)
      .where('id', '=', link.id)
      .execute();
  await submitListing(ctx, origin);
  const withdrawn = await closeOrigin(ctx, origin);
  // A launch that was given up and posted all the same is recorded without its task.
  await releaseFollowers(
    actOf(ctx.port),
    task === null ? await launchesNotMade(actOf(ctx.port), { product_id, venue_id }) : [task.id],
  );
  await ctx.trx
    .updateTable('product_venues')
    .set({ last_activity_at: sql<Date>`greatest(last_activity_at, ${posted_at}::timestamptz)` })
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', product_id)
    .where('venue_id', '=', venue_id)
    .execute();

  // An answer in the thread under one's own post belongs to that post, and goes over no limit.
  const over_pace =
    parent_placement_id !== null
      ? []
      : await overPace(ctx, { id: made.id, account_id, venue_id, posted_at, is_promotional });
  const tasks_held =
    account_id === null || over_pace.length === 0 ? 0 : await markOver(ctx, account_id, venue_id);
  ctx.audit({
    details: {
      task_id: task?.id ?? null,
      requests_withdrawn: withdrawn,
      over_pace: over_pace.map(({ limit }) => limit),
      tasks_held,
    },
  });
  return { id: made.id, over_pace, tasks_held };
}
