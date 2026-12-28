/**
 * The job `runway.compute`: works out "Runs alone until" and writes it on the products and on the
 * organization. Chapter 21 section 28. It changes the state of no other record.
 */
import type { PortCall } from '@superseo/api-contract/ports';
import { type JsonObject, json, type Trx } from '@superseo/db';
import { sql } from 'kysely';
import type { HardSwitches } from '../../pipeline/switches.ts';
import { lengthOf } from '../machines/finders.ts';
import { endOf, type FirstStop, type Horizon, horizonOf } from './dates.ts';
import { readRows } from './rows.ts';
import { streamsOf } from './streams.ts';
import type { StoredFirstStop, StoredStream, Stream } from './types.ts';

/** Who it waits for when it is nobody in particular. */
const anyApprover = 'anyone who may approve';

type NameOf = (membershipId: string | null) => string;

async function peopleOf(trx: Trx): Promise<NameOf> {
  const { rows } = await sql<{ membership_id: string; name: string; email: string }>`
    select membership_id, name, email from app.people_of_org()`.execute(trx);
  const names = new Map(rows.map((row) => [row.membership_id, row.name === '' ? row.email : row.name]));
  return (id) => (id === null ? undefined : names.get(id)) ?? anyApprover;
}

function stored(stream: Stream, nameOf: NameOf, lowSince: string | null): StoredStream {
  const end = endOf(stream);
  const [stop] = stream.runs ? [] : stream.held;
  const { key, name, work, venue_id, account_id, mailbox_id } = stream;
  return {
    key,
    name,
    until: end?.at.toISOString() ?? null,
    stopped: !stream.runs,
    why: end?.why ?? stop?.why ?? null,
    waits_for: stop === undefined ? null : nameOf(stop.member_id),
    work,
    venue_id,
    account_id,
    mailbox_id,
    move: end?.move ?? stop?.move ?? null,
    ends: stream.runs ? stream.ends.map(({ why, at }) => ({ why, at: at.toISOString() })) : [],
    held: stream.held.map(({ why, member_id, move }) => ({ why, waits_for: nameOf(member_id), move })),
    low_since: lowSince,
  };
}

const storedStop = ({ stream, end }: FirstStop): StoredFirstStop => ({
  stream: stream.key,
  name: stream.name,
  why: end.why,
  move: end.move.words,
  at: end.at.toISOString(),
  product_id: stream.product_id,
  operation: end.move.operation,
  record: end.move.record,
});

const asJson = (value: unknown) => json(value as JsonObject);

/** Which streams were low when it was last worked out, by their key, and since when. */
function lowBefore(streams: unknown): ReadonlyMap<string, string> {
  if (!Array.isArray(streams)) return new Map();
  return new Map(
    (streams as Partial<StoredStream>[]).flatMap(({ key, low_since }) =>
      typeof key === 'string' && typeof low_since === 'string' ? [[key, low_since] as const] : [],
    ),
  );
}

export async function computeRunway(call: PortCall<Trx>, hard: HardSwitches): Promise<Horizon> {
  const { trx, orgId, clock } = call;
  if (orgId === null) throw new Error('"Runs alone until" is of one organization');
  // Two at once would both write `runway.low` for the same stream.
  await trx
    .selectFrom('organizations')
    .select('id')
    .where('id', '=', orgId)
    .forUpdate()
    .executeTakeFirstOrThrow();

  const now = clock.now();
  const rows = await readRows(trx, { orgId, now, hard });
  const horizon = horizonOf(
    rows.products.map(({ id }) => id),
    streamsOf(rows),
  );
  const nameOf = await peopleOf(trx);
  const before = await trx
    .selectFrom('products')
    .select(['id', 'streams'])
    .where('org_id', '=', orgId)
    .execute();
  const lowFrom = now.getTime() + lengthOf('runway_low');

  for (const { product_id, streams, first_stop } of horizon.products) {
    const wasLow = lowBefore(before.find(({ id }) => id === product_id)?.streams);
    const written: StoredStream[] = [];
    for (const stream of streams) {
      const end = endOf(stream);
      const isLow = end !== null && end.at.getTime() < lowFrom;
      const since = isLow ? (wasLow.get(stream.key) ?? null) : null;
      written.push(stored(stream, nameOf, isLow ? (since ?? now.toISOString()) : null));
      if (isLow && since === null) {
        await call.emit({
          name: 'runway.low',
          record: { kind: 'product', id: product_id },
          product_id,
          params: { stream: stream.key },
        });
      }
    }
    const at = first_stop?.end.at ?? null;
    await trx
      .updateTable('products')
      .set({
        streams: asJson(written),
        runs_alone_until: at,
        first_stop_at: at,
        first_stop: first_stop === null ? null : asJson(storedStop(first_stop)),
      })
      .where('org_id', '=', orgId)
      .where('id', '=', product_id)
      .execute();
  }
  // An archived product has no planned work.
  await trx
    .updateTable('products')
    .set({ streams: asJson([]), runs_alone_until: null, first_stop_at: null, first_stop: null })
    .where('org_id', '=', orgId)
    .where('state', '=', 'archived')
    .where(sql<boolean>`streams <> '[]'::jsonb`)
    .execute();
  await trx
    .updateTable('organizations')
    .set({
      runs_alone_until: horizon.runs_alone_until,
      first_stop_at: horizon.first_stop?.end.at ?? null,
      first_stop: horizon.first_stop === null ? null : asJson(storedStop(horizon.first_stop)),
    })
    .where('id', '=', orgId)
    .execute();
  return horizon;
}
