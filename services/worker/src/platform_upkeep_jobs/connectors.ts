/** The platform's own apps at the providers, for the two jobs that look at them. Chapter 24 section 8. */
import { adapters } from '@superseo/api/connections';
import { announceProgress } from '@superseo/api/hub';
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { sql } from 'kysely';
import { asJob } from '../api.ts';
import type { JobContext } from '../context.ts';
import { errorText } from '../runner.ts';

export interface AppFacts {
  readonly id: string;
  readonly provider: string;
  /** Empty, or the server where a provider has many. */
  readonly host: string;
  readonly is_enabled: boolean;
  readonly has_credential: boolean;
  readonly set_at: Date | null;
  readonly recent_checks: unknown;
}

/** Never a credential: the admin role has no way to one. */
export const readApps = (ctx: Pick<JobContext, 'asPlatform'>): Promise<AppFacts[]> =>
  ctx.asPlatform(async ({ trx }) => {
    const { rows } = await sql<AppFacts>`
      select id, provider, host, is_enabled, has_credential, set_at, recent_checks
      from app.provider_app_facts()`.execute(trx);
    return rows;
  });

/** One transaction as the main app's role with no organization: it alone opens an app and records a check. */
export const asMain = <Result>(
  { app, clock, ids, jobs, kind }: JobContext,
  work: (call: PortCall<Trx>) => Promise<Result>,
): Promise<Result> =>
  asJob({ database: app, clock, ids, jobs }, { server: 'main', orgId: null, jobKind: kind }, work);

/**
 * Has the page that asked for a check read again now, after the row is committed. It is no record, so a page that
 * misses it reads later. Without an organization it goes to the platform's team.
 */
export const announceCheck = (
  { redis, log }: Pick<JobContext, 'redis' | 'log'>,
  orgId: string | null,
  about: { readonly kind: 'connector' | 'connection'; readonly id: string },
): Promise<void> =>
  announceProgress(redis, orgId, about).catch((error: unknown) =>
    log.warn({ error: errorText(error) }, 'The end of a check was not announced'),
  );

export interface Reached {
  readonly provider: string;
  /** The one server that the app is for. Null: all of them. */
  readonly host: string | null;
  /** Whether a connection on this server is switched off, by this app or by another one it needs. */
  isOff(host: string): boolean;
}

/**
 * The providers whose connections work through an app, as `load` of `packages/connectors/src/core/engine.ts`
 * reads it: a connection stops with the app that its adapter names, and with the line of its own provider.
 */
export async function reachedThrough(
  app: Pick<AppFacts, 'provider' | 'host'>,
  all: readonly AppFacts[],
): Promise<Reached[]> {
  const off = new Set(all.filter((one) => !one.is_enabled).map((one) => `${one.provider}@${one.host}`));
  const reached: Reached[] = [];
  for (const [provider, adapter] of await adapters()) {
    if (provider !== app.provider && adapter.app !== app.provider) continue;
    const hasHosts = adapter.registerApp !== undefined;
    // The app on one server is for the connections there. One without a server is for all.
    if (app.host !== '' && !hasHosts) continue;
    reached.push({
      provider,
      host: app.host === '' ? null : app.host,
      isOff: (host) =>
        off.has(`${provider}@`) ||
        (adapter.app !== undefined && off.has(`${adapter.app}@${hasHosts ? host : ''}`)),
    });
  }
  return reached;
}
