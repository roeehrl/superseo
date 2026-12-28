/**
 * The port `connectors` of @superseo/api-contract/ports: a read for a handler while somebody waits.
 *
 * It answers reads alone. A write needs a key that stays the same at every try, which the port has no place
 * for, so writes go through `host.write` from the job that owns them.
 */
import { refuse } from '@superseo/api-contract/ops';
import type { ConnectorPort } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { ConnectorError } from './errors.ts';
import type { ConnectorHost } from './host.ts';

/** A person waits: a longer pause is told to them, with the time. */
const longestWaitMs = 5_000;

export function refusalOf(error: ConnectorError): Error {
  const { kind, message, retry_at } = error;
  switch (kind) {
    case 'not_found':
      return refuse.notFound('record at the provider');
    case 'invalid':
      return refuse.invalid('args', message);
    case 'rate_limited':
    case 'quota_spent':
    case 'unavailable':
    case 'timeout':
    case 'in_progress':
      return refuse.limit(message, retry_at ?? undefined);
    case 'budget_spent':
      return refuse.budget(message);
    case 'paused':
    case 'connector_off':
    case 'app_refused':
      return refuse.paused(message);
    case 'credential_refused':
    case 'connection_lost':
      return refuse.state('lost', message, 'connection.reconnect');
    case 'not_connected':
      return refuse.state('not_connected', message, 'connection.connect');
    case 'forbidden':
    case 'read_only':
      return refuse.state('degraded', message, 'connection.reconnect');
    case 'not_selected':
      return refuse.state('not_selected', message, 'connection.update');
    case 'already_connected':
      return refuse.state('healthy', message);
    case 'unexpected_answer':
    case 'unknown_outcome':
    case 'cancelled':
      return error;
  }
}

export function createConnectorPort(host: Pick<ConnectorHost, 'read'>): ConnectorPort<Trx> {
  return {
    async call({ orgId, caller }, { provider, connection_id, method, args }) {
      if (orgId === null) throw new Error('A connector is called for an organization');
      try {
        const { answer } = await host.read(orgId, {
          provider,
          connection_id,
          method,
          args,
          run_id: caller.kind === 'platform_agent' ? caller.runId : null,
          keep_raw: false,
          longest_wait_ms: longestWaitMs,
        });
        return answer;
      } catch (error) {
        throw error instanceof ConnectorError ? refusalOf(error) : error;
      }
    },
  };
}
