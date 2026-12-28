/**
 * The ports as this package makes them. Some have more than their contract names, for the operations and the
 * jobs that own the part: `ctx.guardrails.dryRun`, `ctx.page.views`, `ctx.connectors.host`.
 */
import type { Ports } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import type { Guardrails } from '@superseo/guardrails';
import type { ModelLayer } from '@superseo/llm';
import type { ConnectorsPort } from './domain/connectors/port.ts';
import type { Secrets } from './domain/secrets/secrets.ts';
import type { PageViewsPort } from './hub/port.ts';

export interface WholePorts extends Ports<Trx> {
  readonly guardrails: Guardrails;
  readonly model: ModelLayer;
  readonly page: PageViewsPort;
  readonly connectors: ConnectorsPort;
  /** `openProviderKey` and `openPlatformApp` are for the worker: a handler has no use for them. */
  readonly secrets: Secrets;
}
