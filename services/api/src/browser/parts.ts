/** What the files of this folder share: the running server, and its work as the browser's own job. */
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import type { BrokerKeys } from '../domain/browser/broker-keys.ts';
import type { Brokers } from '../domain/browser/brokers.ts';
import { asJob } from '../domain/machines/call.ts';
import type { Api } from '../wiring/define.ts';

export interface BrowserParts {
  readonly api: Api;
  readonly brokers: Brokers;
  readonly brokerKeys: readonly BrokerKeys[];
  readonly platformHosts: readonly string[];
}

/** One transaction in one organization, as the broker that reports: a caller of the kind `job`. */
export function inOrg<Result>(
  { api }: Pick<BrowserParts, 'api'>,
  orgId: string,
  work: (call: PortCall<Trx>) => Promise<Result>,
): Promise<Result> {
  const { database, clock, ids, ports } = api;
  const parts = { database, clock, ids, jobs: ports.jobs };
  return asJob(parts, { server: 'main', orgId, jobKind: 'browser.broker' }, work);
}
