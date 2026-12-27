/**
 * Visits and key events of the product's site, from Google Analytics: the totals of each day, the visits by channel,
 * source and tag, those that assistants sent, and what each placement brought. Chapter 15 sections 4.2, 7.2 and 9.1.
 *
 * Days are those of the property's own zone. The last 14 are read again, since credit moves for up to 12. The first
 * run goes back over all that the property has, a month at a time from the newest. A property has a quota: when it is
 * spent, what was read is kept, and the source remembers which days are left.
 *
 * Where two products share a property, each has the visits to its own hosts. So a property that begins or ceases to be
 * shared, and a site that is added, make another series, which is read from its beginning.
 */
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { z } from 'zod';
import { addDays, localTime } from '../api.ts';
import { type CollectorRun, collectNumbers } from '../collecting/index.ts';
import { GiveUpError, type Later, later } from '../define.ts';
import { settlePlacementVisits } from '../mechanism_checks.ts';
import {
  endHistory,
  type Former,
  formerValues,
  type History,
  historyOf,
  isRememberedOf,
  withoutFormer,
} from '../search_numbers_jobs/history.ts';
import { goOnAt, putSettings } from '../search_numbers_jobs/rows.ts';
import {
  type Known,
  keyEventsShape,
  knownOf,
  type Part,
  type Stretch,
  sessionsShape,
  totalsShape,
  visitPoints,
} from '../search_numbers_jobs/visits.ts';

const kind = 'collect.analytics';
const values = {
  word: 'analytics',
  metrics: ['site.sessions', 'site.sessions_ai', 'site.key_events', 'placement.visits'],
} as const;
/** The first day that the API takes. */
const earliest = '2015-08-14';
const rereads = 14;
const daysOfCall = 31;

const settingsShape = z.object({
  time_zone: z.string().optional().catch(undefined),
  /** Days that no run could read yet, since the property's quota was spent. */
  unread: z.object({ from: z.iso.date(), to: z.iso.date() }).nullish().catch(undefined),
});

interface Answer {
  readonly totals: z.infer<typeof totalsShape>;
  readonly parts: readonly Part[];
  readonly known: Known;
  readonly today: string;
  readonly time_zone: string;
  readonly unread: Stretch | null;
  readonly goes_on: Date | null;
  readonly history: History;
  readonly former: readonly Former[];
}

const least = (a: string, b: string): string => (a < b ? a : b);
const most = (a: string, b: string): string => (a > b ? a : b);
const lengthOf = ({ from, to }: Stretch): number => (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1;

/** Months, the oldest first, so that the newest is taken from the end. */
function chunksOf({ from, to }: Stretch): Stretch[] {
  const chunks: Stretch[] = [];
  for (let end = to; end >= from; end = addDays(end, -daysOfCall)) {
    chunks.unshift({ from: most(from, addDays(end, 1 - daysOfCall)), to: end });
  }
  return chunks;
}

/**
 * The hosts of the product's own sites, where the same property is read for another product too: each has the visits
 * to its own. Undefined: the property is this product's alone. None: whose visits are whose cannot be told.
 */
async function hostsOf({ trx, orgId }: PortCall<Trx>, { product_id, source }: CollectorRun) {
  const other = await trx
    .selectFrom('metric_sources')
    .select('id')
    .where('org_id', '=', orgId)
    .where('source', '=', source.source)
    .where('target', '=', source.target)
    .where('product_id', '<>', product_id)
    .where('is_on', '=', true)
    .limit(1)
    .executeTakeFirst();
  if (other === undefined) return undefined;
  const sites = await trx
    .selectFrom('product_sources')
    .select('url')
    .where('org_id', '=', orgId)
    .where('product_id', '=', product_id)
    .where('kind', 'in', ['site', 'documents'])
    .where('removed_at', 'is', null)
    .execute();
  const hosts = sites.flatMap(({ url }) => {
    if (url === null || !URL.canParse(url)) return [];
    const bare = new URL(url).hostname.replace(/^www\./, '');
    return bare === '' ? [] : [bare, `www.${bare}`];
  });
  return [...new Set(hosts)].sort();
}

/** The reports of these days, which are given oldest first and read newest first, until the quota is spent. */
async function readParts(run: CollectorRun, args: object, stretches: readonly Stretch[]) {
  const parts: Part[] = [];
  const waiting = stretches.flatMap(chunksOf);
  const oldest = waiting[0]?.from ?? '';
  for (let chunk = waiting.pop(); chunk !== undefined; chunk = waiting.pop()) {
    const stopped = (at: string) => ({
      parts,
      unread: { from: oldest, to: (chunk as Stretch).to },
      goes_on: new Date(at),
    });
    const sessions = await run.ask('sessions', { ...args, ...chunk }, sessionsShape);
    if (sessions.continue_at !== null) return stopped(sessions.continue_at);
    const key_events = await run.ask('key_events', { ...args, ...chunk }, keyEventsShape);
    if (key_events.continue_at !== null) return stopped(key_events.continue_at);
    const isCut = sessions.is_cut_off || key_events.is_cut_off;
    if (isCut && chunk.from < chunk.to) {
      const middle = addDays(chunk.from, Math.floor(lengthOf(chunk) / 2));
      waiting.push({ from: chunk.from, to: addDays(middle, -1) }, { from: middle, to: chunk.to });
      continue;
    }
    if (isCut) run.ctx.log.warn({ day: chunk.from }, 'Analytics has more rows of this day than it gives');
    parts.push({
      ...chunk,
      sessions: sessions.is_cut_off ? null : sessions,
      key_events: key_events.is_cut_off ? null : key_events,
    });
  }
  return { parts, unread: null, goes_on: null };
}

const points = ({ totals, parts, known, today }: Answer) => visitPoints(totals, parts, known, today);

export default collectNumbers<Answer>({
  kind,
  zone: ({ settings, target }) =>
    (isRememberedOf(settings, target) ? settingsShape.parse(settings).time_zone : undefined) ?? 'UTC',
  async read(run): Promise<Answer | Later> {
    const { ctx, org_id, product_id, source } = run;
    const property = source.target;
    const hosts = await ctx.inOrg(org_id, (call) => hostsOf(call, run));
    if (hosts?.length === 0) {
      throw new GiveUpError(
        'Another product reads the same Analytics property, and this product has no site. Add its site, so that its visits can be told from the others',
      );
    }
    const history = await historyOf(run, [property, ...(hosts ?? [])].join(' '));
    const { is_first } = history;
    const settings = is_first ? {} : settingsShape.parse(source.settings);
    // The days cannot be named before their zone is known. Later each answer says it again.
    const zone =
      settings.time_zone ??
      (await run.ask('property', { property }, z.object({ time_zone: z.string() }))).time_zone;
    const today = localTime(ctx.now, zone).date;
    const again =
      is_first || run.days.from === null ? earliest : least(run.days.from, addDays(today, 1 - rereads));
    const first = least(again, settings.unread?.from ?? again);
    const args = { property, ...(hosts === undefined ? {} : { hosts }) };

    const totals = await run.ask('totals', { ...args, from: first, to: today }, totalsShape);
    const noMore = 'The quota of this Analytics property is spent until then';
    if (totals.continue_at !== null) return later(new Date(totals.continue_at), noMore);
    const start = totals.days.map(({ date }) => date).sort()[0];
    // Of days that were read before, a quiet beginning is read too: its credit may have moved away.
    const from = is_first ? start : first;
    const time_zone = totals.time_zone ?? zone;
    const nothing = { parts: [], unread: null, goes_on: null };
    const { unread } = settings;
    // What lies between the days that are left and those that are read again was read already.
    const isApart = !is_first && unread != null && unread.to < addDays(again, -1);
    const stretches = isApart ? [unread, { from: again, to: today }] : [{ from: from ?? today, to: today }];
    const read = from === undefined ? nothing : await readParts(run, args, stretches);
    if (read.goes_on !== null && read.parts.length === 0) return later(read.goes_on, noMore);
    const [known, former] = await ctx.inOrg(org_id, async (call) => [
      await knownOf(call, product_id, read.parts),
      await formerValues(call, product_id, history, values),
    ]);
    return { totals, ...read, known, today, time_zone, history, former };
  },
  points: (answer) => withoutFormer(points(answer), answer.former),
  async also(call, answer, run) {
    const { time_zone, unread, goes_on, history, former } = answer;
    const { source, product_id } = run;
    const allPoints = points(answer);
    await endHistory(call, run, history, { kind, ...values, former, points: allPoints });
    const placementVisits = allPoints.flatMap((point) => {
      const placementId = point.dimensions?.placement;
      if (point.metric !== 'placement.visits' || typeof placementId !== 'string' || point.value == null) {
        return [];
      }
      const value = Number(point.value);
      return Number.isFinite(value) ? [{ placement_id: placementId, day: point.day, value }] : [];
    });
    await settlePlacementVisits(call, product_id, placementVisits);
    await putSettings(call, source.id, { time_zone, unread });
    if (goes_on !== null) await goOnAt(call, source.id, goes_on);
  },
});
