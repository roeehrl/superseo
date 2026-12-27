/**
 * The blocks of a product: 28 days each, counted from the day the product was registered, in the zone of the
 * organization. Chapter 15 section 5. The row of a block is made with that of the block before it, so that every day
 * has its block, and the calendar shows the reading ahead.
 */
import type { MachinePort, PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { sql } from 'kysely';
import { addDays, localTime } from '../api.ts';

export const blockDays = 28;
/** The sources have settled seven days after a block closes, and a late one holds the reading seven days more. */
export const settleDays = 7;

const daysBetween = (from: string, to: string): number => (Date.parse(to) - Date.parse(from)) / 86_400_000;

/**
 * Makes the rows that are missing of the block of today and of the next one. `from` is the start of a block that is
 * known: every one after it is made. Without it none before today is, because nobody watched the product then.
 */
export async function openBlocks(
  call: PortCall<Trx>,
  machines: Pick<MachinePort<Trx>, 'created'>,
  product_id: string,
  from?: string,
): Promise<void> {
  const { trx, clock } = call;
  const org_id = call.orgId ?? '';
  const product = await trx
    .selectFrom('products as p')
    .innerJoin('organizations as o', 'o.id', 'p.org_id')
    .select(['p.created_at', 'p.state', 'o.time_zone'])
    .where('p.org_id', '=', org_id)
    .where('p.id', '=', product_id)
    .executeTakeFirst();
  if (product === undefined || product.state === 'archived') return;
  const today = localTime(clock.now(), product.time_zone).date;
  const first = localTime(product.created_at, product.time_zone).date;
  const current = addDays(first, Math.floor(daysBetween(first, today) / blockDays) * blockDays);
  // A product has one count of its blocks, also after the organization moved to another zone.
  const { rows: known } = await sql<{ block_start: string }>`
    select block_start::text from readings where org_id = ${org_id} and product_id = ${product_id}
      and ${today}::date between block_start and block_end limit 1`.execute(trx);
  const before = from ?? known[0]?.block_start;
  let start = before === undefined ? current : addDays(before, blockDays);
  for (; start <= addDays(today, blockDays); start = addDays(start, blockDays)) {
    const end = addDays(start, blockDays - 1);
    const { rows } = await sql<{ id: string }>`
      insert into readings (id, org_id, product_id, block_start, block_end, due_on)
      select ${call.ids.next()}, ${org_id}, ${product_id}, ${start}::date, ${end}::date,
        ${addDays(end, settleDays)}::date
      where not exists (select from readings where org_id = ${org_id} and product_id = ${product_id}
        and block_start <= ${end}::date and block_end >= ${start}::date)
      returning id`.execute(trx);
    for (const { id } of rows)
      await machines.created(call, { table: 'readings', id, state: 'due', product_id });
  }
}
