/**
 * The logs of a site's CDN: the hits of search crawlers and of the fetchers that act for a user. The first
 * adapter is Cloudflare's GraphQL analytics, which keeps at least 31 days on every plan. Chapters 10 section
 * 4.4 and 15 sections 4.2 and 7.2.
 *
 * A person enters an API token with "Zone: Analytics: Read" and "Zone: Zone: Read", and nothing is ever
 * written. The logs are asked one day at a time, in parts where a day has more rows than one answer holds.
 * Each engine's published addresses are read with them, so that a faked user agent is told apart.
 */
import { z } from 'zod';
import { type ConnectorContext, defineConnector, type GrantedResource, read } from '../../core/adapter.ts';
import { ConnectorError, isConnectorError } from '../../core/errors.ts';
import {
  apiHost,
  listZones,
  logLimits,
  provider,
  queryZone,
  readFailure,
  tokenEnds,
  type Zone,
} from './cloudflare.ts';
import {
  type AddressList,
  type Agent,
  addressHosts,
  agentOf,
  agents,
  readAddressLists,
  type VisitKind,
} from './crawlers.ts';

const capability = 'hits.read';
const day = 86_400_000;
/** A window this short is not cut again. */
const shortest = 60_000;
/** A firewall or a rule of the CDN stopped the request. Chapter 10 section 5: open doors. */
const stoppedBy = [403, 429, 503];

const hitsArgs = z
  .strictObject({
    /** The id of the zone, one of the connection's resources. */
    zone: z.string().regex(/^[\w-]{1,64}$/),
    /** The first and the last day, both read, as days of UTC. */
    since: z.iso.date(),
    until: z.iso.date(),
    /** Only one host name of the zone, such as `www.shop.example`. */
    host: z
      .string()
      .max(253)
      .regex(/^[\w.-]+$/)
      .optional(),
    /** Each hit by its path as well. */
    paths: z.boolean().default(false),
  })
  .refine(({ since, until }) => since <= until, { error: 'since is after until', path: ['since'] })
  .refine(({ since, until }) => Date.parse(until) - Date.parse(since) <= 30 * day, {
    error: 'At most 31 days at a time',
    path: ['until'],
  });

export interface Hits {
  readonly date: string;
  readonly engine: Agent['engine'];
  readonly agent: Agent['agent'];
  readonly kind: VisitKind;
  /** False: the user agent is the engine's and the address is not one it publishes. */
  readonly verified: boolean;
  readonly requests: number;
  /** Of those, the ones answered with 403, 429 or 503. */
  readonly stopped: number;
  /** Only when paths were asked for. Text from outside. */
  readonly path: string | null;
}

export interface SiteHits {
  readonly zone: string;
  readonly hits: readonly Hits[];
  /** The days that were read, with the ones without a hit. */
  readonly days: readonly string[];
  /** The days that are further back than the zone's logs reach. Nothing is known of them. */
  readonly days_missing: readonly string[];
  /** True: Cloudflare counted from a sample of the requests, so the numbers are estimates. */
  readonly sampled: boolean;
  /** True: a single minute had more rows than one answer holds, and the rest is not counted. */
  readonly truncated: boolean;
  readonly address_lists: readonly { url: string; published: string }[];
}

const groupsSchema = (paths: boolean) =>
  z.object({
    httpRequestsAdaptiveGroups: z.array(
      z.object({
        count: z.int().nonnegative(),
        avg: z.object({ sampleInterval: z.number() }),
        dimensions: z.object({
          userAgent: z.string(),
          clientIp: z.string(),
          edgeResponseStatus: z.int(),
          clientRequestPath: paths ? z.string() : z.string().optional(),
        }),
      }),
    ),
  });
type Group = z.infer<ReturnType<typeof groupsSchema>>['httpRequestsAdaptiveGroups'][number];

const hitsQuery = (paths: boolean, limit: number) => `query Hits($zoneTag: string, $filter: filter) {
  viewer { zones(filter: { zoneTag: $zoneTag }) {
    httpRequestsAdaptiveGroups(limit: ${limit}, filter: $filter) {
      count
      avg { sampleInterval }
      dimensions { userAgent clientIp edgeResponseStatus${paths ? ' clientRequestPath' : ''} }
    }
  } }
}`;

async function hits(context: ConnectorContext, args: z.infer<typeof hitsArgs>): Promise<SiteHits> {
  const { zone, host, paths } = args;
  const limits = await logLimits(context, zone);
  if (!limits.enabled) {
    throw new ConnectorError('forbidden', 'The plan of this zone gives no request logs', { provider });
  }
  const now = context.clock.now().getTime();
  const oldest = now - limits.notOlderThan * 1000;
  const page = Math.min(limits.maxPageSize, 10_000);
  const longest = Math.min(limits.maxDuration * 1000, day);

  const lists = await readAddressLists(context);
  const found = new Map<string, Hits>();
  let sampled = false;
  let truncated = false;

  async function window(date: string, from: number, to: number): Promise<void> {
    const { httpRequestsAdaptiveGroups: rows } = await queryZone(
      context,
      hitsQuery(paths, page),
      {
        zoneTag: zone,
        filter: {
          datetime_geq: new Date(from).toISOString(),
          datetime_lt: new Date(to).toISOString(),
          // What visitors asked for, and not what the site's own workers fetched.
          requestSource: 'eyeball',
          ...(host === undefined ? {} : { clientRequestHTTPHost: host }),
          OR: agents.map(({ agent }) => ({ userAgent_like: `%${agent}%` })),
        },
      },
      groupsSchema(paths),
    );
    if (rows.length >= page) {
      if (to - from > shortest) {
        const middle = from + Math.floor((to - from) / 2);
        await window(date, from, middle);
        await window(date, middle, to);
        return;
      }
      truncated = true;
    }
    for (const row of rows) add(date, row);
  }

  function add(date: string, { count, avg, dimensions }: Group): void {
    const who = agentOf(dimensions.userAgent);
    if (who === null) return;
    const factor = Math.max(1, Math.round(avg.sampleInterval ?? 1));
    if (avg.sampleInterval > 1) sampled = true;
    const scaled = count * factor;
    const verified = (lists.get(who.addresses) as AddressList).has(dimensions.clientIp);
    const path = paths ? (dimensions.clientRequestPath ?? null) : null;
    const key = JSON.stringify([date, who.agent, verified, path]);
    const held = found.get(key);
    const stopped = stoppedBy.includes(dimensions.edgeResponseStatus) ? scaled : 0;
    found.set(key, {
      date,
      engine: who.engine,
      agent: who.agent,
      kind: who.kind,
      verified,
      requests: (held?.requests ?? 0) + scaled,
      stopped: (held?.stopped ?? 0) + stopped,
      path,
    });
  }

  const days: string[] = [];
  const missing: string[] = [];
  for (let start = Date.parse(args.since); start <= Date.parse(args.until); start += day) {
    if (start > now) break;
    const date = new Date(start).toISOString().slice(0, 10);
    if (start < oldest) {
      missing.push(date);
      continue;
    }
    days.push(date);
    const end = Math.min(start + day, now);
    for (let from = start; from < end; from += longest) {
      await window(date, from, Math.min(from + longest, end));
    }
  }

  return {
    zone,
    hits: [...found.values()].sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        a.agent.localeCompare(b.agent) ||
        Number(b.verified) - Number(a.verified) ||
        (a.path ?? '').localeCompare(b.path ?? ''),
    ),
    days,
    days_missing: missing,
    sampled,
    truncated,
    address_lists: [...lists.values()].map(({ url, published }) => ({ url, published })),
  };
}

const resourcesOf = (zones: readonly Zone[]): GrantedResource[] =>
  zones.map(({ id, name }) => ({ ref: id, name, kind: 'zone' }));

async function zonesOrRefuse(context: ConnectorContext) {
  const zones = await listZones(context);
  const [first] = zones;
  if (first === undefined) {
    throw new ConnectorError('invalid', 'This token sees no zone. Give it the site’s zone', { provider });
  }
  return { zones, first };
}

export default defineConnector({
  provider,
  hosts: [apiHost, ...addressHosts],
  resources: { arg: 'zone', none: [] },
  capabilities: [capability],
  limits: [
    // 300 GraphQL queries in 5 minutes for a user.
    { name: 'queries', scope: 'connection', amount: 300, per_ms: 300_000 },
  ],
  connect: {
    kind: 'key',
    fields: [
      {
        name: 'api_token',
        label: 'API token with Zone: Analytics: Read and Zone: Zone: Read, for the site’s zone',
        secret: true,
        required: true,
      },
    ],
    async accept(context, { values }) {
      const { zones, first } = await zonesOrRefuse(context);
      // Refused here is a token without the right to the analytics.
      await logLimits(context, first.id);
      const ends = await tokenEnds(context, first.account.id);
      return {
        credential: { api_token: values.api_token },
        expires_at: ends,
        ends_at: ends,
        external_id: first.account.id,
        external_name: first.account.name,
        scopes: [],
        can_write: false,
        resources: resourcesOf(zones),
      };
    },
  },
  authorize(context, { url, headers }) {
    // The lists of addresses are public, and never see the token.
    if (url.host === apiHost) headers.set('authorization', `Bearer ${String(context.credential.api_token)}`);
  },
  readError: readFailure,
  async check(context) {
    const { zones, first } = await zonesOrRefuse(context);
    const [chosen = first.id] = context.connection?.selected_resources ?? [];
    let refused: string | null = null;
    try {
      const limits = await logLimits(context, chosen);
      if (!limits.enabled) refused = 'The plan of this zone gives no request logs';
    } catch (error) {
      if (!isConnectorError(error, 'forbidden') && !isConnectorError(error, 'not_found')) throw error;
      refused = 'The token may not read the analytics of this zone';
    }
    return {
      capabilities: {
        [capability]: refused === null ? { state: 'works' } : { state: 'refused', reason: refused },
      },
      quota_used: null,
      resources: resourcesOf(zones),
    };
  },
  reads: {
    hits: read({ args: hitsArgs, capability, run: hits }),
  },
  writes: {},
});
