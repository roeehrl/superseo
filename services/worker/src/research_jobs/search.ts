/**
 * The search of a research run. It is the platform's own, so no organization is named: nobody's connection is used
 * and nobody's budget is charged (chapter 04 section 7.1).
 */
import { type ConnectorError, isConnectorError } from '@superseo/connectors';
import { neverOpened } from '@superseo/guardrails/browser';
import { z } from 'zod';
import type { JobContext } from '../context.ts';
import { GiveUpError, type Later, later } from '../define.ts';

const wordsMost = 45;
const charactersMost = 390;
const resultsMost = 10;

const answerSchema = z.object({
  results: z.array(z.object({ url: z.string(), title: z.string(), extract: z.string() })),
});
export type Found = z.infer<typeof answerSchema>['results'][number];

/** An answer in another form than the adapter promises. */
export class SearchUnreadableError extends Error {
  override name = 'SearchUnreadableError';
}

const isSearchUnavailable = (error: unknown): boolean =>
  isConnectorError(error) &&
  (error.kind === 'unavailable' ||
    error.kind === 'rate_limited' ||
    error.kind === 'timeout' ||
    error.kind === 'app_refused' ||
    error.code === 'engines_blocked');

async function findSerpFallback(ctx: JobContext): Promise<{ orgId: string; connectionId: string } | null> {
  try {
    return await ctx.asPlatform(async ({ trx }) => {
      const conn = await trx
        .selectFrom('connections')
        .select(['id', 'org_id'])
        .where('provider', '=', 'keyword_data')
        .where('state', 'in', ['healthy', 'degraded'])
        .orderBy('created_at', 'desc')
        .limit(1)
        .executeTakeFirst();
      if (conn === undefined) return null;
      const budget = await trx
        .selectFrom('budgets')
        .select('amount_micros')
        .where('org_id', '=', conn.org_id)
        .where('subject', '=', 'connection')
        .where('connection_id', '=', conn.id)
        .where('period', '=', 'month')
        .executeTakeFirst();
      if (budget === undefined || Number(budget.amount_micros) <= 0) return null;
      return { orgId: conn.org_id, connectionId: conn.id };
    });
  } catch {
    return null;
  }
}

/** `own` are the platform's hosts, which no run opens. */
export async function search(ctx: JobContext, asked: string, own: readonly string[]): Promise<Found[]> {
  const query = asked.trim().split(/\s+/).slice(0, wordsMost).join(' ').slice(0, charactersMost).trim();
  if (query === '') return [];
  let answer: unknown;
  try {
    const out = await ctx.ports.connectors.host.read(null, {
      provider: 'web_search',
      connection_id: null,
      method: 'search',
      args: { query, limit: resultsMost },
      // The platform has no period after which its raw files go, and no row that would name one.
      keep_raw: false,
      signal: ctx.signal,
    });
    answer = out.answer;
  } catch (error) {
    if (!isSearchUnavailable(error)) throw error;
    const fallback = await findSerpFallback(ctx);
    if (fallback === null) throw error;
    const out = await ctx.ports.connectors.host.read(fallback.orgId, {
      provider: 'keyword_data',
      connection_id: fallback.connectionId,
      method: 'serp',
      args: { query, limit: resultsMost, language: null, country: null },
      keep_raw: false,
      signal: ctx.signal,
    });
    answer = out.answer;
  }
  const read = answerSchema.safeParse(answer);
  if (!read.success) throw new SearchUnreadableError('The search answered in another form than expected');
  return read.data.results.filter(({ url }) => neverOpened(url, own).ok);
}

const lost: ReadonlySet<ConnectorError['kind']> = new Set([
  'credential_refused',
  'connection_lost',
  'not_connected',
  'forbidden',
  'not_found',
  'invalid',
]);

/** What it means for a run that cannot do without a search. */
export function searchFailed(error: unknown, now: Date): Later {
  if (!isConnectorError(error)) throw error;
  if (lost.has(error.kind)) throw new GiveUpError(error.message);
  // The settings of the instance and the switch of the connector are a person's to mend. Blocked engines let go again.
  if (error.kind === 'app_refused' || error.kind === 'connector_off' || error.kind === 'paused') {
    return later(error.retry_at ?? new Date(now.getTime() + 6 * 3_600_000), error.message);
  }
  if (error.retry_at !== null) return later(error.retry_at, error.message);
  throw error;
}
