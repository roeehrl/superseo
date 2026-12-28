/**
 * Reads what the checks need of the database into a `CheckInput`, in the transaction of the call, so that a
 * check never looks anything up by itself. A record that does not have its shape is not guessed at: the
 * checks that need it are named in `unreadable`, and could not run (23 section 21).
 */
import { createHash } from 'node:crypto';
import {
  checkThresholds,
  type GuardrailCheckKey,
  type PostingRoute,
  storeListingRules,
  type TextTier,
} from '@superseo/api-contract/manifest/guardrails';
import { networkRoutes } from '@superseo/api-contract/manifest/providers';
import { trademarkSchema, trademarksKey } from '@superseo/api-contract/ops';
import { planLimit, type Trx } from '@superseo/db';
import { sql } from 'kysely';
import { z } from 'zod';
import type {
  AccountInput,
  AuthorKind,
  CheckInput,
  MailInput,
  OtherText,
  OverrideInput,
  SiteInput,
  StoreInput,
  Surface,
  VariableLine,
  VenueInput,
} from './input.ts';
import { paceFor, stricterPace } from './rules/mail.ts';
import type { MessagePace, SequencePlan } from './sending.ts';
import {
  accountGatesShape,
  autopostShape,
  type ChangedFile,
  changedFileShape,
  citedFactShape,
  disclosureShape,
  pacingShape,
  recentActivityShape,
  venueFieldsShape,
  venueRuleShape,
} from './shapes.ts';
import { hostOf, linksOf } from './text/links.ts';

const day = 86_400_000;

/** A text as it stands in a draft, or as someone typed it into "Check my text", which stores nothing. */
export interface Subject {
  readonly draft_id: string | null;
  readonly version_id: string | null;
  /** Null for a dry run. */
  readonly version: number | null;
  readonly product_id: string;
  readonly venue_id: string;
  readonly account_id: string | null;
  readonly mailbox_id: string | null;
  readonly campaign_id: string | null;
  readonly task_id: string | null;
  readonly route: string | null;
  readonly kind: 'text' | 'brief';
  readonly text_kind: string | null;
  readonly title: string;
  readonly answers_url: string | null;
  readonly mail_thread_id: string | null;
  readonly lead_person_id: string | null;
  readonly link_id: string | null;
  readonly draft_fields: unknown;
  readonly draft_language: string | null;
  readonly body: string | null;
  readonly fields: unknown;
  readonly change_set: unknown;
  readonly language: string | null;
  readonly facts_used: unknown;
  readonly has_disclosure: boolean | null;
  readonly asset_ids: readonly string[];
  readonly author: AuthorKind;
  readonly author_provider: string | null;
  readonly embedding: { model: string; vector: readonly number[] } | null;
}

/** Thrown when a text names a record that is not there, or not in this organization. */
export class SubjectMissing extends Error {
  readonly record: string;

  constructor(record: string) {
    super(`There is no such ${record}`);
    this.name = 'SubjectMissing';
    this.record = record;
  }
}

export async function subjectOfVersion(trx: Trx, versionId: string): Promise<Subject | null> {
  const row = await trx
    .selectFrom('draft_versions as v')
    .innerJoin('drafts as d', (join) =>
      join.onRef('d.id', '=', 'v.draft_id').onRef('d.org_id', '=', 'v.org_id'),
    )
    .where('v.id', '=', versionId)
    .select([
      'v.id as version_id',
      'v.version',
      'v.body',
      'v.fields',
      'v.change_set',
      'v.brief',
      'v.language',
      'v.facts_used',
      'v.has_disclosure',
      'v.asset_ids',
      'v.author_kind',
      'v.author_provider',
      'v.embedding',
      'v.embedding_model',
      'd.id as draft_id',
      'd.product_id',
      'd.venue_id',
      'd.account_id',
      'd.mailbox_id',
      'd.campaign_id',
      'd.task_id',
      'd.route',
      'd.text_kind',
      'd.title',
      'd.answers_url',
      'd.mail_thread_id',
      'd.lead_person_id',
      'd.link_id',
      'd.fields as draft_fields',
      'd.language as draft_language',
    ])
    .executeTakeFirst();
  if (row === undefined) return null;
  const { brief, author_kind, embedding, embedding_model, ...rest } = row;
  return {
    ...rest,
    kind: brief === null ? 'text' : 'brief',
    author: author_kind as AuthorKind,
    embedding: vectorOf(embedding, embedding_model),
  };
}

const vectorOf = (vector: string | null, model: string | null) =>
  vector === null || model === null ? null : { model, vector: z.array(z.number()).parse(JSON.parse(vector)) };

/* ------------------------------------------------------------------------------------- the places */

const listed = new Set<string>(storeListingRules.map(({ key }) => key));
const routeOfNetwork = new Map<string, (typeof networkRoutes)[number]>(
  networkRoutes.map((route) => [route.key, route]),
);

/**
 * Whether the address is in a thread that the account began on its own feed: one of its posts there, a reply under
 * one, or a reply that a listener found under one. Matches `services/api/src/domain/release/place.ts`.
 */
async function isInOwnChannelThread(
  trx: Trx,
  orgId: string,
  { url, account_id }: { readonly url: string; readonly account_id: string | null },
): Promise<boolean> {
  if (account_id === null) return false;
  const { rows } = await sql<{ is_own: boolean }>`
    with recursive thread as (
      select p.id, p.parent_placement_id, p.account_id, p.draft_version_id from placements p
      where p.org_id = ${orgId} and ((p.url = ${url} and not p.is_shared_url) or p.id in (
        select o.placement_id from opportunities o
        where o.org_id = ${orgId} and o.origin = 'reply' and o.url = ${url} and o.placement_id is not null))
      union
      select p.id, p.parent_placement_id, p.account_id, p.draft_version_id from placements p
      join thread t on t.parent_placement_id = p.id where p.org_id = ${orgId})
    select exists (
      select from thread t
      join draft_versions v on v.org_id = ${orgId} and v.id = t.draft_version_id
      join drafts d on d.org_id = v.org_id and d.id = v.draft_id
      where t.parent_placement_id is null and t.account_id = ${account_id} and d.answers_url is null) as is_own`.execute(
    trx,
  );
  return rows[0]?.is_own ?? false;
}

interface Notes {
  /** A value in its shape, or `otherwise` with the checks that it keeps from running. */
  read<Value>(
    shape: z.ZodType<Value>,
    value: unknown,
    what: string,
    checks: readonly GuardrailCheckKey[],
    otherwise: Value,
  ): Value;
  readonly unreadable: Partial<Record<GuardrailCheckKey, string>>;
}

function createNotes(): Notes {
  const unreadable: Partial<Record<GuardrailCheckKey, string>> = {};
  return {
    unreadable,
    read(shape, value, what, checks, otherwise) {
      const read = shape.safeParse(value);
      if (read.success) return read.data;
      for (const check of checks) unreadable[check] ??= `${what} cannot be read.`;
      return otherwise;
    },
  };
}

async function readVenue(
  trx: Trx,
  id: string,
  notes: Notes,
): Promise<{ venue: VenueInput; network_id: string | null }> {
  const entry = await trx.selectFrom('venues').where('id', '=', id).selectAll().executeTakeFirst();
  if (entry === undefined) throw new SubjectMissing('place');
  const network = entry.is_network
    ? entry
    : await trx
        .selectFrom('venues')
        .where('network', '=', entry.network)
        .where('community', 'is', null)
        .selectAll()
        .executeTakeFirst();
  const disclosure = (value: unknown, what: string) =>
    notes.read(disclosureShape.nullable(), value, what, ['rulebook', 'reviewer'], null);
  const rules = notes.read(
    z.array(venueRuleShape),
    entry.rules,
    'The rules of this place',
    ['rulebook', 'reviewer'],
    [],
  );
  return {
    network_id: network?.id ?? null,
    venue: {
      id: entry.id,
      network: entry.network,
      community: entry.community,
      name: entry.name,
      hosts: [...new Set([...entry.hosts, ...(network?.hosts ?? [])].map((host) => hostOf(host) ?? host))],
      text_tier: entry.text_tier as TextTier,
      own_channel_tier: (() => {
        const route = routeOfNetwork.get(entry.network);
        return route !== undefined && route.own_channel_tier !== null && entry.text_tier === route.text_tier
          ? route.own_channel_tier
          : null;
      })(),
      verify_state: entry.verify_state as VenueInput['verify_state'],
      version: entry.version,
      post_route: entry.post_route as PostingRoute,
      reply_route: entry.reply_route as PostingRoute,
      self_promotion: entry.self_promotion as VenueInput['self_promotion'],
      disclosure_maker: disclosure(
        entry.disclosure_maker ?? network?.disclosure_maker ?? null,
        "The place's rule on disclosure",
      ),
      disclosure_ai: disclosure(
        entry.disclosure_ai ?? network?.disclosure_ai ?? null,
        "The place's rule on help by AI",
      ),
      pacing: notes.read(pacingShape, entry.pacing, 'The pacing of this place', ['pacing'], {}),
      account_gates: notes.read(
        accountGatesShape,
        entry.account_gates,
        'The gates of this place',
        ['rulebook', 'pacing'],
        {},
      ),
      rules: rules.map((rule) => (typeof rule === 'string' ? rule : rule.text)),
      fields: notes.read(venueFieldsShape, entry.fields, 'The fields of this place', ['mechanical'], {}),
      tags: entry.tags.length > 0 ? entry.tags : (network?.tags ?? []),
      title_form: entry.title_form,
      links_max: entry.links_max,
      language: entry.language,
    },
  };
}

/** The organization's own settings: those for the community first, then those for its network. */
async function readOverride(
  trx: Trx,
  given: {
    venue_id: string;
    network: string;
    network_id: string | null;
    account_id: string | null;
    is_reply: boolean;
    route?: string | null;
  },
  notes: Notes,
): Promise<OverrideInput> {
  const ids = [given.venue_id, ...(given.network_id === null ? [] : [given.network_id])];
  const rows = await trx.selectFrom('org_venue_overrides').where('venue_id', 'in', ids).selectAll().execute();
  const own = rows.find(({ venue_id }) => venue_id === given.venue_id);
  const network = rows.find(({ venue_id }) => venue_id !== given.venue_id);
  const pacingOf = (value: unknown) =>
    notes.read(
      pacingShape.nullable(),
      value ?? null,
      "Your organization's pacing for this place",
      ['pacing'],
      null,
    );
  const [ownPacing, networkPacing] = [pacingOf(own?.pacing), pacingOf(network?.pacing)];
  const switchOf = (value: unknown) =>
    notes.read(
      autopostShape,
      value ?? {},
      'The switch "Let the platform post here as me"',
      ['text_tier', 'rulebook', 'pacing'],
      {},
    );
  const [ownOn, ownOff, networkOn] = [own?.autopost, own?.autopost_off, network?.autopost].map(switchOf);
  const { account_id } = given;
  const names = (value: object | undefined) =>
    account_id !== null && value !== undefined && Object.hasOwn(value, account_id);
  // The switch of a whole site holds in each community of it that has none of its own for the account, and on X
  // it is for replies alone (13 section 5.13). Posting by hand stays open without autopost restrictions.
  const isOn = names(ownOn) || (names(networkOn) && !names(ownOff));
  const autopost = isOn && (given.is_reply || given.network !== 'x') && given.route !== 'by_hand';
  const route = given.is_reply
    ? (own?.reply_route ?? network?.reply_route ?? null)
    : (own?.post_route ?? network?.post_route ?? null);
  return {
    text_tier: (own?.text_tier ?? network?.text_tier ?? null) as TextTier | null,
    route: route as PostingRoute | null,
    pacing: ownPacing === null && networkPacing === null ? null : { ...networkPacing, ...ownPacing },
    autopost,
  };
}

async function readAccount(
  trx: Trx,
  id: string | null,
  venueId: string,
  notes: Notes,
): Promise<AccountInput | null> {
  if (id === null) return null;
  const row = await trx.selectFrom('accounts').where('id', '=', id).selectAll().executeTakeFirst();
  if (row === undefined) throw new SubjectMissing('account');
  const activity = notes.read(
    recentActivityShape,
    row.recent_activity,
    'The activity of this account',
    ['pacing'],
    {},
  );
  const cleared = activity.cleared_at === undefined ? 0 : Date.parse(activity.cleared_at);
  const removal = await trx
    .selectFrom('placements as p')
    .innerJoin('venues as v', 'v.id', 'p.venue_id')
    .where('p.account_id', '=', id)
    .where('p.state', '=', 'removed')
    .where('p.removed_at', '>', new Date(cleared))
    .orderBy('p.removed_at', 'desc')
    .select(['p.removed_at', 'v.name'])
    .executeTakeFirst();
  const warned = activity.warned_at === undefined ? null : new Date(activity.warned_at);
  const stopped =
    removal?.removed_at != null
      ? { at: removal.removed_at, why: `A post of ${row.handle} in ${removal.name} was removed.` }
      : warned !== null && warned.getTime() > cleared
        ? { at: warned, why: `The network warned ${row.handle}.` }
        : null;
  return {
    id: row.id,
    handle: row.handle,
    created_on: row.created_on,
    karma: row.karma,
    community_karma: activity.community_karma?.[venueId] ?? null,
    standing: row.standing as AccountInput['standing'],
    is_brand_account: row.is_brand_account,
    activity:
      activity.posts === undefined || activity.promotional === undefined
        ? null
        : {
            days: activity.days ?? 30,
            posts: activity.posts,
            promotional: activity.promotional,
            read_at: row.activity_read_at,
          },
    promotional_share: row.promotional_share === null ? null : Number(row.promotional_share),
    last_post_at: activity.last_post_at === undefined ? null : new Date(activity.last_post_at),
    stopped,
  };
}

/* ------------------------------------------------------------------------------------ the records */

async function readFacts(trx: Trx, productId: string, cited: readonly string[]) {
  const rows = await trx
    .selectFrom('facts as f')
    .leftJoin('product_sources as s', 's.id', 'f.source_id')
    .where((eb) =>
      eb.or([
        eb.and([
          eb('f.state', '=', 'confirmed'),
          eb.or([eb('f.product_id', 'is', null), eb('f.product_id', '=', productId)]),
        ]),
        ...(cited.length > 0 ? [eb('f.id', 'in', [...cited])] : []),
      ]),
    )
    .select([
      'f.id',
      'f.product_id',
      'f.statement',
      'f.state',
      'f.is_public',
      'f.valid_until',
      'f.source_url',
      'f.source_place',
      's.url as source_address',
      's.repository as source_repository',
    ])
    .orderBy('f.created_at')
    .orderBy('f.id')
    .execute();
  return rows.map(({ source_url, source_place, source_address, source_repository, state, ...fact }) => ({
    ...fact,
    state: state as CheckInput['facts'][number]['state'],
    source: source_url ?? source_place ?? source_address ?? source_repository,
  }));
}

async function readNeverSay(trx: Trx, productId: string): Promise<CheckInput['never_say']> {
  const rows = await trx
    .selectFrom('never_say')
    .where('state', '=', 'confirmed')
    .where((eb) => eb.or([eb('product_id', 'is', null), eb('product_id', '=', productId)]))
    .select(['id', 'kind', 'value', 'confirmed_at', 'confirmed_by', 'proposed_by'])
    .orderBy('created_at')
    .orderBy('id')
    .execute();
  if (rows.length === 0) return [];
  const names = new Map((await peopleOfOrg(trx)).map(({ membership_id, name }) => [membership_id, name]));
  return rows.map(({ kind, confirmed_at, confirmed_by, proposed_by, ...entry }) => ({
    ...entry,
    kind: kind as CheckInput['never_say'][number]['kind'],
    added_by: names.get(confirmed_by ?? proposed_by ?? '')?.split(/\s+/)[0] || null,
    added_at: confirmed_at,
  }));
}

/** The people of the organization, whose own rows only this function of the database shows to others. */
export const peopleOfOrg = async (trx: Trx) =>
  (
    await sql<{ membership_id: string; name: string; email: string; state: string }>`
      select membership_id, name, email, state from app.people_of_org()`.execute(trx)
  ).rows;

async function readNames(trx: Trx, productId: string): Promise<CheckInput['names']> {
  const rules = await trx
    .selectFrom('name_rules')
    .where((eb) => eb.or([eb('product_id', 'is', null), eb('product_id', '=', productId)]))
    .select(['kind', 'spelling'])
    .orderBy('spelling')
    .execute();
  const known = await trx
    .selectFrom('named_products')
    .where('product_id', '=', productId)
    .select(['name', 'aliases', 'is_ours', 'is_competitor'])
    .orderBy('name')
    .execute();
  const of = (kind: string) => rules.filter((rule) => rule.kind === kind).map(({ spelling }) => spelling);
  return { own: of('own_name'), may_name: of('other_product'), known };
}

async function readTrademarks(trx: Trx, notes: Notes): Promise<CheckInput['trademarks']> {
  const row = await trx
    .selectFrom('platform_settings')
    .where('key', '=', trademarksKey)
    .select('value')
    .executeTakeFirst();
  // No row: the platform keeps no list yet. A row that cannot be read is another matter.
  return notes.read(z.array(trademarkSchema), row?.value ?? [], 'The trademark list', ['never_say'], []);
}

const customers = (trx: Trx) =>
  trx
    .selectFrom('leads')
    .where('stage', '=', 'won')
    .where('name', '<>', '')
    .select(['id as lead_id', 'name', 'reference_permission as permission'])
    .orderBy('name')
    .execute()
    .then((rows) => rows as CheckInput['customers']);

async function readOwnAddresses(trx: Trx, productId: string, text: string) {
  const sources = await trx
    .selectFrom('product_sources')
    .where('product_id', '=', productId)
    .where('removed_at', 'is', null)
    .select(['kind', 'url', 'repository'])
    .execute();
  const ownHosts = sources
    .filter(({ kind }) => kind === 'site')
    .map(({ url }) => (url === null ? null : hostOf(url)))
    .filter((host) => host !== null);
  const pages = sources.flatMap(({ kind, url, repository }) => [
    ...(kind !== 'site' && url !== null ? [url] : []),
    ...(repository === null ? [] : [`https://github.com/${repository}`]),
  ]);
  const shorts = await trx
    .selectFrom('links')
    .where('short_host', 'is not', null)
    .select('short_host')
    .distinct()
    .execute();
  const optOut = await trx
    .selectFrom('mailboxes')
    .where('opt_out_host', 'is not', null)
    .select('opt_out_host')
    .distinct()
    .execute();
  const urls = linksOf(text).map(({ url }) => url);
  const minted =
    urls.length === 0
      ? []
      : await trx
          .selectFrom('links')
          .where('retired_at', 'is', null)
          .where((eb) => eb.or([eb('url', 'in', urls), eb('destination', 'in', urls)]))
          .select('url')
          .execute();
  return {
    product_hosts: [...new Set(ownHosts)],
    product_urls: [...new Set(pages)],
    minted_hosts: [
      ...shorts.map(({ short_host }) => short_host),
      ...optOut.map(({ opt_out_host }) => opt_out_host),
    ]
      .filter((host) => host !== null)
      .map((host) => host.trim().toLowerCase().replace(/\.$/, '')),
    minted_urls: minted.map(({ url }) => url),
  };
}

/* ------------------------------------------------------------------------ placements and other texts */

async function readPlacements(
  trx: Trx,
  given: { venue_id: string; account_id: string | null; now: Date; days: number },
): Promise<CheckInput['placements']> {
  const rows = await trx
    .selectFrom('placements as p')
    .innerJoin('venues as v', 'v.id', 'p.venue_id')
    .leftJoin('draft_versions as dv', 'dv.id', 'p.draft_version_id')
    .leftJoin('drafts as d', 'd.id', 'dv.draft_id')
    .where('p.posted_at', '>', new Date(given.now.getTime() - given.days * day))
    .where((eb) =>
      eb.or([
        eb('p.venue_id', '=', given.venue_id),
        ...(given.account_id === null ? [] : [eb('p.account_id', '=', given.account_id)]),
      ]),
    )
    .select([
      'p.id',
      'p.account_id',
      'p.venue_id',
      'p.posted_at',
      'p.is_promotional',
      'p.parent_placement_id',
      'p.route',
      'p.live_text',
      'v.network',
      'v.name as venue_name',
      'd.link_id',
      'dv.body',
    ])
    .execute();
  return rows.map(({ parent_placement_id, link_id, live_text, body, ...one }) => ({
    ...one,
    is_reply_in_own_thread: parent_placement_id !== null,
    has_link: link_id !== null || linksOf(live_text ?? body ?? '').length > 0,
  }));
}

/** The whole text of a version, as one string of the database. */
const textOf = (table: string) => sql<string>`concat_ws(E'\n',
  ${sql.ref(`${table}.body`)},
  (select string_agg(value, E'\n') from jsonb_each_text(${sql.ref(`${table}.fields`)})),
  (select string_agg(file ->> 'after', E'\n') from jsonb_array_elements(${sql.ref(`${table}.change_set`)}) as file))`;

/** Two texts with less in common than this in letters share no run of words worth looking at. */
const nearEnough = 0.2;
const othersMost = 200;

/**
 * The texts that may be too close, found by the letters they share (pg_trgm) or by their vectors: the first
 * pass, which needs no model. `checkNearDuplicate` then measures each one.
 */
export async function nearTexts(
  trx: Trx,
  given: {
    now: Date;
    text: string;
    draft_id: string | null;
    embedding: { model: string; vector: readonly number[] } | null;
    /** For mail: whoever is written to. Their own messages are compared, and nothing else. */
    person_id: string | null;
    is_mail: boolean;
    /** For a reply to a review: the store. */
    store: string | null;
  },
): Promise<OtherText[]> {
  const { text, embedding } = given;
  if (text.trim() === '') return [];
  const vector = embedding === null ? null : `[${embedding.vector.join(',')}]`;
  const alike = (other: ReturnType<typeof textOf>) =>
    sql<number>`greatest(similarity(${text}, ${other}), word_similarity(${text}, ${other}), word_similarity(${other}, ${text}))`;
  /** The distance of two vectors of one model. Those of another model are never compared. */
  const apart = sql<number | null>`case when ${vector}::text is not null and dv.embedding is not null
      and dv.embedding_model = ${embedding?.model ?? null} and vector_dims(dv.embedding) = ${embedding?.vector.length ?? 0}
    then dv.embedding <=> ${vector}::vector end`;
  const closest = 1 - checkThresholds.near_duplicate_cosine_warn;

  if (given.store !== null) {
    const rows = await sql<{ id: string; text: string; at: Date }>`
      select r.id, r.store_reply_text as text, coalesce(r.store_replied_at, r.updated_at) as at
        from store_reviews r
       where r.store = ${given.store} and coalesce(r.store_reply_text, '') <> ''
         and r.draft_id is distinct from ${given.draft_id}
         and similarity(${text}, r.store_reply_text) >= ${nearEnough}
       order by similarity(${text}, r.store_reply_text) desc limit ${othersMost}`.execute(trx);
    return rows.rows.map((row) => ({
      kind: 'placement',
      id: row.id,
      text: row.text,
      venue_id: null,
      place: 'a review',
      at: row.at,
      embedding: null,
      review_id: row.id,
    }));
  }
  if (given.is_mail) {
    if (given.person_id === null) return [];
    const rows = await sql<{ id: string; text: string; at: Date; place: string }>`
      select m.id, m.body as text, m.sent_at as at, coalesce(nullif(p.name, ''), p.email, 'this person') as place
        from sequence_messages m
        join sequence_enrollments e on e.id = m.enrollment_id
        join lead_people p on p.id = e.lead_person_id
       where e.lead_person_id = ${given.person_id} and m.sent_at is not null and m.state = 'sent'
      union all
      select dv.id, coalesce(dv.body, ''), d.sent_at, coalesce(nullif(p.name, ''), p.email, 'this person')
        from drafts d
        join lateral (select * from draft_versions v where v.draft_id = d.id order by v.version desc limit 1) dv on true
        join lead_people p on p.id = d.lead_person_id
       where d.lead_person_id = ${given.person_id} and d.state = 'sent' and d.id is distinct from ${given.draft_id}
       order by at desc limit ${othersMost}`.execute(trx);
    return rows.rows.map((row) => ({ ...row, kind: 'message', venue_id: null, embedding: null }));
  }
  const since = new Date(given.now.getTime() - checkThresholds.near_duplicate_placement_days * day);
  const stores = [...listed, 'email'];
  const rows = await sql<{
    kind: 'draft' | 'placement';
    id: string;
    text: string;
    venue_id: string;
    place: string;
    at: Date;
    embedding: string | null;
    embedding_model: string | null;
  }>`
    select * from (
      select 'draft' as kind, d.id, ${textOf('dv')} as text, d.venue_id, v.name as place, dv.created_at as at,
             dv.embedding::text as embedding, dv.embedding_model, ${alike(textOf('dv'))} as alike, ${apart} as apart
        from drafts d
        join lateral (select * from draft_versions one where one.draft_id = d.id order by one.version desc limit 1) dv on true
        join venues v on v.id = d.venue_id
       where d.state in ('drafting', 'flagged', 'ready', 'waiting_approval', 'approved', 'stale')
         and d.id is distinct from ${given.draft_id} and dv.brief is null and d.mailbox_id is null
         and v.network not in (${sql.join(stores)})
      union all
      select 'placement', p.id, coalesce(p.live_text, ${textOf('dv')}), p.venue_id, v.name, p.posted_at,
             dv.embedding::text, dv.embedding_model,
             ${alike(sql<string>`coalesce(p.live_text, ${textOf('dv')})`)}, ${apart}
        from placements p
        join venues v on v.id = p.venue_id
        left join draft_versions dv on dv.id = p.draft_version_id
       where p.posted_at > ${since} and coalesce(p.live_text, ${textOf('dv')}, '') <> ''
         and dv.draft_id is distinct from ${given.draft_id}
         and v.network not in (${sql.join(stores)})
    ) other
    where other.alike >= ${nearEnough} or other.apart <= ${closest}
    order by greatest(other.alike, 1 - other.apart) desc, other.id limit ${othersMost}`.execute(trx);
  return rows.rows.map(
    ({ embedding: held, embedding_model, kind, id, text: words, venue_id, place, at }) => ({
      kind,
      id,
      text: words,
      venue_id,
      place,
      at,
      embedding: vectorOf(held, embedding_model),
    }),
  );
}

/* ------------------------------------------------------------------------------- store, site, mail */

const escapeRegex = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

async function readStore(
  trx: Trx,
  given: {
    store: string;
    venue_id: string;
    product_id: string;
    draft_id: string | null;
    locale?: string | null;
    product_source_id?: string | null;
    now: Date;
  },
): Promise<StoreInput> {
  const review =
    given.draft_id === null
      ? undefined
      : await trx
          .selectFrom('store_reviews')
          .where('draft_id', '=', given.draft_id)
          .select(['id', 'written_at', 'changed_at', 'body', 'product_source_id', 'language'])
          .executeTakeFirst();
  const locale = given.locale ?? review?.language ?? null;
  const productSourceId = given.product_source_id ?? review?.product_source_id ?? null;
  const listing = await trx
    .selectFrom('store_listings')
    .where('product_id', '=', given.product_id)
    .where('store', '=', given.store)
    .$if(locale !== null, (query) => query.where('locale', '=', locale ?? ''))
    .$if(productSourceId !== null, (query) => query.where('product_source_id', '=', productSourceId ?? ''))
    .orderBy('read_at', 'desc')
    .select('fields')
    .executeTakeFirst();
  const category = z.object({ category: z.string() }).safeParse(listing?.fields);
  const changes = await trx
    .selectFrom('placements as p')
    .leftJoin('draft_versions as dv', (join) =>
      join.onRef('dv.org_id', '=', 'p.org_id').onRef('dv.id', '=', 'p.draft_version_id'),
    )
    .leftJoin('drafts as d', (join) =>
      join.onRef('d.org_id', '=', 'dv.org_id').onRef('d.id', '=', 'dv.draft_id'),
    )
    .leftJoin('tasks as t', (join) => join.onRef('t.org_id', '=', 'p.org_id').onRef('t.id', '=', 'p.task_id'))
    .leftJoin('store_listings as sl', (join) =>
      join
        .onRef('sl.org_id', '=', 'p.org_id')
        .on('t.record_kind', '=', 'store_listing')
        .onRef('sl.id', '=', 't.record_id'),
    )
    .where('p.venue_id', '=', given.venue_id)
    .where('p.product_id', '=', given.product_id)
    .where('p.state', 'not in', ['removed', 'not_found'])
    .where('p.posted_at', '>', new Date(given.now.getTime() - 366 * day))
    .where(({ not, exists, selectFrom }) =>
      not(exists(selectFrom('store_reviews as r').whereRef('r.placement_id', '=', 'p.id').select('r.id'))),
    )
    .where((eb) =>
      eb.or([
        eb('d.text_kind', '=', 'listing_change'),
        eb('t.kind', 'in', ['stores.listing_change', 'stores.listing_locale']),
      ]),
    )
    .$if(locale !== null, (query) =>
      query.where((eb) =>
        eb.or([
          eb('sl.locale', '=', locale ?? ''),
          eb(sql<string>`d.fields ->> 'locale'`, '=', locale ?? ''),
          eb('d.language', '=', locale ?? ''),
          eb('dv.language', '=', locale ?? ''),
        ]),
      ),
    )
    .$if(productSourceId !== null, (query) =>
      query.where((eb) =>
        eb.or([
          eb('sl.product_source_id', '=', productSourceId ?? ''),
          eb(sql<string>`d.fields ->> 'product_source_id'`, '=', productSourceId ?? ''),
          eb(sql<string>`d.fields ->> 'source_id'`, '=', productSourceId ?? ''),
        ]),
      ),
    )
    .select('p.posted_at')
    .execute();
  return {
    store: given.store,
    category: category.success ? category.data.category : null,
    review:
      review === undefined
        ? null
        : { id: review.id, posted_at: review.changed_at ?? review.written_at, text: review.body },
    last_change_at: changes.map(({ posted_at }) => posted_at),
  };
}

async function countOpenPullRequestsOn(trx: Trx, repo: string, draftId: string | null): Promise<number> {
  const anchored = `^https?://(?:www\\.)?github\\.com/${escapeRegex(repo.toLowerCase())}/pull/`;
  const open = await trx
    .selectFrom('placements as p')
    .where('p.route', '=', 'pull_request')
    .where('p.pr_state', '=', 'open')
    .where(sql<boolean>`lower(p.url) ~ ${anchored}`)
    .select(({ fn }) => fn.countAll<string>().as('open'))
    .executeTakeFirstOrThrow();
  const queued = await trx
    .selectFrom('drafts as d')
    .innerJoin('product_sources as s', (join) =>
      join.onRef('s.org_id', '=', 'd.org_id').onRef('s.id', '=', 'd.repository_source_id'),
    )
    .where('d.route', '=', 'pull_request')
    .where('d.repository_state', '=', 'queued')
    .$if(draftId !== null, (query) => query.where('d.id', '<>', draftId ?? ''))
    .where((eb) => eb(eb.fn('lower', ['s.repository']), '=', repo.toLowerCase()))
    .select(({ fn }) => fn.countAll<string>().as('queued'))
    .executeTakeFirstOrThrow();
  return Number(open.open) + Number(queued.queued);
}

async function readSite(
  trx: Trx,
  given: {
    product_id: string;
    draft_id: string | null;
    draft_fields: unknown;
    files: readonly ChangedFile[];
  },
): Promise<SiteInput> {
  const repositories = await trx
    .selectFrom('product_sources')
    .where('product_id', '=', given.product_id)
    .where('kind', '=', 'repository')
    .where('removed_at', 'is', null)
    .select(['repository', 'pr_paths'])
    .orderBy('created_at')
    .execute();
  const named = z.object({ repository: z.string() }).safeParse(given.draft_fields);
  const candidates = named.success
    ? repositories.filter(({ repository }) => repository === named.data.repository)
    : repositories;
  // With several repositories and none named, only a folder that is agreed in all of them is safe.
  const [first, ...rest] = candidates;
  const paths = (first?.pr_paths ?? []).filter((path) =>
    rest.every(({ pr_paths }) => pr_paths.includes(path)),
  );
  const repository = rest.length === 0 ? (first?.repository ?? null) : null;
  const reposToCount =
    repository !== null
      ? [repository]
      : candidates.map(({ repository: repo }) => repo).filter((repo): repo is string => repo !== null);
  let openPullRequests = 0;
  for (const repo of reposToCount) {
    openPullRequests = Math.max(openPullRequests, await countOpenPullRequestsOn(trx, repo, given.draft_id));
  }
  const setIds = [...new Set(given.files.map(({ page_set_id }) => page_set_id).filter((id) => id != null))];
  const sets =
    setIds.length === 0
      ? []
      : await trx
          .selectFrom('page_sets')
          .where('id', 'in', setIds)
          .select(['id', 'dataset_source'])
          .execute();
  const filePaths = given.files.map(({ path }) => path);
  const tools =
    filePaths.length === 0
      ? []
      : await trx
          .selectFrom('audit_findings as f')
          .innerJoin('site_pages as p', 'p.id', 'f.page_id')
          .where('p.product_id', '=', given.product_id)
          .where('p.repo_path', 'in', filePaths)
          .where('f.check', '=', 'tool_works')
          .orderBy('f.created_at')
          .select(['p.repo_path', 'f.result'])
          .execute();
  return {
    pr_paths: paths,
    repository,
    open_pull_requests: openPullRequests,
    page_sets: sets,
    // The newest finding for a page stands.
    tool_results: Object.fromEntries(
      tools.map(({ repo_path, result }) => [repo_path ?? '', result as SiteInput['tool_results'][string]]),
    ),
  };
}

const enrolled = ['scheduled', 'waiting', 'held'] as const;

/**
 * The address of another mailbox of the organization that wrote to this address before, whichever lead the
 * person stands at. One mailbox per person, ever (23 section 17).
 */
async function otherMailbox(trx: Trx, email: string | null, mailboxId: string | null) {
  if (email === null || mailboxId === null) return null;
  const { rows } = await sql<{ address: string }>`
    with same as (select id from lead_people where email = ${email}::citext),
         wrote as (
           select t.mailbox_id, t.created_at as at from mail_threads t join same on same.id = t.lead_person_id
           union all
           select s.mailbox_id, m.sent_at from sequence_messages m
             join sequence_enrollments e on e.id = m.enrollment_id
             join same on same.id = e.lead_person_id
             join sequences s on s.id = m.sequence_id
            where m.sent_at is not null
           union all
           select d.mailbox_id, d.sent_at from drafts d join same on same.id = d.lead_person_id
            where d.state = 'sent')
    select b.address::text as address from wrote join mailboxes b on b.id = wrote.mailbox_id
     where wrote.mailbox_id <> ${mailboxId} order by wrote.at desc nulls last limit 1`.execute(trx);
  return rows[0]?.address ?? null;
}

async function readPeople(
  trx: Trx,
  given: {
    lead_id: string;
    person_id: string | null;
    mailbox_id: string | null;
    except_sequence: string | null;
  },
) {
  const { person_id: personId, except_sequence: exceptSequence } = given;
  const people = await trx
    .selectFrom('lead_people as p')
    .where('p.lead_id', '=', given.lead_id)
    .where('p.removed_at', 'is', null)
    .select((eb) => [
      'p.id',
      'p.name',
      'p.email',
      'p.last_written_at',
      eb
        .selectFrom('sequence_enrollments as e')
        .innerJoin('sequences as s', 's.id', 'e.sequence_id')
        .whereRef('e.lead_person_id', '=', 'p.id')
        .where('e.state', 'in', enrolled)
        .$if(exceptSequence !== null, (query) => query.where('s.id', '<>', exceptSequence ?? ''))
        .select('s.name')
        .orderBy('e.created_at')
        .limit(1)
        .as('active_sequence'),
    ])
    .orderBy('p.id')
    .execute();
  const person = people.find(({ id }) => id === personId);
  return {
    person:
      person === undefined
        ? null
        : {
            id: person.id,
            name: person.name,
            email: person.email ?? '',
            last_written_at: person.last_written_at,
            active_sequence: person.active_sequence,
            other_mailbox: await otherMailbox(trx, person.email, given.mailbox_id),
          },
    others: people
      .filter(
        ({ id, last_written_at, active_sequence }) =>
          id !== personId && (last_written_at !== null || active_sequence !== null),
      )
      .map(({ id, name }) => ({ id, name })),
  };
}

async function readMailbox(trx: Trx, id: string, orgId: string, now: Date) {
  const row = await trx.selectFrom('mailboxes').where('id', '=', id).selectAll().executeTakeFirst();
  if (row === undefined) throw new SubjectMissing('mailbox');
  const organization = await trx
    .selectFrom('organizations')
    .where('id', '=', orgId)
    .select(['name', 'time_zone'])
    .executeTakeFirstOrThrow();
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: organization.time_zone }).format(now);
  const health = await trx
    .selectFrom('mail_health')
    .where('mailbox_id', '=', id)
    .where('day', '=', today)
    .select(['planned', 'sent'])
    .executeTakeFirst();
  const ofPlan = (await planLimit(trx, orgId, 'emails_a_day')) ?? row.cap_today;
  return {
    sender_name: row.sender_name,
    org_name: organization.name,
    mailbox: {
      cap_today: Math.min(row.cap_today, ofPlan),
      planned_today: Math.max(health?.planned ?? 0, health?.sent ?? 0),
    },
  };
}

/** The opt-out link in each of the texts that has one: an address whose token is stored, and no other that looks so. */
async function optOutLinks(trx: Trx, bodies: readonly string[]): Promise<ReadonlyMap<string, string>> {
  const found = bodies.flatMap((body) =>
    [...body.matchAll(/https?:\/\/[^\s/]+\/u\/([\w-]+)/g)].map(([link, token = '']) => ({
      body,
      link,
      hash: createHash('sha256').update(token).digest(),
    })),
  );
  if (found.length === 0) return new Map();
  const known = await trx
    .selectFrom('opt_out_tokens')
    .select('token_hash')
    .where(
      'token_hash',
      'in',
      found.map(({ hash }) => hash),
    )
    .execute();
  const held = new Set(known.map(({ token_hash }) => token_hash.toString('hex')));
  return new Map(
    found.filter(({ hash }) => held.has(hash.toString('hex'))).map(({ body, link }) => [body, link]),
  );
}

async function readMail(trx: Trx, subject: Subject, orgId: string, now: Date): Promise<MailInput> {
  const thread =
    subject.mail_thread_id === null
      ? undefined
      : await trx
          .selectFrom('mail_threads as t')
          .where('t.id', '=', subject.mail_thread_id)
          .select((eb) => [
            't.lead_id',
            't.lead_person_id',
            't.mailbox_id',
            't.subject',
            eb
              .selectFrom('mail_messages as m')
              .whereRef('m.thread_id', '=', 't.id')
              .where('m.direction', '=', 'inbound')
              .select(({ fn }) => fn.countAll<string>().as('count'))
              .as('received'),
          ])
          .executeTakeFirst();
  if (subject.mail_thread_id !== null && thread === undefined) throw new SubjectMissing('mail thread');
  const personId = subject.lead_person_id ?? thread?.lead_person_id ?? null;
  const person =
    personId === null
      ? undefined
      : await trx.selectFrom('lead_people').where('id', '=', personId).select('lead_id').executeTakeFirst();
  const leadId = thread?.lead_id ?? person?.lead_id ?? null;
  const lead =
    leadId === null
      ? undefined
      : await trx
          .selectFrom('leads')
          .where('id', '=', leadId)
          .select(['id', 'name', 'kind', 'editor_type'])
          .executeTakeFirst();
  const mailboxId = subject.mailbox_id ?? thread?.mailbox_id ?? null;
  const from = mailboxId === null ? null : await readMailbox(trx, mailboxId, orgId, now);
  const people =
    lead === undefined
      ? { person: null, others: [] }
      : await readPeople(trx, {
          lead_id: lead.id,
          person_id: personId,
          mailbox_id: mailboxId,
          except_sequence: null,
        });
  const isAnswer = thread !== undefined && Number(thread.received ?? 0) > 0;
  return {
    kind: isAnswer ? 'answer' : 'note',
    position: thread === undefined ? 1 : 2,
    wait_days: null,
    subject: subject.title === '' ? (thread?.subject ?? null) : subject.title,
    sender_name: from?.sender_name ?? '',
    org_name: from?.org_name ?? '',
    lead: lead ?? null,
    person: people.person,
    others_at_lead: people.others,
    // A note's line is part of its text and stands in no record.
    opt_out_line: null,
    opt_out_link: (await optOutLinks(trx, [subject.body ?? ''])).get(subject.body ?? '') ?? null,
    attachments: subject.asset_ids.length,
    mailbox: from?.mailbox ?? null,
    variable_lines: [],
  };
}

/* ------------------------------------------------------------------------------------- the whole */

/** The work that is a pull request to somebody else's repository, where the product's own folders say nothing. */
const elsewhere = new Set(['oss.list_submission']);

function surfaceOf(
  subject: Subject,
  network: string,
  given: { task_kind: string | null; is_review: boolean },
): Surface {
  if (subject.mailbox_id !== null || subject.mail_thread_id !== null || network === 'email') return 'mail';
  if (listed.has(network))
    return given.is_review || subject.text_kind === 'review_reply' ? 'store_reply' : 'store';
  return subject.change_set !== null && !elsewhere.has(given.task_kind ?? '') ? 'site' : 'post';
}

const wordsIn = (value: unknown): string[] =>
  typeof value === 'string'
    ? [value]
    : Array.isArray(value)
      ? value.filter((one) => typeof one === 'string')
      : [];

export interface LoadOptions {
  readonly orgId: string;
  readonly now: Date;
}

export async function loadInput(
  trx: Trx,
  subject: Subject,
  { orgId, now }: LoadOptions,
): Promise<CheckInput> {
  const notes = createNotes();
  const everyText: GuardrailCheckKey[] = [
    'fact_sheet',
    'never_say',
    'mechanical',
    'near_duplicate',
    'reviewer',
  ];
  const product = await trx
    .selectFrom('products')
    .where('id', '=', subject.product_id)
    .select(['id', 'name'])
    .executeTakeFirst();
  if (product === undefined) throw new SubjectMissing('product');
  const { venue, network_id } = await readVenue(trx, subject.venue_id, notes);
  const fields = notes.read(
    z.record(z.string(), z.unknown()).nullable(),
    subject.fields,
    'The fields of this text',
    everyText,
    null,
  );
  const files = notes.read(
    z.array(changedFileShape).nullable(),
    subject.change_set,
    'The files of this change',
    everyText,
    null,
  );
  const cited = notes.read(
    z.array(citedFactShape),
    subject.facts_used,
    'The facts this text cites',
    ['fact_sheet'],
    [],
  );
  const draftFields = z.record(z.string(), z.unknown()).safeParse(subject.draft_fields ?? {});
  const task =
    subject.task_id === null
      ? undefined
      : await trx
          .selectFrom('tasks as t')
          .leftJoin('opportunities as o', 'o.id', 't.opportunity_id')
          .where('t.id', '=', subject.task_id)
          .select(['t.kind', 't.record_kind', 't.record_id', 'o.origin'])
          .executeTakeFirst();
  const campaign =
    subject.campaign_id === null
      ? undefined
      : await trx
          .selectFrom('campaigns')
          .where('id', '=', subject.campaign_id)
          .select('kind')
          .executeTakeFirst();
  const link =
    subject.link_id === null
      ? undefined
      : await trx
          .selectFrom('links')
          .where('id', '=', subject.link_id)
          .select(['url', 'destination'])
          .executeTakeFirst();
  const thread =
    subject.answers_url === null
      ? undefined
      : await trx
          .selectFrom('placements')
          .where('url', '=', subject.answers_url)
          .where('is_shared_url', '=', false)
          .select('id')
          .executeTakeFirst();
  const review =
    subject.draft_id === null
      ? undefined
      : await trx
          .selectFrom('store_reviews')
          .where('draft_id', '=', subject.draft_id)
          .select('id')
          .executeTakeFirst();
  const isReply = subject.answers_url !== null;
  const inOwnChannelThread =
    isReply && subject.answers_url !== null && venue.own_channel_tier != null
      ? await isInOwnChannelThread(trx, orgId, { url: subject.answers_url, account_id: subject.account_id })
      : false;
  const surface = surfaceOf(subject, venue.network, {
    task_kind: task?.kind ?? null,
    is_review: review !== undefined,
  });
  const override = await readOverride(
    trx,
    {
      venue_id: venue.id,
      network: venue.network,
      network_id,
      account_id: subject.account_id,
      is_reply: isReply,
      route: subject.route,
    },
    notes,
  );
  const account = await readAccount(trx, subject.account_id, venue.id, notes);
  const text = [
    subject.title,
    subject.body ?? '',
    ...Object.values(fields ?? {}).flatMap(wordsIn),
    ...(files ?? []).map(({ after }) => after ?? ''),
  ].join('\n');
  const mail = surface === 'mail' ? await readMail(trx, subject, orgId, now) : null;
  const storeMeta = z
    .object({
      locale: z.string().min(1).optional(),
      product_source_id: z.string().min(1).optional(),
      source_id: z.string().min(1).optional(),
    })
    .safeParse(subject.draft_fields ?? {});
  const taskListing =
    (surface === 'store' || surface === 'store_reply') &&
    task?.record_kind === 'store_listing' &&
    task.record_id !== null
      ? await trx
          .selectFrom('store_listings')
          .where('id', '=', task.record_id)
          .select(['locale', 'product_source_id'])
          .executeTakeFirst()
      : undefined;
  const storeLocale =
    (storeMeta.success ? storeMeta.data.locale : undefined) ??
    taskListing?.locale ??
    subject.draft_language ??
    subject.language ??
    null;
  const storeSourceId =
    (storeMeta.success ? (storeMeta.data.product_source_id ?? storeMeta.data.source_id) : undefined) ??
    taskListing?.product_source_id ??
    null;
  const store =
    surface === 'store' || surface === 'store_reply'
      ? await readStore(trx, {
          store: venue.network,
          venue_id: venue.id,
          product_id: product.id,
          draft_id: subject.draft_id,
          locale: storeLocale,
          product_source_id: storeSourceId,
          now,
        })
      : null;
  const site =
    surface === 'site'
      ? await readSite(trx, {
          product_id: product.id,
          draft_id: subject.draft_id,
          draft_fields: subject.draft_fields,
          files: files ?? [],
        })
      : null;
  const earlier =
    subject.draft_id === null
      ? []
      : await trx
          .selectFrom('draft_versions as dv')
          .where('dv.draft_id', '=', subject.draft_id)
          .where('dv.brief', 'is', null)
          .$if(subject.version !== null, (query) => query.where('dv.version', '<>', subject.version ?? 0))
          .orderBy('dv.version')
          .select(['dv.version', 'dv.author_kind', textOf('dv').as('text')])
          .execute();
  const assets =
    subject.asset_ids.length === 0
      ? []
      : await trx
          .selectFrom('assets as a')
          .leftJoin('guardrail_checks as c', (join) =>
            join.onRef('c.asset_id', '=', 'a.id').on('c.check_key', '=', 'demo_data'),
          )
          .where('a.id', 'in', [...subject.asset_ids])
          .select(['a.id', 'a.kind', 'a.store', 'a.demo_check_result', 'c.evidence'])
          .execute();
  const leadFactIds = cited.map(({ lead_fact_id }) => lead_fact_id).filter((id) => id != null);
  const leadId = mail?.lead?.id ?? null;
  const leadFacts =
    leadFactIds.length === 0 && leadId === null
      ? []
      : await trx
          .selectFrom('lead_facts')
          .where((eb) =>
            eb.or([
              ...(leadFactIds.length > 0 ? [eb('id', 'in', leadFactIds)] : []),
              ...(leadId === null ? [] : [eb('lead_id', '=', leadId)]),
            ]),
          )
          .select(['id', 'lead_id', 'claim', 'removed_at'])
          .orderBy('created_at')
          .orderBy('id')
          .execute();
  // The windows of the place decide how far back the placements are read: Lobsters counts a year.
  const windows = [
    30,
    venue.pacing.community?.days ?? 14,
    venue.pacing.share_window_days ?? 0,
    override.pacing?.community?.days ?? 0,
  ];
  const days = Math.max(...windows) * 2;

  return {
    now,
    surface,
    draft: {
      id: subject.draft_id,
      kind: subject.kind,
      route: subject.route as PostingRoute | null,
      text_kind: subject.text_kind,
      title: subject.title,
      language: subject.draft_language,
      is_reply: isReply,
      in_own_thread: thread !== undefined || task?.origin === 'own' || task?.origin === 'reply',
      in_own_channel_thread: inOwnChannelThread,
      is_launch: campaign?.kind === 'launch',
      tags: draftFields.success
        ? [...wordsIn(draftFields.data.tags), ...wordsIn(draftFields.data.flair)]
        : [],
      link: link ?? null,
    },
    version: {
      id: subject.version_id,
      body: subject.body,
      fields,
      change_set: files,
      language: subject.language,
      has_disclosure: subject.has_disclosure,
      cited: cited.map(({ claim, fact_id, lead_fact_id }) => ({
        claim,
        fact_id: fact_id ?? null,
        lead_fact_id: lead_fact_id ?? null,
      })),
      author: subject.author,
      author_provider: subject.author_provider,
      // An asset that is not there any more is one that nobody checked.
      assets: subject.asset_ids.map((id) => {
        const asset = assets.find((one) => one.id === id);
        const words = z.object({ words: z.string() }).safeParse(asset?.evidence);
        const result = asset?.demo_check_result;
        return {
          id,
          kind: asset?.kind ?? 'file',
          demo_check: result === 'pass' || result === 'fail' ? result : 'unchecked',
          words: words.success ? words.data.words : null,
          store: asset?.store ?? null,
        };
      }),
    },
    earlier: earlier.map((one) => ({
      version: one.version,
      author: one.author_kind as AuthorKind,
      text: one.text,
    })),
    product,
    ...(await readOwnAddresses(trx, product.id, text)),
    venue,
    override,
    account,
    facts: await readFacts(
      trx,
      product.id,
      cited.map(({ fact_id }) => fact_id).filter((id) => id != null),
    ),
    lead_facts: leadFacts.map(({ removed_at, ...fact }) => ({ ...fact, is_removed: removed_at !== null })),
    never_say: await readNeverSay(trx, product.id),
    names: await readNames(trx, product.id),
    trademarks: await readTrademarks(trx, notes),
    customers: await customers(trx),
    placements:
      surface === 'post'
        ? await readPlacements(trx, { venue_id: venue.id, account_id: subject.account_id, now, days })
        : [],
    others:
      surface === 'store' || subject.kind === 'brief'
        ? []
        : await nearTexts(trx, {
            now,
            text,
            draft_id: subject.draft_id,
            embedding: subject.embedding,
            person_id: mail?.person?.id ?? null,
            is_mail: surface === 'mail',
            store: surface === 'store_reply' ? venue.network : null,
          }),
    mail,
    store,
    site,
    embedding: subject.embedding,
    unreadable: notes.unreadable,
  };
}

/* -------------------------------------------------------------------------------------- sequences */

export interface SequenceTexts {
  readonly sequence: SequencePlan & { readonly id: string; readonly name: string };
  /** The line written for each person, compared with one another. */
  readonly lines: readonly VariableLine[];
  readonly messages: readonly { id: string; enrollment_id: string; position: number; input: CheckInput }[];
}

interface WrittenLine {
  body: string;
  variable_line: string | null;
  line_author_kind: string;
  line_author_provider: string | null;
  suggested_line: string | null;
}
interface WrittenStep {
  body: string;
  author_kind: string;
  author_provider: string | null;
  suggested_body: string | null;
}

/** A message is a person's own words only when a person wrote its step and the line for this one reader. */
function authorOf(row: WrittenLine, step: WrittenStep | undefined) {
  const line = row.variable_line === null ? null : (row.line_author_kind as AuthorKind);
  const body = (step?.author_kind ?? 'platform_agent') as AuthorKind;
  return {
    author: body === 'person' && line !== null ? line : body,
    author_provider: step?.author_provider ?? null,
    line_provider: line === null ? null : row.line_author_provider,
    // Its steps cite no facts of the product, so what they claim is read against the whole sheet.
    cites_no_facts: true,
  };
}

/** What an agent had suggested, each beside the part of the message that was written over it. */
function suggestionsOf(row: WrittenLine, step: WrittenStep | undefined): CheckInput['earlier'] {
  const parts = [
    { text: step?.suggested_body ?? '', over: step?.body || row.body },
    { text: row.suggested_line ?? '', over: row.variable_line ?? '' },
  ];
  return parts
    .filter(({ text, over }) => text !== '' && over !== '')
    .map((part) => ({ ...part, version: 1, author: 'platform_agent' as const }));
}

const kindOfRow = (row: { lead_kind: string; editor_type: string | null }) => ({
  kind: row.lead_kind,
  editor_type: row.editor_type,
});

/** One plan is laid for all of its people, so it keeps to the strictest of what they allow. */
const strictestPace = (paces: readonly MessagePace[]): MessagePace =>
  paces.reduce((held, one) =>
    stricterPace(held, one.days_between === null ? { messages_most: one.messages_most } : one),
  );

/**
 * Every message of a sequence as a text to check. The place is the entry for its kind of lead under the
 * network `email`. The records that all of them share are read once.
 */
export async function loadSequence(
  trx: Trx,
  sequenceId: string,
  options: LoadOptions,
): Promise<SequenceTexts> {
  const { orgId, now } = options;
  const sequence = await trx
    .selectFrom('sequences')
    .where('id', '=', sequenceId)
    .selectAll()
    .executeTakeFirst();
  if (sequence === undefined) throw new SubjectMissing('sequence');
  const venues = await trx
    .selectFrom('venues')
    .where('network', '=', 'email')
    .where((eb) => eb.or([eb('community', '=', sequence.lead_kind), eb('community', 'is', null)]))
    .select(['id', 'community'])
    .execute();
  const venue = venues.find(({ community }) => community !== null) ?? venues[0];
  if (venue === undefined) throw new SubjectMissing('place');
  const rows = await trx
    .selectFrom('sequence_messages as m')
    .innerJoin('sequence_enrollments as e', 'e.id', 'm.enrollment_id')
    .innerJoin('leads as l', 'l.id', 'e.lead_id')
    .innerJoin('lead_people as p', 'p.id', 'e.lead_person_id')
    .leftJoin('lead_facts as f', 'f.id', 'm.lead_fact_id')
    .where('m.sequence_id', '=', sequenceId)
    .where('m.state', 'in', ['planned', 'retrying'])
    .orderBy('e.created_at')
    .orderBy('e.id')
    .orderBy('m.position')
    .select([
      'm.id',
      'm.enrollment_id',
      'm.position',
      'm.subject',
      'm.body',
      'm.variable_line',
      'm.line_author_kind',
      'm.line_author_provider',
      'm.suggested_line',
      'm.step_id',
      'm.lead_fact_id',
      'm.link_id',
      'e.lead_id',
      'e.lead_person_id',
      'p.name as person_name',
      'p.email',
      'l.name as lead_name',
      'l.kind as lead_kind',
      'l.editor_type',
      'f.claim',
    ])
    .execute();
  const steps = await trx
    .selectFrom('sequence_steps')
    .where('sequence_id', '=', sequenceId)
    .select(['id', 'position', 'body', 'wait_days', 'author_kind', 'author_provider', 'suggested_body'])
    .orderBy('position')
    .execute();
  const from = sequence.mailbox_id === null ? null : await readMailbox(trx, sequence.mailbox_id, orgId, now);
  const lines: VariableLine[] = rows
    .filter(({ variable_line, position }) => variable_line !== null && position === 1)
    .map((row) => ({
      person: row.person_name || (row.email ?? 'someone'),
      line: row.variable_line ?? '',
      lead_fact_id: row.lead_fact_id,
      claim: row.claim,
    }));
  const base = await loadInput(
    trx,
    {
      draft_id: null,
      version_id: null,
      version: null,
      product_id: sequence.product_id,
      venue_id: venue.id,
      account_id: null,
      mailbox_id: sequence.mailbox_id,
      campaign_id: sequence.campaign_id,
      task_id: null,
      route: null,
      kind: 'text',
      text_kind: null,
      title: '',
      answers_url: null,
      mail_thread_id: null,
      lead_person_id: null,
      link_id: null,
      draft_fields: null,
      draft_language: null,
      body: rows.map(({ body }) => body).join('\n'),
      fields: null,
      change_set: null,
      language: null,
      facts_used: [],
      has_disclosure: null,
      asset_ids: [],
      // Each message brings its own author below.
      author: 'platform_agent',
      author_provider: null,
      embedding: null,
    },
    options,
  );
  const links = await optOutLinks(
    trx,
    rows.map(({ body }) => body),
  );
  const leads = new Map<string, Awaited<ReturnType<typeof readPeople>>>();
  const messages: SequenceTexts['messages'][number][] = [];
  const leadFacts =
    rows.length === 0
      ? []
      : await trx
          .selectFrom('lead_facts')
          .where('lead_id', 'in', [...new Set(rows.map(({ lead_id }) => lead_id))])
          .select(['id', 'lead_id', 'claim', 'removed_at'])
          .execute();
  for (const row of rows) {
    const people =
      leads.get(row.enrollment_id) ??
      (await readPeople(trx, {
        lead_id: row.lead_id,
        person_id: row.lead_person_id,
        mailbox_id: sequence.mailbox_id,
        except_sequence: sequenceId,
      }));
    leads.set(row.enrollment_id, people);
    const link =
      row.link_id === null
        ? undefined
        : await trx
            .selectFrom('links')
            .where('id', '=', row.link_id)
            .select(['url', 'destination'])
            .executeTakeFirst();
    const step = steps.find(({ id }) => id === row.step_id);
    messages.push({
      id: row.id,
      enrollment_id: row.enrollment_id,
      position: row.position,
      input: {
        ...base,
        draft: { ...base.draft, title: row.subject ?? '', link: link ?? null },
        version: {
          ...base.version,
          ...authorOf(row, step),
          body: row.body,
          cited:
            row.lead_fact_id === null
              ? []
              : [
                  {
                    claim: row.variable_line ?? row.claim ?? '',
                    fact_id: null,
                    lead_fact_id: row.lead_fact_id,
                  },
                ],
        },
        earlier: suggestionsOf(row, step),
        lead_facts: leadFacts.map(({ removed_at, ...fact }) => ({
          ...fact,
          is_removed: removed_at !== null,
        })),
        others: await nearTexts(trx, {
          now,
          text: row.body,
          draft_id: null,
          embedding: null,
          person_id: row.lead_person_id,
          is_mail: true,
          store: null,
        }),
        mail: {
          kind: 'step',
          position: row.position,
          wait_days: step?.wait_days ?? null,
          subject: row.subject,
          sender_name: from?.sender_name ?? '',
          org_name: from?.org_name ?? '',
          lead: { id: row.lead_id, name: row.lead_name, kind: row.lead_kind, editor_type: row.editor_type },
          person: people.person,
          others_at_lead: people.others,
          opt_out_line: sequence.opt_out_line,
          opt_out_link: links.get(row.body) ?? null,
          attachments: 0,
          // The plan lays the messages on the days that have room, so today's cap says nothing here.
          mailbox: null,
          // The lines of all of them are compared once, by `checkSequence`.
          variable_lines: [],
        },
      },
    });
  }
  const byLead = new Map<string, Set<string>>();
  for (const row of rows)
    byLead.set(row.lead_id, (byLead.get(row.lead_id) ?? new Set()).add(row.lead_person_id));
  return {
    sequence: {
      id: sequence.id,
      name: sequence.name,
      people: new Set(rows.map(({ lead_person_id }) => lead_person_id)).size,
      waits: steps.map(({ wait_days }) => wait_days),
      cap_per_day: sequence.cap_per_day,
      mailbox_cap: from?.mailbox.cap_today ?? 0,
      people_by_lead: new Map([...byLead].map(([lead, people]) => [lead, people.size])),
      pace: strictestPace(
        (rows.length > 0 ? rows.map(kindOfRow) : [{ kind: sequence.lead_kind, editor_type: null }]).map(
          (lead) => paceFor(lead, [base.venue.pacing, base.override.pacing]),
        ),
      ),
      known_to_other_mailbox: [...leads.values()].flatMap(({ person }) =>
        person === null || person.other_mailbox === null ? [] : [person.name || person.email],
      ),
    },
    lines,
    messages,
  };
}
