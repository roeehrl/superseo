/** The reviews of a product and the state of our reply to each. Chapter 11 sections 3 and 5.4. */
import type { Wire } from '@superseo/api-contract/ops';
import type { ReviewReplyState, storeReviewSchema } from '@superseo/api-contract/ops/main/store';
import type { StoreReviews } from '@superseo/db';
import { type Selectable, sql } from 'kysely';
import type { z } from 'zod';
import type { ReadContext } from '../../context.ts';
import { isAfter, type Place } from '../../page.ts';
import { zoneOf } from '../release/slots.ts';
import { addDays, momentOf } from '../release/zone.ts';
import { limitsOf, replyField } from './listings.ts';
import { storeName } from './names.ts';
import { charactersOf } from './values.ts';

type ShownReview = Wire<z.output<typeof storeReviewSchema>>;
type Reply = ShownReview['reply'];

export interface ReviewFilter {
  readonly product_id: string;
  readonly store?: string | undefined;
  readonly stars?: readonly number[] | undefined;
  readonly kind?: string | undefined;
  readonly hostile?: boolean | undefined;
  readonly reply?: readonly ReviewReplyState[] | undefined;
  readonly from?: string | undefined;
  readonly to?: string | undefined;
}

export interface ReviewRow extends Selectable<StoreReviews> {
  readonly reply_state: ReviewReplyState;
  readonly of_task_id: string | null;
  readonly task_state: string | null;
  readonly of_draft_id: string | null;
  readonly draft_state: string | null;
  readonly version_id: string | null;
  readonly body_of_reply: string | null;
  readonly check_state: string | null;
  readonly checks: number;
  readonly checks_passed: number;
  readonly approval_id: string | null;
  readonly approval_state: string | null;
  readonly waits_because: string | null;
  readonly waits_check: string | null;
  readonly second_reader: string | null;
  readonly standing_approval_id: string | null;
  readonly expires_at: Date | null;
  readonly of_placement_id: string | null;
  readonly placement_state: string | null;
  readonly posted_at: Date | null;
}

/** The newest first. One more than `limit` is read, for `toPage`. */
export async function readReviews(
  ctx: ReadContext,
  filter: ReviewFilter,
  { after, limit }: { after: Place | undefined; limit: number },
): Promise<ReviewRow[]> {
  const zone = await zoneOf(ctx.trx, ctx.orgId);
  const startOf = (date: string) => momentOf({ date, minutes: 0 }, zone);
  const since = filter.from === undefined ? null : startOf(filter.from);
  const before = filter.to === undefined ? null : startOf(addDays(filter.to, 1));
  const { rows } = await sql<ReviewRow>`
    select * from (
      select r.*, t.id as of_task_id, t.state as task_state, d.id as of_draft_id, d.state as draft_state,
        v.id as version_id, v.body as body_of_reply, v.check_state,
        coalesce(c.checks, 0)::integer as checks, coalesce(c.passed, 0)::integer as checks_passed,
        a.id as approval_id, a.state as approval_state, a.waits_because,
        coalesce(a.waits_check, a.breakpoint) as waits_check, a.second_reader, a.standing_approval_id, a.expires_at,
        p.id as of_placement_id, p.state as placement_state, p.posted_at,
        case
          -- What is written now comes before what the store showed earlier: the review or the reply was corrected.
          when d.state not in ('sent', 'discarded') and v.created_at > greatest(p.posted_at, r.store_replied_at)
            then case when d.state in ('approved', 'waiting_approval') then d.state else 'drafted' end
          when t.state in ('scheduled', 'preparing', 'needs_person', 'held', 'sending')
            and t.created_at > greatest(p.posted_at, r.store_replied_at) then 'queued'
          when r.store_replied_at is not null or coalesce(r.store_reply_text, '') <> '' then 'answered'
          when p.state in ('not_found', 'removed') then 'gone'
          when p.id is not null or d.state = 'sent' then 'sent'
          when d.state in ('approved', 'waiting_approval') then d.state
          when d.id is not null then 'drafted'
          when t.state in ('scheduled', 'preparing', 'needs_person', 'held', 'sending') then 'queued'
          else 'none' end as reply_state
      from store_reviews r
      left join lateral (
        select task.id, task.state, task.created_at from tasks task
        where task.org_id = r.org_id
          and (task.id = r.task_id or (task.record_kind = 'store_review' and task.record_id = r.id))
        order by task.created_at desc, task.id limit 1) t on true
      left join lateral (
        select draft.id, draft.state from drafts draft
        where draft.org_id = r.org_id and draft.state <> 'discarded'
          and (draft.id = r.draft_id or draft.task_id = t.id)
        order by draft.created_at desc, draft.id limit 1) d on true
      left join lateral (
        select version.id, version.body, version.check_state, version.created_at from draft_versions version
        where version.org_id = r.org_id and version.draft_id = d.id order by version.version desc limit 1) v on true
      left join lateral (
        select count(*) as checks, count(*) filter (where one.result in ('pass', 'overridden')) as passed
        from guardrail_checks one where one.org_id = r.org_id and one.draft_version_id = v.id) c on true
      left join lateral (
        select request.* from approvals request
        join draft_versions asked on asked.org_id = request.org_id and asked.id = request.draft_version_id
        where request.org_id = r.org_id and asked.draft_id = d.id
        order by request.created_at desc, request.id limit 1) a on true
      left join lateral (
        select placed.id, placed.state, placed.posted_at from placements placed
        where placed.org_id = r.org_id and (placed.id = r.placement_id or placed.draft_version_id in (
          select sent.id from draft_versions sent where sent.org_id = r.org_id and sent.draft_id = d.id))
        order by placed.posted_at desc, placed.id limit 1) p on true
      where r.org_id = ${ctx.orgId} and r.product_id = ${filter.product_id}
        and (${filter.store ?? null}::text is null or r.store = ${filter.store ?? null})
        and (${filter.kind ?? null}::text is null or r.kind = ${filter.kind ?? null})
        and (${filter.hostile ?? null}::boolean is null or r.hostile = ${filter.hostile ?? null})
        and (${filter.stars ?? null}::integer[] is null or r.stars = any(${filter.stars ?? null}))
        and (${since}::timestamptz is null or r.written_at >= ${since})
        and (${before}::timestamptz is null or r.written_at < ${before})
    ) shown
    where (${filter.reply ?? null}::text[] is null or reply_state = any(${filter.reply ?? null}))
      and ${isAfter('written_at', 'id', after)}
    order by written_at desc, id desc
    limit ${limit + 1}`.execute(ctx.trx);
  return rows;
}

const day = 86_400_000;
/** Google Play takes a reply in the week after a review was written or changed (11 sections 4.3 and 5.4). */
export const replyWindowMs: Readonly<Record<string, number>> = { google_play: 7 * day };

const replyUntil = ({ store, written_at, changed_at }: ReviewRow): Date | null => {
  const lasts = replyWindowMs[store];
  return lasts === undefined ? null : new Date((changed_at ?? written_at).getTime() + lasts);
};

/** The words of the review, and of the reply that the store shows, go into `outside`. */
function sayWords(ctx: ReadContext, row: ReviewRow): void {
  const words = [row.title, row.body].filter((part) => part !== null && part !== '').join('\n');
  const read_at = row.last_seen_at;
  const store = storeName(row.store);
  if (words !== '') {
    ctx.outside({ from: `A reviewer in ${store}`, source: `store_review:${row.id}`, read_at, text: words });
  }
  if (row.store_reply_text) {
    const from = `The reply as ${store} shows it`;
    ctx.outside({ from, source: `store_reply:${row.id}`, read_at, text: row.store_reply_text });
  }
}

function showReply(row: ReviewRow, most: number | null): Reply {
  const { of_task_id, of_draft_id, approval_id, of_placement_id, posted_at } = row;
  return {
    state: row.reply_state,
    task:
      of_task_id === null
        ? null
        : { id: of_task_id, state: row.task_state as NonNullable<Reply['task']>['state'] },
    draft:
      of_draft_id === null
        ? null
        : {
            id: of_draft_id,
            version_id: row.version_id,
            state: row.draft_state as NonNullable<Reply['draft']>['state'],
            text: row.body_of_reply,
            characters: charactersOf(row.body_of_reply ?? ''),
            characters_most: most,
            check_state: row.check_state as NonNullable<Reply['draft']>['check_state'],
            checks_passed: row.checks_passed,
            checks: row.checks,
          },
    request:
      approval_id === null
        ? null
        : {
            id: approval_id,
            state: row.approval_state as NonNullable<Reply['request']>['state'],
            waits_because: row.waits_because,
            waits_check: row.waits_check,
            second_reader: row.second_reader as NonNullable<Reply['request']>['second_reader'],
            standing_approval_id: row.standing_approval_id,
            expires_at: row.expires_at,
          },
    placement:
      of_placement_id === null || posted_at === null
        ? null
        : {
            id: of_placement_id,
            state: row.placement_state as NonNullable<Reply['placement']>['state'],
            posted_at,
          },
    shown_at: row.store_replied_at,
  };
}

/** The limit of a reply in each store of the page. */
export async function replyLimits(
  ctx: ReadContext,
  rows: readonly ReviewRow[],
): Promise<ReadonlyMap<string, number | null>> {
  const limits = new Map<string, number | null>();
  for (const store of new Set(rows.map((row) => row.store))) {
    limits.set(store, (await limitsOf(ctx, store)).get(replyField)?.characters_most ?? null);
  }
  return limits;
}

export function showReview(
  ctx: ReadContext,
  row: ReviewRow,
  limits: ReadonlyMap<string, number | null>,
): ShownReview {
  sayWords(ctx, row);
  return {
    id: row.id,
    product_id: row.product_id,
    source_id: row.product_source_id,
    store: row.store,
    stars: row.stars,
    has_text: row.body !== '' || (row.title ?? '') !== '',
    territory: row.territory,
    language: row.language,
    app_version: row.app_version,
    written_at: row.written_at,
    changed_at: row.changed_at,
    kind: row.kind as ShownReview['kind'],
    hostile: row.hostile,
    reply_until: replyUntil(row),
    reply: showReply(row, limits.get(row.store) ?? null),
  };
}
