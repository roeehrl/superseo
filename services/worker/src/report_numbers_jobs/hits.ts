/**
 * The hits of search crawlers and of the fetchers that act for a person, as values. Chapter 10 section 4.4, chapter 15
 * section 7.2. Only a hit from an address that the engine publishes counts: a user agent can be typed by anybody.
 */
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { z } from 'zod';
import type { CollectorRun, Point } from '../collecting/index.ts';
import { createTally, type Kept, type Subject } from './splits.ts';

export const hitsMetric = 'site.ai_fetches';

export const hitsShape = z.object({
  hits: z.array(
    z.object({
      date: z.iso.date(),
      engine: z.string(),
      agent: z.string(),
      kind: z.enum(['training', 'search_index', 'user_fetch']),
      verified: z.boolean(),
      requests: z.number(),
    }),
  ),
  /** The days that were read, with those without a hit. */
  days: z.array(z.iso.date()),
  truncated: z.boolean(),
});
export type Hits = z.infer<typeof hitsShape>;

/**
 * The host names of the product in this zone. A zone may hold the sites of several products. None: the whole zone.
 */
export async function hostsOf(
  { trx, orgId }: PortCall<Trx>,
  { product_id, source }: CollectorRun,
): Promise<string[]> {
  const connection =
    source.connection_id === null
      ? undefined
      : await trx
          .selectFrom('connections')
          .select('granted_resources')
          .where('org_id', '=', orgId)
          .where('id', '=', source.connection_id)
          .executeTakeFirst();
  const zones = z
    .array(z.object({ ref: z.string(), name: z.string() }))
    .catch([])
    .parse(connection?.granted_resources ?? []);
  const zone = zones.find(({ ref }) => ref === source.target)?.name.toLowerCase();
  if (zone === undefined) return [];
  const sites = await trx
    .selectFrom('product_sources')
    .select('url')
    .where('org_id', '=', orgId)
    .where('product_id', '=', product_id)
    .where('kind', '=', 'site')
    .where('removed_at', 'is', null)
    .execute();
  const hosts = sites.flatMap(({ url }) => {
    if (url === null || !URL.canParse(url)) return [];
    const host = new URL(url).hostname.toLowerCase().replace(/^www\./, '');
    // The site itself is served with `www.` and without it.
    return host === zone ? [host, `www.${host}`] : host.endsWith(`.${zone}`) ? [host] : [];
  });
  return [...new Set(hosts)].sort();
}

/** A day counts when each host of it was read whole. */
export function hitPoints(
  subject: Subject,
  answers: readonly Hits[],
  kept: readonly Kept[],
  today: string,
): Point[] {
  const tally = createTally(subject);
  const [first] = answers;
  const days = new Set((first?.days ?? []).filter((day) => answers.every((one) => one.days.includes(day))));
  for (const day of days) tally.add(hitsMetric, day, null, null, 0);
  for (const { date, engine, agent, kind, verified, requests } of answers.flatMap(({ hits }) => hits)) {
    if (!verified || !days.has(date)) continue;
    tally.add(hitsMetric, date, null, null, requests);
    for (const [split, name] of Object.entries({ kind, engine, agent })) {
      tally.add(hitsMetric, date, split, name, requests);
    }
  }
  return tally.points({
    kept,
    gone: 'zero',
    isRead: (_metric, day) => days.has(day),
    isOpen: (_metric, day) => day >= today,
  });
}
