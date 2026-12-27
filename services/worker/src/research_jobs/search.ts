/**
 * The search of a research run. It is the platform's own, so no organization is named: nobody's connection is used
 * and nobody's budget is charged (chapter 04 section 7.1).
 */
import { type ConnectorError, isConnectorError } from '@superseo/connectors';
import { neverOpened } from '@superseo/guardrails/browser';
import { z } from 'zod';
import type { JobContext } from '../context.ts';
import { GiveUpError, type Later, later } from '../define.ts';

/** The connector host counts a search by organization. This is a number that no row has. */
const nobody = '00000000-0000-0000-0000-000000000000';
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

/** `own` are the platform's hosts, which no run opens. */
export async function search(ctx: JobContext, asked: string, own: readonly string[]): Promise<Found[]> {
  const query = asked.trim().split(/\s+/).slice(0, wordsMost).join(' ').slice(0, charactersMost).trim();
  if (query === '') return [];
  const { answer } = await ctx.ports.connectors.host.read(nobody, {
    provider: 'web_search',
    connection_id: null,
    method: 'search',
    args: { query, limit: resultsMost },
    // The platform has no period after which its raw files go, and no row that would name one.
    keep_raw: false,
    signal: ctx.signal,
  });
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
