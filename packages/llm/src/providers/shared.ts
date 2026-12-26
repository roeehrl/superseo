import { ProviderError, type ProviderKeys } from '../provider.ts';

/** One client for one key. A key that was changed gets a new client with the next call. */
export function createKeyedClient<Client>(
  provider: string,
  keys: ProviderKeys,
  make: (key: string) => Client,
): () => Promise<Client> {
  let current: { key: string; client: Client } | undefined;
  return async () => {
    const key = await keys.read(provider);
    if (key === null || key === '') throw new ProviderError('auth', `No key is set for ${provider}`);
    if (current?.key !== key) current = { key, client: make(key) };
    return current.client;
  };
}

/** The words of a failure, with the key taken out wherever a provider repeated it. */
export function messageWithout(key: string | null, error: Error): string {
  return key === null || key === '' ? error.message : error.message.replaceAll(key, '(the key)');
}
