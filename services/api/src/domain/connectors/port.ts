/** The connectors over the credentials, the files and the machines of this program. Chapter 04. */

import type { ConnectorPort } from '@superseo/api-contract/ports';
import {
  type ConnectorHost,
  createConnectorHost,
  createConnectorPort,
  createOutsideFetch,
  loadConnectors,
} from '@superseo/connectors';
import type { Trx } from '@superseo/db';
import { definePort, laterPort, type Parts } from '../../wiring/define.ts';
import { notOnAdmin } from '../../wiring/unbuilt.ts';
import { holdTasks } from '../connections/waiting.ts';
import { asJob } from '../machines/call.ts';
import { raiseReconnect } from '../machines/reconnect.ts';
import { actOf } from '../release/desk.ts';
import type { Secrets } from '../secrets/secrets.ts';

/** The port's one method for a handler, and the whole host for the connecting operations and the jobs. */
export interface ConnectorsPort extends ConnectorPort<Trx> {
  readonly host: ConnectorHost;
  /** Where the consent page of a provider sends the person back to. */
  readonly returnAddress: (provider: string) => string;
  /** The host of the page behind each opt-out link. */
  readonly opt_out_host: string;
}

async function createHost(parts: Parts): Promise<ConnectorHost> {
  const { database, clock, ids, ports } = parts;
  return createConnectorHost({
    connectors: await loadConnectors(),
    inOrg: (orgId, work) =>
      asJob(
        { database, clock, ids, jobs: ports.jobs },
        { server: 'main', orgId, jobKind: 'connection.health_check' },
        work,
      ),
    secrets: laterPort(parts, 'secrets') as Secrets,
    machines: laterPort(parts, 'machines'),
    files: laterPort(parts, 'files'),
    rates: laterPort(parts, 'rates'),
    fetch: parts.outside ?? createOutsideFetch(),
    clock,
    ids,
    async whenLost(call, lost) {
      await raiseReconnect(call, lost);
      await holdTasks(actOf(call), lost.id, 'lost');
    },
  });
}

export default definePort(['connectors'], async (parts) => {
  if (parts.server === 'admin') return { connectors: notOnAdmin('connectors') as ConnectorsPort };
  const host = await createHost(parts);
  const { apiOrigin } = parts.config;
  const connectors: ConnectorsPort = {
    ...createConnectorPort(host),
    host,
    returnAddress: (provider) => new URL(`/connect/${provider}/return`, apiOrigin).href,
    opt_out_host: new URL(apiOrigin).host,
  };
  return { connectors };
});
