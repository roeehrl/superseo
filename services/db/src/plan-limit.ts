/**
 * The limit of a plan that is in force for an organization: its own one, its copy of the plan's, or the plan's.
 * Chapter 18b section 5.2. Every program asks it, so it lives beside the database and not in one of them.
 */
import { sql } from 'kysely';
import type { Trx } from './database.ts';

/** Null where there is none for the organization. */
export async function planLimit(trx: Trx, orgId: string, key: string): Promise<number | null> {
  const { rows } = await sql<{ value: string | null }>`
    select l.value::text as value from plan_limits l
    where l.key = ${key} and (l.org_id = ${orgId}::uuid or (l.source = 'plan'
      and l.plan = (select plan from organizations where id = ${orgId}::uuid)))
    order by array_position(array['own', 'assigned', 'plan'], l.source) limit 1`.execute(trx);
  const value = rows[0]?.value;
  return value == null ? null : Number(value);
}
