/**
 * The month's budget for paid reads of one connection. Chapter 23 section 16: a read stops before it would
 * pass the budget. What was spent is in `connections.quota` under `paid`, and starts again with the month.
 */
import type { PortCall } from '@superseo/api-contract/ports';
import { type JsonObject, json, type Trx } from '@superseo/db';
import { z } from 'zod';

const paidSchema = z
  .object({ paid: z.object({ month: z.string(), spent_micros: z.number() }) })
  .catch({ paid: { month: '', spent_micros: 0 } });

const monthOf = (at: Date): string => at.toISOString().slice(0, 7);

/** The first moment of the next month, when there is money again. */
export function nextMonth(at: Date): Date {
  return new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 1, 1));
}

/**
 * Adds what a read can cost at most, before it is made: two reads at once cannot both take the last of it.
 * Null when it was taken, and otherwise the two amounts for the refusal.
 */
export async function reservePaidRead(
  call: PortCall<Trx>,
  connectionId: string,
  micros: number,
  defaultBudget: number,
): Promise<{ spent: number; budget: number } | null> {
  const row = await call.trx
    .selectFrom('connections')
    .select('quota')
    .where('id', '=', connectionId)
    .forUpdate()
    .executeTakeFirstOrThrow();
  const set = await call.trx
    .selectFrom('budgets')
    .select('amount_micros')
    .where('subject', '=', 'connection')
    .where('connection_id', '=', connectionId)
    .where('period', '=', 'month')
    .executeTakeFirst();
  const budget = set === undefined ? defaultBudget : Number(set.amount_micros);
  const month = monthOf(call.clock.now());
  const { paid } = paidSchema.parse(row.quota);
  const spent = paid.month === month ? paid.spent_micros : 0;
  if (spent + micros > budget) return { spent, budget };
  await write(call, connectionId, row.quota, { month, spent_micros: spent + micros });
  return null;
}

/** Gives back what a read did not cost. In a new month there is nothing to give back. */
export async function returnPaidRead(
  call: PortCall<Trx>,
  connectionId: string,
  micros: number,
  reservedAt: Date,
): Promise<void> {
  const row = await call.trx
    .selectFrom('connections')
    .select('quota')
    .where('id', '=', connectionId)
    .forUpdate()
    .executeTakeFirst();
  const { paid } = paidSchema.parse(row?.quota);
  if (paid.month !== monthOf(reservedAt)) return;
  const spent_micros = Math.max(0, paid.spent_micros - micros);
  await write(call, connectionId, row?.quota, { month: paid.month, spent_micros });
}

const write = (
  call: PortCall<Trx>,
  connectionId: string,
  quota: unknown,
  paid: { month: string; spent_micros: number },
) =>
  call.trx
    .updateTable('connections')
    .set({ quota: json({ ...(quota as JsonObject | null), paid }) })
    .where('id', '=', connectionId)
    .execute();
