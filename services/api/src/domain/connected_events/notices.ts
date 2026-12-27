/** The notices of one person. Chapter 28 section 8, chapter 21 section 27, chapter 18b sections 3.6 and 6.8. */
import type { NoticeState } from '@superseo/api-contract/manifest/machines/notice';
import type { Urgency } from '@superseo/api-contract/primitives';
import { sql } from 'kysely';
import { actorsOf } from '../../actors.ts';
import type { ReadContext } from '../../context.ts';
import { type MayNotAct, mayNotAct } from './may-act.ts';
import { reachedRow } from './reach.ts';
import type { NoticeReader } from './reader.ts';
import { type NoticeRow, recordsOf } from './records.ts';
import { noticeText } from './words.ts';

export const endStates = ['acted', 'closed'] as const satisfies readonly NoticeState[];
export const isOpenNotice = ({ state }: Pick<NoticeRow, 'state'>): boolean =>
  !(endStates as readonly string[]).includes(state);

/** A notice as it reached one person. */
export interface ReachedNotice extends NoticeRow {
  readonly opened_at: Date | null;
  readonly is_new: boolean;
}

/**
 * The notices that reached a person, for a query to filter and to order. It is new until the person marks it
 * as read, and again when it was sent to them in the app once more: a nudge, or a step that went further.
 *
 * `place_at` orders them: a stop that nobody acted on comes before everything else, whatever its age.
 */
export const reachedNotices = (ctx: ReadContext, membershipId: string) =>
  ctx.trx
    .selectFrom('notifications as n')
    .innerJoinLateral(
      (eb) =>
        eb
          .selectFrom('notification_deliveries as d')
          .select(sql<Date | null>`max(d.opened_at)`.as('opened_at'))
          .select(
            sql<boolean>`max(d.opened_at) is null or bool_or(d.channel = 'in_app' and d.opened_at is null)`.as(
              'is_new',
            ),
          )
          .whereRef('d.org_id', '=', 'n.org_id')
          .whereRef('d.notification_id', '=', 'n.id')
          .where(reachedRow('d', membershipId))
          .having(sql<boolean>`count(*) > 0`)
          .as('mine'),
      (join) => join.onTrue(),
    )
    .selectAll('n')
    .select(['mine.opened_at', 'mine.is_new'])
    .select(
      sql<Date>`n.created_at + case when n.urgency = 'stop' and n.state not in ('acted', 'closed')
        then interval '1000 years' else interval '0' end`.as('place_at'),
    )
    .where('n.org_id', '=', ctx.orgId);

/** Of all the notices of a person: how many are new, and how many nobody acted on. */
export async function countNotices(ctx: ReadContext, membershipId: string) {
  const { fresh, stop, needs_you } = await ctx.trx
    .selectFrom(reachedNotices(ctx, membershipId).as('n'))
    .select(sql<number>`(count(*) filter (where n.is_new))::integer`.as('fresh'))
    .select(openCount('stop').as('stop'))
    .select(openCount('needs_you').as('needs_you'))
    .executeTakeFirstOrThrow();
  return { new: fresh, open: { stop, needs_you } };
}
const openCount = (urgency: Urgency) =>
  sql<number>`(count(*) filter (where n.urgency = ${urgency} and n.state not in ('acted', 'closed')))::integer`;

/** Whether anybody can answer "Leave it until" (05 section 6.2). An `fyi` asks for nothing. */
const isLeavable = (notice: NoticeRow): boolean => isOpenNotice(notice) && notice.urgency !== 'fyi';

export async function showNotices(ctx: ReadContext, reader: NoticeReader, notices: readonly ReachedNotice[]) {
  if (notices.length === 0) return [];
  const { trx, orgId } = ctx;
  const recordOf = await recordsOf(ctx, notices);
  const productIds = [...new Set(notices.map((row) => row.product_id).filter((id) => id !== null))];
  const products = new Map(
    productIds.length === 0
      ? []
      : (
          await trx
            .selectFrom('products')
            .select(['id', 'key', 'name'])
            .where('org_id', '=', orgId)
            .where('id', 'in', productIds)
            .execute()
        ).map((row) => [row.id, row] as const),
  );
  const { name: organization } = await trx
    .selectFrom('organizations')
    .select('name')
    .where('id', '=', orgId)
    .executeTakeFirstOrThrow();
  const owner = (row: NoticeRow) => ({ by: row.belongs_to });
  const left = (row: NoticeRow) => ({ by: row.snoozed_by, via: row.snoozed_via_login_id });
  const acted = (row: NoticeRow) => ({ by: row.acted_by, via: row.acted_via_login_id });
  const named = await actorsOf(
    ctx,
    notices.flatMap((row) => [owner(row), left(row), acted(row)]),
  );
  const whyNot = new Map<string, MayNotAct>();
  for (const row of notices) {
    const not = isLeavable(row) ? await mayNotAct(ctx, reader, row) : null;
    if (not !== null) whyNot.set(row.id, { needs: not.needs, text: not.text });
  }
  return notices.map((row) => {
    const record = recordOf(row);
    const product = products.get(row.product_id ?? '') ?? null;
    return {
      id: row.id,
      event: row.event,
      urgency: row.urgency as Urgency,
      state: row.state as NoticeState,
      product,
      record: {
        kind: row.record_kind,
        id: row.record_id,
        state: record?.state ?? null,
        is_gone: record === null,
      },
      opens: record?.page ?? null,
      text: noticeText(row, {
        locale: reader.locale,
        zone: reader.zone,
        organization,
        product: product?.name ?? null,
        sentence: record?.sentence ?? null,
      }),
      at: row.created_at,
      ends_at: row.ends_at,
      is_new: row.is_new,
      opened_at: row.opened_at,
      belongs_to: named(owner(row)),
      nudged: { count: row.nudge_count, next_at: row.next_nudge_at },
      also_told: { backup_person_at: row.told_backup_at, owners_at: row.told_owners_at },
      left:
        row.snoozed_until === null
          ? null
          : {
              by: named(left(row)),
              until: row.snoozed_until,
              is_on: row.state === 'snoozed' && row.snoozed_until > ctx.now,
            },
      acted: row.acted_at === null ? null : { by: named(acted(row)), at: row.acted_at },
      closed: row.closed_at === null ? null : { event: row.closed_event, at: row.closed_at },
      can_leave: isLeavable(row) && !whyNot.has(row.id),
      why_not_leave: whyNot.get(row.id) ?? null,
    };
  });
}

/** Marks every row of these notices that reached the person and was not opened. Answers how many notices. */
export async function markRead(
  ctx: ReadContext,
  membershipId: string,
  notificationIds: readonly string[],
): Promise<void> {
  if (notificationIds.length === 0) return;
  await sql`select app.mark_delivery(d.id, d.due_at, was_opened_at => ${ctx.now}::timestamptz)
    from notification_deliveries d
    where d.org_id = ${ctx.orgId}::uuid and d.notification_id = any(${[...notificationIds]}::uuid[])
      and ${reachedRow('d', membershipId)} and d.opened_at is null`.execute(ctx.trx);
}
