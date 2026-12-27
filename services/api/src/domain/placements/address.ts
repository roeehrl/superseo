/** The address of a post: as it is kept, and as two spellings of one are told to be the same. */
import { refuse } from '@superseo/api-contract/ops';
import { sql } from 'kysely';
import type { WriteContext } from '../../context.ts';

/** `utm_...` came with the link that somebody opened, and is no part of the address of a post. */
export function postAddress(given: string): URL {
  const url = new URL(given);
  if (url.username !== '' || url.password !== '')
    throw refuse.invalid('url', 'Give the public address, with no name and no password in it.');
  for (const name of [...url.searchParams.keys()]) if (/^utm_/i.test(name)) url.searchParams.delete(name);
  return url;
}

/**
 * What stands after the `#` names a post of its own where it is the number of a comment or an answer
 * (`#issuecomment-41`, `#c1`, `#1234`), or the page itself (`#/t/14`). Elsewhere it is a place on the page.
 */
const namesPost =
  /^#(?:[/!].+|\d+|(?:c|p|r)[-_]?\d+|.*(?:comment|reply|answer|post|review|message|discussion_r)[-_]?\d+)$/i;

/** One key for every spelling: https, no `www.`, no slash at the end, and no place on the page. */
export function addressKey(url: URL): string {
  const host = url.host.replace(/^www\./, '');
  const path = url.pathname.replace(/\/+$/, '');
  return `${host}${path}${url.search}${namesPost.test(url.hash) ? url.hash : ''}`;
}

/** Refuses an address that a placement has, in whichever spelling. Two calls at once take turns. */
export async function assertNew(ctx: WriteContext, url: URL): Promise<void> {
  const key = addressKey(url);
  await sql`select pg_advisory_xact_lock(hashtextextended(${`placement ${ctx.orgId} ${key}`}, 0))`.execute(
    ctx.trx,
  );
  const host = url.host.replace(/^www\./, '');
  const path = url.pathname.replace(/\/+$/, '');
  const spellings = ['https://', 'https://www.', 'http://', 'http://www.'].flatMap((start) =>
    ['', '/'].map((end) => `${start}${host}${path}${end}${url.search}`),
  );
  const { rows } = await sql<{ url: string }>`
    select url from placements
    where org_id = ${ctx.orgId} and not is_shared_url and split_part(url, '#', 1) = any(${spellings}::text[])`.execute(
    ctx.trx,
  );
  if (rows.some((row) => addressKey(postAddress(row.url)) === key))
    throw refuse.state('recorded', 'This address is a placement already.', 'placement.list');
}
