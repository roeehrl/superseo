/**
 * What each organization uses of the quotas that all of them share, because they are those of the platform's one
 * app at a provider. Chapter 18b section 5.7: near the end of a quota the platform's team sees who uses most.
 *
 * A count is a row of `idempotency_keys` under a caller of its own, so it is the organization's, ends with its
 * period, and is swept like every other key. What the platform reads for itself has no such row, and no share. The
 * total is the one that the provider reports, or without one that of the organizations: such a quota says so in its unit.
 */
import { createHash } from 'node:crypto';
import type { PortCall } from '@superseo/api-contract/ports';
import { json, type Trx } from '@superseo/db';
import { sql } from 'kysely';
import type { Connector } from './adapter.ts';
import { nameOf } from './context.ts';
import type { SentRequest } from './http.ts';
import type { AppQuota } from './platform-app.ts';

const caller = 'connector-use';
const day = 24 * 3_600_000;
/** The checks of the connections come every hour, and what they read is of that hour. */
const readingLasts = 70 * 60_000;
const mostNamed = 10;

export const nextUtcMidnight = (now: Date): Date => new Date((Math.floor(now.getTime() / day) + 1) * day);

type Served = Pick<Connector, 'provider' | 'app' | 'app_quotas'>;

/** The quotas of an adapter. One that names none has its calls of a day counted. */
export function quotasOf(connector: Served): { provider: string; quota: AppQuota }[] {
  const { app, app_quotas, provider } = connector;
  if (app === undefined) return [];
  const all: readonly AppQuota[] = app_quotas ?? [
    { name: nameOf(connector), unit: 'calls today', of: 'app', limit: null, ends: nextUtcMidnight },
  ];
  return all.map((quota) => ({ provider, quota }));
}

const keyOf = (app: string, host: string, name: string, ends: Date) =>
  `${app}@${host} ${name} ${ends.toISOString()}`;

/** Counts the requests of one piece of work, and writes them down when it is over. */
export function createUse(connector: Served, host: string, now: () => Date) {
  const { app = '' } = connector;
  const counted = quotasOf(connector).flatMap(({ quota }) => (quota.of === 'app' ? [quota] : []));
  const held = new Map<string, { used: number; ends: Date }>();
  return {
    sent(request: SentRequest): void {
      for (const quota of counted) {
        const weight = quota.weigh?.(request) ?? 1;
        if (weight === 0) continue;
        const ends = quota.ends(now());
        const key = keyOf(app, host, quota.name, ends);
        held.set(key, { used: (held.get(key)?.used ?? 0) + weight, ends });
      }
    },
    get isEmpty() {
      return held.size === 0;
    },
    async write(call: PortCall<Trx>): Promise<void> {
      const rows = [...held].sort(([a], [b]) => (a < b ? -1 : 1));
      held.clear();
      for (const [key, { used, ends }] of rows) {
        await call.trx
          .insertInto('idempotency_keys')
          .values({
            org_id: call.orgId,
            app: 'app',
            caller,
            key,
            operation: 'use',
            body_hash: createHash('sha256').update(key).digest(),
            answer: json({ used }),
            expires_at: new Date(ends.getTime() + day),
          })
          .onConflict((conflict) =>
            conflict.constraint('idempotency_keys_key_key').doUpdateSet({
              answer: sql`jsonb_build_object('used', (idempotency_keys.answer ->> 'used')::numeric + ${used}::numeric)`,
            }),
          )
          .execute();
      }
    },
  };
}
export type Use = ReturnType<typeof createUse>;

export interface Used {
  readonly used: number;
  /** The most first. */
  readonly top: readonly { readonly org_id: string; readonly used: number }[];
}

/** The use of every quota of an app, by its name. */
export async function useOf(of: {
  inOrg<Result>(orgId: string, work: (call: PortCall<Trx>) => Promise<Result>): Promise<Result>;
  readonly now: Date;
  readonly app: string;
  readonly host: string;
  readonly connectors: readonly Connector[];
  readonly organizations: readonly string[];
}): Promise<Map<string, Used>> {
  const { inOrg, now, app, host, connectors, organizations } = of;
  const quotas = connectors.flatMap(quotasOf);
  const keys = new Map<string, string>();
  for (const { quota } of quotas) {
    if (quota.of === 'app') keys.set(keyOf(app, host, quota.name, quota.ends(now)), quota.name);
  }
  const ofConnections = quotas.flatMap(({ provider, quota }) =>
    quota.of === 'connection' ? [{ provider, quota }] : [],
  );
  const found = new Map<string, { org_id: string; used: number }[]>();
  const add = (name: string, org_id: string, used: number) => {
    if (used > 0) found.set(name, [...(found.get(name) ?? []), { org_id, used }]);
  };
  for (const org_id of organizations) {
    await inOrg(org_id, async ({ trx }) => {
      if (keys.size > 0) {
        const rows = await trx
          .selectFrom('idempotency_keys')
          .select(['key', sql<string>`answer ->> 'used'`.as('used')])
          .where('org_id', '=', org_id)
          .where('app', '=', 'app')
          .where('caller', '=', caller)
          .where('key', 'in', [...keys.keys()])
          .execute();
        for (const { key, used } of rows) add(keys.get(key) ?? key, org_id, Number(used));
      }
      for (const { provider, quota } of ofConnections) {
        const { part } = await trx
          .selectFrom('connections')
          .select(sql<string | null>`max((quota ->> 'used')::numeric)`.as('part'))
          .where('org_id', '=', org_id)
          .where('provider', '=', provider)
          .where('host', '=', host)
          .where('state', 'in', ['healthy', 'degraded'])
          .where('quota_read_at', '>', new Date(now.getTime() - readingLasts))
          .executeTakeFirstOrThrow();
        add(quota.name, org_id, Math.round(Number(part ?? 0) * quota.limit));
      }
    });
  }
  const isOfConnections = new Set(ofConnections.map(({ quota }) => quota.name));
  return new Map(
    [...found].map(([name, rows]) => {
      rows.sort((a, b) => b.used - a.used || (a.org_id < b.org_id ? -1 : 1));
      const used = isOfConnections.has(name)
        ? (rows[0]?.used ?? 0)
        : rows.reduce((sum, row) => sum + row.used, 0);
      return [name, { used, top: rows.slice(0, mostNamed) }];
    }),
  );
}
