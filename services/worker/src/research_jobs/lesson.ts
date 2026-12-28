/**
 * What leaves an organization of a lesson, and the plain check that it names nobody. Chapter 16 section 9: closed
 * lists and bands that code fills in, and one general sentence that code checks for every name, domain, handle and
 * fact of the organization, for digits and for quotes.
 */
import type { SharedLesson } from '@superseo/api-contract/ops/main/lesson';
import type { Trx } from '@superseo/db';
import { sql } from 'kysely';
import { plain, standsIn } from '../sampling_round_jobs/names.ts';
import { namesOfPath, tellingNames } from './names.ts';
import { type SharedLessonRecord, sharedLessonRecordSchema } from './shapes.ts';

const readings = {
  one: 'one_reading',
  two: 'two_readings',
  three_or_more: 'three_or_more_readings',
} as const;

/** The record in the platform's words. Null where a part is missing that no record goes without. */
export function recordOf(shared: SharedLesson, claim: string): SharedLessonRecord | null {
  const { held_for, relates_to, mechanism, ...rest } = shared;
  const read = sharedLessonRecordSchema.safeParse({
    ...rest,
    claim,
    // A lesson can rest on measured results with no check behind them.
    mechanism: mechanism ?? '',
    held_for: held_for === null ? null : readings[held_for],
    relates_to: relates_to?.knowledge_item_id ?? null,
  });
  return read.success ? read.data : null;
}

export interface Known {
  /** Of the organization, its products, people, accounts, leads and addresses. */
  readonly names: readonly string[];
  /** The places inside a network where it is, or was found. */
  readonly communities: readonly string[];
  readonly facts: readonly string[];
}

/** Everything by which somebody could know the organization, as it stands in its own records. */
export async function readNames(trx: Trx, orgId: string): Promise<Known> {
  const { rows: names } = await sql<{ name: string }>`
    select name from organizations where id = ${orgId}::uuid
    union select name from products where org_id = ${orgId}::uuid
    union select replace(key, '_', ' ') from products where org_id = ${orgId}::uuid
    union select spelling from name_rules where org_id = ${orgId}::uuid
    union select name from named_products where org_id = ${orgId}::uuid
    union select unnest(aliases) from named_products where org_id = ${orgId}::uuid
    union select url from product_sources where org_id = ${orgId}::uuid and url is not null
    union select repository from product_sources where org_id = ${orgId}::uuid and repository is not null
    union select store_item_id from product_sources where org_id = ${orgId}::uuid and store_item_id is not null
    union select url from venue_listings where org_id = ${orgId}::uuid and url is not null
    union select external_name from connections where org_id = ${orgId}::uuid and external_name is not null
    union select host from connections where org_id = ${orgId}::uuid and host <> ''
    union select handle from accounts where org_id = ${orgId}::uuid
    union select label from accounts where org_id = ${orgId}::uuid
    union select github_login from accounts where org_id = ${orgId}::uuid and github_login is not null
    union select address::text from mailboxes where org_id = ${orgId}::uuid
    union select domain::text from mailboxes where org_id = ${orgId}::uuid
    union select name from leads where org_id = ${orgId}::uuid
    union select domain::text from leads where org_id = ${orgId}::uuid and domain is not null
    union select name from lead_people where org_id = ${orgId}::uuid
    union select email::text from lead_people where org_id = ${orgId}::uuid and email is not null
    union select value from never_say where org_id = ${orgId}::uuid and state <> 'rejected'
    union select name from app.people_of_org()
    union select email::text from app.people_of_org()`.execute(trx);
  const { rows: facts } = await sql<{ statement: string }>`
    select statement from facts where org_id = ${orgId}::uuid and state in ('proposed', 'confirmed')`.execute(
    trx,
  );
  // The "communities" of mail are kinds of people, and those of the two stores are kinds of pages.
  const { rows: places } = await sql<{ name: string; community: string | null }>`
    select distinct v.name, v.community from venues v where not v.is_network
      and v.network not in ('email', 'app_store', 'google_play') and v.id in (
        select venue_id from product_venues where org_id = ${orgId}::uuid
        union select venue_id from placements where org_id = ${orgId}::uuid
        union select venue_id from opportunities where org_id = ${orgId}::uuid
        union select venue_id from listening_queries where org_id = ${orgId}::uuid
        union select venue_id from venue_listings where org_id = ${orgId}::uuid
        union select venue_id from org_venue_overrides where org_id = ${orgId}::uuid)`.execute(trx);
  const { rows: networks } = await sql<{ host: string }>`
    select distinct unnest(hosts) as host from venues where is_network`.execute(trx);
  const publicHosts = networks.map(({ host }) => host.toLowerCase().replace(/^www\./, ''));
  const telling = (all: readonly string[]) =>
    [...new Set(all)].filter((name) => plain(name).replace(/[^\p{L}\p{N}]/gu, '').length >= 2);
  return {
    names: telling(names.flatMap(({ name }) => tellingNames(name, publicHosts))),
    communities: telling(
      places.flatMap(({ name, community }) => [
        ...(community === null ? [] : [community, ...namesOfPath(community)]),
        // An entry that is not read yet is called by its community, and one of a list by its own name.
        ...namesOfPath(name),
      ]),
    ),
    facts: facts.map(({ statement }) => statement),
  };
}

const quotes = /["“”„«»‹›`]|(?:^|\s)['‘][^'’]+['’](?=[\s.,;:!?]|$)/u;
const address =
  /(?:https?:\/\/|www\.)\S|\S@\S|\b[a-z0-9-]+\.(?:com|net|org|io|dev|app|ai|co|eu|de|uk|us|info|me)\b/iu;
/** As networks write a community, a person and a channel: `r/name`, `u/name`, `@name`, `#name`. */
const handle = /(?<![\p{L}\p{N}/])[a-z]\/[\p{L}\p{N}_-]{2,}|(?<![\p{L}\p{N}])[@#][\p{L}\p{N}_]/iu;
/** So many words in a row of a fact sheet are the fact, and no way of speaking. */
const wordsOfFact = 5;

/** Why the sentence may not leave, or null. The reason names no part of what it found. */
export function whyNot(claim: string, { names, communities, facts }: Known): string | null {
  if (/\p{N}/u.test(claim)) return 'it holds a number';
  if (quotes.test(claim)) return 'it quotes something';
  if (address.test(claim)) return 'it holds an address';
  if (handle.test(claim) || communities.some((name) => standsIn(name, claim)))
    return 'it names a community or an account';
  if (names.some((name) => standsIn(name, claim))) return 'it holds a name of the organization';
  for (const fact of facts) {
    const words = plain(fact)
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim()
      .split(' ');
    if (words.length === 0 || words[0] === '') continue;
    const most = Math.min(wordsOfFact, words.length);
    // A statement of two words is no fact that a sentence could give away.
    if (words.length < 3) continue;
    for (let at = 0; at + most <= words.length; at += 1) {
      if (standsIn(words.slice(at, at + most).join(' '), claim)) return 'it repeats the fact sheet';
    }
  }
  return null;
}

/** Whether an admin of the organization lets lessons leave. Read again in the transaction in which one does. */
export async function isSharingOn(trx: Trx, orgId: string): Promise<boolean> {
  const row = await trx
    .selectFrom('org_settings')
    .select('share_lessons')
    .where('org_id', '=', orgId)
    .executeTakeFirst();
  return row?.share_lessons === true;
}
