/**
 * What the pipeline and the handlers need from others, as types. A package implements one of these and never
 * imports a service. `Trx` is the open transaction: `Trx` of `@superseo/db` in the services.
 */

import type { FileStore } from './files.ts';
import type { GuardrailPort } from './guardrails.ts';
import type { JobPort } from './jobs.ts';
import type { MachinePort } from './machines.ts';
import type { ModelPort } from './model.ts';
import type { BrowserPort, ConnectorPort, PagePort } from './outside.ts';
import type { RatePort } from './rates.ts';
import type { AutonomyPort, ReleasePort } from './release.ts';
import type { SecretsPort } from './secrets.ts';

export * from './call.ts';
export * from './caller.ts';
export * from './files.ts';
export * from './guardrails.ts';
export * from './jobs.ts';
export * from './machines.ts';
export * from './model.ts';
export * from './outside.ts';
export * from './rates.ts';
export * from './release.ts';
export * from './secrets.ts';

export interface Ports<Trx = unknown> {
  readonly autonomy: AutonomyPort<Trx>;
  readonly release: ReleasePort<Trx>;
  readonly machines: MachinePort<Trx>;
  readonly guardrails: GuardrailPort<Trx>;
  readonly secrets: SecretsPort<Trx>;
  readonly browser: BrowserPort<Trx>;
  readonly page: PagePort<Trx>;
  readonly connectors: ConnectorPort<Trx>;
  readonly jobs: JobPort<Trx>;
  readonly files: FileStore;
  readonly model: ModelPort;
  readonly rates: RatePort;
}
export type PortName = keyof Ports;
