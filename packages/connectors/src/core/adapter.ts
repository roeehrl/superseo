/**
 * The one interface that every provider's adapter implements. Chapter 04 section 1.
 *
 * An adapter is the default export of `src/providers/<provider>/index.ts`, made with `defineConnector`. It
 * says how the provider is connected, checked, read and written to, and holds no state: the database, the
 * credentials, the pace, the budget and the raw files are the host's (./host.ts).
 */
import {
  type CredentialKind,
  isProviderKey,
  provider as providerEntry,
} from '@superseo/api-contract/manifest/providers';
import type { Clock, IdSource } from '@superseo/api-contract/primitives';
import type { z } from 'zod';
import type { FailedAnswer, Http, OutgoingRequest, ReadError } from './http.ts';
import type { ProviderLimit } from './pace.ts';
import type { AppQuota, PlatformApp } from './platform-app.ts';

export type {
  AppCheck,
  AppCredential,
  AppPart,
  AppQuota,
  CheckedApp,
  OpenedApp,
  PlatformApp,
  QuotaReading,
} from './platform-app.ts';
export { missingParts, oauthClientParts, oneKey } from './platform-app.ts';

/** A credential, as the adapter gave it: tokens, keys, and what belongs to them. It is stored sealed. */
export type Credential = Readonly<Record<string, unknown>>;

/** A property, an app, a repository, a page: what a connection was given. */
export interface GrantedResource {
  /** The provider's own reference, as `connections.selected_resources` holds it. */
  readonly ref: string;
  readonly name: string;
  readonly kind?: string;
}

/** What a finished connection gives. */
export interface Grant {
  /** Overrides the manifest's default credential kind when a connector supports an alternate mode (e.g. delegated service account). */
  readonly credential_kind?: CredentialKind;
  /** Null when nothing of the customer's is stored: an installation of our app, a public source. */
  readonly credential: Credential | null;
  /** When the token ends that is used for calls. Null: it does not, or nobody knows. */
  readonly expires_at: Date | null;
  /** When it ends for good, and a person has to connect again. */
  readonly ends_at: Date | null;
  readonly external_id: string;
  readonly external_name: string;
  readonly scopes: readonly string[];
  readonly can_write: boolean;
  readonly resources: readonly GrantedResource[];
}

export type Renewal = Pick<Grant, 'expires_at' | 'ends_at'> & { readonly credential: Credential };

/** What an adapter knows of the connection it works for. */
export interface ConnectionFacts {
  readonly id: string;
  /** The server, where one provider has many. Empty elsewhere. */
  readonly host: string;
  readonly external_id: string | null;
  readonly external_name: string | null;
  readonly scopes: readonly string[];
  readonly can_write: boolean;
  readonly granted_resources: readonly GrantedResource[];
  readonly selected_resources: readonly string[];
}

/** Where the program runs, as its configuration says (`DEPLOYMENT`). */
export type Deployment = 'production' | 'staging' | 'development';

/** What every function of an adapter works with. */
export interface ConnectorContext {
  readonly http: Http;
  readonly clock: Clock;
  readonly ids: IdSource;
  /** For a provider whose live key works in production alone: a restored backup carries that key to another machine. */
  readonly deployment: Deployment;
  /** The credential of the slot that the operation names. Throws `not_connected` when there is none. */
  readonly credential: Credential;
  /** The platform's own app at the provider. Throws `not_connected` when none was set. */
  readonly app: Credential;
  readonly host: string;
  /** The address of the platform's own instance, for an adapter with `own_instance`. No slash at its end. Null: there is none. */
  readonly instance: string | null;
  /** Null while it is being connected, and for a source with no connection. */
  readonly connection: ConnectionFacts | null;
  readonly signal?: AbortSignal;
  /**
   * A token that is made from the credential, such as one signed with a key. It is made when none is held
   * that lasts another minute, kept in memory, and never stored.
   */
  mint(name: string, make: () => Promise<{ value: string; expires_at: Date }>): Promise<string>;
  /** For a paid read: what it really cost, where the answer says so. */
  cost(micros: number): void;
}

export type Slot = 'read' | 'write' | 'member';

// ---------------------------------------------------------------------------------------------- connecting

interface ConsentStart {
  /** Where the provider sends the person back to. */
  readonly redirect_uri: string;
  /** Goes to the provider and comes back. The host checks it. */
  readonly state: string;
  readonly can_write: boolean;
}

/** `oauth`: the person agrees at the provider. `app_install`: the person installs the platform's app. */
export interface ConsentConnect {
  readonly kind: 'oauth' | 'app_install';
  /** Optional programmatic credential fields accepted without redirecting through a browser. */
  readonly fields?: readonly KeyField[];
  /** Optional programmatic connect handler when `values` are submitted directly. */
  readonly accept?: KeyConnect['accept'];
  /** `keep` is stored sealed until the person is back, such as the verifier of PKCE. */
  start(context: ConnectorContext, given: ConsentStart): Promise<{ url: string; keep: Credential }>;
  /** Checks what came back, with a call to the provider. `credential` of the context is `keep`. */
  finish(
    context: ConnectorContext,
    given: { readonly params: Readonly<Record<string, string>>; readonly redirect_uri: string },
  ): Promise<Grant>;
}

export interface KeyField {
  readonly name: string;
  readonly label: string;
  /** A field that is not secret is a key's id or an address, and may be shown while it is typed. */
  readonly secret: boolean;
  /** False: it may stay empty. */
  readonly required: boolean;
}

/** The person enters a key, a file of a service account or an app password. */
export interface KeyConnect {
  readonly kind: 'key';
  readonly fields: readonly KeyField[];
  /** Tries it with a call to the provider, so that a wrong key is refused at once and never stored. */
  accept(
    context: ConnectorContext,
    given: { readonly values: Readonly<Record<string, string>>; readonly can_write: boolean },
  ): Promise<Grant>;
}

/** A public source, read with no credential. */
export interface OpenConnect {
  readonly kind: 'none';
}

export type Connect = ConsentConnect | KeyConnect | OpenConnect;

// ---------------------------------------------------------------------------------------------- operations

/** Written with method syntax, so that adapters with arguments of their own fit in one map. */
export interface ReadOperation<Args = unknown, Answer = unknown> {
  readonly args: z.ZodType<Args>;
  /** The key of `connections.capabilities` that it needs, such as `reviews.read`. */
  readonly capability: string;
  /** `read` when it is left out. */
  readonly slot?: Slot;
  /** For a provider that is paid per read: the most it can cost, in micros. Chapter 23 section 16. */
  cost_micros?(args: Args): number;
  /** Which resource of the connection it is about, where its arguments say so in another way than all others. */
  target?(args: Args): string | null;
  run(context: ConnectorContext, args: Args): Promise<Answer>;
}

/**
 * How a write is made safe to ask for twice.
 *   safe   the provider takes our key, or the write sets a value: the same request is sent again
 *   find   the provider can be asked whether it is there: `find` is called before anything is sent again
 *   never  neither: when nobody knows whether it arrived, a person decides
 */
export type Repeat = 'safe' | 'find' | 'never';

export interface WriteOperation<Args = unknown, Answer = unknown> {
  readonly args: z.ZodType<Args>;
  /** The ids and addresses that are kept with the key, so that asking again answers the same. */
  readonly answer: z.ZodType<Answer>;
  readonly capability: string;
  readonly slot?: Slot;
  readonly repeat: Repeat;
  /** As that of a read. */
  target?(args: Args): string | null;
  /** For `find`: what the write made, or null when it did not happen. */
  find?(context: ConnectorContext, args: Args, write: { key: string; since: Date }): Promise<Answer | null>;
  /** `key` is the same at every try: it goes to the provider wherever it takes one. */
  run(context: ConnectorContext, args: Args, write: { key: string }): Promise<Answer>;
}

export const read = <Args, Answer>(operation: ReadOperation<Args, Answer>) => operation;
export const write = <Args, Answer>(operation: WriteOperation<Args, Answer>) => operation;

export type CapabilityState =
  { readonly state: 'works' } | { readonly state: 'refused'; readonly reason: string };

export interface CheckResult {
  /** What works and what does not. A key that is left out keeps what it had. */
  readonly capabilities: Readonly<Record<string, CapabilityState>>;
  /** How much of the provider's quota is used, from 0 to 1. Null when it does not say. */
  readonly quota_used: number | null;
  /** What the connection was given, as it is now. Left out: as before. */
  readonly resources?: readonly GrantedResource[];
  readonly scopes?: readonly string[];
}

// ------------------------------------------------------------------------------------------------- adapter

/**
 * How an operation says which property, app or repository it is about. Where a person chose some of those that
 * were granted (`connections.selected_resources`), the host refuses every other one, and an operation that does
 * not say which.
 */
export interface Resources {
  /** The argument that names it, as `GrantedResource.ref` does. */
  readonly arg: string;
  /** The operations that are about none of them, such as the list of all. */
  readonly none: readonly string[];
  /** What was never granted is public there, and may be named all the same. */
  readonly are_public?: true;
}

export interface Connector {
  readonly provider: string;
  /**
   * The hosts of its API. A function for a provider with many servers: it is given the one of the
   * connection, which `readHost` has checked.
   */
  readonly hosts: readonly string[] | ((host: string) => readonly string[]);
  /**
   * One more host of its API: the one that the credential of the platform's app names, for a provider whose address
   * a person of the platform sets. Null: it names none, or no host.
   */
  app_host?(app: Credential): string | null;
  /**
   * It asks a service that the platform runs itself, whose address is a setting of the environment and may lie in the
   * private network of the stack. That one address is called, over http too, beside `hosts` (./outside-fetch.ts).
   */
  readonly own_instance?: true;
  /** Where files are fetched from, without the credential. */
  readonly downloads?: readonly string[];
  /** Whose app of the platform it uses: a row of `provider_apps`, often of another provider (`google`). */
  readonly app?: string;
  /** What that app's credential is made of, how it is tried, and its quota. The same object for all it serves. */
  readonly platform_app?: PlatformApp;
  /** The quotas of the platform's app that its calls use. Left out: its calls of a day are counted. */
  readonly app_quotas?: readonly AppQuota[];
  /** For a provider with many servers: makes `social.example` of what a person typed, or null. */
  readHost?(typed: string): string | null;
  /** For a server where the platform has no app yet: registers one. */
  registerApp?(
    context: ConnectorContext,
    given: { readonly redirect_uri: string },
  ): Promise<{ name: string; credential: Credential }>;
  readonly connect: Connect;
  /** Where the credential of a connection lives, when it is not `connection_secrets`. */
  readonly credential_place?: 'provider_apps' | 'none';
  /** The fields of a credential that are no secret, such as an account id: they may be seen in raw files. */
  readonly public_fields?: readonly string[];
  /** Left out: a connection of it has no resources among which a person chooses. */
  readonly resources?: Resources;
  /** Every key of `connections.capabilities` that it can have. */
  readonly capabilities: readonly string[];
  readonly limits: readonly ProviderLimit[];
  /** For paid reads: the month's budget of a connection for which nobody set one, in micros. */
  readonly month_budget_micros?: number;
  /** Puts the credential on a request. */
  authorize?(context: ConnectorContext, request: OutgoingRequest): void | Promise<void>;
  readError?(answer: FailedAnswer): ReadError | null;
  /** Leave it out when a credential does not end, or only a person can renew it. */
  renew?(context: ConnectorContext, held: { readonly ends_at: Date | null }): Promise<Renewal>;
  /** One cheap call for each capability. Throws `credential_refused` when the credential is no good. */
  check(context: ConnectorContext): Promise<CheckResult>;
  /**
   * Ends the access at the provider, when a person disconnects. It throws when the provider did not do it, and
   * answers false when the provider did all that a call can do and the access stays there all the same.
   */
  // biome-ignore lint/suspicious/noConfusingVoidType: an end that answers nothing has ended the access.
  revoke?(context: ConnectorContext): Promise<boolean | void>;
  /**
   * What `revoke` can end, for what a person is told before they disconnect. `access`, when it is left out.
   * `less`: a session or the notices alone, and a person ends the access at the provider.
   */
  readonly revoke_ends?: 'access' | 'less';
  /**
   * A read is named by what it answers, such as `account_posts`, or by how it looks (`search_posts`, `find_post`), and
   * a write by a verb first, such as `send_reply`. All communities have the same names for the same things. A list
   * in pages takes `cursor` and answers `next_cursor` (./fields.ts).
   */
  readonly reads: Readonly<Record<string, ReadOperation>>;
  readonly writes: Readonly<Record<string, WriteOperation>>;
}

const kindsOf: Readonly<Record<Connect['kind'], readonly CredentialKind[]>> = {
  oauth: ['oauth'],
  app_install: ['app_installation'],
  key: ['api_key', 'service_account', 'app_password'],
  none: ['none'],
};

/** What is wrong with an adapter, against the manifest and against itself. */
export function connectorProblems(connector: Connector): string[] {
  const { provider, connect, reads, writes, capabilities } = connector;
  if (!isProviderKey(provider)) return [`${provider} is not a provider of the manifest`];
  const problems: string[] = [];
  const { credential } = providerEntry(provider).connect;
  if (!kindsOf[connect.kind].includes(credential)) {
    problems.push(`The manifest connects ${provider} by ${credential}, and the adapter by ${connect.kind}`);
  }
  if (connect.kind === 'oauth' && connector.app === undefined) problems.push('OAuth needs an app');
  if ((connector.credential_place === 'none') !== (connect.kind === 'none')) {
    problems.push('Only a connection of the kind none has no credential');
  }
  if ((connector.registerApp !== undefined || typeof connector.hosts === 'function') && !connector.readHost) {
    problems.push('A provider with many servers needs readHost');
  }
  for (const [name, operation] of [...Object.entries(reads), ...Object.entries(writes)]) {
    if (!/^[a-z]+(?:_[a-z0-9]+)*$/.test(name)) problems.push(`${name} is no name in snake_case`);
    if (!capabilities.includes(operation.capability)) {
      problems.push(`${name} needs ${operation.capability}, which is not in capabilities`);
    }
    if (Object.keys(reads).includes(name) && Object.keys(writes).includes(name))
      problems.push(`${name} reads and writes`);
  }
  for (const [name, operation] of Object.entries(writes)) {
    if ((operation.repeat === 'find') !== (operation.find !== undefined)) {
      problems.push(`${name} has the repeat ${operation.repeat}, and find belongs to that of find`);
    }
  }
  for (const name of connector.resources?.none ?? []) {
    if (!Object.hasOwn(reads, name) && !Object.hasOwn(writes, name)) {
      problems.push(`It says of ${name} that it is about no resource, and has no such operation`);
    }
  }
  if (connector.revoke_ends !== undefined && connector.revoke === undefined) {
    problems.push('It says what revoke ends, and has no revoke');
  }
  if (connector.platform_app !== undefined && connector.platform_app.key !== connector.app) {
    problems.push(
      `It uses the app ${connector.app ?? 'of nobody'} and describes ${connector.platform_app.key}`,
    );
  }
  const quotaNames = connector.app_quotas?.map(({ name }) => name) ?? [];
  if (new Set(quotaNames).size !== quotaNames.length) problems.push('Two of its quotas have one name');
  const paid = Object.values(reads).some((operation) => operation.cost_micros !== undefined);
  const isOwn = providerEntry(provider).platform_credential === 'own_instance';
  if (isOwn !== (connector.own_instance === true)) {
    problems.push(`The manifest and the adapter differ on whether the platform runs ${provider} itself`);
  }
  if (paid && connector.month_budget_micros === undefined)
    problems.push('Paid reads need month_budget_micros');
  return problems;
}

/** Throws for an adapter that contradicts the manifest or itself, at the start of the program. */
export function defineConnector<const Made extends Connector>(connector: Made): Made {
  const [problem] = connectorProblems(connector);
  if (problem !== undefined) throw new Error(`The connector ${connector.provider}: ${problem}`);
  return connector;
}

export const manifestEntry = (connector: Pick<Connector, 'provider'>): ReturnType<typeof providerEntry> => {
  const { provider } = connector;
  if (!isProviderKey(provider)) throw new Error(`${provider} is not a provider of the manifest`);
  return providerEntry(provider);
};
