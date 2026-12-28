import { codonic, createTestApp, people, type TestApp } from '@superseo/api/testing';
import { json } from '@superseo/db';
import {
  buildApproval,
  buildDraft,
  buildPlacement,
  buildStandingApproval,
} from '@superseo/testing/builders/draft';
import { buildOrgLesson } from '@superseo/testing/builders/knowledge_agents';
import { buildMetricSnapshot } from '@superseo/testing/builders/measurement';
import { buildPlan, buildPlanItem } from '@superseo/testing/builders/plans';
import { buildProduct, buildProductProfile } from '@superseo/testing/builders/product';
import { buildStoreReview } from '@superseo/testing/builders/stores_oss';
import { buildNotificationSchedule, buildWeeklyReview } from '@superseo/testing/builders/tenancy';
import { buildOpportunity } from '@superseo/testing/builders/venue';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { conforms } from '../../conforms.ts';
import { createPlaces } from './approval/world.ts';

let app: TestApp;
const org_id = codonic.id;
const missing = '00000000-0000-4000-8000-000000000001';
const day = 86_400_000;
const hour = 3_600_000;
/** Wednesday 6 January at 12:00 in Berlin, in the week that is reviewed on Monday 11 January. */
const wednesday = new Date('2027-01-06T11:00:00Z');

const born = (created_at: Date) =>
  app.owner.transaction({ kind: 'job', app: 'app' }, async (trx) => {
    await trx.updateTable('organizations').set({ created_at }).where('id', '=', org_id).execute();
  });

beforeAll(async () => {
  app = await createTestApp();
  await born(new Date('2026-11-02T09:00:00Z'));
});
afterAll(() => app.close());

/** A product with one standing approval that worked in the week. */
async function start() {
  const world = await createPlaces(app);
  const product_id = world.product.id;
  const standing = await buildStandingApproval(app.build, {
    org_id,
    product_id,
    venue_id: world.place.id,
    account_id: world.account.id,
    state: 'active',
    given_at: new Date(wednesday.getTime() - 7 * day),
    given_by: people.dana.membershipId,
    starts_at: new Date(wednesday.getTime() - 7 * day),
    ends_at: app.build.at(4 * day),
    examples: json([1, 2, 3].map(() => ({ draft_version_id: missing, checks: [] }))) as never,
  });
  /** One that left under it at a moment of the week. */
  async function left(at: Date, placed: object | null = {}) {
    const { version } = await buildDraft(app.build, { org_id, product_id, venue_id: world.place.id });
    const approval = await app.build.row('approvals', {
      org_id,
      product_id,
      kind: 'standing',
      state: 'used',
      operation: 'approval.request',
      asked_by_kind: 'platform_agent',
      payload: { text: version.body },
      payload_hash: 'a'.repeat(64),
      draft_version_id: version.id,
      venue_id: world.place.id,
      account_id: world.account.id,
      route: 'api',
      text_kind: 'weekly_note',
      standing_approval_id: standing.id,
      second_reader: 'agreed',
      leaves_at: at,
      use_by: new Date(at.getTime() + 7 * day),
      used_at: at,
      created_at: at,
    });
    const placement =
      placed === null
        ? null
        : await buildPlacement(app.build, {
            org_id,
            product_id,
            venue_id: world.place.id,
            approval_id: approval.id,
            posted_at: at,
            ...placed,
          });
    return { approval, placement };
  }
  const held = (values: object) =>
    buildApproval(app.build, {
      org_id,
      product_id,
      held_under_id: standing.id,
      created_at: wednesday,
      ...values,
    });
  const get = (input: object = {}) => app.as.member.ok('weekly.get', { product_id, opens: false, ...input });
  return { ...world, product_id, standing, left, held, get };
}

describe('weekly.get', () => {
  test('finds the last whole week, in the zone and on the day of the person', async () => {
    const week = await app.as.member.ok('weekly.get', { opens: false });
    expect(week).toMatchObject({
      week: '2027-01-04',
      ends_on: '2027-01-10',
      time_zone: 'Europe/Berlin',
      is_due: true,
      closed: null,
      is_first: false,
      first_full_review_on: null,
      review: { day: 'monday', opened_at: null, closed_at: null, minutes: null, next_on: '2027-01-18' },
    });
    // On Tuesday, whoever reviews on Friday still has the week before.
    const schedule = await buildNotificationSchedule(app.build, {
      org_id,
      membership_id: people.lin.membershipId,
      review_day: 'friday',
    });
    const later = await app.as.member.ok('weekly.get', { opens: false });
    expect(later).toMatchObject({ week: '2026-12-28', review: { day: 'friday', next_on: '2027-01-15' } });
    await app.owner.transaction({ kind: 'job', app: 'app' }, async (trx) => {
      await trx.deleteFrom('notification_schedules').where('id', '=', schedule.id).execute();
    });
  });

  test('shows what went out, and what became of it', async () => {
    const own = await start();
    const answered = await own.left(wednesday);
    const removed = await own.left(new Date(wednesday.getTime() + day), {
      state: 'removed',
      removed_at: new Date(wednesday.getTime() + 2 * day),
      removed_by_whom: 'moderator',
      removed_reason: 'It is an advertisement',
      removed_rule: 'No advertising',
    });
    const plain = [];
    for (let made = 0; made < 3; made += 1)
      plain.push(await own.left(new Date(wednesday.getTime() + 3 * hour), null));
    // Before the week, and after it.
    await own.left(new Date('2027-01-03T22:59:00Z'));
    await own.left(new Date('2027-01-10T23:00:00Z'));
    await buildOpportunity(app.build, {
      org_id,
      product_id: own.product_id,
      venue_id: own.place.id,
      origin: 'reply',
      placement_id: answered.placement?.id ?? null,
      reply_kind: 'hostile',
      seen_at: new Date(wednesday.getTime() + hour),
    });
    const week = await own.get();
    expect(week.counts).toMatchObject({ went_out: 5, decided_without: 0 });
    expect(week.went_out.items).toHaveLength(5);
    expect(week.went_out.why_none).toBeNull();
    expect(week.went_out.items.find(({ approval_id }) => approval_id === removed.approval.id)).toMatchObject({
      title: 'A note',
      place: { id: own.place.id },
      route: 'api',
      text_kind: 'weekly_note',
      standing_approval: { id: own.standing.id },
      placement: {
        removed: { by_whom: 'moderator', source: `placement:${removed.placement?.id}:removal` },
      },
    });
    // The words of the place are from outside, and stand beside the data.
    const answer = await app.as.member.call('weekly.get', { product_id: own.product_id, opens: false });
    if (answer.status !== 'ok') throw new Error(JSON.stringify(answer));
    expect(JSON.stringify(answer.data)).not.toContain('It is an advertisement');
    expect(answer.outside).toEqual([
      {
        from: 'moderator',
        source: `placement:${removed.placement?.id}:removal`,
        read_at: new Date(wednesday.getTime() + 2 * day).toISOString(),
        text: 'It is an advertisement\nNo advertising',
      },
    ]);
    expect(week.went_out.opened).toHaveLength(3);
    const byWhy = new Map(week.went_out.opened.map((one) => [one.why, one]));
    expect(byWhy.get('removed')?.approval_id).toBe(removed.approval.id);
    expect(byWhy.get('drawn')?.checks).toEqual({ passed: 8, of: 8 });
    expect(byWhy.get('drawn')?.second_reader).toMatchObject({ said: 'agreed' });
    // The draw is the same whenever the page is opened.
    expect((await own.get()).went_out.opened).toEqual(week.went_out.opened);
    expect(week.how_it_did).toMatchObject({
      went_out: 5,
      still_up: 1,
      removed: 1,
      held: 0,
      complaints: 1,
      by_standing: [{ standing_approval: { id: own.standing.id }, went_out: 5, removed: 1 }],
    });
    const days = new Map(week.how_it_did.days.map((one) => [one.date, one]));
    expect(days.get('2027-01-06')?.went_out).toBe(4);
    expect(days.get('2027-01-07')?.went_out).toBe(1);
    expect(days.get('2027-01-08')?.removed).toBe(1);
    expect(days.size).toBe(7);
  });

  test('shows what was held, what stopped and what was spent', async () => {
    const own = await start();
    await own.held({ waits_because: 'check', waits_check: 'reviewer' });
    await own.held({
      created_at: new Date(wednesday.getTime() + hour),
      waits_because: 'second_reader',
      second_reader: 'disagreed',
      second_reader_reason: 'It names a price',
      state: 'expired',
      expired_at: app.build.at(),
    });
    await own.held({ waits_because: 'second_reader', second_reader: 'not_run' });
    await app.build.row('model_calls', {
      org_id,
      product_id: own.product_id,
      task: 'reviewer.second',
      provider: 'anthropic',
      model: 'one',
      outcome: 'ok',
      cost_micros: 12_345,
      created_at: wednesday,
    });
    await own.change('standing_approvals', own.standing.id, {
      state: 'paused',
      paused_at: new Date(wednesday.getTime() + day),
      trip: 'budget',
      trip_record_kind: 'standing_approval',
      trip_record_id: own.standing.id,
    });
    await own.change('accounts', own.account.id, { standing: 'limited', standing_at: wednesday });
    const week = await own.get();
    await own.change('accounts', own.account.id, { standing: 'good', standing_at: null });
    expect(week.held).toMatchObject([
      { because: 'check', still_waits: true },
      { because: 'second_reader', still_waits: false },
    ]);
    expect(week.how_it_did).toMatchObject({
      held: 2,
      held_by_a_check: 1,
      held_by_the_second_reader: 1,
      spent_micros: 12_345,
      budget_cents: 100,
      account_warnings: 1,
    });
    expect(week.how_it_did.days.map(({ stopped }) => stopped)).toEqual([0, 0, 0, 1, 0, 0, 0]);
    expect(week.standing.paused.map(({ id }) => id)).toEqual([own.standing.id]);
    expect(week.went_out).toMatchObject({
      items: [],
      opened: [],
      why_none: 'Nothing that a standing approval covers was ready to leave in this week.',
    });
  });

  test('counts a stop that a person resumed since', async () => {
    const own = await start();
    await app.build.row('events', {
      org_id,
      at: wednesday,
      name: 'standing.paused',
      record_kind: 'standing_approval',
      record_id: own.standing.id,
      product_id: own.product_id,
      caller_kind: 'job',
      params: { trip: 'removed' },
    });
    expect((await own.get()).how_it_did.days.map(({ stopped }) => stopped)).toEqual([0, 0, 1, 0, 0, 0, 0]);
  });

  test('shows what was decided without a person, and what is asked', async () => {
    const own = await start();
    const plan = await buildPlan(app.build, { org_id, product_id: own.product_id });
    const values = { org_id, product_id: own.product_id, plan_id: plan.id, state: 'accepted' };
    const taken = await buildPlanItem(app.build, { ...values, defaulted_at: wednesday });
    await buildPlanItem(app.build, { ...values, defaulted_at: app.build.at() });
    await buildProductProfile(app.build, {
      org_id,
      product_id: own.product_id,
      questions: json([
        { id: 'one', question: 'What does it cost?', why: 'For the pages', answer_by: app.build.at(day) },
      ]) as never,
    });
    const proposed = await own.propose({ scope: { text_kinds: ['changelog'], campaign_id: null } });
    const byHand = await own.task({
      kind: 'communities.community_post',
      state: 'needs_person',
      queue_group: 'post_by_hand',
      due_date: '2027-01-12',
    });
    const week = await own.get();
    expect(week.decided_without.items.map(({ record_id }) => record_id)).toEqual([taken.id]);
    expect(week.decided_without.default_wait_hours).toBeGreaterThan(0);
    expect(week.standing.proposed.map(({ id }) => id)).toEqual([proposed.id]);
    expect(week.standing.working.map(({ id }) => id)).toEqual([own.standing.id]);
    expect(week.standing.ending).toEqual([own.standing.id]);
    expect(week.questions).toMatchObject([{ what: 'question' }]);
    expect(week.only_you.tasks.map(({ id }) => id)).toEqual([byHand.id]);
    expect(week.counts).toEqual({ went_out: 0, decided_without: 1, asked: 2 });
    expect(week.runs_alone).toHaveProperty('until');
  });

  test('keeps when a person opened it, and only in their own session', async () => {
    const own = await start();
    const row = () =>
      app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
        trx
          .selectFrom('weekly_reviews')
          .select(['opened_at', 'closed_at', 'week_start'])
          .where('org_id', '=', org_id)
          .where('membership_id', '=', people.lin.membershipId)
          .executeTakeFirst(),
      );
    // What only counts opens nothing, nor does a coding agent that reads the week for its person.
    await own.get({ opens: false });
    const { review } = await app.agent.operate.ok('weekly.get', {});
    expect(review?.opened_at).toBeNull();
    expect(await row()).toBeUndefined();
    const opened = app.clock.now();
    const read = () => app.as.member.ok('weekly.get', { product_id: own.product_id });
    expect((await read()).review?.opened_at).toBe(opened.toISOString());
    app.clock.advance(10 * 60_000);
    expect((await read()).review?.opened_at).toBe(opened.toISOString());
    expect((await row())?.opened_at).toEqual(opened);
  });

  test('says that it is closed, by whom and how long it took', async () => {
    await buildWeeklyReview(app.build, {
      org_id,
      membership_id: people.dana.membershipId,
      opened_at: app.build.at(-hour),
      closed_at: app.build.at(-hour + 14 * 60_000),
      closed_by: people.dana.membershipId,
      went_out_count: 0,
      decided_without_count: 0,
      asked_count: 0,
    });
    expect(await app.as.owner.ok('weekly.get', {})).toMatchObject({
      is_due: false,
      closed: app.build.at(-hour + 14 * 60_000).toISOString(),
      review: { minutes: 14, closed_by: { id: people.dana.membershipId } },
    });
  });

  test('counts the warnings of the accounts that the product works with', async () => {
    const own = await start();
    const other = await start();
    await own.change('accounts', own.account.id, { standing: 'limited', standing_at: wednesday });
    expect((await own.get()).how_it_did.account_warnings).toBe(1);
    expect((await other.get()).how_it_did.account_warnings).toBe(0);
    const all = await app.as.member.ok('weekly.get', { opens: false });
    expect(all.how_it_did.account_warnings).toBeGreaterThanOrEqual(1);
  });

  test('answers an agent that works for nobody without a review', async () => {
    const own = await start();
    const other = await start();
    await own.left(wednesday);
    await other.left(wednesday);
    const agent = app.platformAgent('supervisor', { productId: own.product_id });
    const week = await agent.ok('weekly.get', {});
    expect(week).toMatchObject({ review: null, is_due: false, closed: null, counts: { went_out: 1 } });
  });

  test('refuses a day that begins no week, and a week that is not there', async () => {
    const refused = (week: string) => app.as.member.refused('weekly.get', { week });
    expect(await refused('2027-01-05')).toMatchObject({ field: 'week' });
    expect(await refused('2027-01-18')).toMatchObject({ field: 'week' });
    expect(await refused('2026-10-26')).toMatchObject({ field: 'week' });
    const running = await app.as.member.ok('weekly.get', { week: '2027-01-11' });
    expect(running).toMatchObject({ week: '2027-01-11', is_due: false });
  });

  test('has a first week, which is no whole one', async () => {
    await born(new Date('2027-01-07T09:00:00Z'));
    const { id: product_id } = await buildProduct(app.build, { org_id });
    const week = await app.as.member.ok('weekly.get', { product_id });
    await born(new Date('2026-11-02T09:00:00Z'));
    expect(week).toMatchObject({
      week: '2027-01-04',
      is_first: true,
      first_full_review_on: '2027-01-18',
      went_out: { why_none: 'No standing approval worked in this week, so everything waited for a yes.' },
    });
  });
});

describe('the three that are opened', () => {
  test('show what a reply answers, in the words of whoever wrote it', async () => {
    const own = await start();
    const { approval } = await own.left(wednesday);
    const version = await app.find('draft_versions', approval.draft_version_id ?? '');
    const review = await buildStoreReview(app.build, {
      org_id,
      product_id: own.product_id,
      stars: 4,
      title: 'Good',
      body: 'It lags a bit',
      app_version: '2.4',
      draft_id: version?.draft_id ?? null,
    });
    const answer = await app.as.member.call('weekly.get', { product_id: own.product_id, opens: false });
    if (answer.status !== 'ok') throw new Error(JSON.stringify(answer));
    const source = `store_review:${review.id}`;
    expect(answer.data.went_out.opened).toMatchObject([
      {
        subject: null,
        answers: {
          what: 'review',
          source,
          url: null,
          record: { kind: 'store_review', id: review.id },
          stars: 4,
          app_version: '2.4',
        },
      },
    ]);
    expect(answer.outside).toMatchObject([{ source, text: 'Good\nIt lags a bit' }]);
  });
});

describe('weekly.close', () => {
  test("closes the caller's own review, with who, when and what it showed", async () => {
    const own = await start();
    await own.left(wednesday);
    const week = '2027-01-04';
    const before = await app.as.admin.ok('weekly.get', { opens: true });
    app.clock.advance(14 * 60_000);
    const answer = await app.as.admin.ok('weekly.close', {});
    expect(answer).toMatchObject({
      week,
      review: {
        closed_at: app.clock.now().toISOString(),
        closed_by: { id: people.omar.membershipId, via: null },
        minutes: 14,
        next_on: '2027-01-18',
      },
      counts: before.counts,
      runs_alone: before.runs_alone,
    });
    expect(answer.counts.went_out).toBeGreaterThan(0);
    const closed = app.clock.now().toISOString();
    app.clock.advance(5 * 60_000);
    // A second time changes nothing: neither the time nor the numbers it showed.
    await own.left(wednesday);
    const again = await app.as.admin.ok('weekly.close', { week });
    expect(again).toMatchObject({ review: { closed_at: closed, minutes: 14 }, counts: before.counts });
    expect(await app.as.admin.ok('weekly.get', {})).toMatchObject({ is_due: false, closed });
    // It is one person's review, and nobody else's.
    expect((await app.as.member.ok('weekly.get', {})).review?.closed_at).toBeNull();
  });

  test('lets a coding agent close it for its person, who never opened it', async () => {
    const { review } = await app.agent.operate.ok('weekly.close', { week: '2026-12-21' });
    expect(review).toMatchObject({
      opened_at: null,
      minutes: null,
      closed_by: { id: people.dana.membershipId, via: expect.any(String) },
    });
  });

  test('refuses a week that is not over, and a day that begins none', async () => {
    const refused = (week: string) => app.as.member.refused('weekly.close', { week });
    expect(await refused('2027-01-11')).toMatchObject({ reason: 'state', next: { operation: 'weekly.get' } });
    expect(await refused('2027-01-05')).toMatchObject({ field: 'week' });
  });
});

let nextWeek = 0;
conforms('main', 'weekly', () => app, {
  'weekly.get': () => ({}),
  // A week that is closed already is no change, so each call has one of its own.
  'weekly.close': () => {
    nextWeek += 1;
    return { week: new Date(Date.UTC(2026, 10, 2 + 7 * (nextWeek % 7))).toISOString().slice(0, 10) };
  },
});

// Last, because it moves the clock past the end of the logins of the coding agents.
describe('weekly.get after a second reading', () => {
  test('counts a release that a second reader agreed to as one that left, and never as held', async () => {
    const own = await createPlaces(app);
    const product_id = own.product.id;
    const { id } = await own.give();
    const { version } = await own.ask();
    await own.readAgain(version.id, id, 'agreed', 'It fits');
    app.clock.advance(hour);
    const week = await app.as.member.ok('weekly.get', { product_id, week: '2027-01-11', opens: false });
    expect(week.held).toEqual([]);
    expect(week.how_it_did).toMatchObject({ held: 0, held_by_the_second_reader: 0 });
    expect(week.how_it_did.by_standing).toMatchObject([{ standing_approval: { id }, held: 0 }]);
    expect(week.how_it_did.days.every(({ held }) => held === 0)).toBe(true);
  });

  test('computes tagged_visits without bots, excludes standing waits, and includes null-product/checked lessons', async () => {
    const own = await start();
    const { approval, placement } = await own.left(wednesday);
    const version = await app.find('draft_versions', approval.draft_version_id ?? '');
    const link = await app.build.row('links', {
      org_id,
      product_id: own.product_id,
      placement_id: placement?.id ?? null,
      destination: 'https://pad.dev',
      url: 'https://s.example/ab',
      short_host: 's.example',
      tag: 'wk-tag',
      form: 'short',
    });
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .updateTable('drafts')
        .set({ link_id: link.id })
        .where('id', '=', version?.draft_id ?? '')
        .execute(),
    );
    await app.build.row('link_clicks', {
      org_id,
      product_id: own.product_id,
      link_id: link.id,
      day: '2027-01-06',
      clicks: 12,
      clicks_automatic: 5,
    });
    // Regular item request wait (4h) gives the median; standing approvals are excluded.
    const itemWait = await buildApproval(app.build, {
      org_id,
      product_id: own.product_id,
      kind: 'item',
      state: 'pending',
      created_at: new Date(wednesday.getTime() - 4 * hour),
    });
    await app.owner.transaction({ kind: 'job', app: 'app' }, async (trx) => {
      const session = await trx.selectFrom('sessions').select('id').limit(1).executeTakeFirstOrThrow();
      await trx
        .updateTable('approvals')
        .set({
          state: 'approved',
          decided_at: wednesday,
          use_by: new Date(wednesday.getTime() + 7 * day),
          decided_by: people.dana.membershipId,
          decided_channel: 'app',
          decided_session_id: session.id,
        })
        .where('id', '=', itemWait.id)
        .execute();
    });
    const inst = await app.build.row('instructions', {
      org_id,
      layer: 'organization',
      product_id: null,
      product_type: null,
    });
    const iv = await app.build.row('instruction_versions', {
      org_id,
      instruction_id: inst.id,
      version: 2,
      items: json([]) as never,
      author_kind: 'lesson',
    });
    const lesson = await buildOrgLesson(app.build, {
      org_id,
      product_id: null,
      scope: 'organization',
      state: 'applied',
      statement: 'Org-wide checked lesson',
      applied_at: new Date(wednesday.getTime() - 20 * day),
      prediction_checked_at: wednesday,
      prediction_held: true,
      change: json({
        layer: 'organization',
        product_id: null,
        campaign_id: null,
        agent_type: null,
        do: 'add',
        item_id: null,
        text: 'Keep opening sentences brief.',
        before: null,
      }) as never,
      instruction_version_id: iv.id,
      evidence: json([]) as never,
    });
    const outsideLesson = await buildOrgLesson(app.build, {
      org_id,
      product_id: null,
      scope: 'organization',
      state: 'proposed',
      rests_on_outside_text: true,
      outside_source: 'forum post',
      statement: 'Org-wide outside lesson',
    });
    const week = await own.get();
    expect(week.went_out.opened[0]?.tagged_visits).toBe(7);
    expect(week.how_it_did.request_wait_hours).toBeCloseTo(4, 3);
    expect(week.how_it_did.lessons_applied).toContainEqual(
      expect.objectContaining({
        id: lesson.id,
        instruction_item: 'Added: Keep opening sentences brief.',
        prediction_check: 'held',
        evidence: null,
      }),
    );
    expect(week.outside_lessons.map(({ id }) => id)).toContain(outsideLesson.id);

    // Analytics placement.visits snapshot takes precedence over short-link human clicks when present.
    await buildMetricSnapshot(app.build, {
      org_id,
      product_id: own.product_id,
      metric_key: 'placement.visits',
      source: 'analytics',
      day: '2027-01-06',
      value: 19,
      dimensions: json({ tag: 'wk-tag' }) as never,
    });
    expect((await own.get()).went_out.opened[0]?.tagged_visits).toBe(19);
  });
});
