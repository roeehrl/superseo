/** How a start or a stop of an experiment reaches the store. Chapter 11 sections 4 and 5.3. */
import { RefusedError } from '@superseo/api-contract/ops';
import type { ExperimentStartPayload } from '@superseo/api-contract/ops/main/store';
import type { ReadContext } from '../../context.ts';
import { signedInWaitsFor, switchesOf } from '../browser/places.ts';
import { type ExperimentRow, storeVenue } from './experiment-row.ts';
import type { Reads } from './listings.ts';

export type Way = Pick<ExperimentStartPayload, 'route' | 'connection_id' | 'account'>;
export type ByWay = Way & { readonly venue_id: string | null };

/** The connection of the listing, when Apple's API takes an experiment from it. Else a person does it. */
async function connectionOf(ctx: Reads, sourceId: string | null): Promise<string | null> {
  if (sourceId === null) return null;
  const row = await ctx.trx
    .selectFrom('product_sources as source')
    .innerJoin('connections as connection', (join) =>
      join
        .onRef('connection.org_id', '=', 'source.org_id')
        .onRef('connection.id', '=', 'source.connection_id'),
    )
    .select(['connection.id', 'connection.capabilities'])
    .where('source.org_id', '=', ctx.orgId)
    .where('source.id', '=', sourceId)
    .where('connection.provider', '=', 'app_store_connect')
    .where('connection.state', 'in', ['healthy', 'degraded'])
    .where('connection.can_write', '=', true)
    .executeTakeFirst();
  if (row === undefined) return null;
  const known = row.capabilities as Readonly<Record<string, { state?: string } | undefined>>;
  return known['experiments.write']?.state === 'refused' ? null : row.id;
}

/** The account that is signed in to the store's console, in a place where it may run. */
async function consoleAccount(ctx: ReadContext, venueId: string): Promise<Way['account']> {
  const { on } = await switchesOf(ctx);
  if (on.has('kill.browser')) return null;
  const accounts = await ctx.trx
    .selectFrom('accounts')
    .select(['id', 'handle', 'runs_on'])
    .where('org_id', '=', ctx.orgId)
    .where('venue_id', '=', venueId)
    .where('removed_at', 'is', null)
    .where('paused_at', 'is', null)
    .orderBy('created_at')
    .orderBy('id')
    .execute();
  for (const { id, handle, runs_on } of accounts) {
    try {
      await signedInWaitsFor(ctx, { id, runs_on }, on.has('cloud_signed_in'));
      return { id, handle };
    } catch (error) {
      if (!(error instanceof RefusedError)) throw error;
    }
  }
  return null;
}

/**
 * On the App Store the API creates it. Google Play has no API for it, so the Operator does it as the signed-in
 * user. Where neither can, a person does it in the console, from a task with every setting.
 */
export async function wayTo(
  ctx: ReadContext,
  { store, product_source_id }: Pick<ExperimentRow, 'store' | 'product_source_id'>,
): Promise<ByWay> {
  const venue_id = await storeVenue(ctx, store);
  const connection_id = store === 'app_store' ? await connectionOf(ctx, product_source_id) : null;
  if (connection_id !== null) return { route: 'api', connection_id, account: null, venue_id };
  const account = store === 'google_play' && venue_id !== null ? await consoleAccount(ctx, venue_id) : null;
  return { route: account === null ? 'by_hand' : 'browser', connection_id: null, account, venue_id };
}
