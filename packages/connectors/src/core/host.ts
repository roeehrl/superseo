/**
 * Runs the adapters: it knows the connections, opens their credentials, renews them, keeps the budget and
 * the raw answers, sends nothing twice and writes down what each call says about the connection's health.
 *
 * It calls the provider outside every transaction, and commits what it learns in short ones of its own,
 * through `inOrg`. So it must not be called while the caller's transaction holds a lock on the connection.
 */
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import type { Connector, Grant, ReadOperation, WriteOperation } from './adapter.ts';
import { createCapture, type RawFile } from './capture.ts';
import { createConnecting } from './connecting.ts';
import { type ContextOf, nameOf } from './context.ts';
import type { SecretAt } from './credentials.ts';
import { createEngine, type HostOptions, type Loaded, thePlatform } from './engine.ts';
import { ConnectorError } from './errors.ts';
import { presentName } from './former-names.ts';
import type { Look } from './health.ts';
import { nextMonth, reservePaidRead, returnPaidRead } from './paid-reads.ts';
import { createPlatformApps } from './platform-app.ts';
import { redactText } from './redact.ts';
import type { Use } from './use.ts';
import { type Begun, beginWrite, finishWrite, forgetWrite, leaveWriteOpen, writeLeaseMs } from './writes.ts';

export interface ReadRequest {
  readonly provider: string;
  /** Null for a source that is read with no connection. */
  readonly connection_id: string | null;
  readonly method: string;
  readonly args: unknown;
  readonly membership_id?: string;
  /** The agent's run that it is for. `connection.get` shows whose the last one was. */
  readonly run_id?: string | null;
  /** False: no raw answer is kept, also where `onRaw` is given. */
  readonly keep_raw?: boolean;
  /**
   * Told where the raw answers are, also when the read failed. They are kept for who takes this key alone, and who
   * takes it writes it on the row that its removal goes by, such as `collector_runs.raw_file_key`: a file that no
   * row names would outlive the period for which an organization keeps them.
   */
  readonly onRaw?: (raw: RawFile) => void;
  readonly longest_wait_ms?: number;
  readonly signal?: AbortSignal;
}

export interface ReadResult {
  readonly answer: unknown;
  /** `collector_runs.raw_file_key` and `raw_file_bytes`. */
  readonly raw: RawFile | null;
  readonly cost_micros: number;
}

/**
 * Where a write goes. Without a connection: a public source, such as IndexNow, or a provider whose credential the
 * platform holds itself, such as the payment provider.
 */
export type WriteTo =
  | { readonly connection_id: string; readonly provider?: undefined }
  | { readonly connection_id: null; readonly provider: string };

export type WriteRequest = WriteTo & {
  readonly method: string;
  readonly args: unknown;
  /** The same for every try of the same write: the id of the placement, the message or the task. */
  readonly key: string;
  readonly membership_id?: string;
  /** As that of a read. */
  readonly run_id?: string | null;
  readonly signal?: AbortSignal;
};

export interface WriteResult {
  readonly answer: unknown;
  /** True: it had been written before, and nothing was sent now. */
  readonly repeated: boolean;
}

const minute = 60_000;
/** For the platform itself, which has no row of a key: the provider's own key is what stops a second one. */
const unkept: Begun = { state: 'new' };
/** Shorter than the lease of the key, so that no second try begins while the first one still runs. */
const writeLasts = writeLeaseMs - 20_000;

export function createConnectorHost(options: HostOptions) {
  const { inOrg, clock, ids, files } = options;
  const engine = createEngine(options);
  const { store, health, connectorOf, wrong, appOf, load, renew, withCredential, look } = engine;
  const { loadForWork, note, operation, parse, mayReach, useBy, keepUse, beside } = engine;

  /** The call worked: who used the connection last, and what it took of the platform's quotas. */
  const markUsed = async (orgId: string, id: string | null, runId: string | null | undefined, use: Use) => {
    await keepUse(orgId, use);
    if (id === null) return;
    const mark = async (call: PortCall<Trx>) => {
      await call.trx
        .updateTable('connections')
        .set({
          last_used_at: call.clock.now(),
          last_used_run_id:
            runId == null
              ? null
              : // A run that is gone, or not there yet, must not fail what was read for it.
                (query) =>
                  query.selectFrom('runs').select('id').where('org_id', '=', orgId).where('id', '=', runId),
        })
        .where('org_id', '=', orgId)
        .where('id', '=', id)
        .execute();
    };
    await beside('The last use of a connection', () => inOrg(orgId, mark));
  };

  /** What belongs to the provider itself, with no credential of a customer. */
  const withNoConnection = (orgId: string, connector: Connector): Promise<Loaded> =>
    inOrg(orgId === thePlatform ? null : orgId, async (call) => ({
      connector,
      facts: null,
      state: 'healthy',
      last_error: null,
      slowed_until: null,
      secret: null,
      at: null,
      app: await appOf(call, connector, ''),
    }));

  /** A connection's provider, to find its adapter before anything else is loaded. */
  const providerOf = (orgId: string, id: string) =>
    inOrg(orgId, async (call) => {
      const row = await call.trx
        .selectFrom('connections')
        .select('provider')
        .where('org_id', '=', orgId)
        .where('id', '=', id)
        .executeTakeFirst();
      if (row === undefined) {
        throw new ConnectorError('not_connected', 'There is no such connection', { provider: 'none' });
      }
      return row.provider;
    });

  /** `reader` is the organization that it is read for. Null: the platform itself, which has no connection. */
  async function read(reader: string | null, request: ReadRequest): Promise<ReadResult> {
    const orgId = reader ?? thePlatform;
    const { connection_id: id, signal, membership_id = null } = request;
    const connector = connectorOf(request.provider);
    const op = operation<ReadOperation>(connector, 'reads', request.method);
    const method = presentName(connector, 'reads', request.method);
    if (id !== null && orgId === thePlatform) {
      throw wrong(connector, 'invalid', 'A connection belongs to an organization, and none is named');
    }
    const args = parse(connector, op.args, request.args);
    const loaded: Loaded =
      id === null
        ? await withNoConnection(orgId, connector)
        : await loadForWork(orgId, id, op.slot ?? 'read', membership_id);
    if (loaded.connector !== connector) {
      throw wrong(connector, 'invalid', `This connection is not one of ${nameOf(connector)}`);
    }
    if (id === null && connector.connect.kind !== 'none' && connector.app === undefined) {
      throw wrong(connector, 'not_connected', `${nameOf(connector)} needs a connection`);
    }
    mayReach(loaded, method, op, args);

    const most = op.cost_micros?.(args) ?? 0;
    const reservedAt = clock.now();
    if (most > 0) {
      if (id === null)
        throw wrong(connector, 'invalid', 'A paid read needs a connection, which has the budget');
      const over = await inOrg(orgId, (call) =>
        reservePaidRead(call, id, most, connector.month_budget_micros ?? 0),
      );
      if (over !== null) {
        throw wrong(
          connector,
          'budget_spent',
          `The month's budget for reading ${nameOf(connector)} is used up`,
          {
            retry_at: nextMonth(reservedAt),
          },
        );
      }
    }
    const settleCost = async (actual: number) => {
      if (id === null || actual === most) return;
      await beside('What a paid read cost', () =>
        inOrg(orgId, (call) => returnPaidRead(call, id, most - actual, reservedAt)),
      );
    };

    // The platform has no period after which its raw files go, and no row for them.
    const capture =
      request.onRaw === undefined || request.keep_raw === false || orgId === thePlatform
        ? null
        : createCapture({ files, clock, ids, orgId, provider: connector.provider, method });
    let cost: number | null = null;
    const use = useBy(loaded);
    const more: Partial<ContextOf> = {
      sent: use.sent,
      ...(capture === null ? {} : { capture }),
      ...(signal === undefined ? {} : { signal }),
      ...(request.longest_wait_ms === undefined ? {} : { longest_wait_ms: request.longest_wait_ms }),
    };
    try {
      const answer = await withCredential(orgId, loaded, more, async (made) => {
        try {
          return await op.run(made.context, args);
        } finally {
          cost = made.cost();
        }
      });
      const raw = (await capture?.finish()) ?? null;
      if (raw !== null) request.onRaw?.(raw);
      const cost_micros = cost ?? most;
      await settleCost(cost_micros);
      await markUsed(orgId, id, request.run_id, use);
      return { answer, raw, cost_micros };
    } catch (error) {
      const raw = (await capture?.finish()) ?? null;
      if (raw !== null) request.onRaw?.(raw);
      // A refused read costs nothing. One that broke off may have been counted.
      const refused = error instanceof ConnectorError && error.happened === 'no' && raw === null;
      await settleCost(cost ?? (refused ? 0 : most));
      await keepUse(orgId, use);
      await note(orgId, id, error, op.capability);
      throw error;
    }
  }

  /**
   * `writer` is the organization that it is written for. Null: the platform itself, for what no organization can hold
   * the key of any more, such as the customer of a deleted one at the payment provider.
   */
  async function write(writer: string | null, request: WriteRequest): Promise<WriteResult> {
    const orgId = writer ?? thePlatform;
    const isPlatform = orgId === thePlatform;
    const { connection_id, key, membership_id = null } = request;
    if (key === '') throw new Error('A write needs a key');
    if (isPlatform && connection_id !== null) {
      throw new Error('A connection belongs to an organization, and none is named');
    }
    const connector = connectorOf(
      connection_id === null ? request.provider : await providerOf(orgId, connection_id),
    );
    const name = nameOf(connector);
    const isOurs = connector.connect.kind === 'none' || connector.credential_place === 'provider_apps';
    if (connection_id === null && !isOurs) {
      throw wrong(connector, 'not_connected', `${name} needs a connection`);
    }
    const op = operation<WriteOperation>(connector, 'writes', request.method);
    if (isPlatform && op.repeat !== 'safe') {
      throw new Error(`${request.method} for no organization could happen twice: its key is kept nowhere`);
    }
    const method = presentName(connector, 'writes', request.method);
    const args = parse(connector, op.args, request.args);
    const at = { owner: connection_id ?? connector.provider, method, key, args };
    const begun = isPlatform ? unkept : await inOrg(orgId, (call) => beginWrite(call, at));
    if (begun.state === 'done') return { answer: op.answer.parse(begun.answer), repeated: true };
    if (begun.state === 'other_content') {
      throw wrong(connector, 'invalid', 'This key was used for something else');
    }
    if (begun.state === 'running') {
      throw wrong(connector, 'in_progress', `This is being sent to ${name} now`, { retry_at: begun.until });
    }

    let use: Use | null = null;
    let mayHaveHappened = begun.state === 'open';
    const over = new AbortController();
    const done = new AbortController();
    void clock
      .wait(writeLasts, done.signal)
      .then(() => over.abort())
      .catch(() => {});
    const signal =
      request.signal === undefined ? over.signal : AbortSignal.any([over.signal, request.signal]);
    try {
      if (begun.state === 'open' && op.repeat === 'never') {
        throw wrong(
          connector,
          'unknown_outcome',
          `Nobody knows whether ${name} took this. Look there first`,
          {
            happened: 'unknown',
          },
        );
      }
      const loaded =
        connection_id === null
          ? await withNoConnection(orgId, connector)
          : await loadForWork(orgId, connection_id, op.slot ?? 'read', membership_id);
      if (connection_id !== null && loaded.facts?.can_write !== true) {
        throw wrong(connector, 'read_only', `The connection to ${name} may only read`);
      }
      mayReach(loaded, method, op, args);
      const counted = useBy(loaded);
      use = counted;
      const result = await withCredential(orgId, loaded, { signal, sent: counted.sent }, async (made) => {
        if (begun.state === 'open' && op.repeat === 'find') {
          const found = await op.find?.(made.context, args, { key, since: begun.since });
          if (found !== null && found !== undefined) return { answer: found, repeated: true };
          mayHaveHappened = false;
        }
        try {
          return { answer: await op.run(made.context, args, { key }), repeated: false };
        } catch (error) {
          if (made.arrived() > 0 || (error instanceof ConnectorError && error.happened === 'unknown')) {
            mayHaveHappened = true;
          }
          throw error;
        }
      });
      const answer = op.answer.parse(result.answer);
      mayHaveHappened = true;
      if (!isPlatform) await inOrg(orgId, (call) => finishWrite(call, at, answer));
      await markUsed(orgId, connection_id, request.run_id, counted);
      return { answer, repeated: result.repeated };
    } catch (error) {
      const open = mayHaveHappened;
      if (!isPlatform) {
        await inOrg(orgId, (call) => (open ? leaveWriteOpen(call, at) : forgetWrite(call, at)));
      }
      if (use !== null) await keepUse(orgId, use);
      await note(orgId, connection_id, error, op.capability);
      if (
        open &&
        op.repeat === 'never' &&
        !(error instanceof ConnectorError && error.kind === 'unknown_outcome')
      ) {
        const why = error instanceof Error ? error.message : String(error);
        throw wrong(
          connector,
          'unknown_outcome',
          `Nobody knows whether ${name} took this. ${redactText(why)}`,
          {
            happened: 'unknown',
          },
        );
      }
      throw error;
    } finally {
      done.abort();
    }
  }

  return {
    read,
    write,
    connect: createConnecting(options, engine),
    /** Everything a person may see of the credentials of a connection. */
    credentials: (call: PortCall<Trx>, connectionId: string) => store.facts(call, connectionId),

    /** Stores one more credential of a connection: another for writing, or a member's own authorization. */
    putCredential: async (
      call: PortCall<Trx>,
      at: SecretAt,
      grant: Pick<Grant, 'credential' | 'expires_at' | 'ends_at'> & { readonly label?: string },
    ) => {
      const { credential, ...more } = grant;
      if (credential === null) throw new Error('There is no credential to store');
      return store.put(call, at, { credential, ...more });
    },

    /** The provider's part of a check. Give it to `settle` in a transaction. */
    look: async (orgId: string, connectionId: string): Promise<Look> => {
      const loaded = await load(orgId, connectionId, 'read', null);
      if (loaded.state === 'removed') {
        throw wrong(loaded.connector, 'not_connected', `${nameOf(loaded.connector)} is not connected`);
      }
      return look(orgId, loaded);
    },
    settle: health.settle,

    /** The job `connection.health_check`: both parts, and the new state. */
    async check(orgId: string, connectionId: string): Promise<string | null> {
      const loaded = await load(orgId, connectionId, 'read', null);
      if (loaded.state === 'removed' || loaded.state === 'paused' || loaded.state === 'lost')
        return loaded.state;
      const found = await look(orgId, loaded);
      return inOrg(orgId, (call) => health.settle(call, connectionId, found));
    },

    /** The job `connection.renew_credential`: every credential of the connection that ends within the hour. */
    async renewCredentials(orgId: string, connectionId: string): Promise<void> {
      const held = await inOrg(orgId, (call) => store.facts(call, connectionId));
      const soon = clock.now().getTime() + 60 * minute;
      for (const { slot, membership_id, expires_at } of held) {
        if (slot === 'consent' || expires_at === null || expires_at.getTime() > soon) continue;
        const loaded = await load(orgId, connectionId, slot, membership_id);
        if (!['healthy', 'degraded'].includes(loaded.state)) return;
        try {
          await renew(orgId, loaded);
        } catch (error) {
          if (!(error instanceof ConnectorError)) throw error;
          // A refusal is settled as one of a check is: a second try, and then it is lost.
          await inOrg(orgId, (call) => health.settle(call, connectionId, { ok: false, error }));
          throw error;
        }
      }
    },

    /** A person looked at the provider and says what became of a write whose outcome is not known. */
    decideWrite: (
      call: PortCall<Trx>,
      { key, ...to }: WriteTo & { readonly key: string },
      outcome: { readonly happened: true; readonly answer: unknown } | { readonly happened: false },
    ): Promise<void> => {
      const at = { owner: to.connection_id ?? to.provider, key };
      return outcome.happened ? finishWrite(call, at, outcome.answer) : forgetWrite(call, at);
    },

    ...createPlatformApps(options, engine),
  };
}
export type ConnectorHost = ReturnType<typeof createConnectorHost>;
