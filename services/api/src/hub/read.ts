/**
 * Reading events from a cursor. The cursor is the number of the last event that was read. Numbers have no
 * gap, so a missing one means that it was past the 14 days: "missed: read the state again".
 */
import { eventKeptDays } from '@superseo/api-contract/manifest/events';
import type { Trx } from '@superseo/db';
import { type HubEvent, type Reader, see } from './visible.ts';

/** What a caller is told who has fallen behind the kept window. */
export const missedText = 'missed: read the state again';

export interface EventQuery {
  /** The number of the last event that was read. */
  readonly after: number;
  /** The most events of one answer. */
  readonly limit?: number;
  /** Only these names, or every name of a record with `approval.*`. */
  readonly names?: readonly string[] | undefined;
  readonly records?: readonly { readonly kind: string; readonly id: string }[] | undefined;
  readonly productId?: string | undefined;
}

export interface EventPage {
  /** Set when something between the cursor and here is gone. `events` is then empty. */
  readonly missed: boolean;
  readonly events: readonly HubEvent[];
  /** `after` of the next read. It also passes over what the reader may not see. */
  readonly cursor: number;
  /** The newest number of the organization. */
  readonly newest: number;
  /** There may be more right now: read again from `cursor`. */
  readonly more: boolean;
}

const batch = 500;
/** How much one read looks through for a filter that few events pass. It then answers with its cursor. */
const batches = 10;

/** The newest number, which outlives the events. 0 for an organization with none. */
export async function newestNumber(trx: Trx, orgId: string | null): Promise<number> {
  const row = await trx
    .selectFrom('event_counters')
    .select('last_number')
    .where('org_id', orgId === null ? 'is' : '=', orgId)
    .executeTakeFirst();
  return row?.last_number ?? 0;
}

export async function readEvents(trx: Trx, reader: Reader, now: Date, query: EventQuery): Promise<EventPage> {
  const { orgId } = reader;
  const limit = query.limit ?? 100;
  // Read before the rows: whatever is numbered up to here is committed, so the rows have to be there.
  const newest = await newestNumber(trx, orgId);
  const missed: EventPage = { missed: true, events: [], cursor: newest, newest, more: false };
  // A number that was never given: the database came back from a backup.
  if (query.after > newest) return missed;
  const keptFrom = new Date(now.getTime() - eventKeptDays * 86_400_000);
  const wanted = filterOf(query);
  const events: HubEvent[] = [];
  let cursor = query.after;
  for (let n = 0; n < batches; n += 1) {
    const rows = await trx
      .selectFrom('events')
      .selectAll()
      .where('org_id', orgId === null ? 'is' : '=', orgId)
      .where('number', '>', cursor)
      .where('at', '>', keptFrom)
      .orderBy('number')
      .limit(batch)
      .execute();
    if (rows.some((row, index) => row.number !== cursor + index + 1)) return missed;
    if (rows.length < batch && cursor + rows.length < newest) return missed;
    for (const event of await see(trx, reader, rows.filter(wanted))) {
      if (events.length === limit)
        return { missed: false, events, cursor: lastOf(events), newest, more: true };
      events.push(event);
    }
    cursor += rows.length;
    if (rows.length < batch)
      return { missed: false, events, cursor, newest: Math.max(newest, cursor), more: false };
  }
  return { missed: false, events, cursor, newest: Math.max(newest, cursor), more: true };
}

const lastOf = (events: readonly HubEvent[]): number => events.at(-1)?.number ?? 0;

/** The part of the query that is read off the row itself. */
function filterOf({ names, records, productId }: EventQuery) {
  const exact = new Set(names?.filter((name) => !name.endsWith('.*')));
  const starts = names?.filter((name) => name.endsWith('.*')).map((name) => name.slice(0, -1)) ?? [];
  const about = new Set(records?.map(({ kind, id }) => `${kind} ${id}`));
  return (row: {
    name: string;
    record_kind: string;
    record_id: string;
    product_id: string | null;
  }): boolean =>
    (names === undefined || exact.has(row.name) || starts.some((start) => row.name.startsWith(start))) &&
    (records === undefined || about.has(`${row.record_kind} ${row.record_id}`)) &&
    (productId === undefined || row.product_id === productId);
}
