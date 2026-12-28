/** Connections to outside providers. Chapter 04. An adapter lives in src/providers/<provider>/index.ts. */
export * from './core/adapter.ts';
export { type Capture, createCapture, type RawFile, readRaw, removeRaw } from './core/capture.ts';
export type { Finished, Prepared } from './core/connecting.ts';
export {
  type ContextOf,
  type ContextParts,
  createContext,
  createMintCache,
  type MadeContext,
  type OwnInstance,
} from './core/context.ts';
export type { SecretAt, SecretFacts, StoredSlot } from './core/credentials.ts';
export type { ConnectorSecrets, HostOptions, PlatformAppRow } from './core/engine.ts';
export * from './core/errors.ts';
export { bytesOf, type Exchange, exchangeSchema } from './core/exchange.ts';
export type { ConnectionState, Look, LostConnection } from './core/health.ts';
export {
  type ConnectorHost,
  createConnectorHost,
  type ReadRequest,
  type ReadResult,
  type WriteRequest,
  type WriteResult,
} from './core/host.ts';
export {
  createHttp,
  type FailedAnswer,
  type Http,
  type HttpAnswer,
  type HttpOptions,
  type HttpRequest,
  type OutgoingRequest,
  type ReadError,
  readRetryAfter,
} from './core/http.ts';
export { type JwtToSign, signJwt } from './core/jwt.ts';
export { loadConnectors } from './core/load.ts';
export { missingAdapters, neededProviders } from './core/needed.ts';
export * from './core/oauth.ts';
export { createInstanceFetch, createOutsideFetch, isPublicIp } from './core/outside-fetch.ts';
export type { ProviderLimit } from './core/pace.ts';
export { type Page, type ReadPages, readPages } from './core/pages.ts';
export { createConnectorPort, refusalOf } from './core/port.ts';
