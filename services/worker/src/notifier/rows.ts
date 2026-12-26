/** One row by its id, of the organization of the transaction. */
import type { DB, Notifications, Trx } from '@superseo/db';
import type { Selectable } from 'kysely';

export async function find<Name extends keyof DB>(
  trx: Trx,
  table: Name,
  id: string | null,
): Promise<Selectable<DB[Name]> | undefined> {
  if (id === null) return undefined;
  // The union of all tables is more than the compiler can hold: the signature above is what is checked.
  const row = await trx
    .selectFrom(table as 'products')
    .selectAll()
    .where('id', '=', id)
    .executeTakeFirst();
  return row as unknown as Selectable<DB[Name]> | undefined;
}

export type NoticeRow = Selectable<Notifications>;

export const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
export const textOf = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() !== '' ? value : null;
export function dateOf(value: unknown): Date | null {
  if (value instanceof Date) return value;
  if (typeof value !== 'string') return null;
  const at = new Date(value);
  return Number.isNaN(at.getTime()) ? null : at;
}
/** A name that someone typed goes on one line, and is not longer than a subject bears. */
export const oneLine = (text: string, most = 120): string => {
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length > most ? `${line.slice(0, most - 1).trimEnd()}…` : line;
};
