/**
 * What a check or a call says about a connection, written down by the machine of chapter 21 section 16.
 *
 * healthy   the check passed
 * degraded  a capability is refused, the quota is over 80%, or the provider slows us down or does not answer
 * lost      the credential was refused on two tries, 5 minutes apart. Only a job says so, and only a person
 *           who reconnects ends it
 */
import { connectionHealth } from '@superseo/api-contract/manifest/providers';
import type { MachinePort, PortCall } from '@superseo/api-contract/ports';
import { type JsonObject, json, type Trx } from '@superseo/db';
import type { CapabilityState, CheckResult } from './adapter.ts';
import { ConnectorError } from './errors.ts';

const minute = 60_000;

/** What a check found. */
export type Look =
  | { readonly ok: true; readonly result: CheckResult }
  | { readonly ok: false; readonly error: ConnectorError };

export interface LostConnection {
  readonly id: string;
  readonly provider: string;
  readonly label: string;
  /** Told first. */
  readonly owner_id: string | null;
  readonly reason: string;
}

export interface HealthParts {
  readonly machines: MachinePort<Trx>;
  /** Raises the task to reconnect, in the same transaction. */
  readonly whenLost: (call: PortCall<Trx>, lost: LostConnection) => Promise<void>;
}

export type ConnectionState = 'connecting' | 'healthy' | 'degraded' | 'lost' | 'paused' | 'removed';

const lockRow = (call: PortCall<Trx>, id: string) =>
  call.trx.selectFrom('connections').selectAll().where('id', '=', id).forUpdate().executeTakeFirst();
type Row = NonNullable<Awaited<ReturnType<typeof lockRow>>>;

const update = (call: PortCall<Trx>, id: string, set: Record<string, unknown>) =>
  call.trx.updateTable('connections').set(set).where('id', '=', id).execute();

const after = (call: PortCall<Trx>, minutes: number) =>
  new Date(call.clock.now().getTime() + minutes * minute);

/** Two people connected the same account at once: the index of the table lets one of them have it. */
const isTaken = (error: unknown): boolean => {
  const { code, constraint } = error as { code?: unknown; constraint?: unknown };
  return code === '23505' && constraint === 'connections_external_key';
};
const taken = ({ provider, external_name }: Pick<Row, 'provider' | 'external_name'>) =>
  new ConnectorError('already_connected', `${external_name ?? 'This account'} is connected already`, {
    provider,
  });

/** Told before the index has to say it, because after that nothing more can be done in the transaction. */
async function isConnectedAlready(call: PortCall<Trx>, row: Row): Promise<boolean> {
  if (row.external_id === null) return false;
  const other = await call.trx
    .selectFrom('connections')
    .select('id')
    .where('org_id', '=', row.org_id)
    .where('provider', '=', row.provider)
    .where('host', '=', row.host)
    .where('external_id', '=', row.external_id)
    .where('state', 'not in', ['connecting', 'removed'])
    .where('id', '<>', row.id)
    .executeTakeFirst();
  return other !== undefined;
}

export function createHealth({ machines, whenLost }: HealthParts) {
  const inUse = (state: string) => state === 'healthy' || state === 'degraded';

  async function degrade(call: PortCall<Trx>, row: Row, reason: string): Promise<ConnectionState> {
    if (row.state === 'healthy') {
      await machines.transition(call, {
        table: 'connections',
        id: row.id,
        to: 'degraded',
        set: { state_reason: reason },
      });
      return 'degraded';
    }
    if (row.state === 'degraded') await update(call, row.id, { state_reason: reason });
    return row.state as ConnectionState;
  }

  /** The credential was refused: once is a doubt, and twice, 5 minutes apart, is lost. */
  async function refused(call: PortCall<Trx>, row: Row, reason: string): Promise<ConnectionState> {
    const now = call.clock.now();
    const set = { last_checked_at: now, last_error: reason };
    if (!inUse(row.state)) {
      await update(call, row.id, set);
      return row.state as ConnectionState;
    }
    const first = row.first_refused_at;
    if (first === null) {
      const next_check_at = after(call, connectionHealth.refusal_retry_minutes);
      await update(call, row.id, { ...set, first_refused_at: now, next_check_at });
      return row.state as ConnectionState;
    }
    await update(call, row.id, set);
    if (now.getTime() - first.getTime() < connectionHealth.refusal_retry_minutes * minute) {
      return row.state as ConnectionState;
    }
    if (call.caller.kind !== 'job') {
      await call.enqueue({ kind: 'connection.health_check', payload: { connection_id: row.id } });
      return row.state as ConnectionState;
    }
    await machines.transition(call, {
      table: 'connections',
      id: row.id,
      to: 'lost',
      set: { state_reason: reason },
    });
    const { id, provider, label, owner_id } = row;
    await whenLost(call, { id, provider, label, owner_id, reason });
    return 'lost';
  }

  async function troubled(
    call: PortCall<Trx>,
    row: Row,
    error: ConnectorError,
    capability: string | null,
  ): Promise<ConnectionState> {
    const { kind, message, retry_at } = error;
    if (kind === 'credential_refused') return refused(call, row, message);
    if (kind === 'forbidden') {
      if (capability === null) return degrade(call, row, message);
      const capabilities = { ...(row.capabilities as JsonObject) };
      capabilities[capability] = { state: 'refused', reason: message };
      await update(call, row.id, { capabilities: json(capabilities), last_error: message });
      return degrade(call, row, message);
    }
    const slowed = (kind === 'rate_limited' || kind === 'quota_spent') && retry_at !== null;
    await update(call, row.id, { last_error: message, ...(slowed ? { slowed_until: retry_at } : {}) });
    return degrade(call, row, message);
  }

  return {
    /**
     * Writes down what a check found, for the caller of `call`: the job of the check, the member who asked
     * for one, the admin who resumes (`connection.resume`) or the person who reconnects
     * (`connection.reconnect`). Answers the state it is in now. Throws `already_connected` for a new connection
     * to an account that another one of the organization has got in the meantime: it stays `connecting`, and
     * goes with its consent.
     */
    async settle(call: PortCall<Trx>, connectionId: string, look: Look): Promise<ConnectionState | null> {
      const row = await lockRow(call, connectionId);
      if (row === undefined || row.state === 'removed') return null;
      const now = call.clock.now();
      const hourly = after(call, connectionHealth.check_every_minutes);
      if (!look.ok) {
        const state = await troubled(call, row, look.error, null);
        const waits = look.error.kind === 'credential_refused' ? {} : { next_check_at: hourly };
        await update(call, row.id, { last_checked_at: now, ...waits });
        return state;
      }
      const { capabilities, quota_used, resources, scopes } = look.result;
      const known = row.capabilities as Readonly<Record<string, CapabilityState>>;
      const all: Record<string, CapabilityState> = { ...known, ...capabilities };
      const refusals = Object.entries(all).flatMap(([name, held]) =>
        held.state === 'refused' ? [`${name}: ${held.reason}`] : [],
      );
      const over = quota_used !== null && quota_used * 100 > connectionHealth.degraded_quota_percent;
      const reason =
        refusals.length > 0
          ? refusals.join('. ')
          : over
            ? `${Math.round(quota_used * 100)}% of the quota is used`
            : null;

      const { caller, operation } = call;
      const mayBeWell =
        inUse(row.state) ||
        (row.state === 'connecting' && caller.kind === 'job') ||
        (row.state === 'paused' && operation === 'connection.resume') ||
        (row.state === 'lost' && operation === 'connection.reconnect');
      let state = row.state as ConnectionState;
      if (mayBeWell && state !== 'healthy' && !(state === 'degraded' && reason !== null)) {
        if (state === 'connecting' && (await isConnectedAlready(call, row))) throw taken(row);
        try {
          await machines.transition(call, { table: 'connections', id: row.id, to: 'healthy' });
        } catch (error) {
          throw isTaken(error) ? taken(row) : error;
        }
        state = 'healthy';
      }
      await update(call, row.id, {
        capabilities: json(all as unknown as JsonObject),
        last_checked_at: now,
        last_ok_at: now,
        next_check_at: hourly,
        last_error: null,
        first_refused_at: null,
        slowed_until: null,
        ...(quota_used === null
          ? {}
          : { quota: json({ ...(row.quota as JsonObject | null), used: quota_used }), quota_read_at: now }),
        ...(resources === undefined ? {} : { granted_resources: json(resources as unknown as JsonObject[]) }),
        ...(scopes === undefined ? {} : { scopes: [...scopes] }),
      });
      if (reason === null || !inUse(state)) return state;
      if (state === 'healthy' && caller.kind !== 'job' && operation !== 'connection.check') {
        // Only a check may say that a part of it fails, so the job says it at once.
        await call.enqueue({ kind: 'connection.health_check', payload: { connection_id: row.id } });
        return state;
      }
      return degrade(call, { ...row, state }, reason);
    },

    /** A call for work failed. `call` is that of a job. */
    async failed(
      call: PortCall<Trx>,
      connectionId: string,
      error: ConnectorError,
      capability: string,
    ): Promise<void> {
      const row = await lockRow(call, connectionId);
      if (row !== undefined && inUse(row.state)) await troubled(call, row, error, capability);
    },
  };
}
export type Health = ReturnType<typeof createHealth>;

/** Whether a failure says something about the connection, and not only about what was asked of it. */
export const isAboutConnection = (error: ConnectorError): boolean =>
  ['credential_refused', 'app_refused', 'forbidden', 'unavailable', 'timeout', 'quota_spent'].includes(
    error.kind,
  ) ||
  // Our own pace is no news about the provider: only its answer is.
  (error.kind === 'rate_limited' && error.status !== null);
