/** Makes what an adapter works with, for one call. It has no database: tests and recordings use it too. */
import { createHash } from 'node:crypto';
import type { FileStore, RatePort } from '@superseo/api-contract/ports';
import type { Clock, IdSource } from '@superseo/api-contract/primitives';
import {
  type ConnectionFacts,
  type Connector,
  type ConnectorContext,
  type Credential,
  manifestEntry,
} from './adapter.ts';
import type { Capture } from './capture.ts';
import { ConnectorError } from './errors.ts';
import { createHttp, type SentRequest } from './http.ts';
import { createPace } from './pace.ts';
import { createRedactor, type Redactor } from './redact.ts';

/** The tokens that were made from credentials, for as long as the program runs. */
export interface MintCache {
  get(key: string): { value: string; expires_at: Date } | undefined;
  set(key: string, token: { value: string; expires_at: Date }): void;
  /** Forgets those of one credential, after the provider refused one. */
  drop(owner: string): void;
}

export function createMintCache(): MintCache {
  const held = new Map<string, { value: string; expires_at: Date }>();
  return {
    get: (key) => held.get(key),
    set(key, token) {
      // The oldest goes first. A token that is missing is made again.
      const [oldest] = held.keys();
      if (held.size >= 2_000 && oldest !== undefined) held.delete(oldest);
      held.set(key, token);
    },
    drop(owner) {
      for (const key of held.keys()) if (key.startsWith(`${owner} `)) held.delete(key);
    },
  };
}

export interface ContextParts {
  readonly fetch: typeof fetch;
  readonly rates: RatePort;
  readonly clock: Clock;
  readonly ids: IdSource;
  readonly mints: MintCache;
}
export type HostParts = ContextParts & { readonly files: FileStore };

export interface ContextOf {
  readonly orgId: string;
  readonly host?: string;
  readonly connection?: ConnectionFacts | null;
  readonly credential?: Credential | null;
  readonly app?: Credential | null;
  readonly quota_shares?: Readonly<Record<string, unknown>>;
  readonly longest_wait_ms?: number;
  readonly capture?: Capture;
  readonly signal?: AbortSignal;
  /** Told of every request that goes out with the credential. */
  readonly sent?: (request: SentRequest) => void;
}

/** What a context needs of an adapter. The platform's own app has it too, for its check. */
export type Speaker = Pick<
  Connector,
  'provider' | 'hosts' | 'app_host' | 'downloads' | 'public_fields' | 'limits' | 'authorize' | 'readError'
>;

export interface MadeContext {
  readonly context: ConnectorContext;
  readonly redactor: Redactor;
  /** How many requests arrived, or may have, that are not safe to repeat. */
  readonly arrived: () => number;
  /** What the adapter said that it cost. */
  readonly cost: () => number | null;
  /** Forgets the tokens made from this credential. */
  forgetMints(): void;
}

/** OAuth shows it in the address of the consent. */
const alwaysPublic = 'client_id';

/** Every text of a credential, except in the fields that are said to be public. */
export function secretsIn(credential: unknown, publicFields: readonly string[] = []): string[] {
  if (typeof credential === 'string') return [credential];
  if (typeof credential !== 'object' || credential === null) return [];
  return Object.entries(credential).flatMap(([name, value]) =>
    name === alwaysPublic || publicFields.includes(name) ? [] : secretsIn(value, publicFields),
  );
}

export const nameOf = (connector: Pick<Connector, 'provider'>): string => manifestEntry(connector).name;

export function createContext(parts: ContextParts, connector: Speaker, of: ContextOf): MadeContext {
  const { clock, ids, mints } = parts;
  const { provider, public_fields } = connector;
  const { orgId, credential = null, app = null, connection = null, signal } = of;
  const host = of.host ?? connection?.host ?? '';
  const name = nameOf(connector);
  const redactor = createRedactor([
    ...secretsIn(credential, public_fields),
    ...secretsIn(app, public_fields),
  ]);
  const hosts = typeof connector.hosts === 'function' ? connector.hosts(host) : connector.hosts;
  const named = app === null ? null : (connector.app_host?.(app) ?? null);
  let arrived = 0;
  let cost: number | null = null;
  const missing = (what: string) =>
    new ConnectorError('not_connected', `${name} has no ${what}`, { provider });
  // A new credential has a new owner, so nothing of the old one is used after a reconnect.
  const owner = createHash('sha256')
    .update(JSON.stringify([provider, host, connection?.external_id ?? null, credential, app]))
    .digest('hex');

  const http = createHttp({
    provider,
    name,
    hosts: named === null ? hosts : [...hosts, named],
    downloads: connector.downloads ?? [],
    fetch: parts.fetch,
    clock,
    redactor,
    authorize: (request) => connector.authorize?.(context, request),
    readError: (answer) => connector.readError?.(answer) ?? null,
    pace: createPace({
      provider,
      name,
      limits: connector.limits,
      rates: parts.rates,
      clock,
      orgId,
      connectionId: connection?.id ?? null,
      host,
      quota_shares: of.quota_shares ?? {},
      ...(of.longest_wait_ms === undefined ? {} : { longest_wait_ms: of.longest_wait_ms }),
    }),
    ...(of.sent === undefined ? {} : { sent: of.sent }),
    arrived: () => {
      arrived += 1;
    },
    ...(of.capture === undefined
      ? {}
      : { keep: (exchange) => of.capture?.keep(exchange) ?? Promise.resolve() }),
    ...(signal === undefined ? {} : { signal }),
  });

  const context: ConnectorContext = {
    http,
    clock,
    ids,
    host,
    connection,
    get credential() {
      if (credential === null) throw missing('credential for this');
      return credential;
    },
    get app() {
      if (app === null) throw missing('app of the platform');
      return app;
    },
    ...(signal === undefined ? {} : { signal }),
    async mint(tokenName, make) {
      const key = `${owner} ${tokenName}`;
      const held = mints.get(key);
      const token =
        held !== undefined && held.expires_at.getTime() - clock.now().getTime() > 60_000
          ? held
          : await make();
      redactor.hold(token.value);
      mints.set(key, token);
      return token.value;
    },
    cost(micros) {
      cost = (cost ?? 0) + micros;
    },
  };
  return {
    context,
    redactor,
    arrived: () => arrived,
    cost: () => cost,
    forgetMints: () => mints.drop(owner),
  };
}
