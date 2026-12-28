/**
 * The key of the platform's Google app, which opens PageSpeed Insights and the Chrome UX Report. It is `api_key` in the
 * credential of that app (`connector.key_set` of `google`). It goes in a header, so that it is in no address.
 */
import type { ConnectorContext } from '../../core/adapter.ts';
import { ConnectorError } from '../../core/errors.ts';
import type { OutgoingRequest } from '../../core/http.ts';

export function authorizeWithKey(provider: string, context: ConnectorContext, { headers }: OutgoingRequest) {
  const { api_key } = context.app;
  if (typeof api_key !== 'string' || api_key === '') {
    throw new ConnectorError('not_connected', 'The platform has no Google API key', { provider });
  }
  headers.set('x-goog-api-key', api_key);
}
