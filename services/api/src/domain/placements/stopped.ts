/**
 * Whether an account waits for a person after a removal or a warning: chapter 23 section 8. A post that is out
 * cannot be asked for, so whatever lets one leave asks here at that moment: the screen of an account, the
 * sender, and a send that is tried again. It imports nothing of the release step, which may import it.
 */
import type { Accounts, Trx } from '@superseo/db';
import { recentActivityShape } from '@superseo/guardrails/shapes';
import { type Selectable, sql } from 'kysely';
import type { z } from 'zod';

export type Activity = z.output<typeof recentActivityShape>;

/** What is not of its shape says nothing: the check that needs it says so itself. */
export function activityOf(row: Pick<Selectable<Accounts>, 'recent_activity'>): Activity {
  const found = recentActivityShape.safeParse(row.recent_activity ?? undefined);
  return found.success ? found.data : {};
}

export interface Stop {
  readonly at: Date;
  readonly why: 'removal' | 'warning';
  readonly placement_id: string | null;
}

/** The accounts among these that are stopped. A person lets one go on with `account.resume`. */
export async function stopsOf(trx: Trx, orgId: string, ids: readonly string[]): Promise<Map<string, Stop>> {
  const { rows } = await sql<{
    id: string;
    recent_activity: Selectable<Accounts>['recent_activity'];
    placement_id: string | null;
    removed_at: Date | null;
  }>`
    select a.id, a.recent_activity, p.id as placement_id, p.removed_at
    from accounts a left join lateral (
      select p.id, p.removed_at from placements p
      where p.org_id = a.org_id and p.account_id = a.id and p.state = 'removed'
        and p.removed_at > coalesce((a.recent_activity ->> 'cleared_at')::timestamptz, '-infinity')
      order by p.removed_at desc, p.id limit 1
    ) p on true
    where a.org_id = ${orgId} and a.id = any(${[...ids]}::uuid[])`.execute(trx);
  const stops = new Map<string, Stop>();
  for (const row of rows) {
    const { warned_at, cleared_at } = activityOf(row);
    if (row.removed_at !== null)
      stops.set(row.id, { at: row.removed_at, why: 'removal', placement_id: row.placement_id });
    else if (
      warned_at !== undefined &&
      Date.parse(warned_at) > (cleared_at === undefined ? 0 : Date.parse(cleared_at))
    )
      stops.set(row.id, { at: new Date(warned_at), why: 'warning', placement_id: null });
  }
  return stops;
}
