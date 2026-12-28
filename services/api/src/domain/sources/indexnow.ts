/** Telling the IndexNow engines which addresses a change touched. Chapter 09 section 4. */
import { json, type Placements } from '@superseo/db';
import { type Selectable, sql } from 'kysely';
import { z } from 'zod';
import { changesOf } from './pull-requests.ts';
import type { At, JobAt } from './repository.ts';
import type { Source } from './store.ts';

/** No address is sent again within ten minutes. */
export const pauseMs = 10 * 60_000;

const webAddress = (url: string | null | undefined): URL | null =>
  url != null && /^https?:/i.test(url) && URL.canParse(url) ? new URL(url) : null;

/** The addresses that a change made, changed or removed: those its files name, and the pages they are built from. */
export async function touchedBy(
  { trx, orgId }: At,
  placement: Pick<Selectable<Placements>, 'draft_version_id' | 'product_id'>,
): Promise<URL[]> {
  if (placement.draft_version_id === null || placement.product_id === null) return [];
  const version = await trx
    .selectFrom('draft_versions')
    .select('change_set')
    .where('org_id', '=', orgId)
    .where('id', '=', placement.draft_version_id)
    .executeTakeFirst();
  const files = changesOf(version);
  if (files.length === 0) return [];
  const pages = await trx
    .selectFrom('site_pages')
    .select('url')
    .where('org_id', '=', orgId)
    .where('product_id', '=', placement.product_id)
    .where(
      'repo_path',
      'in',
      files.map(({ path }) => path),
    )
    .orderBy('url')
    .execute();
  const found = new Map<string, URL>();
  for (const url of [...files.map((file) => file.url), ...pages.map((page) => page.url)]) {
    const address = webAddress(url);
    if (address !== null) found.set(address.href, address);
  }
  return [...found.values()];
}

/** One entry of `placements.indexnow_notices`: what the engines were told of one site. */
const noticeSchema = z.strictObject({
  source_id: z.uuid(),
  origin: z.string(),
  urls: z.array(z.string()),
  /** `received` means that and nothing more. `key_pending`: the engines read the key file first. */
  state: z.enum(['queued', 'received', 'key_pending', 'refused']),
  asked_at: z.iso.datetime(),
  error: z.string().nullable(),
});
export type Notice = z.infer<typeof noticeSchema>;
export const noticesOf = (placement: { readonly indexnow_notices: unknown }): Notice[] =>
  z.array(noticeSchema).parse(placement.indexnow_notices);

export interface OwnSite {
  readonly source: Source;
  readonly origin: string;
  /** Those of the addresses that are of this site. The key proves one host alone. */
  readonly urls: readonly string[];
}

/**
 * The sites of the product that the addresses are of, one for each host, and the addresses of a host where the
 * product has none. `lock`: two that come at once do not both find nothing sent.
 */
export async function sitesOf(
  { trx, orgId }: At,
  productId: string,
  touched: readonly URL[],
  lock: boolean,
): Promise<{ readonly sites: readonly OwnSite[]; readonly without: readonly string[] }> {
  let query = trx
    .selectFrom('product_sources')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('product_id', '=', productId)
    .where('kind', 'in', ['site', 'documents'])
    .where('url', 'is not', null)
    .where('removed_at', 'is', null)
    // The site itself goes before its documentation.
    .orderBy('kind', 'desc')
    .orderBy('created_at')
    .orderBy('id');
  if (lock) query = query.forUpdate();
  const left = new Set(touched);
  const sites: OwnSite[] = [];
  for (const source of await query.execute()) {
    const own = webAddress(source.url);
    const here = own === null ? [] : [...left].filter(({ host }) => host === own.host);
    if (own === null || here.length === 0) continue;
    sites.push({ source, origin: own.origin, urls: here.map(({ href }) => href) });
    for (const url of here) left.delete(url);
  }
  return { sites, without: [...left].map(({ href }) => href) };
}

/** When each address was told to the engines in the last ten minutes, by any change of the organization. */
export async function toldLately(
  { trx, orgId }: At,
  urls: readonly string[],
  now: Date,
): Promise<ReadonlyMap<string, Date>> {
  const since = new Date(now.getTime() - pauseMs);
  const { rows } = await sql<{ url: string; at: Date }>`
    select u.url, max((n.notice->>'asked_at')::timestamptz) as at
    from placements p
      cross join lateral jsonb_array_elements(p.indexnow_notices) as n (notice)
      cross join lateral jsonb_array_elements_text(n.notice->'urls') as u (url)
    where p.org_id = ${orgId} and p.indexnow_asked_at > ${since}
      and n.notice->>'state' <> 'refused' and (n.notice->>'asked_at')::timestamptz > ${since}
      and u.url = any(${[...urls]}::text[])
    group by u.url`.execute(trx);
  return new Map(rows.map(({ url, at }) => [url, at]));
}

/** Leaves the notices for the job. One of the same site that the pause no longer needs makes room. */
export async function askIndexNow(
  { trx, orgId }: At,
  placement: Selectable<Placements>,
  sites: readonly OwnSite[],
  now: Date,
): Promise<void> {
  const asked = new Set(sites.map(({ source }) => source.id));
  const kept = noticesOf(placement).filter(
    ({ source_id: id, asked_at: at }) => !asked.has(id) || Date.parse(at) > now.getTime() - pauseMs,
  );
  const added = sites.map(
    ({ source, origin, urls }): Notice => ({
      source_id: source.id,
      origin,
      urls: [...urls],
      state: 'queued',
      asked_at: now.toISOString(),
      error: null,
    }),
  );
  await trx
    .updateTable('placements')
    .set({ indexnow_notices: json([...kept, ...added]), indexnow_asked_at: now })
    .where('org_id', '=', orgId)
    .where('id', '=', placement.id)
    .execute();
}

export const keyFile = (origin: string, key: string): { url: string; text: string } => ({
  url: `${origin}/${key}.txt`,
  text: key,
});

/** The notice to the engines. IndexNow is a public source, which nobody connects: the key is its only proof. */
export interface NoticeToSubmit {
  readonly product_id: string;
  /** One for each site. Each is recorded by itself, with its `source_id` and its `asked_at`. */
  readonly notices: readonly {
    readonly source_id: string;
    readonly asked_at: string;
    readonly write: {
      readonly provider: 'indexnow';
      readonly method: 'submit';
      readonly args: Readonly<Record<string, unknown>>;
      readonly key: string;
    };
  }[];
}

const lockedPlacement = ({ trx, orgId }: At, id: string) =>
  trx
    .selectFrom('placements')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirst();

/**
 * For the job `send.indexnow`: the notices as the connector takes them. Null: nothing waits. A site that is no
 * source of the product any more is refused here, and the others go.
 */
export async function indexNowToSubmit(call: JobAt, placementId: string): Promise<NoticeToSubmit | null> {
  const placement = await lockedPlacement(call, placementId);
  if (placement === undefined || placement.product_id === null) return null;
  const waiting = noticesOf(placement).filter(({ state }) => state === 'queued');
  if (waiting.length === 0) return null;
  const sources = await call.trx
    .selectFrom('product_sources')
    .select(['id', 'indexnow_key'])
    .where('org_id', '=', call.orgId)
    .where(
      'id',
      'in',
      waiting.map(({ source_id: id }) => id),
    )
    .where('removed_at', 'is', null)
    .execute();
  const keyOf = new Map(sources.map(({ id, indexnow_key: key }) => [id, key]));
  const notices: NoticeToSubmit['notices'][number][] = [];
  for (const { source_id, origin, urls, asked_at } of waiting) {
    const key = keyOf.get(source_id) ?? null;
    if (key === null) {
      const error = 'The site is no source of the product any more.';
      await recordIndexNow(call, placementId, { source_id, asked_at }, { error });
      continue;
    }
    notices.push({
      source_id,
      asked_at,
      write: {
        provider: 'indexnow',
        method: 'submit',
        args: {
          host: new URL(origin).hostname,
          key,
          key_location: keyFile(origin, key).url,
          urls,
        },
        key: `${placement.id}:${source_id}:${asked_at}`,
      },
    });
  }
  return notices.length === 0 ? null : { product_id: placement.product_id, notices };
}

/** What the engines said of one notice. "Received" means that and nothing more. */
export async function recordIndexNow(
  call: JobAt,
  placementId: string,
  of: { readonly source_id: string; readonly asked_at: string },
  answer: { readonly outcome: 'received' | 'key_pending' } | { readonly error: string },
): Promise<void> {
  const placement = await lockedPlacement(call, placementId);
  if (placement === undefined) return;
  const notices = noticesOf(placement).map((notice): Notice => {
    const isIt =
      notice.state === 'queued' && notice.source_id === of.source_id && notice.asked_at === of.asked_at;
    if (!isIt) return notice;
    return 'outcome' in answer
      ? { ...notice, state: answer.outcome }
      : { ...notice, state: 'refused', error: answer.error };
  });
  await call.trx
    .updateTable('placements')
    .set({ indexnow_notices: json(notices) })
    .where('org_id', '=', call.orgId)
    .where('id', '=', placementId)
    .execute();
}
