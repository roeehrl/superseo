/**
 * The rank-tracking vendor is DataForSEO, as for the keyword data: its App Data API gives the results of the App
 * Store's own search for a term, and is paid by the task with no plan. The account is the platform's: `login` and
 * `password` in `provider_apps`, under `store_rank_vendor`.
 */
import { z } from 'zod';
import type { Credential } from '../../core/adapter.ts';
import { ConnectorError } from '../../core/errors.ts';
import { basicOf, createDataForSeo } from '../dataforseo/client.ts';

export const provider = 'store_rank_vendor';
export const vendor = createDataForSeo({ provider, name: 'the rank-tracking vendor', is_ours: true });

const accountSchema = z.object({ login: z.string().min(1), password: z.string().min(1) });

/** The account by its two parts, or as the one line `login:password`. */
export function authorizationOf(app: Credential): string {
  const { secret } = app;
  const cut = typeof secret === 'string' ? secret.indexOf(':') : -1;
  const parsed = accountSchema.safeParse(
    typeof secret === 'string' && cut > 0
      ? { login: secret.slice(0, cut), password: secret.slice(cut + 1).trim() }
      : app,
  );
  if (!parsed.success) {
    throw new ConnectorError('not_connected', 'The platform has no account at the rank-tracking vendor', {
      provider,
    });
  }
  return basicOf(parsed.data);
}
