/**
 * What leaves an organization of a lesson, and the plain check that it names nobody. Chapter 16 section 9: closed
 * lists and bands that code fills in, and one general sentence that code checks for every name, domain, handle and
 * fact of the organization, for digits and for quotes.
 */
import type { SharedLesson } from '@superseo/api-contract/ops/main/lesson';
import type { Trx } from '@superseo/db';
import { sql } from 'kysely';
import { plain, standsIn } from '../sampling_round_jobs/names.ts';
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

/** Everything by which somebody could know the organization, as it stands in its own records. */
export async function readNames(trx: Trx, orgId: string): Promise<{ names: string[]; facts: string[] }> {
  const { rows: names } = await sql<{ name: string }>`
    select name from organizations where id = ${orgId}::uuid
    union select name from products where org_id = ${orgId}::uuid
    union select replace(key, '_', ' ') from products where org_id = ${orgId}::uuid
    union select spelling from name_rules where org_id = ${orgId}::uuid
    union select name from named_products where org_id = ${orgId}::uuid
    union select unnest(aliases) from named_products where org_id = ${orgId}::uuid
    union select url from product_sources where org_id = ${orgId}::uuid and url is not null
    union select handle from accounts where org_id = ${orgId}::uuid
    union select label from accounts where org_id = ${orgId}::uuid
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
  const partsOf = (name: string): string[] => {
    const at = name.includes('@') ? name.split('@') : [name];
    const host = URL.parse(name)?.hostname;
    const hosts = host === undefined || host === '' ? at : [...at, host];
    // `www.example.com` is known by `example` too.
    return hosts.flatMap((one) => {
      const site = /^(?:[\w-]+\.)*([\w-]+)\.[a-z]{2,}$/i.exec(one)?.[1];
      return site === undefined ? [one] : [one, site];
    });
  };
  return {
    names: [...new Set(names.flatMap(({ name }) => partsOf(name)))].filter(
      (name) => plain(name).replace(/[^\p{L}\p{N}]/gu, '').length >= 2,
    ),
    facts: facts.map(({ statement }) => statement),
  };
}

const quotes = /["“”„«»‹›`]|(?:^|\s)['‘][^'’]+['’](?=[\s.,;:!?]|$)/u;
const address =
  /(?:https?:\/\/|www\.)\S|\S@\S|\b[a-z0-9-]+\.(?:com|net|org|io|dev|app|ai|co|eu|de|uk|us|info|me)\b/iu;
/** So many words in a row of a fact sheet are the fact, and no way of speaking. */
const wordsOfFact = 5;

/** Why the sentence may not leave, or null. The reason names no part of what it found. */
export function whyNot(
  claim: string,
  { names, facts }: { names: readonly string[]; facts: readonly string[] },
) {
  if (/\p{N}/u.test(claim)) return 'it holds a number';
  if (quotes.test(claim)) return 'it quotes something';
  if (address.test(claim)) return 'it holds an address';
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
