/**
 * When an address may be told to the IndexNow engines. Chapter 09 section 4: not again within ten minutes.
 *
 * `source.indexnow_submit` looks at when the other notices were asked for. A notice can wait for hours, for a pause, a
 * limit or a site that is down, so what counts is when one went out, and only the job knows that. The connector host
 * commits the key of a write before it calls the provider, and takes it back when the write surely did not arrive. So
 * the keys say what was sent, and also what nobody knows the end of.
 */
import { sql } from 'kysely';
import type { OrgCall } from '../sending/index.ts';

const minute = 60_000;
/** Ten minutes, and the two that a write itself may take after its key was committed. */
const quietMs = 12 * minute;
/** Nobody works at a notice that is older. */
const staleMs = 7 * 24 * 60 * minute;

export interface NoticeToTell {
  readonly placement_id: string;
  readonly source_id: string;
  readonly asked_at: string;
  readonly urls: readonly string[];
  /** Its own write: `<placement>:<source>:<asked at>`. */
  readonly key: string;
}

/** Null: it may go now. Otherwise when to look again. */
export async function tellAgainAt(call: OrgCall, notice: NoticeToTell): Promise<Date | null> {
  const { trx, orgId, clock } = call;
  const { placement_id, source_id, asked_at, key } = notice;
  const now = clock.now();
  const urls = [...notice.urls];
  // A later notice of the same site takes the place of an older one, and is about the same pages.
  const { rows: sent } = await sql<{ at: Date | null }>`
    select max(k.created_at) as at from idempotency_keys k
    where k.org_id = ${orgId} and k.app = 'app' and k.caller = 'connector:indexnow' and k.key <> ${key}
      and k.created_at > ${new Date(now.getTime() - quietMs)}
      and (starts_with(k.key, ${`${placement_id}:${source_id}:`}) or exists (
        select from placements p
          cross join lateral jsonb_array_elements(p.indexnow_notices) as n (notice)
          cross join lateral jsonb_array_elements_text(n.notice->'urls') as u (url)
        where p.org_id = ${orgId} and starts_with(k.key, p.id || ':' || (n.notice->>'source_id') || ':')
          and u.url = any(${urls}::text[])))`.execute(trx);
  const at = sent[0]?.at ?? null;
  if (at !== null) return new Date(at.getTime() + quietMs);
  // Two that were held are let go at the same moment: the one that was asked for first goes first.
  const { rows: ahead } = await sql`
    select from placements p
      cross join lateral jsonb_array_elements(p.indexnow_notices) as n (notice)
      cross join lateral jsonb_array_elements_text(n.notice->'urls') as u (url)
    where p.org_id = ${orgId} and p.id <> ${placement_id} and n.notice->>'state' = 'queued'
      and u.url = any(${urls}::text[]) and (n.notice->>'asked_at')::timestamptz > ${new Date(now.getTime() - staleMs)}
      and ((n.notice->>'asked_at')::timestamptz, p.id) < (${asked_at}::timestamptz, ${placement_id}::uuid)
    limit 1`.execute(trx);
  return ahead.length === 0 ? null : new Date(now.getTime() + quietMs);
}
