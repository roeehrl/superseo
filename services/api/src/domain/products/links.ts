/** What the links of a new product say before anybody read them. Chapter 18a section 7.2. */
import { refuse } from '@superseo/api-contract/ops';
import type { ProductType } from '@superseo/api-contract/ops/main/product';
import type { RecognizedLink } from '@superseo/api-contract/ops/main/source';
import { sql } from 'kysely';
import type { WriteContext } from '../../context.ts';
import { recognizeLink } from '../sources/index.ts';

export interface LikelyType {
  readonly type: ProductType;
  readonly because: string;
}

/**
 * The type that the links point to, and null where they do not say. A store decides before a repository: an app
 * with public code is still found in its store.
 */
export function likelyType(links: readonly RecognizedLink[]): LikelyType | null {
  const inStore = (...stores: string[]) =>
    links.find(({ store }) => store !== null && stores.includes(store));
  const app = inStore('app_store', 'google_play');
  if (app !== undefined) return { type: 'store_app', because: `One link is a ${lower(app.what)}.` };
  const extension = inStore('chrome_web_store');
  if (extension !== undefined) {
    return { type: 'browser_extension', because: `One link is a ${lower(extension.what)}.` };
  }
  const code = links.find(({ kind }) => kind === 'repository');
  if (code !== undefined) return { type: 'open_source', because: `One link is a ${lower(code.what)}.` };
  return null;
}

/** "Listing in the App Store" inside a sentence. */
const lower = (words: string): string => `${words.charAt(0).toLowerCase()}${words.slice(1)}`;

const sameSource = (link: RecognizedLink): string => link.repository?.toLowerCase() ?? link.url;

/** The links of a registration, each once. One that is no public address refuses the whole, by its words. */
export function readLinks(given: readonly string[]): RecognizedLink[] {
  const links = new Map<string, RecognizedLink>();
  for (const text of given) {
    const link = recognizeLink(text);
    if (link === null) {
      throw refuse.invalid('links', `"${text.slice(0, 200)}" is no address of the public web.`);
    }
    if (!links.has(sameSource(link))) links.set(sameSource(link), link);
  }
  return [...links.values()];
}

const longestKey = 40;

/** `Codonic Pad 2` is `codonic-pad-2`. A name with no Latin letter and no digit has no key of its own. */
export function keyOfName(name: string): string {
  const key = name
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, longestKey)
    .replace(/^-+|-+$/g, '');
  return key === '' ? 'product' : key;
}

/** The first key that is free in the organization. Two registrations at once wait for each other. */
export async function freeKey(ctx: WriteContext, name: string): Promise<string> {
  const wanted = keyOfName(name);
  await sql`select pg_advisory_xact_lock(hashtextextended(${`product keys ${ctx.orgId}`}, 0))`.execute(
    ctx.trx,
  );
  const rows = await ctx.trx
    .selectFrom('products')
    .select('key')
    .where('org_id', '=', ctx.orgId)
    .where((eb) => eb.or([eb('key', '=', wanted), eb('key', 'like', `${wanted}-%`)]))
    .execute();
  const taken = new Set(rows.map(({ key }) => key));
  if (!taken.has(wanted)) return wanted;
  let n = 2;
  while (taken.has(`${wanted}-${n}`)) n += 1;
  return `${wanted}-${n}`;
}
