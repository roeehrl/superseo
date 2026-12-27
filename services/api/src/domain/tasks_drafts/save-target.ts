/** What a new draft is for and where it goes: from the call, its task, the store or the person it is for. */

import type { TaskRoute } from '@superseo/api-contract/manifest/task-kinds';
import { refuse } from '@superseo/api-contract/ops';
import type { ReadContext } from '../../context.ts';
import { type Place, readPlace } from '../release/place.ts';
import { assertAccount, assertCampaign, isPromotional } from './create.ts';
import type { SaveInput } from './save-draft.ts';
import { openStates, type TaskView } from './tasks.ts';

export interface Target {
  readonly product_id: string;
  readonly campaign_id: string | null;
  readonly task_id: string | null;
  readonly venue_id: string;
  readonly account_id: string | null;
  readonly mailbox_id: string | null;
  readonly mail_thread_id: string | null;
  readonly lead_person_id: string | null;
  readonly link_id: string | null;
  readonly route: TaskRoute | null;
  readonly text_kind: string | null;
  readonly answers_url: string | null;
}

/** Whom a mail goes to, in which thread, and from which mailbox. */
interface Recipient {
  readonly product_id: string;
  readonly campaign_id: string | null;
  readonly kind: string;
  readonly person_id: string;
  readonly mailbox_id: string | null;
  readonly thread_id: string | null;
}

async function recipientOf(ctx: ReadContext, input: SaveInput): Promise<Recipient | null> {
  const { lead_id, lead_person_id, mail_thread_id } = input;
  if (lead_id === undefined && lead_person_id === undefined && mail_thread_id === undefined) return null;
  const thread =
    mail_thread_id === undefined
      ? null
      : await ctx.trx
          .selectFrom('mail_threads')
          .select(['id', 'lead_id', 'lead_person_id', 'mailbox_id'])
          .where('org_id', '=', ctx.orgId)
          .where('id', '=', mail_thread_id)
          .executeTakeFirst();
  if (thread === undefined) throw refuse.notFound('mail thread');
  const wanted = lead_person_id ?? thread?.lead_person_id ?? undefined;
  const person = await ctx.trx
    .selectFrom('lead_people as person')
    .innerJoin('leads as lead', (join) =>
      join.onRef('lead.id', '=', 'person.lead_id').onRef('lead.org_id', '=', 'person.org_id'),
    )
    .select([
      'person.id',
      'person.email',
      'lead.id as lead_id',
      'lead.product_id',
      'lead.campaign_id',
      'lead.kind',
    ])
    .where('person.org_id', '=', ctx.orgId)
    .where('person.removed_at', 'is', null)
    .$if(wanted !== undefined, (query) => query.where('person.id', '=', wanted ?? ''))
    .$if(wanted === undefined, (query) => query.where('lead.id', '=', lead_id ?? thread?.lead_id ?? ''))
    .orderBy('person.is_primary', 'desc')
    .orderBy('person.created_at')
    .orderBy('person.id')
    .limit(1)
    .executeTakeFirst();
  if (person === undefined) throw refuse.notFound(lead_id === undefined ? 'person' : 'lead');
  if (
    (lead_id !== undefined && person.lead_id !== lead_id) ||
    (thread !== null && person.lead_id !== thread.lead_id)
  )
    throw refuse.invalid('lead_person_id', 'This person is of another lead.');
  ctx.inScope(person.product_id);
  if (person.email === null) throw refuse.invalid('lead_person_id', 'No address of this person is known.');
  return {
    product_id: person.product_id,
    campaign_id: person.campaign_id,
    kind: person.kind,
    person_id: person.id,
    mailbox_id: await mailboxOf(ctx, input.mailbox_id ?? null, thread?.mailbox_id ?? null, person.id),
    thread_id: thread?.id ?? null,
  };
}

/** The mailbox of the thread, the one that wrote to this person last, or the only one there is. */
async function mailboxOf(
  ctx: ReadContext,
  given: string | null,
  ofThread: string | null,
  personId: string,
): Promise<string> {
  if (given !== null && ofThread !== null && given !== ofThread)
    throw refuse.invalid('mailbox_id', 'The thread is in another mailbox, and is answered from there.');
  const mailboxes = await ctx.trx
    .selectFrom('mailboxes')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('state', '!=', 'removed')
    .execute();
  const known = new Set(mailboxes.map(({ id }) => id));
  const named = given ?? ofThread;
  if (named !== null) {
    if (!known.has(named)) throw refuse.notFound('mailbox');
    return named;
  }
  const last = await ctx.trx
    .selectFrom('mail_threads')
    .select('mailbox_id')
    .where('org_id', '=', ctx.orgId)
    .where('lead_person_id', '=', personId)
    .orderBy('created_at', 'desc')
    .orderBy('id', 'desc')
    .limit(1)
    .executeTakeFirst();
  if (last !== undefined && known.has(last.mailbox_id)) return last.mailbox_id;
  const [only] = mailboxes;
  if (only === undefined)
    throw refuse.state('no mailbox', 'Connect the mailbox that writes first.', 'outreach.mailbox_list');
  if (mailboxes.length > 1) throw refuse.invalid('mailbox_id', 'Say which mailbox writes.');
  return only.id;
}

/** The entry of the rulebook for a kind of lead, else that of the network `email` itself. Chapter 14. */
async function mailVenue(ctx: ReadContext, leadKind: string): Promise<string | null> {
  const rows = await ctx.trx
    .selectFrom('venues')
    .select(['id', 'community'])
    .where('network', '=', 'email')
    .where((eb) => eb.or([eb('community', '=', leadKind), eb('community', 'is', null)]))
    .execute();
  return (rows.find(({ community }) => community !== null) ?? rows[0])?.id ?? null;
}

const inStore: Readonly<Record<string, 'store_reviews' | 'store_experiments' | 'store_listings'>> = {
  store_review: 'store_reviews',
  store_experiment: 'store_experiments',
  store_listing: 'store_listings',
};

/** The store that the task is about, or the one entry of the rulebook for a repository. Chapter 13 section 3. */
async function ownVenue(ctx: ReadContext, task: TaskView, route: string | null): Promise<string | null> {
  const table = inStore[task.record_kind ?? ''];
  if (table !== undefined && task.record_id !== null) {
    const record = await ctx.trx
      .selectFrom(table)
      .select('store')
      .where('org_id', '=', ctx.orgId)
      .where('id', '=', task.record_id)
      .executeTakeFirst();
    if (record === undefined) return null;
    const venue = await ctx.trx
      .selectFrom('venues')
      .select('id')
      .where('network', '=', record.store)
      .where('community', 'is', null)
      .executeTakeFirst();
    return venue?.id ?? null;
  }
  if (route !== 'pull_request') return null;
  const venues = await ctx.trx
    .selectFrom('venues')
    .select('id')
    .where('post_route', '=', 'pull_request')
    .where('community', 'is', null)
    .limit(2)
    .execute();
  return venues.length === 1 ? (venues[0]?.id ?? null) : null;
}

/** The words that the scope of a standing approval uses. Chapter 28 section 2.2. */
const textKinds: Readonly<Record<string, string>> = {
  'stores.review_reply': 'review_reply',
  'stores.listing_change': 'store_listing',
  'stores.listing_locale': 'store_listing',
  'communities.directory_submission': 'directory_listing',
  'answers.listing_fix': 'directory_listing',
  'outreach.reply': 'email_answer',
};
export const textKindOf = (kind: string): string => textKinds[kind] ?? kind.slice(kind.indexOf('.') + 1);

/** A task that is over takes no first draft, and one that is on its way out has its text. */
export function assertWorkedOn(task: TaskView, isNew: boolean): void {
  if (['skipped', 'not_posted'].includes(task.state))
    throw refuse.state(
      task.state.replaceAll('_', ' '),
      'Its task is closed. Open it again first.',
      'task.reopen',
    );
  if (!(openStates as readonly string[]).includes(task.state))
    throw refuse.state(task.state, 'Its task is closed. Make a new one.', 'task.create');
  if (isNew && task.state === 'sending')
    throw refuse.state('sending', 'Its text is on its way out.', 'task.get');
}

async function assertOpenPlace(place: Place | null): Promise<Place> {
  if (place === null) throw refuse.notFound('place');
  if (place.paused)
    throw refuse.paused(`${place.name} is paused for your organization, and gets no new text.`, {
      operation: 'venue.override_set',
    });
  return place;
}

export async function targetOf(ctx: ReadContext, input: SaveInput, task: TaskView | null): Promise<Target> {
  const mail = await recipientOf(ctx, input);
  const product_id = task?.product_id ?? mail?.product_id ?? input.product_id ?? ctx.productId;
  if (product_id === null)
    throw refuse.invalid('product_id', 'Say which product it is for, or name its draft or its task.');
  for (const other of [input.product_id, mail?.product_id]) {
    if (other !== undefined && other !== product_id)
      throw refuse.invalid('product_id', 'The task or the lead is of another product.');
  }
  ctx.inScope(product_id);
  const product = await ctx.trx
    .selectFrom('products')
    .select('state')
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', product_id)
    .executeTakeFirst();
  if (product === undefined) throw refuse.notFound('product');
  if (product.state === 'archived') throw refuse.state('archived', 'It takes no new work.');

  const route = input.route ?? (task?.route as TaskRoute | null | undefined) ?? null;
  if (input.venue_id !== undefined && task?.venue_id != null && input.venue_id !== task.venue_id)
    throw refuse.invalid('venue_id', 'Its task is for another place.');
  const venue_id =
    input.venue_id ??
    task?.venue_id ??
    (mail === null
      ? task === null
        ? null
        : await ownVenue(ctx, task, route)
      : await mailVenue(ctx, mail.kind));
  if (venue_id === null) throw refuse.invalid('venue_id', 'Say which place it is for.');
  const place = await assertOpenPlace(await readPlace(ctx.trx, ctx.orgId, venue_id));

  const answers_url = input.answers_url === undefined ? (task?.opportunity_url ?? null) : input.answers_url;
  const account_id =
    mail !== null ? null : input.account_id === undefined ? (task?.account_id ?? null) : input.account_id;
  if (input.account_id != null) {
    if (mail !== null) throw refuse.invalid('account_id', 'A mail goes out from a mailbox.');
    await assertAccount(ctx, input.account_id, place, {
      answers: answers_url !== null,
      promotes: task !== null && isPromotional(task.kind),
    });
  }
  if (mail === null && input.mailbox_id != null)
    throw refuse.invalid('mailbox_id', 'Name the person or the thread that the mail is for.');
  const campaign_id =
    input.campaign_id === undefined ? (task?.campaign_id ?? mail?.campaign_id ?? null) : input.campaign_id;
  if (input.campaign_id != null) await assertCampaign(ctx, input.campaign_id, product_id);

  const there = answers_url === null ? place.post_route : place.reply_route;
  const byPlace = ['api', 'browser', 'by_hand', 'pull_request'].includes(there) ? (there as TaskRoute) : null;
  return {
    product_id,
    campaign_id,
    task_id: task?.id ?? null,
    venue_id,
    account_id,
    mailbox_id: mail?.mailbox_id ?? null,
    mail_thread_id: mail?.thread_id ?? null,
    lead_person_id: mail?.person_id ?? null,
    link_id: input.link_id ?? null,
    route: route ?? (mail === null ? byPlace : 'api'),
    text_kind:
      input.text_kind ??
      (task === null ? (mail?.thread_id == null ? null : 'email_answer') : textKindOf(task.kind)),
    answers_url,
  };
}
