/**
 * What reading, writing, checking and connecting share: a connection with its credential and its app, the
 * renewal of a credential that ends or is refused, and the check. ./host.ts puts them together.
 */
import type { PortCall, SecretsPort } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import type {
  ConnectionFacts,
  Connector,
  Credential,
  Deployment,
  GrantedResource,
  ReadOperation,
  Slot,
} from './adapter.ts';
import {
  type ContextOf,
  createContext,
  createMintCache,
  type HostParts,
  type MadeContext,
  nameOf,
} from './context.ts';
import { createCredentialStore, type SecretAt, type TakenSecret } from './credentials.ts';
import { ConnectorError, type ConnectorErrorKind, isConnectorError } from './errors.ts';
import { createHealth, type HealthParts, isAboutConnection, type Look } from './health.ts';
import { RecordingError } from './recording.ts';
import { createUse, type Use } from './use.ts';

export interface PlatformAppRow {
  readonly is_enabled: boolean;
  readonly credential: string | null;
  readonly previous: string | null;
  readonly quota_shares: Readonly<Record<string, unknown>>;
}

/** What the connectors need of the secrets domain: its port, and the platform's own apps. */
export interface ConnectorSecrets extends Pick<SecretsPort<Trx>, 'seal' | 'open'> {
  openPlatformApp(
    call: PortCall<Trx>,
    at: { readonly provider: string; readonly host?: string },
  ): Promise<PlatformAppRow | null>;
  addPlatformAppHost(
    call: PortCall<Trx>,
    app: { readonly provider: string; readonly host: string; readonly name: string },
    value: string,
  ): Promise<boolean>;
}

export interface HostOptions extends Omit<HostParts, 'mints'>, HealthParts {
  /** Required here, so that no program makes a host and forgets it. */
  readonly deployment: Deployment;
  readonly connectors: readonly Connector[];
  readonly secrets: ConnectorSecrets;
  /** A transaction of a job in an organization, or of the platform for null. It commits when `work` ends. */
  inOrg<Result>(orgId: string | null, work: (call: PortCall<Trx>) => Promise<Result>): Promise<Result>;
  /** Told of what could not be written down beside a call that worked, and that the call does not fail for. */
  readonly log?: { error(facts: object, text: string): void };
}

/**
 * The organization of what the platform reads for itself, such as the searches of a research run: chapter 04
 * section 7.1. No row has this number. Whoever has an organization of its own may never be given it.
 */
export const thePlatform = '00000000-0000-0000-0000-000000000000';

const minute = 60_000;
const renewBefore = 5 * minute;
const day = 24 * 60 * minute;

function readApp(text: string | null): Credential | null {
  if (text === null) return null;
  if (!text.trimStart().startsWith('{')) return { secret: text };
  return JSON.parse(text) as Credential;
}

/** A connection as one piece of work has it. */
export interface Loaded {
  readonly connector: Connector;
  readonly facts: ConnectionFacts | null;
  readonly state: string;
  readonly last_error: string | null;
  readonly slowed_until: Date | null;
  readonly secret: TakenSecret | null;
  readonly at: SecretAt | null;
  readonly app: PlatformAppRow | null;
}

type Aimed = { target?(args: unknown): string | null };

export function createEngine(options: HostOptions) {
  const { secrets, inOrg, clock } = options;
  const parts = { ...options, mints: createMintCache() };
  const store = createCredentialStore(secrets);
  const health = createHealth(options);
  const byProvider = new Map(options.connectors.map((connector) => [connector.provider, connector]));

  const connectorOf = (provider: string): Connector => {
    const connector = byProvider.get(provider);
    if (connector === undefined) throw new Error(`There is no connector for ${provider}`);
    return connector;
  };
  const wrong = (
    connector: Connector,
    kind: ConnectorErrorKind,
    text: string,
    facts: { retry_at?: Date; happened?: 'no' | 'unknown' } = {},
  ) => new ConnectorError(kind, text, { provider: connector.provider, ...facts });

  const isEnabled = async (call: PortCall<Trx>, provider: string) =>
    (await secrets.openPlatformApp(call, { provider }))?.is_enabled !== false;

  async function appOf(
    call: PortCall<Trx>,
    connector: Connector,
    host: string,
  ): Promise<PlatformAppRow | null> {
    const { app: provider } = connector;
    const app =
      provider === undefined
        ? null
        : await secrets.openPlatformApp(call, { provider, ...(connector.registerApp ? { host } : {}) });
    if (app?.is_enabled === false || !(await isEnabled(call, connector.provider))) {
      throw wrong(
        connector,
        'connector_off',
        `The connector ${nameOf(connector)} is switched off at the moment`,
      );
    }
    return app;
  }

  async function load(
    orgId: string,
    connectionId: string,
    slot: Slot,
    membershipId: string | null,
  ): Promise<Loaded> {
    return inOrg(orgId, async (call) => {
      const row = await call.trx
        .selectFrom('connections')
        .selectAll()
        .where('org_id', '=', orgId)
        .where('id', '=', connectionId)
        .executeTakeFirst();
      if (row === undefined) {
        throw new ConnectorError('not_connected', 'There is no such connection', { provider: 'none' });
      }
      const connector = connectorOf(row.provider);
      const facts: ConnectionFacts = {
        id: row.id,
        host: row.host,
        external_id: row.external_id,
        external_name: row.external_name,
        scopes: row.scopes,
        can_write: row.can_write,
        granted_resources: row.granted_resources as unknown as GrantedResource[],
        selected_resources: row.selected_resources,
      };
      const at: SecretAt = {
        connection_id: row.id,
        slot,
        membership_id: slot === 'member' ? membershipId : null,
      };
      const secret = row.credential_place === 'connection_secrets' ? await store.take(call, at) : null;
      if (row.credential_place === 'connection_secrets' && secret === null && row.state !== 'removed') {
        throw wrong(connector, 'not_connected', `${nameOf(connector)} has no credential for this`);
      }
      const { state, last_error, slowed_until } = row;
      const app = await appOf(call, connector, row.host);
      return { connector, facts, state, last_error, slowed_until, secret, at, app };
    });
  }

  function mayBeUsed({ connector, state, slowed_until }: Loaded): void {
    const name = nameOf(connector);
    if (state === 'connecting' || state === 'removed') {
      throw wrong(connector, 'not_connected', `${name} is not connected`);
    }
    if (state === 'lost') throw wrong(connector, 'connection_lost', `${name} has to be connected again`);
    if (state === 'paused') throw wrong(connector, 'paused', `The connection to ${name} is paused`);
    if (slowed_until !== null && slowed_until > clock.now()) {
      throw wrong(connector, 'rate_limited', `${name} asked us to wait`, { retry_at: slowed_until });
    }
  }

  const make = (orgId: string, loaded: Loaded, more: Partial<ContextOf> = {}, app = loaded.app?.credential) =>
    createContext(parts, loaded.connector, {
      orgId,
      host: loaded.facts?.host ?? '',
      connection: loaded.facts,
      credential: loaded.secret?.credential ?? null,
      app: readApp(app ?? null),
      quota_shares: loaded.app?.quota_shares ?? {},
      ...more,
    });

  /** Writes when the access ends, from all the credentials of a connection. */
  async function writeDates(call: PortCall<Trx>, connector: Connector, connectionId: string): Promise<void> {
    const held = await store.facts(call, connectionId);
    const ends: number[] = [];
    const tokens: number[] = [];
    for (const { slot, membership_id } of held) {
      const secret = await store.take(
        call,
        { connection_id: connectionId, slot, membership_id },
        { unused: true },
      );
      const { expires_at = null, ends_at = null } = secret ?? {};
      if (ends_at !== null) ends.push(ends_at.getTime());
      if (expires_at !== null) (connector.renew === undefined ? ends : tokens).push(expires_at.getTime());
    }
    const end = ends.length === 0 ? null : Math.min(...ends);
    const token = tokens.length === 0 ? null : Math.min(...tokens);
    // An end that is near is told to a person, though the token before it still renews itself.
    const isFinal = end !== null && (token === null || end <= clock.now().getTime() + 3 * day);
    const at = isFinal ? end : token;
    await call.trx
      .updateTable('connections')
      .set({
        access_ends_at: at === null ? null : new Date(at),
        grant_ends_at: end === null ? null : new Date(end),
        renews_itself: at !== null && !isFinal,
      })
      .where('id', '=', connectionId)
      .execute();
  }

  /**
   * Renews one credential while nobody else can, and commits it. A provider that gives a new refresh token
   * each time takes the old one once, so two renewals at once would lose the connection.
   */
  async function renew(orgId: string, loaded: Loaded): Promise<Loaded> {
    const { connector, secret, at } = loaded;
    if (connector.renew === undefined || secret === null || at === null) return loaded;
    const attempt = (app: string | null | undefined) =>
      inOrg(orgId, async (call) => {
        const now = await store.take(call, at, { lock: true });
        // Somebody else renewed it while we waited, or a person reconnected.
        if (now === null || now.id !== secret.id) return now;
        const { context } = make(orgId, { ...loaded, secret: now }, {}, app);
        const renewal = (await connector.renew?.(context, now)) as NonNullable<
          Awaited<ReturnType<NonNullable<Connector['renew']>>>
        >;
        await store.put(call, at, renewal);
        await writeDates(call, connector, at.connection_id);
        return store.take(call, at);
      });
    const { credential = null, previous = null } = loaded.app ?? {};
    let renewed: TakenSecret | null;
    try {
      renewed = await attempt(credential);
    } catch (error) {
      // The platform's own credential may be new and not known everywhere yet: the old one works for 24 hours.
      if (previous === null || !isRefusal(error)) throw error;
      renewed = await attempt(previous);
    }
    if (renewed === null) throw wrong(connector, 'not_connected', `${nameOf(connector)} is not connected`);
    return { ...loaded, secret: renewed };
  }

  const endsSoon = ({ secret }: Loaded) =>
    secret !== null &&
    secret.expires_at !== null &&
    secret.expires_at.getTime() - clock.now().getTime() < renewBefore;

  /** An error of an adapter's own code could repeat what it was given. */
  function safely(error: unknown, made: MadeContext): unknown {
    if (error instanceof ConnectorError || error instanceof RecordingError || !(error instanceof Error))
      return error;
    const clean = new Error(made.redactor.text(error.message));
    clean.name = error.name;
    clean.stack = made.redactor.text(error.stack ?? '');
    return clean;
  }

  /** Runs `work` with a credential that is good, and once more with a new one when it is refused. */
  async function withCredential<Result>(
    orgId: string,
    given: Loaded,
    more: Partial<ContextOf>,
    work: (made: MadeContext) => Promise<Result>,
  ): Promise<Result> {
    const loaded = endsSoon(given) ? await renew(orgId, given) : given;
    const attempt = async (now: Loaded, app = now.app?.credential) => {
      const made = make(orgId, now, more, app);
      try {
        return await work(made);
      } catch (error) {
        if (!isRefusal(error)) throw safely(error, made);
        made.forgetMints();
        // After a part of it arrived, the whole is not sent again.
        throw made.arrived() === 0 ? new Again(error) : error;
      }
    };
    try {
      return await attempt(loaded);
    } catch (error) {
      if (!(error instanceof Again)) throw error;
      const previous = loaded.app?.previous ?? null;
      const canRenew = loaded.connector.renew !== undefined && loaded.secret !== null;
      try {
        if (canRenew) return await attempt(await renew(orgId, loaded));
        if (previous !== null) return await attempt(loaded, previous);
      } catch (second) {
        throw second instanceof Again ? second.refusal : second;
      }
      throw error.refusal;
    }
  }

  /** What the work with this connection takes of the quotas of the platform's app. */
  const useBy = ({ connector, facts }: Loaded): Use =>
    createUse(connector, connector.registerApp === undefined ? '' : (facts?.host ?? ''), () => clock.now());
  /**
   * For what is written down after the provider has answered. The answer is there and may have been paid for, so a
   * fault here is told to the log and fails nothing: a second try would ask, and pay, once more.
   */
  async function beside(what: string, work: () => Promise<unknown>): Promise<void> {
    try {
      await work();
    } catch (error) {
      options.log?.error({ err: error }, `${what} could not be written down`);
    }
  }
  /** What the platform reads for itself is no organization's share. The provider's own reading has it. */
  const keepUse = async (orgId: string, use: Use): Promise<void> => {
    if (use.isEmpty || orgId === thePlatform) return;
    await beside('The use of a quota', () => inOrg(orgId, (call) => use.write(call)));
  };

  async function look(orgId: string, loaded: Loaded): Promise<Look> {
    const use = useBy(loaded);
    let found: Look;
    try {
      const result = await withCredential(orgId, loaded, { sent: use.sent }, ({ context }) =>
        loaded.connector.check(context),
      );
      found = { ok: true, result };
    } catch (error) {
      if (!(error instanceof ConnectorError)) throw error;
      found = { ok: false, error };
    }
    await keepUse(orgId, use);
    return found;
  }

  /** Refuses what is about a resource that no person chose for this connection. Chapter 04 section 1. */
  function mayReach({ connector, facts }: Loaded, method: string, op: Aimed, args: unknown): void {
    const { resources } = connector;
    const chosen = facts?.selected_resources ?? [];
    if (resources === undefined || chosen.length === 0 || resources.none.includes(method)) return;
    const named = op.target?.(args) ?? (args as Readonly<Record<string, unknown>>)[resources.arg];
    const same = (ref: string) => typeof named === 'string' && ref.toLowerCase() === named.toLowerCase();
    if (chosen.some(same)) return;
    const name = nameOf(connector);
    if (typeof named !== 'string') {
      throw wrong(connector, 'not_selected', `Say in ${resources.arg} which one of ${name} this is about`);
    }
    if (resources.are_public && !facts?.granted_resources.some(({ ref }) => same(ref))) return;
    throw wrong(
      connector,
      'not_selected',
      `${named} is not among what was chosen for this connection to ${name}`,
    );
  }

  /** Loads a connection for a piece of work, and checks it first when its last call failed. */
  async function loadForWork(orgId: string, id: string, slot: Slot, membershipId: string | null) {
    const loaded = await load(orgId, id, slot, membershipId);
    mayBeUsed(loaded);
    if (loaded.last_error === null) return loaded;
    const found = await look(orgId, loaded);
    await inOrg(orgId, (call) => health.settle(call, id, found));
    if (!found.ok) throw found.error;
    return load(orgId, id, slot, membershipId);
  }

  async function note(orgId: string, id: string | null, error: unknown, capability: string): Promise<void> {
    if (id === null || !(error instanceof ConnectorError) || !isAboutConnection(error)) return;
    await inOrg(orgId, (call) => health.failed(call, id, error, capability));
  }

  function operation<Operation>(connector: Connector, kind: 'reads' | 'writes', method: string): Operation {
    const operations: Readonly<Record<string, unknown>> = connector[kind];
    if (!Object.hasOwn(operations, method)) {
      throw wrong(
        connector,
        'invalid',
        `${nameOf(connector)} has no ${method} to ${kind === 'reads' ? 'read' : 'write'}`,
      );
    }
    return operations[method] as Operation;
  }

  function parse(connector: Connector, schema: ReadOperation['args'], args: unknown): unknown {
    const parsed = schema.safeParse(args);
    if (parsed.success) return parsed.data;
    const [issue] = parsed.error.issues;
    throw wrong(connector, 'invalid', `${issue?.path.join('.') || 'args'}: ${issue?.message ?? 'not valid'}`);
  }

  return {
    parts,
    readApp,
    safely,
    useBy,
    keepUse,
    beside,
    mayReach,
    store,
    health,
    connectorOf,
    wrong,
    appOf,
    load,
    make,
    writeDates,
    renew,
    withCredential,
    look,
    loadForWork,
    note,
    operation,
    parse,
  };
}
export type Engine = ReturnType<typeof createEngine>;

const isRefusal = (error: unknown): error is ConnectorError =>
  isConnectorError(error, 'credential_refused') || isConnectorError(error, 'app_refused');

/** The credential was refused before anything was done: the same work may be tried with a new one. */
class Again extends Error {
  readonly refusal: ConnectorError;

  constructor(refusal: ConnectorError) {
    super(refusal.message);
    this.refusal = refusal;
  }
}
