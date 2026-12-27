import { ConfigFault, type RunConfig, readOrigin } from '../types.ts';

function readHttpsUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value === '' || !URL.canParse(value)) return null;
  const parsed = new URL(value);
  return parsed.protocol === 'https:' && parsed.username === '' && parsed.password === ''
    ? parsed.href
    : null;
}

/** One build serves every deployment, so the page asks its own host where the API is. */
export async function readConfig(): Promise<RunConfig> {
  let body: unknown;
  try {
    const response = await fetch('/config.json', { cache: 'no-store', credentials: 'omit' });
    body = await response.json();
  } catch (error) {
    throw new ConfigFault(error);
  }
  if (typeof body !== 'object' || body === null) throw new ConfigFault();
  const { api_origin, web_push_key, cancel_url } = body as {
    api_origin?: unknown;
    web_push_key?: unknown;
    cancel_url?: unknown;
  };
  return {
    apiOrigin: readOrigin(api_origin),
    webPushKey: typeof web_push_key === 'string' && web_push_key !== '' ? web_push_key : null,
    cancelUrl: readHttpsUrl(cancel_url),
  };
}
