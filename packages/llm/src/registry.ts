/** The adapters by the key of their provider. A new provider is one line here and one adapter beside it. */
import type { Database } from '@superseo/db';
import type { ModelLayer } from './layer.ts';
import type { AdapterDeps, CheckResult, ModelProvider } from './provider.ts';
import { createAnthropicProvider } from './providers/anthropic.ts';
import { createGeminiProvider } from './providers/gemini.ts';

const adapters: Readonly<Record<string, (deps: AdapterDeps) => ModelProvider>> = {
  anthropic: createAnthropicProvider,
  gemini: createGeminiProvider,
};

export const createProviders = (deps: AdapterDeps): ModelProvider[] =>
  Object.values(adapters).map((create) => create(deps));

/**
 * Checks every provider that is switched on, or the one that is named, and keeps what came of it in `ai_providers`, on the admin app's
 * handle. For the platform's sweep and for `provider.check`.
 */
export async function storeProviderChecks(
  layer: Pick<ModelLayer, 'check'>,
  platform: Database,
  clock: { now(): Date },
  only?: string,
): Promise<ReadonlyMap<string, CheckResult>> {
  const caller = { kind: 'job', app: 'admin' } as const;
  const rows = await platform.transaction(caller, (trx) => {
    const all = trx.selectFrom('ai_providers').select('key');
    // One that is named is checked also while it is off: a person tries its key before switching it on.
    return (only === undefined ? all.where('is_enabled', '=', true) : all.where('key', '=', only)).execute();
  });
  const results = new Map<string, CheckResult>();
  await Promise.all(rows.map(async ({ key }) => results.set(key, await layer.check(key))));
  await platform.transaction(caller, async (trx) => {
    for (const [key, result] of results) {
      await trx
        .updateTable('ai_providers')
        .set({
          checked_at: clock.now(),
          check_ok: result.ok,
          check_detail: result.detail.slice(0, 1000),
          check_ms: Math.max(0, Math.round(result.ms)),
        })
        .where('key', '=', key)
        .execute();
    }
  });
  return results;
}
