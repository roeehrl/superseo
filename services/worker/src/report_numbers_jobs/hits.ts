/**
 * The hits of search crawlers and of the fetchers that act for a person, as values. Chapter 10 section 4.4, chapter 15
 * section 7.2. Only a hit from an address that the engine publishes counts: a user agent can be typed by anybody. And only
 * one that was let through is a fetch: what a firewall or a limit of the CDN refused read no page, and is counted apart.
 */
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { z } from 'zod';
import { addDays } from '../api.ts';
import type { CollectorRun, Point } from '../collecting/index.ts';
import { createTally, type Kept, type Subject } from './splits.ts';
import type { StoreFinding } from './store_findings.ts';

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
      /** Of those, the ones that were answered with 403, 429 or 503. */
      stopped: z.number(),
    }),
  ),
  /** The days that were read, with those without a hit. */
  days: z.array(z.iso.date()),
  truncated: z.boolean(),
});
/** Some days of one host. `cut` are those of which the CDN gave a part alone, and they are not in `days`. */
export type Hits = z.infer<typeof hitsShape> & { readonly cut: readonly string[] };

/** What is read of a zone: the hosts of the product, or all of it. `nobody`: no hit of it is known to be the product's. */
export type Reach =
  | { readonly of: 'hosts'; readonly zone: string | null; readonly hosts: readonly string[] }
  | { readonly of: 'zone'; readonly zone: string | null }
  | { readonly of: 'nobody'; readonly zone: string | null };

/**
 * A zone may hold the sites of several products, and a number is of one. So the whole zone is read only for a product that
 * gave no address of a site, where no other product has a site or a source in the zone.
 */
export async function reachOf(
  { trx, orgId }: PortCall<Trx>,
  { product_id, source }: CollectorRun,
): Promise<Reach> {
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
  const zone = zones.find(({ ref }) => ref === source.target)?.name.toLowerCase() ?? null;
  const sites = await trx
    .selectFrom('product_sources')
    .select(['product_id', 'url'])
    .where('org_id', '=', orgId)
    .where('kind', '=', 'site')
    .where('removed_at', 'is', null)
    .execute();
  const own = sites.filter((site) => site.product_id === product_id);
  const hosts = hostsIn(zone, own);
  if (hosts.length > 0) return { of: 'hosts', zone, hosts };
  const others = await trx
    .selectFrom('metric_sources')
    .select('id')
    .where('org_id', '=', orgId)
    .where('product_id', '!=', product_id)
    .where('source', '=', source.source)
    .where('target', '=', source.target)
    .where('is_on', '=', true)
    .limit(1)
    .execute();
  const isShared = others.length > 0 || hostsIn(zone, sites).length > 0;
  return { of: own.length > 0 || isShared ? 'nobody' : 'zone', zone };
}

/** The names that sites have in a zone. */
function hostsIn(zone: string | null, sites: readonly { readonly url: string | null }[]): string[] {
  const hosts = sites.flatMap(({ url }) => {
    if (zone === null || url === null || !URL.canParse(url)) return [];
    const host = new URL(url).hostname.toLowerCase().replace(/^www\./, '');
    // The site itself is served with `www.` and without it.
    return host === zone ? [host, `www.${host}`] : host.endsWith(`.${zone}`) ? [host] : [];
  });
  return [...new Set(hosts)].sort();
}

/** The days next to each other as one stretch. */
export function stretchesOf(days: Iterable<string>): { from: string; to: string }[] {
  const found: { from: string; to: string }[] = [];
  for (const day of [...new Set(days)].sort()) {
    const last = found.at(-1);
    if (last !== undefined && addDays(last.to, 1) === day) last.to = day;
    else found.push({ from: day, to: day });
  }
  return found;
}

export interface StoppedAgent {
  readonly engine: string;
  readonly agent: string;
  readonly kind: string;
  readonly requests: number;
  readonly stopped: number;
}

/** What the verified agents asked for in these days, and how much of it was refused. */
export function stoppedOf(answers: readonly Hits[]): StoppedAgent[] {
  const agents = new Map<string, StoppedAgent>();
  for (const { engine, agent, kind, verified, requests, stopped } of answers.flatMap(({ hits }) => hits)) {
    if (!verified) continue;
    const held = agents.get(agent);
    agents.set(agent, {
      engine,
      agent,
      kind,
      requests: requests + (held?.requests ?? 0),
      stopped: stopped + (held?.stopped ?? 0),
    });
  }
  return [...agents.values()].sort((a, b) => (a.agent < b.agent ? -1 : 1));
}

/** Fewer refusals than this may be a moment of trouble at the site. The design gives no number. */
const leastRefused = 5;
/**
 * Open doors, chapter 10 section 5.5: a search crawler or a fetcher that got nothing but refusals is shut out by a firewall
 * or a rule of the CDN. A few refusals are an ordinary limit, and are in the settings of the source. A crawler for
 * training is the owner's choice, and is no finding. Null: none of them came, or too few times to tell.
 */
export function doorsOf(agents: readonly StoppedAgent[]): StoreFinding | null {
  const wanted = agents.filter(({ kind, requests }) => kind !== 'training' && requests > 0);
  if (wanted.length === 0) return null;
  const shut = wanted.filter(({ requests, stopped }) => stopped >= requests);
  if (shut.length > 0 && shut.every(({ requests }) => requests < leastRefused)) return null;
  if (shut.length === 0) {
    return {
      check: 'crawlers_stopped',
      result: 'pass',
      severity: 'note',
      what: `The site let these in: ${wanted.map(({ agent }) => agent).join(', ')}.`,
    };
  }
  const named = shut.map(({ agent, requests }) => `${agent} (${requests})`).join(', ');
  return {
    check: 'crawlers_stopped',
    result: 'fail',
    severity: 'serious',
    what: `The CDN refused every request of ${named} with 403, 429 or 503. An engine whose crawler is stopped cannot use the site in its answers. Allow it in the firewall or the rules of the CDN.`,
  };
}

/**
 * A day counts when each host of it was read whole. Of one that came in part now, what was kept of it before was a part too:
 * nobody will read that day whole any more, so its number is withheld and does not stay too low.
 */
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
  const cut = new Set(answers.flatMap((one) => one.cut));
  for (const { date, engine, agent, kind, verified, requests, stopped } of answers.flatMap(
    ({ hits }) => hits,
  )) {
    const fetches = requests - stopped;
    if (!verified || !days.has(date) || fetches <= 0) continue;
    tally.add(hitsMetric, date, null, null, fetches);
    for (const [split, name] of Object.entries({ kind, engine, agent })) {
      tally.add(hitsMetric, date, split, name, fetches);
    }
  }
  const parts = kept
    .filter(({ day }) => cut.has(day) && !days.has(day))
    .map(
      ({ metric, day, dimensions }): Point => ({
        metric,
        day,
        dimensions,
        withheld: true,
        provisional: day >= today,
      }),
    );
  const points = tally.points({
    kept,
    gone: 'zero',
    isRead: (_metric, day) => days.has(day),
    isOpen: (_metric, day) => day >= today,
  });
  return [...points, ...parts];
}
