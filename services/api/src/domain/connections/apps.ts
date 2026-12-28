/** The platform's apps as an organization meets them: switched on or not, and there or not. Never a key. */
import { sql } from 'kysely';
import type { ReadContext } from '../../context.ts';
import type { Adapters } from './adapters.ts';

export interface PlatformApps {
  /** SuperSEO switched the provider off, or the app that its connections go through, there or on that server. */
  isOff(provider: string, host?: string): boolean;
  /** An app that the connections of the provider need, and that has no credential. */
  lacksApp(provider: string): boolean;
}

export async function platformApps(ctx: Pick<ReadContext, 'trx'>, adapters: Adapters): Promise<PlatformApps> {
  const rows = await ctx.trx
    .selectFrom('provider_apps')
    .select(['provider', 'host', 'is_enabled', sql<boolean>`ciphertext is not null`.as('has_key')])
    .execute();
  const byProvider = new Map(rows.filter(({ host }) => host === '').map((row) => [row.provider, row]));
  const offAt = new Set(rows.filter((row) => !row.is_enabled).map((row) => `${row.provider}@${row.host}`));
  const appOf = (provider: string) => adapters.get(provider)?.app;
  return {
    isOff: (provider, host = '') =>
      [`${provider}@`, `${appOf(provider) ?? provider}@`, `${appOf(provider) ?? provider}@${host}`].some(
        (place) => offAt.has(place),
      ),
    lacksApp(provider) {
      const app = appOf(provider);
      // On a provider with many servers the app is registered when the first person connects there.
      if (app === undefined || adapters.get(provider)?.registerApp !== undefined) return false;
      return byProvider.get(app)?.has_key !== true;
    },
  };
}
