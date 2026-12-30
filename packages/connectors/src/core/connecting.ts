/**
 * Connecting, reconnecting and disconnecting. The provider's part comes first, with no transaction open, and
 * is stored in the transaction of the person who connects.
 */
import { createHash, randomBytes } from 'node:crypto';
import type { PortCall } from '@superseo/api-contract/ports';
import { type JsonObject, json, type Trx } from '@superseo/db';
import type { ConnectionFacts, Connector, Credential, Grant } from './adapter.ts';
import { manifestEntry } from './adapter.ts';
import { createContext, nameOf } from './context.ts';
import type { Engine, HostOptions, Loaded, PlatformAppRow } from './engine.ts';
import { ConnectorError } from './errors.ts';
import type { Look } from './health.ts';

/** What the provider's part of connecting gave. It holds a credential: give it to `complete` and to nothing else. */
export interface Finished {
  readonly provider: string;
  readonly host: string;
  readonly grant: Grant;
  readonly look: Look;
  /** Null for a connection that `complete` makes. */
  readonly connection_id: string | null;
}

export interface Prepared {
  readonly provider: string;
  readonly host: string;
  readonly url: string;
  readonly state: string;
  readonly keep: Credential;
  readonly can_write: boolean;
}

const consentLasts = 10 * 60_000;

const hashOf = (state: string): Buffer => createHash('sha256').update(state).digest();

export function createConnecting(options: HostOptions, engine: Engine) {
  const { secrets, inOrg, clock, ids, machines } = options;
  const { parts, store, health, connectorOf, wrong, appOf, load, make, writeDates, withCredential } = engine;

  function hostFor(connector: Connector, typed: string | undefined): string {
    if (connector.readHost === undefined) return '';
    const host = connector.readHost(typed ?? '');
    if (host === null)
      throw wrong(connector, 'invalid', `This is not the address of a server of ${nameOf(connector)}`);
    return host;
  }

  /** The platform's app for a new connection. On a server where there is none, it registers one. */
  async function appForConnecting(orgId: string, connector: Connector, host: string, redirect_uri: string) {
    const read = () => inOrg(orgId, (call) => appOf(call, connector, host));
    const held = await read();
    const { registerApp, app: provider } = connector;
    if (registerApp === undefined || provider === undefined || held?.credential != null) return held;
    const { context } = createContext(parts, connector, { orgId, host });
    const { name, credential } = await registerApp.call(connector, context, { redirect_uri });
    await inOrg(orgId, (call) =>
      secrets.addPlatformAppHost(call, { provider, host, name }, JSON.stringify(credential)),
    );
    // Another call may have been first: its app is the one that stays.
    return read();
  }

  const connecting = (
    connector: Connector,
    app: PlatformAppRow | null,
    credential: Credential | null,
  ): Loaded => ({
    connector,
    facts: null,
    state: 'connecting',
    last_error: null,
    slowed_until: null,
    secret: credential === null ? null : { id: '', credential, expires_at: null, ends_at: null },
    at: null,
    app,
  });

  /** The first check, with the credential that is not stored yet. */
  async function finished(
    orgId: string,
    connector: Connector,
    host: string,
    app: PlatformAppRow | null,
    grant: Grant,
    connection_id: string | null,
  ): Promise<Finished> {
    const connection: ConnectionFacts = {
      id: connection_id ?? ids.next(),
      host,
      external_id: grant.external_id,
      external_name: grant.external_name,
      scopes: grant.scopes,
      can_write: grant.can_write,
      granted_resources: grant.resources,
      selected_resources: [],
    };
    const { context } = make(orgId, connecting(connector, app, null), {
      host,
      connection,
      credential: grant.credential,
    });
    let found: Look;
    try {
      found = { ok: true, result: await connector.check(context) };
    } catch (error) {
      if (!(error instanceof ConnectorError)) throw error;
      found = { ok: false, error };
    }
    return { provider: connector.provider, host, grant, look: found, connection_id };
  }

  /**
   * Stores a finished connection in the transaction of the person who connects. A new one stays
   * `connecting` until its first check, which is queued. A reconnect is checked already and works at once.
   */
  async function complete(
    call: PortCall<Trx>,
    made: Finished,
    about: { readonly label?: string; readonly owner_id?: string | null } = {},
  ): Promise<{ connection_id: string; state: string }> {
    const { grant, host, look: found } = made;
    const connector = connectorOf(made.provider);
    const { orgId } = call;
    if (orgId === null) throw new Error('A connection belongs to an organization');
    if (!found.ok) throw found.error;
    const { caller } = call;
    const member = 'membershipId' in caller ? caller.membershipId : null;
    const now = clock.now();
    const same = await call.trx
      .selectFrom('connections')
      .select('id')
      .where('org_id', '=', orgId)
      .where('provider', '=', connector.provider)
      .where('host', '=', host)
      .where('external_id', '=', grant.external_id)
      .where('state', 'not in', ['connecting', 'removed'])
      .executeTakeFirst();
    if (same !== undefined && same.id !== made.connection_id) {
      throw wrong(connector, 'already_connected', `${grant.external_name} is connected already`);
    }

    const id =
      made.connection_id ?? (await makeRow(call, connector, host, about, member, grant.credential_kind));
    const row = await call.trx
      .selectFrom('connections')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('id', '=', id)
      .forUpdate()
      .executeTakeFirst();
    if (row === undefined || row.state === 'removed') {
      throw wrong(connector, 'not_connected', 'This connection was given up in the meantime');
    }
    const isNew = row.state === 'connecting';
    if (!isNew && row.external_id !== grant.external_id) {
      throw wrong(
        connector,
        'invalid',
        `This is ${grant.external_name}, and the connection is to ${row.external_name ?? 'another account'}`,
      );
    }
    await store.remove(call, id, 'consent');
    if (grant.credential !== null) {
      const { credential, expires_at, ends_at } = grant;
      await store.put(call, { connection_id: id, slot: 'read' }, { credential, expires_at, ends_at });
    }
    await call.trx
      .updateTable('connections')
      .set({
        external_id: grant.external_id,
        external_name: grant.external_name,
        scopes: [...grant.scopes],
        can_write: grant.can_write,
        ...(grant.credential_kind === undefined ? {} : { credential_kind: grant.credential_kind }),
        granted_resources: json(grant.resources as unknown as JsonObject[]),
        capabilities: json({}),
        consent_state_hash: null,
        lapse_task_at: null,
        ...(isNew ? { connected_by: member } : { reconnected_at: now, reconnected_by: member }),
        ...(about.label === undefined ? {} : { label: about.label }),
        ...(about.owner_id === undefined ? {} : { owner_id: about.owner_id }),
      })
      .where('id', '=', id)
      .execute();
    await writeDates(call, connector, id);
    if (isNew) {
      await call.enqueue({ kind: 'connection.health_check', payload: { connection_id: id } });
      return { connection_id: id, state: 'connecting' };
    }
    return { connection_id: id, state: (await health.settle(call, id, found)) ?? row.state };
  }

  async function makeRow(
    call: PortCall<Trx>,
    connector: Connector,
    host: string,
    about: { readonly label?: string; readonly owner_id?: string | null },
    member: string | null,
    credentialKind?: string,
  ): Promise<string> {
    const id = call.ids.next();
    const entry = manifestEntry(connector);
    if (entry.connection_kind === null)
      throw new Error(`${connector.provider} is not connected by a customer`);
    await call.trx
      .insertInto('connections')
      .values({
        id,
        org_id: call.orgId as string,
        provider: connector.provider,
        host,
        kind: entry.connection_kind,
        label: about.label ?? '',
        owner_id: about.owner_id ?? member,
        credential_kind: credentialKind ?? entry.connect.credential,
        credential_place: connector.credential_place ?? 'connection_secrets',
        state: 'connecting',
        consent_expires_at: new Date(clock.now().getTime() + consentLasts),
        connected_by: member,
      })
      .execute();
    await machines.created(call, { table: 'connections', id, state: 'connecting' });
    return id;
  }

  return {
    /** Asks the adapter where the person has to go. Nothing is stored yet: `begin` does that. */
    async prepare(
      orgId: string,
      given: {
        readonly provider: string;
        readonly host?: string;
        readonly redirect_uri: string;
        readonly can_write: boolean;
      },
    ): Promise<Prepared> {
      const connector = connectorOf(given.provider);
      const { connect: how } = connector;
      if (how.kind === 'key' || how.kind === 'none') {
        throw wrong(connector, 'invalid', `${nameOf(connector)} is connected without a consent`);
      }
      const { redirect_uri, can_write } = given;
      const host = hostFor(connector, given.host);
      const app = await appForConnecting(orgId, connector, host, redirect_uri);
      const { context } = make(orgId, connecting(connector, app, null), { host });
      const state = randomBytes(32).toString('base64url');
      const { url, keep } = await how.start(context, { redirect_uri, state, can_write });
      return { provider: connector.provider, host, url, state, keep, can_write };
    },

    /** Stores the started consent, in the transaction of `connection.connect` or `connection.reconnect`. */
    async begin(
      call: PortCall<Trx>,
      prepared: Prepared,
      about: {
        readonly label?: string;
        readonly owner_id?: string | null;
        readonly connection_id?: string;
      } = {},
    ): Promise<{ connection_id: string; url: string; expires_at: Date }> {
      const connector = connectorOf(prepared.provider);
      const { caller } = call;
      const member = 'membershipId' in caller ? caller.membershipId : null;
      const id = about.connection_id ?? (await makeRow(call, connector, prepared.host, about, member));
      const expires_at = new Date(clock.now().getTime() + consentLasts);
      const found = await call.trx
        .updateTable('connections')
        .set({ consent_state_hash: hashOf(prepared.state), consent_expires_at: expires_at })
        .where('org_id', '=', call.orgId as string)
        .where('id', '=', id)
        .where('provider', '=', prepared.provider)
        .where('host', '=', prepared.host)
        .where('state', '<>', 'removed')
        .returning('id')
        .executeTakeFirst();
      if (found === undefined) throw wrong(connector, 'not_connected', 'There is no such connection');
      await store.put(
        call,
        { connection_id: id, slot: 'consent' },
        { credential: { keep: prepared.keep, member }, expires_at, ends_at: null },
      );
      return { connection_id: id, url: prepared.url, expires_at };
    },

    /**
     * The person came back from the provider. The state is good once, for 10 minutes, and for the member who
     * started. Then give the result to `complete`, in the transaction of that person.
     */
    async finish(
      orgId: string,
      given: {
        readonly state: string;
        readonly params: Readonly<Record<string, string>>;
        readonly redirect_uri: string;
        readonly membership_id: string | null;
      },
    ): Promise<Finished> {
      const taken = await inOrg(orgId, async (call) => {
        const row = await call.trx
          .selectFrom('connections')
          .select(['id', 'provider', 'host'])
          .where('org_id', '=', orgId)
          .where('consent_state_hash', '=', hashOf(given.state))
          .where('consent_expires_at', '>', clock.now())
          .where('state', '<>', 'removed')
          .forUpdate()
          .executeTakeFirst();
        if (row === undefined) return null;
        const secret = await store.take(call, { connection_id: row.id, slot: 'consent' });
        const { keep, member } = (secret?.credential ?? {}) as { keep?: Credential; member?: string | null };
        if (keep === undefined || member !== given.membership_id) return null;
        await store.remove(call, row.id, 'consent');
        await call.trx
          .updateTable('connections')
          .set({ consent_state_hash: null })
          .where('id', '=', row.id)
          .execute();
        return { ...row, keep };
      });
      if (taken === null) {
        throw new ConnectorError('not_connected', 'This consent has ended or was used. Start again', {
          provider: 'none',
        });
      }
      const connector = connectorOf(taken.provider);
      const { connect: how } = connector;
      if (how.kind !== 'oauth' && how.kind !== 'app_install') throw new Error('A consent of a key connector');
      const { host } = taken;
      const app = await inOrg(orgId, (call) => appOf(call, connector, host));
      const { context } = make(orgId, connecting(connector, app, taken.keep), { host });
      const grant = await how.finish(context, { params: given.params, redirect_uri: given.redirect_uri });
      return finished(orgId, connector, host, app, grant, taken.id);
    },

    /** Tries what a person entered. Give the result to `complete`. */
    async accept(
      orgId: string,
      given: {
        readonly provider: string;
        readonly host?: string;
        readonly values: Readonly<Record<string, string>>;
        readonly can_write: boolean;
        /** Set for a reconnect. */
        readonly connection_id?: string;
      },
    ): Promise<Finished> {
      const connector = connectorOf(given.provider);
      const { connect: how } = connector;
      const host = hostFor(connector, given.host);
      const app = await inOrg(orgId, (call) => appOf(call, connector, host));
      const id = given.connection_id ?? null;
      if (how.kind === 'none') {
        const grant: Grant = {
          credential: null,
          expires_at: null,
          ends_at: null,
          external_id: host === '' ? connector.provider : host,
          external_name: host === '' ? nameOf(connector) : host,
          scopes: [],
          can_write: false,
          resources: [],
        };
        return finished(orgId, connector, host, app, grant, id);
      }
      const canAccept =
        how.kind === 'key' || (how.kind === 'oauth' && how.accept !== undefined && how.fields !== undefined);
      if (!canAccept) {
        throw wrong(connector, 'invalid', `${nameOf(connector)} is connected by a consent`);
      }
      const fields = how.fields ?? [];
      const values = Object.fromEntries(
        fields.flatMap(({ name, label, required }) => {
          const value = given.values[name]?.trim() ?? '';
          if (value === '' && required) throw wrong(connector, 'invalid', `${label} is missing`);
          return value === '' && !required ? [] : [[name, value]];
        }),
      );
      // What was typed is held as a secret at once, so no error repeats it.
      const { context } = make(orgId, connecting(connector, app, values), { host });
      const accept = how.accept;
      if (accept === undefined) {
        throw wrong(connector, 'invalid', `${nameOf(connector)} is connected by a consent`);
      }
      const grant = await accept(context, { values, can_write: given.can_write });
      return finished(orgId, connector, host, app, grant, id);
    },

    complete,

    /**
     * Ends the access at the provider, as well as it can. A failure does not stop the disconnect. True only when
     * the provider has ended it: false says that a person has to end it there.
     */
    async revoke(orgId: string, connectionId: string): Promise<boolean> {
      try {
        const loaded = await load(orgId, connectionId, 'read', null);
        const { connector } = loaded;
        if (connector.revoke === undefined) return false;
        const answer = await withCredential(orgId, loaded, {}, async ({ context }) =>
          connector.revoke?.(context),
        );
        return answer !== false && connector.revoke_ends !== 'less';
      } catch (error) {
        if (error instanceof ConnectorError) return false;
        throw error;
      }
    },

    /** `connection.disconnect`: the state, and every credential of it is deleted. */
    async remove(call: PortCall<Trx>, connectionId: string): Promise<void> {
      await machines.transition(call, { table: 'connections', id: connectionId, to: 'removed' });
      await store.remove(call, connectionId);
    },
  };
}
