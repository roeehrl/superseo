/** What a failed call to the payment provider means for the two jobs that make one. Chapter 26 section 10. */
import { ConnectorError, type ConnectorErrorKind } from '@superseo/connectors';
import { type Later, later } from '../define.ts';

/** Nothing failed: the provider or the platform's team asks for a wait. A provider that is down uses up a try. */
const waiting: ReadonlySet<ConnectorErrorKind> = new Set([
  'rate_limited',
  'quota_spent',
  'in_progress',
  'connector_off',
]);
const waitsMs = 10 * 60_000;

/** When to ask again without using up a try, or null. */
export function waitsFor(error: unknown, now: Date): Later | null {
  if (!(error instanceof ConnectorError) || !waiting.has(error.kind)) return null;
  const { retry_at, message } = error;
  return later(retry_at !== null && retry_at > now ? retry_at : new Date(now.getTime() + waitsMs), message);
}
