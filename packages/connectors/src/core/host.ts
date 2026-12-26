/**
 * Runs the adapters: it knows the connections, opens their credentials, renews them, keeps the budget and
 * the raw answers, sends nothing twice and writes down what each call says about the connection's health.
 *
 * It calls the provider outside every transaction, and commits what it learns in short ones of its own,
 * through `inOrg`. So it must not be called while the caller's transaction holds a lock on the connection.
 */
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import type { Grant, ReadOperation, WriteOperation } from './adapter.ts';
import { createCapture, type RawFile } from './capture.ts';
import { createConnecting } from './connecting.ts';
import { type ContextOf, nameOf } from './context.ts';
import type { SecretAt } from './credentials.ts';
import { createEngine, type HostOptions, type Loaded } from './engine.ts';
import { ConnectorError } from './errors.ts';
import type { Look } from './health.ts';
import { nextMonth, reservePaidRead, returnPaidRead } from './paid-reads.ts';
import { redactText } from './redact.ts';
import { beginWrite, finishWrite, forgetWrite, leaveWriteOpen, writeLeaseMs } from './writes.ts';

export interface ReadRequest {
  readonly provider: string;
  /** Null for a source that is read with no connection. */
  readonly connection_id: string | null;
  readonly method: string;
  readonly args: unknown;
  readonly membership_id?: string;
  /** False: the raw answers are not kept, as for a page that a person looks at. */
  readonly keep_raw?: boolean;
  /** Told where the raw answers are, also when the read failed. */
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

export interface WriteRequest {
  readonly connection_id: string;
  readonly method: string;
  readonly args: unknown;
  /** The same for every try of the same write: the id of the placement, the message or the task. */
  readonly key: string;
  readonly membership_id?: string;
  readonly signal?: AbortSignal;
}

export interface WriteResult {
  readonly answer: unknown;
  /** True: it had been written before, and nothing was sent now. */
  readonly repeated: boolean;
}

const minute = 60_000;
/** Shorter than the lease of the key, so that no second try begins while the first one still runs. */
const writeLasts = writeLeaseMs - 20_000;

export function createConnectorHost(options: HostOptions) {
  const { inOrg, clock, ids, files } = options;
  const engine = createEngine(options);
  const { store, health, connectorOf, wrong, appOf, load, renew, withCredential, look } = engine;
  const { loadForWork, note, operation, parse } = engine;

  const markUsed = (orgId: string, id: string) =>
    inOrg(orgId, (call) =>
      call.trx
        .updateTable('connections')
        .set({ last_used_at: call.clock.now() })
        .where('id', '=', id)
        .execute(),
    );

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

  async function read(orgId: string, request: ReadRequest): Promise<ReadResult> {
    const { connection_id: id, method, signal, membership_id = null } = request;
    const connector = connectorOf(request.provider);
    const op = operation<ReadOperation>(connector, 'reads', method);
    const args = parse(connector, op.args, request.args);
    const loaded: Loaded =
      id === null
        ? await inOrg(orgId, async (call) => ({
            connector,
            facts: null,
            state: 'healthy',
            last_error: null,
            slowed_until: null,
            secret: null,
            at: null,
            app: await appOf(call, connector, ''),
          }))
        : await loadForWork(orgId, id, op.slot ?? 'read', membership_id);
    if (loaded.connector !== connector) {
      throw wrong(connector, 'invalid', `This connection is not one of ${nameOf(connector)}`);
    }
    if (id === null && connector.connect.kind !== 'none' && connector.app === undefined) {
      throw wrong(connector, 'not_connected', `${nameOf(connector)} needs a connection`);
    }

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
      if (id !== null && actual !== most) {
        await inOrg(orgId, (call) => returnPaidRead(call, id, most - actual, reservedAt));
      }
    };

    const capture =
      request.keep_raw === false
        ? null
        : createCapture({ files, clock, ids, orgId, provider: connector.provider, method });
    let cost: number | null = null;
    const more: Partial<ContextOf> = {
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
      if (id !== null) await markUsed(orgId, id);
      return { answer, raw, cost_micros };
    } catch (error) {
      const raw = (await capture?.finish()) ?? null;
      if (raw !== null) request.onRaw?.(raw);
      // A refused read costs nothing. One that broke off may have been counted.
      const refused = error instanceof ConnectorError && error.happened === 'no' && raw === null;
      await settleCost(cost ?? (refused ? 0 : most));
      await note(orgId, id, error, op.capability);
      throw error;
    }
  }

  async function write(orgId: string, request: WriteRequest): Promise<WriteResult> {
    const { connection_id, method, key, membership_id = null } = request;
    if (key === '') throw new Error('A write needs a key');
    const connector = connectorOf(await providerOf(orgId, connection_id));
    const name = nameOf(connector);
    const op = operation<WriteOperation>(connector, 'writes', method);
    const args = parse(connector, op.args, request.args);
    const at = { connection_id, method, key, args };
    const begun = await inOrg(orgId, (call) => beginWrite(call, at));
    if (begun.state === 'done') return { answer: op.answer.parse(begun.answer), repeated: true };
    if (begun.state === 'other_content') {
      throw wrong(connector, 'invalid', 'This key was used for something else');
    }
    if (begun.state === 'running') {
      throw wrong(connector, 'in_progress', `This is being sent to ${name} now`, { retry_at: begun.until });
    }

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
      const loaded = await loadForWork(orgId, connection_id, op.slot ?? 'read', membership_id);
      if (loaded.facts?.can_write !== true) {
        throw wrong(connector, 'read_only', `The connection to ${name} may only read`);
      }
      const result = await withCredential(orgId, loaded, { signal }, async (made) => {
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
      await inOrg(orgId, (call) => finishWrite(call, at, answer));
      await markUsed(orgId, connection_id);
      return { answer, repeated: result.repeated };
    } catch (error) {
      const open = mayHaveHappened;
      await inOrg(orgId, (call) => (open ? leaveWriteOpen(call, at) : forgetWrite(call, at)));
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
      at: { readonly connection_id: string; readonly key: string },
      outcome: { readonly happened: true; readonly answer: unknown } | { readonly happened: false },
    ): Promise<void> => (outcome.happened ? finishWrite(call, at, outcome.answer) : forgetWrite(call, at)),
  };
}
export type ConnectorHost = ReturnType<typeof createConnectorHost>;
