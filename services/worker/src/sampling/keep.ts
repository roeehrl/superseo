/**
 * One reading of a tracked query, as `sample.web_search` and `sample.store_search` keep it. Chapter 09 sections 4
 * and 7, chapter 11 section 4.3, chapter 15 section 8.2.
 *
 * A reading is confirmed when it says what the last confirmed one says, or what the reading of an earlier day said
 * that differed from it. One that differs is taken again the next day, and the reading of that day is not taken again
 * once more: a place that moves every day is read by its schedule and stays unconfirmed.
 */
import type { JobKind } from '@superseo/api-contract/manifest/jobs';
import type { PortCall } from '@superseo/api-contract/ports';
import { json, type Trx } from '@superseo/db';
import { sql } from 'kysely';
import { addDays, localTime } from '../api.ts';
import type { JobContext } from '../context.ts';
import type { FailedReason } from './engine.ts';

export interface TrackedQuery {
  readonly id: string;
  readonly product_id: string;
  readonly text: string;
  readonly engine: string;
  readonly setting: { readonly country: string; readonly language: string; readonly device: string };
  /** The store listing whose term it is. Null for a query of the web. */
  readonly source_id: string | null;
  /** Of the organization. A reading belongs to a day there. */
  readonly time_zone: string;
}

export interface Reading {
  /** The first place of one of the product's own, from 1. Null: it is not on the page. */
  readonly position: number | null;
  readonly result_url: string | null;
  /** Null: nobody can say, and always for a store. */
  readonly ai_overview_shown: boolean | null;
  /** The source only comes near the store's own order. */
  readonly approximate?: boolean;
}

export interface HowRead {
  readonly read_at: Date;
  readonly adapter_version: string;
  readonly session_id?: string | null;
  readonly raw_key?: string | null;
  readonly tree_key?: string | null;
  readonly screenshot_key?: string | null;
  readonly cost_micros?: number;
}

export interface Kept {
  readonly sample_id: string;
  readonly confirmed: boolean;
  readonly flagged: boolean;
  /** When the same query is read again because this reading differs. */
  readonly again_at: Date | null;
}

type OrgCall = PortCall<Trx>;
type RankKind = 'web_rank' | 'store_rank';
const kindOf = ({ source_id }: TrackedQuery): RankKind => (source_id === null ? 'web_rank' : 'store_rank');
const firstPage = 10;
const day = 86_400_000;

/** An active query of a product that is in use, or null: its job has nothing to do. */
export async function trackedQuery(call: OrgCall, id: string): Promise<TrackedQuery | null> {
  const row = await call.trx
    .selectFrom('tracked_queries as query')
    .innerJoin('products as product', (join) =>
      join.onRef('product.id', '=', 'query.product_id').onRef('product.org_id', '=', 'query.org_id'),
    )
    .innerJoin('organizations as org', 'org.id', 'query.org_id')
    .select([
      'query.id',
      'query.product_id',
      'query.text',
      'query.engine',
      'query.setting',
      'query.source_id',
    ])
    .select('org.time_zone')
    .where('query.org_id', '=', call.orgId ?? '')
    .where('query.id', '=', id)
    .where('query.state', '=', 'active')
    .where('product.state', '<>', 'archived')
    .executeTakeFirst();
  if (row === undefined) return null;
  const setting = row.setting as Partial<Record<'country' | 'language' | 'device', string | null>>;
  return {
    ...row,
    setting: {
      country: setting.country ?? '',
      language: setting.language ?? '',
      device: setting.device ?? 'desktop',
    },
  };
}

interface Before {
  readonly id: string;
  readonly sampled_at: Date;
  readonly state: string;
  readonly failed_reason: string | null;
  readonly position: number | null;
  readonly confirmed: boolean;
  readonly flagged: boolean;
}
/** The last tries of the query, the newest first. */
const lastTries = (call: OrgCall, query: TrackedQuery): Promise<Before[]> =>
  call.trx
    .selectFrom('samples')
    .select(['id', 'sampled_at', 'state', 'failed_reason', 'position', 'confirmed', 'flagged'])
    .where('org_id', '=', call.orgId)
    .where('kind', '=', kindOf(query))
    .where('tracked_query_id', '=', query.id)
    .where('state', 'in', ['ok', 'failed'])
    .orderBy('sampled_at', 'desc')
    .orderBy('id', 'desc')
    .limit(60)
    .execute();

const dayOf = (at: Date, { time_zone }: TrackedQuery): string => localTime(at, time_zone).date;
/** Two web readings below the first ten say the same; store ranks track the full position (11 §5.2). */
const placeOf = ({ position }: Pick<Reading, 'position'>, isStore: boolean): number | null =>
  isStore ? position : position !== null && position <= firstPage ? position : null;

export interface Standing {
  /** It was read today already, so this run has nothing to do. */
  readonly is_read: boolean;
  /** The last try of any kind: a new session for each. Null: there was none. */
  readonly last_try_id: string | null;
  /** Tries that failed since the last good reading, of the last two days. */
  readonly failed_tries: number;
}
export async function standingOf(call: OrgCall, query: TrackedQuery): Promise<Standing> {
  const now = call.clock.now();
  const tries = await lastTries(call, query);
  const good = tries.findIndex(({ state }) => state === 'ok');
  const since = good === -1 ? tries : tries.slice(0, good);
  const last = tries[good];
  return {
    is_read: last !== undefined && dayOf(last.sampled_at, query) === dayOf(now, query),
    last_try_id: tries[0]?.id ?? null,
    failed_tries: since.filter(({ sampled_at }) => now.getTime() - sampled_at.getTime() < 2 * day).length,
  };
}

type Direction = 'up' | 'down';
/** Where the place went. Not being on the page is below every place. */
function directionOf(from: number | null, to: number | null): Direction | null {
  if (from === to) return null;
  return (to ?? Number.POSITIVE_INFINITY) < (from ?? Number.POSITIVE_INFINITY) ? 'up' : 'down';
}

export interface ToKeep {
  readonly query: TrackedQuery;
  readonly reading: Reading;
  readonly how: HowRead;
  /**
   * Where a stronger source says that the place went since a moment, such as Search Console for a query of the web.
   * Null: it has nothing to say. Where it says the opposite, it wins and the reading is flagged.
   */
  moved?(since: Date): Promise<Direction | null>;
}

/** Writes the reading and, where it differs, queues the same job for the next day, in the transaction of the call. */
export async function keepReading(
  call: OrgCall,
  { ports, ids }: Pick<JobContext, 'ports' | 'ids'>,
  kind: JobKind,
  { query, reading, how, moved }: ToKeep,
): Promise<Kept> {
  await sql`select pg_advisory_xact_lock(hashtextextended(${`sample:${call.orgId}:${query.id}`}, 0))`.execute(
    call.trx,
  );
  const allTries = await lastTries(call, query);
  const today = dayOf(how.read_at, query);
  const already = allTries.find(
    ({ state, sampled_at }) => state === 'ok' && dayOf(sampled_at, query) === today,
  );
  if (already !== undefined) {
    return {
      sample_id: already.id,
      confirmed: already.confirmed,
      flagged: already.flagged,
      again_at: null,
    };
  }
  const good = allTries.filter(({ state, flagged }) => state === 'ok' && !flagged);
  const shown = good.find(({ confirmed }) => confirmed);
  const [last] = good;
  const isStore = query.source_id !== null;
  const place = placeOf(reading, isStore);
  const differs = shown === undefined || placeOf(shown, isStore) !== place;
  // The reading of the last days that waits for this one.
  const waiting =
    last !== undefined && !last.confirmed && dayOf(last.sampled_at, query) < today ? last : undefined;
  const isSecondDay = waiting !== undefined && placeOf(waiting, isStore) === place;
  const direction = shown === undefined ? null : directionOf(placeOf(shown, isStore), place);
  const stronger =
    direction === null || shown === undefined || moved === undefined ? null : await moved(shown.sampled_at);
  const flagged = stronger !== null && stronger !== direction;
  const confirmed = !flagged && (!differs || isSecondDay);
  // A reading that was itself taken because the one before differed is not followed by another.
  const isAgain = waiting !== undefined && dayOf(waiting.sampled_at, query) === addDays(today, -1);

  const inTop10 = reading.position !== null && reading.position <= firstPage;
  const sample_id = await insert(call, { ports, ids }, query, how, {
    to: 'ok',
    set: {
      in_top10: inTop10,
      position: reading.position,
      low_confidence: reading.position !== null && !inTop10,
      result_url: reading.result_url,
      ai_overview_shown: reading.ai_overview_shown,
      approximate: reading.approximate ?? false,
      confirmed,
      flagged,
      rechecks_sample_id: isAgain ? waiting.id : null,
    },
  });
  const again_at = confirmed || flagged || isAgain ? null : new Date(how.read_at.getTime() + day);
  if (again_at !== null) {
    await call.enqueue({
      kind,
      payload: { tracked_query_id: query.id },
      key: `${kind}:${query.id}`,
      queue: `query:${query.id}`,
      run_at: again_at,
    });
  }
  return { sample_id, confirmed, flagged, again_at };
}

/** A try that gave no reading. It is stored, and it is never reported. */
export const keepFailure = (
  call: OrgCall,
  parts: Pick<JobContext, 'ports' | 'ids'>,
  query: TrackedQuery,
  how: HowRead,
  failed_reason: FailedReason,
): Promise<string> => insert(call, parts, query, how, { to: 'failed', set: { failed_reason } });

async function insert(
  call: OrgCall,
  { ports, ids }: Pick<JobContext, 'ports' | 'ids'>,
  query: TrackedQuery,
  how: HowRead,
  { to, set }: { to: 'ok' | 'failed'; set: Readonly<Record<string, unknown>> },
): Promise<string> {
  const id = ids.next();
  if (call.orgId === null) throw new Error('A reading belongs to an organization');
  await call.trx
    .insertInto('samples')
    .values({
      id,
      org_id: call.orgId,
      product_id: query.product_id,
      kind: kindOf(query),
      engine: query.engine,
      tracked_query_id: query.id,
      setting: json(query.setting),
      sampled_at: how.read_at,
      asked_at: how.read_at,
      adapter_version: how.adapter_version,
      browser_session_id: how.session_id ?? null,
      raw: how.raw_key ?? null,
      tree_key: how.tree_key ?? null,
      screenshot_key: how.screenshot_key ?? null,
      cost_micros: how.cost_micros ?? 0,
    })
    .execute();
  // A run fails for good only after it was to be tried again. Here each try is a row, so that both are said at once.
  if (to === 'failed') await ports.machines.transition(call, { table: 'samples', id, to: 'retrying', set });
  await ports.machines.transition(call, { table: 'samples', id, to, set });
  return id;
}
