/** The weekly review of one person: what happened with nobody watching. Chapter 28 section 7, 18a section 8.9. */
import {
  type MainAnswer,
  type MainData,
  type MainInput,
  RefusedError,
  refuse,
  type Wire,
} from '@superseo/api-contract/ops';
import type { weeklyItemSchema } from '@superseo/api-contract/ops/main/weekly';
import { sql } from 'kysely';
import type { z } from 'zod';
import { actorsOf } from '../../actors.ts';
import type { ReadContext } from '../../context.ts';
import { hashOf } from '../../pipeline/canonical.ts';
import { readReader, startingTimes } from '../connected_events/reader.ts';
import { type Weekday, weekdays } from '../connected_events/schedule.ts';
import { evidenceKey, readEvidence, refsOf } from '../instructions/evidence.ts';
import { changeOf } from '../instructions/lessons.ts';
import { listDecisions } from '../machines/list-decisions.ts';
import { isCurrent } from '../metrics/rows.ts';
import { countsOf } from '../placements/index.ts';
import { pauseOn, type StandingRow } from '../release/index.ts';
import { zoneOf } from '../release/slots.ts';
import { addDays, localTime, momentOf, weekdayOf, weekOf } from '../release/zone.ts';
import { aboutTexts, tellRemoval } from './answered.ts';
import { isTold, mainText, selectApprovals, showApprovals } from './approvals.ts';
import { showDecisions, waitHours } from './decisions.ts';
import { idsIn, namesOf } from './names.ts';
import { standingRefs } from './standing-refs.ts';
import { selectStandings, showStandings } from './standings.ts';

type Review = Wire<MainData<'weekly.get'>>;
type Item = Wire<z.output<typeof weeklyItemSchema>>;

/** The week that a review is of, and what of it has passed. */
export interface Week {
  readonly monday: string;
  readonly zone: string;
  readonly from: Date;
  readonly until: Date;
  readonly today: string;
  /** The organization began in it. */
  readonly is_first: boolean;
  readonly reviewDay: Weekday;
  /** The caller's membership. Null: an agent that works for nobody. */
  readonly membership_id: string | null;
  readonly next_on: string;
  readonly first_full_review_on: string | null;
}

const midnight = (date: string, zone: string): Date => momentOf({ date, minutes: 0 }, zone);

/** The first day from `date` on that is this day of the week. */
const nextOn = (date: string, reviewDay: Weekday): string =>
  addDays(date, (weekdays.indexOf(reviewDay) + 1 - weekdayOf(date) + 7) % 7);

/** Finds the week that is asked for, or the last whole one before the caller's review day. */
export async function weekFor(ctx: ReadContext, asked: string | undefined): Promise<Week> {
  const membership_id = ctx.who.membership_id;
  const reader = membership_id === null ? null : await readReader(ctx);
  const zone = reader?.zone ?? (await zoneOf(ctx.trx, ctx.orgId));
  const reviewDay = (reader?.schedule?.review_day ?? startingTimes.review_day) as Weekday;
  const { created_at } = await ctx.trx
    .selectFrom('organizations')
    .select('created_at')
    .where('id', '=', ctx.orgId)
    .executeTakeFirstOrThrow();
  const today = localTime(ctx.now, zone).date;
  const born = localTime(created_at, zone).date;
  const firstWeek = weekOf(born);
  const lastReview = addDays(nextOn(today, reviewDay), nextOn(today, reviewDay) === today ? 0 : -7);
  const usual = addDays(weekOf(lastReview), -7);
  if (asked !== undefined && weekdayOf(asked) !== 1) {
    throw refuse.invalid('week', 'The first day of a week, which is a Monday.');
  }
  if (asked !== undefined && asked > today) throw refuse.invalid('week', 'This week has not begun.');
  if (asked !== undefined && asked < firstWeek) {
    throw refuse.invalid('week', `The organization began on ${born}.`);
  }
  const [, latest = usual] = [firstWeek, usual].sort();
  const monday = asked ?? latest;
  // A week that began before the organization did is no whole one.
  const firstWhole = born === firstWeek ? firstWeek : addDays(firstWeek, 7);
  const firstFull = nextOn(addDays(firstWhole, 7), reviewDay);
  const until = midnight(addDays(monday, 7), zone);
  return {
    monday,
    zone,
    from: midnight(monday, zone),
    until: new Date(Math.min(until.getTime(), ctx.now.getTime())),
    today,
    is_first: monday === firstWeek && monday < firstWhole,
    reviewDay,
    membership_id,
    next_on: nextOn(addDays(today, 1), reviewDay),
    first_full_review_on: firstFull > today ? firstFull : null,
  };
}

export const isOver = ({ monday, today }: Week): boolean => addDays(monday, 7) <= today;

/** Each item that left under a standing approval in the week, and what became of it. */
async function wentOut(ctx: ReadContext, week: Week, productId: string | null) {
  const left = sql<Date>`coalesce(approvals.sending_since, approvals.leaves_at)`;
  const rows = await selectApprovals(ctx.trx, ctx.orgId)
    .leftJoin('draft_versions as version', (join) =>
      join
        .onRef('version.id', '=', 'approvals.draft_version_id')
        .onRef('version.org_id', '=', 'approvals.org_id'),
    )
    .leftJoin('drafts as draft', (join) =>
      join.onRef('draft.id', '=', 'version.draft_id').onRef('draft.org_id', '=', 'version.org_id'),
    )
    .leftJoin('sequences as sequence', (join) =>
      join
        .onRef('sequence.id', '=', 'approvals.record_id')
        .onRef('sequence.org_id', '=', 'approvals.org_id')
        .on('approvals.record_kind', '=', 'sequence'),
    )
    .leftJoinLateral(
      (eb) =>
        eb
          .selectFrom('placements as held')
          .selectAll('held')
          .whereRef('held.org_id', '=', 'approvals.org_id')
          .whereRef('held.approval_id', '=', 'approvals.id')
          .orderBy('held.posted_at')
          .orderBy('held.id')
          .limit(1)
          .as('placement'),
      (join) => join.onTrue(),
    )
    .select([
      left.as('left_at'),
      'version.body',
      'version.fields',
      'draft.title as draft_title',
      'draft.answers_url',
      'sequence.name as sequence_name',
      'placement.id as placement_id',
      'placement.state as placement_state',
      'placement.url as placement_url',
      'placement.live_verified_at',
      'placement.removed_at',
      'placement.removed_by_whom',
      'placement.removed_reason',
      'placement.removed_rule',
    ])
    .where('approvals.kind', '=', 'standing')
    .where((eb) =>
      eb.or([
        eb('approvals.state', '=', 'used'),
        eb('approvals.sends_done', '>', 0),
        eb('approvals.sending_since', 'is not', null),
      ]),
    )
    .where(left, '>=', week.from)
    .where(left, '<', week.until)
    .$if(productId !== null, (query) => query.where('approvals.product_id', '=', productId))
    .orderBy(left)
    .orderBy('approvals.id')
    .execute();
  const names = await namesOf(ctx, rows);
  const refs = await standingRefs(ctx, idsIn(rows.map(({ standing_approval_id }) => standing_approval_id)));
  const counts = await countsOf(ctx, idsIn(rows.map(({ placement_id }) => placement_id)));
  return rows.map((row) => {
    const { subject } = row.payload as { subject?: unknown };
    const item: Item = {
      approval_id: row.id,
      title: row.draft_title || row.sequence_name || (typeof subject === 'string' ? subject : row.operation),
      product_id: row.product_id,
      place: names(row).place,
      route: row.route,
      text_kind: row.text_kind,
      left_at: new Date(row.left_at),
      standing_approval: refs.get(row.standing_approval_id ?? '') ?? null,
      placement:
        row.placement_id === null || row.placement_state === null
          ? null
          : {
              id: row.placement_id,
              state: row.placement_state,
              url: row.placement_url ?? '',
              seen_live_at: row.live_verified_at,
              removed:
                row.removed_at === null
                  ? null
                  : {
                      at: row.removed_at,
                      by_whom: row.removed_by_whom,
                      source: tellRemoval(ctx, {
                        placement_id: row.placement_id,
                        at: row.removed_at,
                        by_whom: row.removed_by_whom,
                        place: names(row).place?.name ?? null,
                        reason: row.removed_reason,
                        rule: row.removed_rule,
                      }),
                    },
            },
      answered: row.placement_id === null ? 0 : counts(row.placement_id).conversations,
    };
    return { row, item };
  });
}
type Gone = Awaited<ReturnType<typeof wentOut>>[number];

/**
 * Three to read more closely: the one that most people answered, one that a place removed, and one that is drawn. The
 * draw is by the week and the item, so the page shows the same three whenever it is opened.
 */
function threeOf(gone: readonly Gone[], monday: string) {
  const answered = gone.filter(({ item }) => item.answered > 0);
  const most = answered.reduce<Gone | undefined>(
    (best, one) => (best === undefined || one.item.answered > best.item.answered ? one : best),
    undefined,
  );
  const removed = gone.find(({ item }) => item.placement?.removed != null && item !== most?.item);
  const chosen = [
    ...(most === undefined ? [] : [{ ...most, why: 'most_answered' as const }]),
    ...(removed === undefined ? [] : [{ ...removed, why: 'removed' as const }]),
  ];
  const drawn = gone
    .filter(({ item }) => chosen.every((one) => one.item !== item))
    .map((one) => ({ one, draw: hashOf({ week: monday, id: one.row.id }).toString('hex') }))
    .sort((a, b) => (a.draw < b.draw ? -1 : 1))
    .slice(0, 3 - chosen.length)
    .map(({ one }) => ({ ...one, why: 'drawn' as const }));
  return [...chosen, ...drawn];
}

/** An account belongs to the organization. A review of one product counts those that the product works with. */
async function complaintsIn(ctx: ReadContext, week: Week, productId: string | null) {
  const { rows } = await sql<{ complaints: number; warnings: number }>`
    select (
      select count(*) from opportunities o
      where o.org_id = ${ctx.orgId} and o.placement_id is not null and o.reply_kind = 'hostile'
        and o.seen_at >= ${week.from} and o.seen_at < ${week.until}
        and (${productId}::uuid is null or o.product_id = ${productId})
    )::integer + (
      select count(*) from mail_messages m
        join mail_threads t on t.org_id = m.org_id and t.id = m.thread_id
        join leads l on l.org_id = t.org_id and l.id = t.lead_id
      where m.org_id = ${ctx.orgId} and m.direction = 'inbound' and (m.is_complaint or m.is_hostile)
        and m.happened_at >= ${week.from} and m.happened_at < ${week.until}
        and (${productId}::uuid is null or l.product_id = ${productId})
    )::integer as complaints, (
      select count(*) from accounts a
      where a.org_id = ${ctx.orgId} and a.standing in ('limited', 'restricted')
        and a.standing_at >= ${week.from} and a.standing_at < ${week.until}
        and (${productId}::uuid is null
          or exists (select from tasks t
            where t.org_id = a.org_id and t.account_id = a.id and t.product_id = ${productId})
          or exists (select from drafts d
            where d.org_id = a.org_id and d.account_id = a.id and d.product_id = ${productId})
          or exists (select from placements p
            where p.org_id = a.org_id and p.account_id = a.id and p.product_id = ${productId})
          or exists (select from standing_approvals s
            where s.org_id = a.org_id and s.account_id = a.id and s.product_id = ${productId}))
    )::integer as warnings`.execute(ctx.trx);
  return rows[0] ?? { complaints: 0, warnings: 0 };
}

/**
 * When standing approvals stopped themselves in the week. A row holds only a stop that lasts: one that a person
 * resumed since is in the events, which go back two weeks.
 */
async function stopsIn(ctx: ReadContext, week: Week, rows: readonly StandingRow[]): Promise<Date[]> {
  const events =
    rows.length === 0
      ? []
      : await ctx.trx
          .selectFrom('events')
          .select(['record_id', 'at'])
          .where('org_id', '=', ctx.orgId)
          .where('name', '=', 'standing.paused')
          .where(sql<boolean>`params ->> 'trip' is not null`)
          .where('at', '>=', week.from)
          .where('at', '<', week.until)
          .where(
            'record_id',
            'in',
            rows.map(({ id }) => id),
          )
          .execute();
  const known = new Set(events.map(({ record_id, at }) => `${record_id} ${at.getTime()}`));
  const lasting = rows.flatMap(({ id, trip, paused_at }) =>
    trip !== null &&
    paused_at !== null &&
    paused_at >= week.from &&
    paused_at < week.until &&
    !known.has(`${id} ${paused_at.getTime()}`)
      ? [paused_at]
      : [],
  );
  return [...events.map(({ at }) => at), ...lasting];
}

async function spentIn(ctx: ReadContext, week: Week, productId: string | null): Promise<number> {
  const { rows } = await sql<{ micros: string | null }>`
    select sum(cost_micros) as micros from model_calls
    where org_id = ${ctx.orgId} and task = 'reviewer.second' and not is_shadow
      and created_at >= ${week.from} and created_at < ${week.until}
      and (${productId}::uuid is null or product_id = ${productId})`.execute(ctx.trx);
  return Number(rows[0]?.micros ?? 0);
}

function dataOf<Name extends 'queue.get' | 'queue.runway_get'>(answer: MainAnswer<Name>): MainData<Name> {
  if (answer.status === 'refused') throw new RefusedError(answer.refusal);
  if (answer.status !== 'ok') throw new Error(`A READ answered ${answer.status}`);
  return answer.data as MainData<Name>;
}

/** Why a week had nothing that left by itself, in one sentence. */
async function whyNone(ctx: ReadContext, productId: string | null, gaveOne: boolean): Promise<string> {
  const paused = await pauseOn(ctx.trx, ctx.orgId, ctx.hard, {
    product_id: productId,
    venue_id: null,
    account_id: null,
    mailbox_id: null,
    route: null,
  });
  if (paused !== null) return paused;
  return gaveOne
    ? 'Nothing that a standing approval covers was ready to leave in this week.'
    : 'No standing approval worked in this week, so everything waited for a yes.';
}

export async function reviewOf(ctx: ReadContext, week: Week): Promise<Review['review']> {
  if (week.membership_id === null) return null;
  const row = await ctx.trx
    .selectFrom('weekly_reviews')
    .select(['opened_at', 'closed_at', 'closed_by', 'closed_via_login_id'])
    .where('org_id', '=', ctx.orgId)
    .where('membership_id', '=', week.membership_id)
    .where('week_start', '=', week.monday)
    .executeTakeFirst();
  const { opened_at = null, closed_at = null, closed_by = null, closed_via_login_id = null } = row ?? {};
  const by = { by: closed_by, via: closed_via_login_id };
  return {
    day: week.reviewDay,
    opened_at,
    closed_at,
    closed_by: (await actorsOf(ctx, [by]))(by),
    minutes:
      opened_at === null || closed_at === null
        ? null
        : Math.max(0, Math.round((closed_at.getTime() - opened_at.getTime()) / 60_000)),
    next_on: week.next_on,
  };
}

/**
 * Keeps when the person opened the week for the first time. Only their own session does it: a coding agent that
 * reads the week for them opens nothing.
 */
export async function keepOpened(ctx: ReadContext, week: Week): Promise<void> {
  if (ctx.caller.kind !== 'person' || week.membership_id === null) return;
  await ctx.trx
    .insertInto('weekly_reviews')
    .values({
      org_id: ctx.orgId,
      membership_id: week.membership_id,
      week_start: week.monday,
      opened_at: ctx.now,
    })
    .onConflict((conflict) =>
      conflict
        .columns(['org_id', 'membership_id', 'week_start'])
        .doUpdateSet({ opened_at: ctx.now })
        .where('weekly_reviews.opened_at', 'is', null),
    )
    .execute();
}

export async function readWeek(ctx: ReadContext, input: MainInput<'weekly.get'>): Promise<Review> {
  const productId = input.product_id ?? ctx.productId;
  const week = await weekFor(ctx, input.week);
  if (input.opens) await keepOpened(ctx, week);
  const inWeek = (at: Date | null): boolean => at !== null && at >= week.from && at < week.until;
  const dateOf = (at: Date): string => localTime(at, week.zone).date;

  const gone = await wentOut(ctx, week, productId);
  const heldRows = await selectApprovals(ctx.trx, ctx.orgId)
    .where('approvals.held_under_id', 'is not', null)
    .where('approvals.created_at', '>=', week.from)
    .where('approvals.created_at', '<', week.until)
    .where(isTold)
    .$if(productId !== null, (query) => query.where('approvals.product_id', '=', productId))
    .orderBy('approvals.created_at')
    .orderBy('approvals.id')
    .execute();
  const held = await showApprovals(ctx, heldRows);

  const standingRows = await selectStandings(ctx.trx, ctx.orgId)
    .$if(productId !== null, (query) => query.where('product_id', '=', productId))
    .orderBy('ends_at')
    .orderBy('id')
    .execute();
  const open = standingRows.filter(({ state }) => ['active', 'paused', 'proposed'].includes(state));
  const shownOpen = await showStandings(ctx, open);
  const inState = (state: string) => shownOpen.filter((row) => row.state === state);
  const endOfNext = midnight(addDays(week.next_on, 1), week.zone);
  // Those that worked for some of the week, whatever became of them since.
  const worked = standingRows.filter(
    ({ given_at, ended_at }) =>
      given_at !== null && given_at < week.until && (ended_at === null || ended_at >= week.from),
  );
  const stopped = await stopsIn(ctx, week, standingRows);

  const decisions = await listDecisions(ctx, {
    product_id: productId ?? undefined,
    defaulted_since: week.from,
    limit: 1000,
  });
  const defaulted = decisions.defaulted.filter(({ defaulted_at }) => inWeek(defaulted_at));

  const scope = productId === null ? {} : { product_id: productId };
  const queue = dataOf(await ctx.call('queue.get', scope));
  const runway = dataOf(await ctx.call('queue.runway_get', scope));
  const others = queue.groups.flatMap((group) => group.others);
  const questions = others.filter(({ what }) => what === 'question');
  const byHand = queue.groups.filter(({ key }) => key !== 'approve');
  // The two dates of the organization stand beside every answer. A review of one product has its own.
  const dates =
    productId === null ? runway : runway.products.find(({ product_id }) => product_id === productId);

  const opened = threeOf(gone, week.monday);
  const about = await aboutTexts(
    ctx,
    opened.map(({ row }) => row.draft_version_id),
  );
  const readings = new Map(
    (
      await showApprovals(
        ctx,
        opened.map(({ row }) => row),
      )
    ).map((shown) => [shown.id, shown]),
  );
  const refs = await standingRefs(
    ctx,
    idsIn([
      ...gone.map(({ row }) => row.standing_approval_id),
      ...worked.map(({ id }) => id),
      ...heldRows.map(({ held_under_id }) => held_under_id),
    ]),
  );
  const { complaints, warnings } = await complaintsIn(ctx, week, productId);
  const openedPlacementIds = idsIn(opened.map(({ row }) => row.placement_id));
  const mechByPlacement = new Map<string, { kind: string; state: string; due_by: string | null }[]>();
  if (openedPlacementIds.length > 0) {
    const mechRows = await ctx.trx
      .selectFrom('mechanism_checks')
      .select(['placement_id', 'check_key', 'result', sql<string>`due_by::text`.as('due_by')])
      .where('org_id', '=', ctx.orgId)
      .where('placement_id', 'in', openedPlacementIds)
      .execute();
    for (const mech of mechRows) {
      if (mech.placement_id === null) continue;
      const list = mechByPlacement.get(mech.placement_id) ?? [];
      list.push({ kind: mech.check_key, state: mech.result, due_by: mech.due_by });
      mechByPlacement.set(mech.placement_id, list);
    }
  }
  const openedVersionIds = idsIn(opened.map(({ row }) => row.draft_version_id));
  const visitsByVersion = new Map<string, number>();
  if (openedVersionIds.length > 0) {
    const { rows: clickRows } = await sql<{ version_id: string; visits: string }>`
      with target as (
        select v.id as version_id, d.link_id, l.tag,
          coalesce(l.placement_id, p.id) as placement_id
        from draft_versions v
          join drafts d on d.org_id = v.org_id and d.id = v.draft_id
          left join links l on l.org_id = d.org_id and l.id = d.link_id
          left join lateral (
            select pl.id from placements pl
            where pl.org_id = v.org_id and pl.draft_version_id = v.id
            order by pl.posted_at, pl.id limit 1
          ) p on true
        where v.org_id = ${ctx.orgId} and v.id = any(${openedVersionIds}::uuid[])
      ), short_clicks as (
        select t.version_id, coalesce(sum(greatest(lc.clicks - lc.clicks_automatic, 0)), 0)::bigint as clicks
        from target t
          left join link_clicks lc on lc.org_id = ${ctx.orgId} and lc.link_id = t.link_id
        group by t.version_id
      ), analytics_visits as (
        select t.version_id, count(s.id)::int as rows, coalesce(sum(s.value), 0)::float8 as visits
        from target t
          left join metric_snapshots s on s.org_id = ${ctx.orgId}
            and s.metric_key = 'placement.visits'
            and s.source = 'analytics'
            and ${isCurrent}
            and (
              (t.tag is not null and s.dimensions ->> 'tag' = t.tag)
              or (t.placement_id is not null and s.dimensions ->> 'placement' = t.placement_id::text)
            )
        group by t.version_id
      )
      select sc.version_id,
        case when av.rows > 0 then av.visits else sc.clicks::float8 end::text as visits
      from short_clicks sc
        join analytics_visits av on av.version_id = sc.version_id`.execute(ctx.trx);
    for (const one of clickRows) visitsByVersion.set(one.version_id, Math.round(Number(one.visits)));
  }
  const { rows: waitRows } = await sql<{ hours: number }>`
    select (extract(epoch from (decided_at - created_at)) / 3600.0)::float8 as hours
    from approvals
    where org_id = ${ctx.orgId}
      and kind <> 'standing'
      and decided_at >= ${week.from} and decided_at < ${week.until}
      and (${productId}::uuid is null or product_id = ${productId}::uuid)
    order by hours`.execute(ctx.trx);
  const request_wait_hours =
    waitRows.length === 0
      ? null
      : waitRows.length % 2 === 1
        ? Number(waitRows[(waitRows.length - 1) / 2]?.hours ?? 0)
        : (Number(waitRows[waitRows.length / 2 - 1]?.hours ?? 0) +
            Number(waitRows[waitRows.length / 2]?.hours ?? 0)) /
          2;
  const appliedLessonRows = await ctx.trx
    .selectFrom('org_lessons as l')
    .leftJoin('instruction_versions as iv', (join) =>
      join.onRef('iv.org_id', '=', 'l.org_id').onRef('iv.id', '=', 'l.instruction_version_id'),
    )
    .select([
      'l.id',
      'l.statement',
      'l.applied_at',
      'l.change',
      'l.evidence',
      'l.prediction_held',
      'l.prediction_checked_at',
      'iv.version as instruction_version',
    ])
    .where('l.org_id', '=', ctx.orgId)
    .where('l.applied_at', 'is not', null)
    .where((eb) =>
      eb.or([
        eb.and([eb('l.applied_at', '>=', week.from), eb('l.applied_at', '<', week.until)]),
        eb.and([
          eb('l.prediction_checked_at', '>=', week.from),
          eb('l.prediction_checked_at', '<', week.until),
        ]),
      ]),
    )
    .$if(productId !== null, (query) =>
      query.where((eb) => eb.or([eb('l.product_id', '=', productId), eb('l.product_id', 'is', null)])),
    )
    .orderBy(sql`greatest(l.applied_at, coalesce(l.prediction_checked_at, l.applied_at))`, 'desc')
    .execute();
  const lessonEvidenceByKey = await readEvidence(
    ctx,
    appliedLessonRows.flatMap((lesson) => refsOf(lesson.evidence)),
  );
  const outsideLessonRows = await ctx.trx
    .selectFrom('org_lessons')
    .select(['id', 'statement', 'outside_source', 'answer_by'])
    .where('org_id', '=', ctx.orgId)
    .where('rests_on_outside_text', '=', true)
    .where('state', '=', 'proposed')
    .$if(productId !== null, (query) =>
      query.where((eb) => eb.or([eb('product_id', '=', productId), eb('product_id', 'is', null)])),
    )
    .orderBy('created_at', 'desc')
    .execute();
  const rollback_tasks = queue.groups
    .flatMap((group) => group.tasks)
    .filter(({ kind }) => kind === 'knowledge.lesson_rollback');
  const sum = (items: readonly Gone[]) => ({
    went_out: items.length,
    still_up: items.filter(({ item }) => item.placement !== null && item.placement.removed === null).length,
    removed: items.filter(({ item }) => item.placement?.removed != null).length,
    answered: items.reduce((total, { item }) => total + item.answered, 0),
  });
  const review = await reviewOf(ctx, week);
  const isUsual = input.week === undefined || week.monday === (await weekFor(ctx, undefined)).monday;
  const proposed = inState('proposed');
  return {
    week: week.monday,
    ends_on: addDays(week.monday, 6),
    time_zone: week.zone,
    review,
    is_due: review !== null && review.closed_at === null && isUsual && isOver(week),
    closed: review?.closed_at ?? null,
    is_first: week.is_first,
    first_full_review_on: week.first_full_review_on,
    counts: {
      went_out: gone.length,
      decided_without: defaulted.length,
      asked: questions.length + proposed.length,
    },
    went_out: {
      items: gone.map(({ item }) => item),
      opened: opened.map(({ row, item, why }) => ({
        ...item,
        why,
        body: mainText(row.payload as Record<string, unknown>, row.body),
        fields: row.fields as Record<string, unknown> | null,
        answers_url: row.answers_url,
        subject: about(row.draft_version_id).subject,
        answers: about(row.draft_version_id).answers,
        checks: readings.get(row.id)?.checks ?? null,
        second_reader: readings.get(row.id)?.second_reader ?? null,
        mechanism_checks: row.placement_id === null ? [] : (mechByPlacement.get(row.placement_id) ?? []),
        tagged_visits: row.draft_version_id === null ? 0 : (visitsByVersion.get(row.draft_version_id) ?? 0),
      })),
      why_none: gone.length > 0 ? null : await whyNone(ctx, productId, worked.length > 0),
    },
    how_it_did: {
      ...sum(gone),
      held: heldRows.length,
      held_by_a_check: heldRows.filter(({ waits_because }) => waits_because === 'check').length,
      held_by_the_second_reader: heldRows.filter(({ waits_because }) => waits_because === 'second_reader')
        .length,
      held_by_writer: heldRows.filter(({ waits_because }) => waits_because === 'agent_text').length,
      request_wait_hours,
      request_wait_count: waitRows.length,
      complaints,
      account_warnings: warnings,
      spent_micros: await spentIn(ctx, week, productId),
      budget_cents: worked.reduce((total, { budget_cents }) => total + Number(budget_cents), 0),
      by_standing: [...refs.values()].map((ref) => ({
        standing_approval: ref,
        ...sum(gone.filter(({ row }) => row.standing_approval_id === ref.id)),
        held: heldRows.filter(({ held_under_id }) => held_under_id === ref.id).length,
      })),
      lessons_applied: appliedLessonRows.flatMap((lesson) => {
        if (lesson.applied_at === null) return [];
        const evidenceTexts = refsOf(lesson.evidence).flatMap((ref) => {
          const found = lessonEvidenceByKey.get(evidenceKey(ref));
          return found === undefined ? [] : [found.text];
        });
        const change = changeOf(lesson);
        const instruction_item =
          change !== null && change.do === 'add' && change.text
            ? `Added: ${change.text}`
            : change !== null && change.do === 'rewrite' && change.text
              ? `Rewrote: ${change.text}`
              : change !== null && change.do === 'retire'
                ? change.before
                  ? `Retired: ${change.before}`
                  : lesson.instruction_version === null
                    ? 'Retired instruction item'
                    : `Retired instruction item (v${lesson.instruction_version})`
                : lesson.instruction_version === null
                  ? null
                  : `v${lesson.instruction_version}`;
        return [
          {
            id: lesson.id,
            statement: lesson.statement,
            applied_at: lesson.applied_at,
            evidence: evidenceTexts.length > 0 ? evidenceTexts.join('; ') : null,
            instruction_item,
            prediction_check:
              lesson.prediction_held === null ? null : lesson.prediction_held ? 'held' : 'did_not_hold',
          },
        ];
      }),
      days: Array.from({ length: 7 }, (_, index) => addDays(week.monday, index)).map((date) => ({
        date,
        went_out: gone.filter(({ item }) => dateOf(new Date(item.left_at)) === date).length,
        held: heldRows.filter(({ created_at }) => dateOf(created_at) === date).length,
        removed: gone.filter(({ row }) => row.removed_at !== null && dateOf(row.removed_at) === date).length,
        stopped: stopped.filter((at) => dateOf(at) === date).length,
        decided_without: defaulted.filter(({ defaulted_at }) => dateOf(defaulted_at) === date).length,
      })),
    },
    held: held.map((approval) => ({
      approval,
      because: approval.waits?.because ?? 'check',
      still_waits: approval.state === 'pending',
    })),
    decided_without: {
      items: await showDecisions(ctx, { waiting: [], defaulted }),
      default_wait_hours: await waitHours(ctx),
    },
    standing: {
      working: inState('active'),
      paused: inState('paused'),
      ending: open
        .filter(({ state, ends_at }) => state === 'active' && ends_at < endOfNext)
        .map(({ id }) => id),
      proposed,
    },
    questions,
    outside_lessons: outsideLessonRows.map((lesson) => ({
      id: lesson.id,
      statement: lesson.statement,
      source: lesson.outside_source,
      answer_by: lesson.answer_by,
    })),
    rollback_tasks,
    only_you: {
      tasks: byHand.flatMap(({ tasks }) => tasks),
      others: byHand.flatMap((group) => group.others).filter(({ what }) => what !== 'question'),
    },
    runs_alone: {
      until: dates?.runs_alone_until ?? null,
      first_stop_at: dates?.first_stop_at ?? null,
      first_stop: dates?.first_stop ?? null,
    },
  };
}
