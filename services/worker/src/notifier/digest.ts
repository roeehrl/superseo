/** The job `notify.digest`: one email a day to one person, at their own time. Chapter 05 section 6.4. */
import type { Trx } from '@superseo/db';
import { sql } from 'kysely';
import { isWorthRetry } from './api.ts';
import { addressFails, type Delivery, type DropReason, mark, plan } from './deliveries.ts';
import { type DigestFacts, type DigestLine, digestLetter, isEmpty, type WaitingLine } from './mail/digest.ts';
import { letterHtml, letterText } from './mail/letter.ts';
import { ruleOf } from './nudge.ts';
import { inOrg, type NotifierParts } from './parts.ts';
import { channelsFor, listPeople, type Person, type Settings, settingsOf } from './people.ts';
import { find, type NoticeRow, oneLine } from './rows.ts';
import { openStates } from './settle.ts';
import { firstStopOf, streamsOf } from './streams.ts';
import { openQuestions, readThing } from './things.ts';
import { hour, nextTry } from './timing.ts';
import { noticeWords, type Words, wordsFor } from './words/index.ts';
import { lastTime, localTime, minutesOf, weekdayOf } from './zone.ts';

const day = 24 * hour;

export async function digest(
  parts: NotifierParts,
  orgId: string,
  membershipId: string,
): Promise<Date | null> {
  const made = await inOrg(parts, 'notify.digest', orgId, async ({ trx, clock }) => {
    const person = (await listPeople(trx)).find(({ membership_id }) => membership_id === membershipId);
    if (person === undefined) return null;
    const settings = await settingsOf(trx, orgId, person);
    if (!settings.digest_on) return null;
    const now = clock.now();
    const at = lastTime(now, settings.zone, minutesOf(settings.digest_at));
    if (await wasSentSince(trx, membershipId, at)) return null;
    const { date } = localTime(at, settings.zone);
    const isReview = weekdayOf(date) === settings.review_day;
    const { facts, told } = await collect(trx, { orgId, person, settings, now, at, isReview });
    if (isEmpty(facts) && !isReview) return null;

    const rows = await rowsFor(trx, orgId, membershipId, told, at);
    if (await addressFails(trx, membershipId, now)) {
      for (const row of rows) await mark(trx, row, { failed_reason: 'address_fails' satisfies DropReason });
      return null;
    }
    const letter = digestLetter({ facts, settings, email: person.email, at, appOrigin: parts.appOrigin });
    return { letter, rows, at, to: person.email, key: `digest-${membershipId}-${date}` };
  });
  if (made === null) return null;

  const { letter, rows, at, to, key } = made;
  const markAll = (now: Parameters<typeof mark>[2]) =>
    inOrg(parts, 'notify.digest', orgId, async ({ trx }) => {
      for (const row of rows) await mark(trx, row, now);
    });
  try {
    const { message_id } = await parts.mailer.send({
      kind: 'notice',
      to,
      subject: letter.subject,
      text: letterText(letter),
      html: letterHtml(letter),
      key,
    });
    await markAll({ sent_at: parts.clock.now(), message_id });
    return null;
  } catch (error) {
    const again = isWorthRetry(error) ? nextTry('email', at, parts.clock.now()) : null;
    if (again === null) await markAll({ failed_reason: 'not_sent' });
    return again;
  }
}

/** Whether the digest of this time went out. Every digest that names a notice left rows, sent together. */
const wasSentSince = async (trx: Trx, membershipId: string, at: Date): Promise<boolean> =>
  (await trx
    .selectFrom('notification_deliveries')
    .select('id')
    .where('membership_id', '=', membershipId)
    .where('channel', '=', 'digest')
    .where('sent_at', '>=', at)
    .executeTakeFirst()) !== undefined;

/** One row for each notice in it: the one that waited for this digest, or a new one for a line said again. */
async function rowsFor(
  trx: Trx,
  orgId: string,
  membershipId: string,
  told: readonly string[],
  at: Date,
): Promise<readonly Pick<Delivery, 'id' | 'due_at'>[]> {
  if (told.length === 0) return [];
  const waiting = () =>
    trx
      .selectFrom('notification_deliveries')
      .select(['id', 'due_at', 'notification_id'])
      .where('membership_id', '=', membershipId)
      .where('channel', '=', 'digest')
      .where('notification_id', 'in', told)
      .where('sent_at', 'is', null)
      .where('failed_reason', 'is', null)
      .execute();
  const have = new Set((await waiting()).map(({ notification_id }) => notification_id));
  for (const id of told.filter((one) => !have.has(one))) {
    const notice = { id, org_id: orgId };
    await plan(trx, { notice, membership_id: membershipId, channel: 'digest', step: 'first', due_at: at });
  }
  return waiting();
}

interface Collecting {
  readonly orgId: string;
  readonly person: Person;
  readonly settings: Settings;
  readonly now: Date;
  readonly at: Date;
  readonly isReview: boolean;
}

export { collect as collectDigest };

async function collect(
  trx: Trx,
  collecting: Collecting,
): Promise<{ facts: DigestFacts; told: readonly string[] }> {
  const { orgId, person, settings, now, at, isReview } = collecting;
  const words = wordsFor(settings);
  const since = await lastDigest(trx, person.membership_id, at);
  const week = new Date(at.getTime() - 7 * day);

  const open = await openFor(trx, words, person.membership_id);
  const news = await newsFor(trx, words, person.membership_id, week, now);
  const linkedin = await linkedinChecksFor(trx, words, now);
  const { outs, items, held } = await leftUnderStanding(trx, since, now);
  const organization = await find(trx, 'organizations', orgId);
  if (organization === undefined) throw new Error('The organization is gone');
  const products = await trx
    .selectFrom('products')
    .select(['id', 'name', 'key', 'state', 'runs_alone_until', 'streams'])
    .where('state', '<>', 'archived')
    .orderBy('name')
    .execute();

  let review: DigestFacts['review'] = null;
  if (isReview) {
    const lastWeek = await leftUnderStanding(trx, week, now);
    let questions = 0;
    for (const { id } of products) questions += (await openQuestions(trx, id)).length;
    review = {
      went_out: lastWeek.outs.reduce((sum, { count }) => sum + count, 0),
      questions,
      ...(await reviewCounts(trx, week)),
    };
  }
  return {
    facts: {
      organization: organization.name,
      runs_alone_until: future(organization.runs_alone_until, now),
      first_stop_at: future(organization.first_stop_at, now),
      first_stop: firstStopOf(organization.first_stop),
      products: products.map(({ name, key, runs_alone_until, streams }) => ({
        name,
        key,
        until: future(runs_alone_until, now),
        streams: streamsOf(streams),
      })),
      waiting: open.lines,
      went_out: outs,
      went_out_items: items,
      held,
      decided: news.decided,
      info: [...news.info, ...linkedin],
      review,
    },
    told: [...open.ids, ...news.ids],
  };
}

const future = (at: Date | null, now: Date): Date | null => (at !== null && at > now ? at : null);

/** The digest before this one, and at most a week back. */
async function lastDigest(trx: Trx, membershipId: string, at: Date): Promise<Date> {
  const row = await trx
    .selectFrom('notification_deliveries')
    .select('sent_at')
    .where('membership_id', '=', membershipId)
    .where('channel', '=', 'digest')
    .where('sent_at', '<', at)
    .where('sent_at', '>', new Date(at.getTime() - 7 * day))
    .orderBy('sent_at', 'desc')
    .executeTakeFirst();
  return row?.sent_at ?? new Date(at.getTime() - day);
}

/** What this person was told of and what is still open: the stops first, then by when it ends. */
async function openFor(
  trx: Trx,
  words: Words,
  membershipId: string,
): Promise<{ lines: readonly WaitingLine[]; ids: readonly string[] }> {
  const notices = await trx
    .selectFrom('notifications as n')
    .selectAll('n')
    .where('n.urgency', 'in', ['stop', 'needs_you'])
    .where('n.state', 'in', openStates)
    .where((e) =>
      e.exists(
        e
          .selectFrom('notification_deliveries as d')
          .select('d.id')
          .whereRef('d.notification_id', '=', 'n.id')
          .where('d.membership_id', '=', membershipId),
      ),
    )
    .orderBy('n.created_at')
    .execute();
  const people = await listPeople(trx);
  const found: { id: string; line: WaitingLine }[] = [];
  for (const notice of notices) {
    const rule = await ruleOf(trx, notice.event);
    if (rule === undefined) continue;
    if (notice.urgency !== 'stop' && !(await channelsFor(trx, rule, membershipId)).includes('digest'))
      continue;
    const thing = await readThing(trx, notice);
    if (thing === null || !thing.waits) continue;
    const isLeft = notice.state === 'snoozed' && notice.snoozed_until !== null;
    const by = people.find(({ membership_id }) => membership_id === notice.snoozed_by);
    found.push({
      id: notice.id,
      line: {
        title: noticeWords(words, notice.event, 'line', thing.values),
        detail: noticeWords(words, notice.event, 'why', thing.values),
        page: thing.page,
        urgency: notice.urgency,
        ends_at: thing.ends_at,
        since: notice.created_at,
        left:
          isLeft && notice.snoozed_until !== null
            ? { until: notice.snoozed_until, by: by === undefined ? '' : oneLine(by.name || by.email) }
            : null,
      },
    });
  }
  const order = ({ line }: { line: WaitingLine }): [number, number] => [
    line.urgency === 'stop' ? 0 : 1,
    line.ends_at?.getTime() ?? Number.POSITIVE_INFINITY,
  ];
  const sorted = found.toSorted((a, b) => {
    const [kindA, endA] = order(a);
    const [kindB, endB] = order(b);
    if (kindA !== kindB) return kindA - kindB;
    return endA === endB ? 0 : endA - endB;
  });
  return { lines: sorted.map(({ line }) => line), ids: sorted.map(({ id }) => id) };
}

/** What waited for this digest and asks for nothing. What went out by itself is counted by its place. */
async function newsFor(
  trx: Trx,
  words: Words,
  membershipId: string,
  since: Date,
  now: Date,
): Promise<{ decided: readonly DigestLine[]; info: readonly DigestLine[]; ids: readonly string[] }> {
  const notices: readonly NoticeRow[] = await trx
    .selectFrom('notifications as n')
    .innerJoin('notification_deliveries as d', (join) =>
      join.onRef('d.org_id', '=', 'n.org_id').onRef('d.notification_id', '=', 'n.id'),
    )
    .selectAll('n')
    .where('n.urgency', '=', 'fyi')
    .where('d.membership_id', '=', membershipId)
    .where('d.channel', '=', 'digest')
    .where('d.sent_at', 'is', null)
    .where('d.failed_reason', 'is', null)
    .where('d.due_at', '>', since)
    .where('d.due_at', '<=', now)
    .orderBy('n.created_at')
    .execute();
  const decided: DigestLine[] = [];
  const info: DigestLine[] = [];
  for (const notice of notices) {
    if (notice.event === 'standing.released') continue;
    const thing = await readThing(trx, notice);
    if (thing === null) continue;
    const line = {
      title: noticeWords(words, notice.event, 'line', thing.values),
      detail: noticeWords(words, notice.event, 'why', thing.values),
      page: thing.page,
    };
    (notice.event === 'decision.defaulted' ? decided : info).push(line);
  }
  return { decided, info, ids: notices.map(({ id }) => id) };
}

/** For 3 days after a LinkedIn post, ask the person to check comments and paste a comment URL (13 §5.10). */
async function linkedinChecksFor(trx: Trx, words: Words, now: Date): Promise<readonly DigestLine[]> {
  const since = new Date(now.getTime() - 3 * day);
  const { rows } = await sql<{ id: string; venue_name: string }>`
    select p.id, v.name as venue_name
    from placements p
    join venues v on v.id = p.venue_id
    left join products pr on pr.org_id = p.org_id and pr.id = p.product_id
    where v.network = 'linkedin'
      and p.state in ('recorded', 'live')
      and p.posted_at > ${since}
      and p.posted_at <= ${now}
      and coalesce(pr.state, '') <> 'archived'
    order by p.posted_at desc, p.id
  `.execute(trx);
  return rows.map((row) => ({
    title: noticeWords(words, 'linkedin.comments_check', 'line', { title: row.venue_name }),
    detail: noticeWords(words, 'linkedin.comments_check', 'why', {}),
    page: { name: 'Placements', params: { placement: row.id } },
  }));
}

/** What left under a standing approval, by place plus individual items with links, and what was held instead. */
async function leftUnderStanding(
  trx: Trx,
  since: Date,
  now: Date,
): Promise<{
  outs: DigestFacts['went_out'];
  items: NonNullable<DigestFacts['went_out_items']>;
  held: DigestFacts['held'];
}> {
  const { rows: outs } = await sql<{ count: number; place: string }>`
    select count(*)::integer as count,
      concat_ws(' · ', p.name, coalesce(v.name, m.address::text, a.handle)) as place
    from approvals r
    left join products p on p.org_id = r.org_id and p.id = r.product_id
    left join venues v on v.id = r.venue_id
    left join mailboxes m on m.org_id = r.org_id and m.id = r.mailbox_id
    left join accounts a on a.org_id = r.org_id and a.id = r.account_id
    where r.kind = 'standing' and r.used_at > ${since} and r.used_at <= ${now}
    group by 2 order by 1 desc, 2`.execute(trx);
  const { rows: released } = await sql<{
    id: string;
    operation: string;
    draft_title: string | null;
    task_title: string | null;
    place: string;
  }>`
    select r.id, r.operation,
      d.title as draft_title,
      t.title as task_title,
      concat_ws(' · ', p.name, coalesce(v.name, m.address::text, a.handle)) as place
    from approvals r
    left join products p on p.org_id = r.org_id and p.id = r.product_id
    left join venues v on v.id = r.venue_id
    left join mailboxes m on m.org_id = r.org_id and m.id = r.mailbox_id
    left join accounts a on a.org_id = r.org_id and a.id = r.account_id
    left join draft_versions dv on dv.org_id = r.org_id and dv.id = r.draft_version_id
    left join drafts d on d.org_id = dv.org_id and d.id = dv.draft_id
    left join tasks t on t.org_id = r.org_id and t.id = r.task_id
    where r.kind = 'standing' and r.used_at > ${since} and r.used_at <= ${now}
    order by r.used_at desc, r.id desc`.execute(trx);
  const items: DigestLine[] = released.map((row) => {
    const fallback = (row.operation.split('.').at(-1) ?? row.operation).replaceAll('_', ' ');
    const title = oneLine(row.draft_title?.trim() || row.task_title?.trim() || fallback);
    return {
      title,
      ...(row.place === '' ? {} : { detail: row.place }),
      page: { name: 'ApprovalDetail', params: { approval: row.id } },
    };
  });
  const { rows: held } = await sql<{ by_check: number; by_reader: number }>`
    select count(*) filter (where waits_because = 'check')::integer as by_check,
      count(*) filter (where waits_because = 'second_reader')::integer as by_reader
    from approvals where held_under_id is not null and created_at > ${since} and created_at <= ${now}`.execute(
    trx,
  );
  return { outs, items, held: held[0] ?? { by_check: 0, by_reader: 0 } };
}

async function reviewCounts(
  trx: Trx,
  since: Date,
): Promise<{ decided: number; renew: number; by_hand: number }> {
  const { rows } = await sql<{ decided: number; renew: number; by_hand: number }>`select
    (select count(*)::integer from notifications
      where event = 'decision.defaulted' and created_at > ${since}) as decided,
    (select count(*)::integer from standing_approvals
      where state in ('proposed', 'paused') or (state = 'active' and ending_soon_at is not null)) as renew,
    (select count(*)::integer from tasks
      where state = 'needs_person' and queue_group = 'post_by_hand') as by_hand`.execute(trx);
  return rows[0] ?? { decided: 0, renew: 0, by_hand: 0 };
}
