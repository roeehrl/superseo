/** The connectors over the credentials, the files and the machines of this program. Chapter 04. */

import type { ConnectorPort } from '@superseo/api-contract/ports';
import {
  type ConnectorHost,
  createConnectorHost,
  createConnectorPort,
  createInstanceFetch,
  createOutsideFetch,
  loadConnectors,
} from '@superseo/connectors';
import type { Trx } from '@superseo/db';
import { definePort, laterPort, type Parts } from '../../wiring/define.ts';
import { notOnAdmin } from '../../wiring/unbuilt.ts';
import { holdTasks } from '../connections/waiting.ts';
import { asJob } from '../machines/call.ts';
import { raiseReconnect } from '../machines/reconnect.ts';
import { holdPeople } from '../outreach/index.ts';
import { actOf, follow } from '../release/desk.ts';
import type { Secrets } from '../secrets/secrets.ts';

/** The port's one method for a handler, and the whole host for the connecting operations and the jobs. */
export interface ConnectorsPort extends ConnectorPort<Trx> {
  readonly host: ConnectorHost;
  /** Where the consent page of a provider sends the person back to. */
  readonly returnAddress: (provider: string) => string;
  /** The host of the page behind each opt-out link. */
  readonly opt_out_host: string;
  /** Where the payment provider sends the owner back to after paying or managing the plan. */
  readonly billing_return: string;
}

/** The services that the platform runs itself. Each is called by its own adapter alone, and at this address alone. */
function instancesOf({ config: { values }, outside }: Parts) {
  if (values.ROUTE_TABLE !== 'main') throw new Error('The admin server calls no provider');
  const address = values.WEB_SEARCH_ORIGIN;
  return { web_search: { address, fetch: outside ?? createInstanceFetch(address) } };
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
    instances: instancesOf(parts),
    clock,
    ids,
    deployment: parts.config.values.DEPLOYMENT,
    async whenLost(call, lost) {
      await raiseReconnect(call, lost);
      const desk = actOf(call);
      await holdTasks(desk, lost.id, 'lost');
      const mailboxes = await call.trx
        .selectFrom('mailboxes')
        .select(['id', 'state'])
        .where('org_id', '=', call.orgId)
        .where('connection_id', '=', lost.id)
        .where('state', 'not in', ['removed', 'reconnect_needed'])
        .forUpdate()
        .execute();
      for (const box of mailboxes) {
        await holdPeople(desk, box.id, 'mailbox_stopped');
        await follow(desk, 'mailboxes', box.id, {
          from: [box.state],
          to: 'reconnect_needed',
          set: { state_reason: lost.reason },
          event: 'mailbox.access_lost',
        });
      }
    },
  });
}

export default definePort(['connectors'], async (parts) => {
  if (parts.server === 'admin') return { connectors: notOnAdmin('connectors') as ConnectorsPort };
  const host = await createHost(parts);
  const { apiOrigin, appOrigin } = parts.config;
  const connectors: ConnectorsPort = {
    ...createConnectorPort(host),
    host,
    returnAddress: (provider) => new URL(`/connect/${provider}/return`, apiOrigin).href,
    opt_out_host: new URL(apiOrigin).host,
    billing_return: new URL('/settings?section=billing', appOrigin).href,
  };
  return { connectors };
});
