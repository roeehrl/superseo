/**
 * What the release step knows of one item. Everything is read from the records behind it, and nothing is
 * taken from the words of the caller: the author of the text, what a reply was sorted as, who is written to.
 */
import type { ReleaseItem, ReleasePayload } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { isInOwnThread, type Place, readPlace } from './place.ts';

/** The Sorter's own floor: a reply below it needs a reading by a person. Chapter 14 section 8. */
const sureFrom = 0.7;

export interface TextVersion {
  readonly id: string;
  readonly draft_id: string;
  readonly draft_state: string;
  readonly version: number;
  readonly author_kind: string;
  readonly author_provider: string | null;
  readonly body: string | null;
  readonly fields: Readonly<Record<string, unknown>> | null;
  readonly language: string | null;
  readonly product_id: string;
  readonly campaign_id: string | null;
  readonly venue_id: string;
  readonly text_kind: string | null;
  readonly answers_url: string | null;
  readonly mail_thread_id: string | null;
  readonly lead_person_id: string | null;
  readonly link_id: string | null;
  readonly task_id: string | null;
}

export interface Person {
  readonly id: string;
  readonly lead_id: string;
  readonly email: string | null;
  readonly email_check: string;
  readonly role: string | null;
  readonly removed: boolean;
  readonly last_written_at: Date | null;
  readonly known_contact_at: Date | null;
  readonly lead_kind: string;
  readonly stage: string;
  readonly audience_id: string | null;
  readonly campaign_id: string | null;
  readonly product_id: string;
}

export interface ItemFacts {
  readonly version: TextVersion | null;
  readonly task_kind: string | null;
  /**
   * What the reply that a post answers was sorted as: the worst of them, by the task that the caller names, by
   * the draft's own task and by the address that the draft answers. `unsorted` while the Sorter has not read it.
   */
  readonly conversation: string | null;
  readonly place: Place | null;
  /** It is a post on the account's own feed, or a reply in a thread that began there. Chapter 13 section 5.3. */
  readonly in_own_channel: boolean;
  readonly account: {
    readonly id: string;
    readonly owner_id: string | null;
    readonly standing: string;
    readonly paused: boolean;
    readonly removed: boolean;
    readonly never_used: boolean;
    readonly connection_state: string | null;
  } | null;
  readonly mailbox: {
    readonly id: string;
    readonly state: string;
    readonly cap_ceiling: number;
    readonly connection_state: string | null;
  } | null;
  readonly source_connection_state: string | null;
  readonly review: {
    readonly store: string;
    readonly product_source_id: string | null;
    readonly stars: number;
    readonly kind: string | null;
    readonly hostile: boolean | null;
  } | null;
  /** The newest message in the thread that an email answers. */
  readonly reply: {
    readonly kind: string | null;
    readonly detail: string | null;
    readonly complaint: boolean;
    readonly hostile: boolean;
    readonly sure: boolean;
  } | null;
  readonly sequence: {
    readonly id: string;
    readonly state: string;
    readonly lead_kind: string;
    readonly campaign_id: string | null;
    readonly not_after: Date | null;
    readonly steps: number;
    readonly by_agent: boolean;
  } | null;
  readonly people: readonly Person[];
  readonly listing: {
    readonly store: string | null;
    readonly product_source_id: string | null;
    readonly locale: string | null;
  } | null;
  readonly fields: readonly string[];
}

/** The columns of a request that say what it is. A `ReleaseItem` and a stored row both have them. */
export type AboutItem = Pick<ReleaseItem, 'product_id' | 'standing_kind'> & {
  readonly payload: ReleasePayload;
  readonly campaign_id: string | null;
  readonly task_id: string | null;
  readonly draft_version_id: string | null;
  readonly record: { readonly kind: string; readonly id: string } | null;
  readonly text_kind: string | null;
  readonly venue_id: string | null;
  readonly account_id: string | null;
  readonly mailbox_id: string | null;
  readonly route: string | null;
};

export const aboutItem = (item: ReleaseItem): AboutItem => ({
  payload: item.payload,
  product_id: item.product_id,
  standing_kind: item.standing_kind,
  campaign_id: item.campaign_id ?? null,
  task_id: item.task_id ?? null,
  draft_version_id: item.draft_version_id ?? null,
  record: item.record ?? null,
  text_kind: item.text_kind ?? null,
  venue_id: item.venue_id ?? null,
  account_id: item.account_id ?? null,
  mailbox_id: item.mailbox_id ?? null,
  route: item.route ?? null,
});

export async function readVersion(trx: Trx, orgId: string, id: string): Promise<TextVersion | null> {
  const row = await trx
    .selectFrom('draft_versions as version')
    .innerJoin('drafts as draft', (join) =>
      join.onRef('draft.id', '=', 'version.draft_id').onRef('draft.org_id', '=', 'version.org_id'),
    )
    .select([
      'version.id',
      'version.draft_id',
      'version.version',
      'version.author_kind',
      'version.author_provider',
      'version.body',
      'version.fields',
      'version.language',
      'draft.state as draft_state',
      'draft.product_id',
      'draft.campaign_id',
      'draft.venue_id',
      'draft.text_kind',
      'draft.answers_url',
      'draft.mail_thread_id',
      'draft.lead_person_id',
      'draft.link_id',
      'draft.task_id',
    ])
    .where('version.org_id', '=', orgId)
    .where('version.id', '=', id)
    .executeTakeFirst();
  return row === undefined ? null : { ...row, fields: row.fields as TextVersion['fields'] };
}

const people = (trx: Trx, orgId: string) =>
  trx
    .selectFrom('lead_people as person')
    .innerJoin('leads as lead', (join) =>
      join.onRef('lead.id', '=', 'person.lead_id').onRef('lead.org_id', '=', 'person.org_id'),
    )
    .select((eb) => [
      'person.id',
      'person.lead_id',
      'person.email',
      'person.email_check',
      'person.role',
      eb('person.removed_at', 'is not', null).as('removed'),
      'person.last_written_at',
      'person.known_contact_at',
      'lead.kind as lead_kind',
      'lead.stage',
      'lead.audience_id',
      'lead.campaign_id',
      'lead.product_id',
    ])
    .where('person.org_id', '=', orgId);

async function readPeople(
  trx: Trx,
  orgId: string,
  from: { sequenceId: string | null; personIds: readonly string[] },
): Promise<Person[]> {
  const ids = new Set(from.personIds);
  if (from.sequenceId !== null) {
    const enrolled = await trx
      .selectFrom('sequence_enrollments')
      .select('lead_person_id')
      .where('org_id', '=', orgId)
      .where('sequence_id', '=', from.sequenceId)
      .where('state', 'not in', ['stopped', 'done'])
      .execute();
    for (const { lead_person_id } of enrolled) ids.add(lead_person_id);
  }
  if (ids.size === 0) return [];
  const rows = await people(trx, orgId)
    .where('person.id', 'in', [...ids])
    .execute();
  return rows.map((row) => ({ ...row, removed: Boolean(row.removed) }));
}

async function readReply(trx: Trx, orgId: string, threadId: string): Promise<ItemFacts['reply']> {
  const message = await trx
    .selectFrom('mail_messages')
    .select(['reply_kind', 'reply_detail', 'is_complaint', 'is_hostile', 'sort_confidence', 'sorted_by'])
    .where('org_id', '=', orgId)
    .where('thread_id', '=', threadId)
    .where('direction', '=', 'inbound')
    .orderBy('happened_at', 'desc')
    .orderBy('id', 'desc')
    .executeTakeFirst();
  if (message === undefined) return null;
  return {
    kind: message.reply_kind,
    detail: message.reply_detail,
    complaint: message.is_complaint || message.reply_detail === 'complaint',
    hostile: message.is_hostile,
    sure:
      message.sorted_by !== null &&
      (message.sorted_by !== 'model' || Number(message.sort_confidence ?? 0) >= sureFrom),
  };
}

async function readSequence(trx: Trx, orgId: string, id: string): Promise<ItemFacts['sequence']> {
  const row = await trx
    .selectFrom('sequences')
    .select((eb) => [
      'id',
      'state',
      'lead_kind',
      'campaign_id',
      'not_after',
      'created_via_login_id',
      'created_by_agent',
      eb
        .selectFrom('sequence_steps')
        .whereRef('sequence_steps.org_id', '=', 'sequences.org_id')
        .whereRef('sequence_steps.sequence_id', '=', 'sequences.id')
        .select(({ fn }) => fn.countAll<string>().as('steps'))
        .as('steps'),
    ])
    .where('org_id', '=', orgId)
    .where('id', '=', id)
    .executeTakeFirst();
  if (row === undefined) return null;
  const { created_via_login_id, created_by_agent, steps, ...sequence } = row;
  return { ...sequence, steps: Number(steps), by_agent: created_via_login_id !== null || created_by_agent };
}

async function readReview(trx: Trx, orgId: string, id: string): Promise<ItemFacts['review']> {
  const row = await trx
    .selectFrom('store_reviews')
    .select(['store', 'product_source_id', 'stars', 'kind', 'hostile'])
    .where('org_id', '=', orgId)
    .where('id', '=', id)
    .executeTakeFirst();
  return row ?? null;
}

async function readListing(
  trx: Trx,
  orgId: string,
  record: { kind: string; id: string } | null,
  language: string | null,
): Promise<ItemFacts['listing']> {
  if (record?.kind === 'store_listing') {
    const row = await trx
      .selectFrom('store_listings')
      .select(['store', 'product_source_id', 'locale'])
      .where('org_id', '=', orgId)
      .where('id', '=', record.id)
      .executeTakeFirst();
    return row ?? null;
  }
  if (record?.kind === 'venue_listing') {
    const row = await trx
      .selectFrom('venue_listings')
      .select('id')
      .where('org_id', '=', orgId)
      .where('id', '=', record.id)
      .executeTakeFirst();
    return row === undefined ? null : { store: null, product_source_id: null, locale: language };
  }
  return null;
}

async function readTaskKind(trx: Trx, orgId: string, id: string | null): Promise<string | null> {
  if (id === null) return null;
  const task = await trx
    .selectFrom('tasks')
    .select('kind')
    .where('org_id', '=', orgId)
    .where('id', '=', id)
    .executeTakeFirst();
  return task?.kind ?? null;
}

/** The kinds that no standing approval covers come first, and then a reply that nobody sorted yet. */
const worstFirst = ['hostile', 'moderator_note', 'unsorted'];

async function readConversation(
  trx: Trx,
  orgId: string,
  about: { taskIds: readonly string[]; opportunityId: string | null; url: string | null },
): Promise<string | null> {
  const { taskIds, opportunityId, url } = about;
  if (taskIds.length === 0 && opportunityId === null && url === null) return null;
  const rows = await trx
    .selectFrom('opportunities as opportunity')
    .select(['opportunity.origin', 'opportunity.reply_kind'])
    .where('opportunity.org_id', '=', orgId)
    .where((eb) =>
      eb.or([
        ...(opportunityId === null ? [] : [eb('opportunity.id', '=', opportunityId)]),
        ...(url === null
          ? []
          : [eb.and([eb('opportunity.url', '=', url), eb('opportunity.origin', '=', 'reply')])]),
        ...(taskIds.length === 0
          ? []
          : [
              eb(
                'opportunity.id',
                'in',
                eb
                  .selectFrom('tasks')
                  .select('opportunity_id')
                  .where('org_id', '=', orgId)
                  .where('id', 'in', [...taskIds])
                  .where('opportunity_id', 'is not', null),
              ),
            ]),
      ]),
    )
    .execute();
  const kinds = rows.map(({ origin, reply_kind }) => reply_kind ?? (origin === 'reply' ? 'unsorted' : null));
  return worstFirst.find((kind) => kinds.includes(kind)) ?? kinds.find((kind) => kind !== null) ?? null;
}

async function inOwnChannel(
  trx: Trx,
  orgId: string,
  { account_id, standing_kind }: AboutItem,
  version: TextVersion | null,
  place: Place | null,
): Promise<boolean> {
  if (version === null || place?.own_channel_tier == null) return false;
  const url = version.answers_url;
  // A reply that names no address is not known to be under an own post.
  if (url === null) return standing_kind !== 'reply_api';
  return isInOwnThread(trx, orgId, { url, account_id });
}

export async function readFacts(trx: Trx, orgId: string, item: AboutItem): Promise<ItemFacts> {
  const { record } = item;
  const recordOf = (kind: string): string | null => (record?.kind === kind ? record.id : null);
  const version =
    item.draft_version_id === null ? null : await readVersion(trx, orgId, item.draft_version_id);
  const threadId = recordOf('mail_thread') ?? version?.mail_thread_id ?? null;
  const sequenceId = recordOf('sequence');
  const reviewId = recordOf('store_review');
  const taskIds = [item.task_id, version?.task_id].filter((id) => id != null);
  const account =
    item.account_id === null
      ? undefined
      : await trx
          .selectFrom('accounts as a')
          .leftJoin('connections as c', (join) =>
            join.onRef('c.org_id', '=', 'a.org_id').onRef('c.id', '=', 'a.connection_id'),
          )
          .select([
            'a.id',
            'a.owner_id',
            'a.standing',
            'a.paused_at',
            'a.removed_at',
            'a.first_used_at',
            'c.state as connection_state',
          ])
          .where('a.org_id', '=', orgId)
          .where('a.id', '=', item.account_id)
          .executeTakeFirst();
  const mailbox =
    item.mailbox_id === null
      ? undefined
      : await trx
          .selectFrom('mailboxes as m')
          .leftJoin('connections as c', (join) =>
            join.onRef('c.org_id', '=', 'm.org_id').onRef('c.id', '=', 'm.connection_id'),
          )
          .select(['m.id', 'm.state', 'm.cap_ceiling', 'c.state as connection_state'])
          .where('m.org_id', '=', orgId)
          .where('m.id', '=', item.mailbox_id)
          .executeTakeFirst();
  const review = reviewId === null ? null : await readReview(trx, orgId, reviewId);
  const listing = await readListing(trx, orgId, record, version?.language ?? null);
  const sourceId = review?.product_source_id ?? listing?.product_source_id ?? recordOf('product_source');
  const sourceConnection =
    sourceId === null
      ? undefined
      : await trx
          .selectFrom('product_sources as ps')
          .innerJoin('connections as c', (join) =>
            join.onRef('c.org_id', '=', 'ps.org_id').onRef('c.id', '=', 'ps.connection_id'),
          )
          .select('c.state')
          .where('ps.org_id', '=', orgId)
          .where('ps.id', '=', sourceId)
          .executeTakeFirst();
  const thread =
    threadId === null
      ? undefined
      : await trx
          .selectFrom('mail_threads')
          .select('lead_person_id')
          .where('org_id', '=', orgId)
          .where('id', '=', threadId)
          .executeTakeFirst();
  const place = item.venue_id === null ? null : await readPlace(trx, orgId, item.venue_id);
  const written = [recordOf('lead_person'), version?.lead_person_id, thread?.lead_person_id];
  return {
    version,
    task_kind: await readTaskKind(trx, orgId, taskIds[0] ?? null),
    conversation: await readConversation(trx, orgId, {
      taskIds,
      opportunityId: recordOf('opportunity'),
      url: version?.answers_url ?? null,
    }),
    place,
    in_own_channel: await inOwnChannel(trx, orgId, item, version, place),
    account:
      account === undefined
        ? null
        : {
            id: account.id,
            owner_id: account.owner_id,
            standing: account.standing,
            paused: account.paused_at !== null,
            removed: account.removed_at !== null,
            never_used: account.first_used_at === null,
            connection_state: account.connection_state ?? null,
          },
    mailbox: mailbox ?? null,
    source_connection_state: sourceConnection?.state ?? null,
    review,
    reply: threadId === null ? null : await readReply(trx, orgId, threadId),
    sequence: sequenceId === null ? null : await readSequence(trx, orgId, sequenceId),
    people: await readPeople(trx, orgId, {
      sequenceId,
      personIds: written.filter((id) => id != null),
    }),
    listing,
    fields: Object.keys(version?.fields ?? {}).sort(),
  };
}
