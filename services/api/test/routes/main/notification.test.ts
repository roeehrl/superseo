import { codonic, createTestApp, people, type TestApp, tidewater } from '@superseo/api/testing';
import { noticeRules, unnamedNotices } from '@superseo/api-contract/manifest/notices';
import {
  buildBrowserSession,
  buildConnection,
  buildHandoff,
} from '@superseo/testing/builders/connections_browser';
import { buildApproval, buildPlacement, buildStandingApproval } from '@superseo/testing/builders/draft';
import { buildBudget, buildOrgLesson } from '@superseo/testing/builders/knowledge_agents';
import { buildEvent, buildWebhook } from '@superseo/testing/builders/mcp_events_platform';
import { buildInsight, buildRevision } from '@superseo/testing/builders/measurement';
import { buildLead, buildMailbox, buildMailThread, buildSequence } from '@superseo/testing/builders/outreach';
import { buildCampaign, buildPlan, buildPlanItem, buildTask } from '@superseo/testing/builders/plans';
import { buildAudience, buildProduct, buildProductProfile } from '@superseo/testing/builders/product';
import { buildPromptSet } from '@superseo/testing/builders/search_answers';
import { buildStoreExperiment } from '@superseo/testing/builders/stores_oss';
import {
  buildDevice,
  buildNotification,
  buildNotificationDelivery,
  buildNotificationPref,
  buildWeeklyReview,
} from '@superseo/testing/builders/tenancy';
import { buildVenue } from '@superseo/testing/builders/venue';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import type { ReadContext } from '../../../src/context.ts';
import { leftUntilOf } from '../../../src/domain/connected_events/index.ts';
import { conforms } from '../../conforms.ts';

let app: TestApp;
let pad: string;
let venue: string;
beforeAll(async () => {
  app = await createTestApp();
  pad = (await buildProduct(app.build, { org_id: codonic.id, key: 'pad', name: 'Pad' })).id;
  venue = (await buildVenue(app.build, {})).id;
});
afterAll(() => app.close());

const minute = 60_000;
const day = 86_400_000;
const missing = '00000000-0000-4000-8000-000000000001';
const org_id = codonic.id;
type Person = Exclude<keyof typeof people, 'ravi'>;
type NoticeValues = Omit<Partial<Parameters<typeof buildNotification>[1]>, 'org_id'>;
const ago = (ms: number) => new Date(app.clock.now().getTime() - ms);

const deliver = (id: string, to: Person, values: object = {}) =>
  buildNotificationDelivery(app.build, {
    org_id,
    notification_id: id,
    membership_id: people[to].membershipId,
    sent_at: app.clock.now(),
    ...values,
  });

/** A notice about a webhook of Codonic, in the app of these people. */
async function tell(to: readonly Person[], values: NoticeValues = {}) {
  const record = values.record_id ?? (await buildWebhook(app.build, { org_id })).id;
  const notice = await buildNotification(app.build, {
    org_id,
    event: 'webhook.paused_itself',
    record_kind: 'webhook',
    record_id: record,
    params: { name: 'hooks.example' },
    created_at: app.clock.now(),
    ...values,
  });
  for (const person of to) await deliver(notice.id, person);
  return notice;
}
const read = async (id: string, as: Person = 'sam') => {
  const role = people[as].role;
  const [notice] = (await app.as[role].ok('notification.list', { notification_id: id })).items;
  if (notice === undefined) throw new Error(`${as} was not told of ${id}`);
  return notice;
};
const flip = async (caller: Pick<TestApp['as']['viewer'], 'ok'>) => {
  const { switches } = await caller.ok('notification.pref_get', {});
  const row = switches.find(({ event }) => event === 'standing.released');
  return {
    event: 'standing.released',
    channel: 'email',
    is_on: row?.channels.email.is_on === false,
  } as const;
};
let minutes = 0;
/** The start of the day, so many days from the clock's. */
const inDays = (days: number) =>
  ago(-days * day)
    .toISOString()
    .slice(0, 10);
const device = (to: Person, values: object = {}) =>
  buildDevice(app.build, { identity_id: people[to].identityId, ...values });
let given = 0;
/** Each covers something else, so that they do not meet as one. */
const standingOf = (values: object) => {
  given += 1;
  return buildStandingApproval(app.build, {
    org_id,
    product_id: pad,
    venue_id: venue,
    fingerprint: given.toString(16).padStart(64, '0'),
    ...values,
  });
};
/** A standing approval that paused itself: under `any_member` a member may resume it, and so may leave it. */
const paused = async (to: readonly Person[], values: NoticeValues = {}) =>
  tell(to, {
    event: 'standing.paused',
    record_kind: 'standing_approval',
    record_id: (await standingOf({})).id,
    params: { name: 'Pad on Mastodon', trip: 'budget' },
    belongs_to: people.lin.membershipId,
    ...values,
  });
let phones = 0;
const token = () => {
  phones += 1;
  return `ExponentPushToken[phone-${phones}]`;
};

conforms(
  'main',
  'notification',
  () => app,
  {
    'notification.list': async () => ({ product_id: pad }),
    'notification.read_mark': async () => ({ notification_ids: [(await tell(['sam'])).id] }),
    'notification.pref_get': () => ({}),
    'notification.pref_set': (one) => flip(one.as.viewer),
    'notification.pref_reset': async (one) => {
      await one.as.viewer.ok('notification.pref_set', await flip(one.as.viewer));
      await one.as.viewer.ok('notification.pref_set', await flip(one.as.viewer));
      return {};
    },
    'notification.schedule_get': () => ({}),
    'notification.schedule_set': () => {
      minutes += 1;
      return { digest_at: `06:${String(minutes).padStart(2, '0')}` };
    },
    'notification.test_send': async () => {
      await device('sam');
      await device('dana');
      return {};
    },
    'notification.device_list': () => ({}),
    'notification.device_register': () => ({ kind: 'ios', name: 'A phone', push_address: token() }),
    'notification.device_remove': async () => ({ device_id: (await device('sam')).id }),
    'notification.rule_list': () => ({}),
    'notification.delivery_list': () => ({}),
    'notification.snooze': async () => ({
      notification_id: (await paused(['lin', 'dana'])).id,
      until: inDays(3),
    }),
  },
  {
    // A notice outlives what it is about, and the filter takes a record of any kind.
    unread: { 'notification.list': { record: 'it may be gone' } },
    agentInput: {
      'notification.read_mark': async () => ({ notification_ids: [(await tell(['dana'])).id] }),
      'notification.device_remove': async () => ({ device_id: (await device('dana')).id }),
    },
  },
);

describe('notification.list', () => {
  test('shows a person what reached them, and nothing else', async () => {
    const mine = await tell(['lin']);
    const omars = await tell(['omar']);
    const held = await tell([]);
    await deliver(held.id, 'lin', { sent_at: null, channel: 'push' });
    const failed = await tell([]);
    await deliver(failed.id, 'lin', { failed_reason: 'The address is gone.', channel: 'email' });
    const emailed = await tell([]);
    await deliver(emailed.id, 'lin', { channel: 'email' });
    const ids = (await app.as.member.ok('notification.list', { limit: 200 })).items.map(({ id }) => id);
    expect(ids).toEqual(expect.arrayContaining([mine.id, emailed.id]));
    for (const { id } of [omars, held, failed]) expect(ids).not.toContain(id);
  });

  test('says what it is, why, what happens without an answer, and where it opens', async () => {
    const hook = await buildWebhook(app.build, {
      org_id,
      state: 'paused',
      failing_since: ago(day),
      paused_at: ago(0),
    });
    const notice = await tell([], {
      record_id: hook.id,
      params: { name: 'hooks.example', code: '503' },
      belongs_to: people.omar.membershipId,
      nudge_count: 1,
      next_nudge_at: ago(-30 * minute),
      told_backup_at: ago(minute),
    });
    await deliver(notice.id, 'omar');
    expect(await read(notice.id, 'omar')).toMatchObject({
      event: 'webhook.paused_itself',
      urgency: 'stop',
      state: 'sent',
      product: null,
      record: { kind: 'webhook', id: hook.id, state: 'paused', is_gone: false },
      opens: { screen: 'Data', params: { part: 'webhooks' }, path: expect.stringContaining('part=webhooks') },
      text: {
        subject: 'Your webhook paused itself',
        line: 'Deliveries to hooks.example stopped.',
        why: 'The address answered: 503.',
        if_nobody_acts: 'No events are sent until a person resumes it.',
      },
      is_new: true,
      opened_at: null,
      belongs_to: { name: 'Omar Haddad' },
      nudged: { count: 1, next_at: ago(-30 * minute).toISOString() },
      also_told: { backup_person_at: ago(minute).toISOString(), owners_at: null },
      left: null,
      acted: null,
      closed: null,
      can_leave: true,
    });
  });

  test('says who acted, who left it and what ended it', async () => {
    const at = app.clock.now();
    const acted = await tell(['sam'], {
      state: 'acted',
      acted_at: at,
      acted_by: people.dana.membershipId,
    });
    expect(await read(acted.id)).toMatchObject({
      state: 'acted',
      acted: { by: { name: 'Dana Reyes' }, at: at.toISOString() },
      can_leave: false,
    });
    const closed = await tell(['sam'], { state: 'closed', closed_at: at, closed_event: 'webhook.resumed' });
    expect(await read(closed.id)).toMatchObject({
      closed: { event: 'webhook.resumed', at: at.toISOString() },
      acted: null,
    });
    const left = await paused(['lin'], {
      state: 'snoozed',
      snoozed_until: ago(-day),
      snoozed_by: people.lin.membershipId,
    });
    expect(await read(left.id, 'lin')).toMatchObject({
      left: { by: { name: 'Lin Wei' }, until: ago(-day).toISOString(), is_on: true },
      can_leave: true,
    });
  });

  test('says who cannot leave a notice and which role it needs, and nobody leaves one for information', async () => {
    const leave = async (id: string, as: Person) => {
      const { can_leave, why_not_leave } = await read(id, as);
      return [can_leave, why_not_leave?.needs ?? null];
    };
    const stop = await paused(['sam', 'lin']);
    expect(await leave(stop.id, 'sam')).toEqual([false, 'member']);
    expect(await leave(stop.id, 'lin')).toEqual([true, null]);
    // The role that would do, and not merely the next one up.
    const hook = await tell(['sam', 'lin', 'omar']);
    expect(await leave(hook.id, 'sam')).toEqual([false, 'admin']);
    expect(await leave(hook.id, 'lin')).toEqual([false, 'admin']);
    expect(await leave(hook.id, 'omar')).toEqual([true, null]);
    const connection = await buildConnection(app.build, { org_id });
    const mailbox = await buildMailbox(app.build, {
      org_id,
      owner_member_id: people.dana.membershipId,
      connection_id: connection.id,
    });
    const danas = await tell(['lin'], {
      event: 'mailbox.paused_itself',
      record_kind: 'mailbox',
      record_id: mailbox.id,
    });
    expect((await read(danas.id, 'lin')).why_not_leave).toEqual({
      needs: 'owner',
      text: 'Only the person whose mailbox it is or an organization owner may do this.',
    });
    const fyi = await tell(['sam', 'lin'], { event: 'budget.warned', urgency: 'fyi' });
    expect(await leave(fyi.id, 'lin')).toEqual([false, null]);
    expect(await leave(fyi.id, 'sam')).toEqual([false, null]);
    const ended = await tell(['sam'], { state: 'acted', acted_at: app.clock.now() });
    expect(await leave(ended.id, 'sam')).toEqual([false, null]);
  });

  test('says what the platform chose where nobody decided', async () => {
    const cases = [
      ['plan_item', 'Accepted', 'accepted'],
      ['campaign', 'Confirmed', 'confirmed'],
      ['audience', 'Confirmed', 'confirmed'],
      ['revision', 'Accepted', 'accepted'],
      ['org_lesson', 'Applied', 'applied'],
      ['prompt_set', 'Released', 'released'],
    ] as const;
    const told = async (record_kind: string) => {
      const { id } = await tell(['sam'], {
        event: 'decision.defaulted',
        urgency: 'fyi',
        record_kind,
        // It is gone since, and the notice still says what was chosen.
        record_id: missing,
        params: { name: record_kind === 'prompt_set' ? '3' : 'The thing' },
      });
      const { text } = await read(id);
      return text;
    };
    for (const [kind, subject, line] of cases) {
      const name = kind === 'prompt_set' ? 'Version 3 of the prompts' : 'The thing';
      expect(await told(kind), kind).toMatchObject({
        subject: `${subject} without you: ${name}`,
        line: `${name} was ${line} without you.`,
      });
    }
    expect(await told('product_profile')).toMatchObject({
      line: 'Nobody answered an open question: The thing. Drafts are written without its claim.',
      if_nobody_acts: expect.stringMatching(/^The question stays open/),
    });
  });

  test('says when its record is gone, and opens nothing', async () => {
    const notice = await tell(['sam'], { record_id: missing });
    expect(await read(notice.id)).toMatchObject({
      record: { id: missing, state: null, is_gone: true },
      opens: null,
      text: { line: 'Deliveries to hooks.example stopped.' },
    });
  });

  test('puts a stop that nobody acted on first, then the newest, over the pages', async () => {
    const fresh = await createTestApp();
    try {
      const make = async (urgency: string, age: number, state = 'sent') => {
        const at = new Date(fresh.clock.now().getTime() - age * minute);
        const notice = await buildNotification(fresh.build, {
          org_id,
          event: urgency === 'stop' ? 'webhook.paused_itself' : 'thread.reply_sorted',
          urgency,
          state,
          record_kind: 'webhook',
          record_id: (await buildWebhook(fresh.build, { org_id })).id,
          created_at: at,
          ...(state === 'acted' ? { acted_at: at } : {}),
        });
        await buildNotificationDelivery(fresh.build, {
          org_id,
          notification_id: notice.id,
          membership_id: people.sam.membershipId,
          sent_at: at,
        });
        return notice.id;
      };
      const oldStop = await make('stop', 600);
      const newer = await make('needs_you', 5);
      const doneStop = await make('stop', 10, 'acted');
      const newStop = await make('stop', 300);
      const oldest = await make('fyi', 900);
      const seen: string[] = [];
      let cursor: string | undefined;
      for (let page = 0; page < 3; page += 1) {
        const answer = await fresh.as.viewer.ok('notification.list', {
          limit: 2,
          ...(cursor === undefined ? {} : { cursor }),
        });
        expect(answer.counts).toEqual({ new: 5, open: { stop: 2, needs_you: 1 } });
        seen.push(...answer.items.map(({ id }) => id));
        cursor = answer.next_cursor ?? undefined;
      }
      expect(cursor).toBeUndefined();
      expect(seen).toEqual([newStop, oldStop, newer, doneStop, oldest]);
      const ids = async (input: object) =>
        (await fresh.as.viewer.ok('notification.list', input)).items.map(({ id }) => id);
      expect(await ids({ is_open: true })).toEqual([newStop, oldStop, newer, oldest]);
      expect(await ids({ is_open: false })).toEqual([doneStop]);
      expect(await ids({ urgencies: ['needs_you', 'fyi'] })).toEqual([newer, oldest]);
      await fresh.as.viewer.ok('notification.read_mark', { notification_ids: [newStop, newer] });
      expect(await ids({ is_new: true })).toEqual([oldStop, doneStop, oldest]);
      expect(await ids({ is_new: false })).toEqual([newStop, newer]);
    } finally {
      await fresh.close();
    }
  });

  test('filters by the record that a page shows', async () => {
    const notice = await tell(['sam']);
    const { items } = await app.as.viewer.ok('notification.list', { record_id: notice.record_id });
    expect(items.map(({ id }) => id)).toEqual([notice.id]);
  });

  test('filters by product', async () => {
    const other = (await buildProduct(app.build, { org_id })).id;
    const notice = await tell(['omar'], { product_id: other });
    const { items } = await app.as.admin.ok('notification.list', { product_id: other });
    expect(items.map(({ id }) => id)).toEqual([notice.id]);
    expect(items[0]?.product?.id).toBe(other);
  });

  test('tells a time in the zone of the reader', async () => {
    const ends_at = new Date('2027-01-20T23:30:00Z');
    const { id } = await tell(['sam'], {
      event: 'approval.requested',
      urgency: 'needs_you',
      ends_at,
      params: { name: '“A note”' },
    });
    const line = async () => (await read(id)).text.if_nobody_acts;
    await app.as.viewer.ok('notification.schedule_set', { time_zone: 'UTC' });
    const utc = await line();
    await app.as.viewer.ok('notification.schedule_set', { time_zone: 'Asia/Tokyo' });
    const tokyo = await line();
    await app.as.viewer.ok('notification.schedule_set', { time_zone: null });
    expect(utc).toMatch(/20/);
    expect(tokyo).toMatch(/21/);
    expect(utc).toMatch(/^It expires .+\. Nothing is sent without your yes\.$/);
  });

  test('never says that a thing is decided by itself when it waits for a person', async () => {
    const values = { event: 'lesson.proposed', urgency: 'needs_you', params: { name: 'Post on Tuesdays' } };
    const waits = await tell(['sam'], values);
    expect((await read(waits.id)).text.if_nobody_acts).toBe(
      'It keeps waiting. It is not decided without a person.',
    );
    const ends = await tell(['sam'], { ...values, ends_at: ago(-day) });
    expect((await read(ends.id)).text.if_nobody_acts).toMatch(/^Applied .+ if nobody answers\.$/);
  });

  test('is of a person: an agent of the platform has none', async () => {
    const answer = await app.platformAgent('supervisor').call('notification.list', {});
    expect(answer.status).toBe('refused');
  });

  test('opens the record of every kind on its page, with its state and its words', async () => {
    const of = { org_id, product_id: pad };
    const audience = await buildAudience(app.build, of);
    const campaign = await buildCampaign(app.build, { ...of, audience_id: audience.id });
    const plan = await buildPlan(app.build, of);
    const connection = await buildConnection(app.build, { org_id });
    const mailbox = await buildMailbox(app.build, {
      org_id,
      owner_member_id: people.dana.membershipId,
      connection_id: connection.id,
    });
    const session = await buildBrowserSession(app.build, { org_id });
    const handoff = await buildHandoff(app.build, { org_id, session_id: session.id });
    const byHand = await buildTask(app.build, of);
    const brief = await app.build.row('drafts', {
      ...of,
      task_id: byHand.id,
      kind: 'brief',
      venue_id: venue,
      state: 'ready',
      title: 'A brief',
    });
    const task = await buildTask(app.build, of);
    const lead = await buildLead(app.build, of);
    const insight = await buildInsight(app.build, { ...of, sentence: 'Answers name Pad twice as often.' });
    const budget = await buildBudget(app.build, of);
    type Case = [
      event: string,
      kind: string,
      record: { id: string; state?: string },
      page: string,
      params: object,
    ];
    const cases: Case[] = [];
    const add = (
      event: string,
      kind: string,
      record: { id: string; state?: string },
      page: string,
      params: object,
    ) => cases.push([event, kind, record, page, params]);
    const standing = await standingOf({});
    add('standing.proposed', 'standing_approval', standing, 'StandingApprovalDetail', {
      standing: standing.id,
    });
    add('standing.paused', 'standing_approval', standing, 'StandingApprovalDetail', {
      standing: standing.id,
    });
    add('standing.ending_soon', 'standing_approval', standing, 'StandingApprovalDetail', {
      standing: standing.id,
    });
    const approval = await buildApproval(app.build, of);
    add('approval.requested', 'approval', approval, 'ApprovalDetail', { approval: approval.id });
    add('approval.void', 'approval', approval, 'ApprovalDetail', { approval: approval.id });
    add('standing.released', 'approval', approval, 'ApprovalDetail', { approval: approval.id });
    add('mailbox.paused_itself', 'mailbox', mailbox, 'Mailboxes', { mailbox: mailbox.id });
    add('mailbox.access_lost', 'mailbox', mailbox, 'Mailboxes', { mailbox: mailbox.id });
    const sequence = await buildSequence(app.build, of);
    add('sequence.paused_itself', 'sequence', sequence, 'SequenceDetail', { sequence: sequence.id });
    add('handoff.opened', 'handoff', handoff, 'BrowserSession', { session: session.id });
    add('handoff.lapsed', 'task', task, 'Main', {});
    add('connection.lost', 'connection', connection, 'Connections', { connection: connection.id });
    const hook = await buildWebhook(app.build, { org_id });
    add('webhook.paused_itself', 'webhook', hook, 'Data', { part: 'webhooks' });
    add('pause.started', 'organization', { id: org_id }, 'Control', {});
    add('runway.low', 'product', { id: pad, state: 'registered' }, 'Main', { product: 'pad' });
    const thread = await buildMailThread(app.build, { org_id, lead_id: lead.id, mailbox_id: mailbox.id });
    add('thread.reply_sorted', 'mail_thread', thread, 'Inbox', { thread: thread.id });
    add('thread.needs_reading', 'mail_thread', thread, 'Inbox', { thread: thread.id });
    add('product.profile_proposed', 'product', { id: pad, state: 'registered' }, 'ProductProfile', {
      product: 'pad',
    });
    const item = await buildPlanItem(app.build, { ...of, plan_id: plan.id });
    add('plan_item.proposed', 'plan_item', item, 'ProductPlan', { product: 'pad', item: item.id });
    add('campaign.proposed', 'campaign', campaign, 'Campaign', { product: 'pad', campaign: campaign.id });
    const revision = await buildRevision(app.build, {
      ...of,
      campaign_id: campaign.id,
      insight_ids: [insight.id],
    });
    add('revision.proposed', 'revision', revision, 'Revision', { revision: revision.id });
    const lesson = await buildOrgLesson(app.build, { org_id });
    add('lesson.proposed', 'org_lesson', lesson, 'Lessons', { lesson: lesson.id });
    add('decision.defaulted', 'audience', audience, 'Campaign', { product: 'pad' });
    const prompts = await buildPromptSet(app.build, of);
    add('decision.defaulted', 'prompt_set', prompts, 'AnswerPrompt', { product: 'pad' });
    const profile = await buildProductProfile(app.build, of);
    add('decision.defaulted', 'product_profile', profile, 'ProductProfile', { product: 'pad' });
    add('task.needs_person', 'task', byHand, 'Brief', { draft: brief.id });
    add('task.send_refused', 'task', task, 'Main', {});
    add('task.due', 'task', task, 'Main', {});
    const placement = await buildPlacement(app.build, { ...of, venue_id: venue });
    add('placement.live', 'placement', placement, 'Placements', { placement: placement.id });
    add('insight.saved', 'insight', insight, 'Insights', { insight: insight.id });
    const experiment = await buildStoreExperiment(app.build, of);
    add('experiment.read', 'store_experiment', experiment, 'ProductStores', { product: 'pad' });
    add('budget.warned', 'budget', budget, 'Control', {});
    add('mailbox.health_warned', 'mailbox', mailbox, 'Mailboxes', { mailbox: mailbox.id });
    add('linkedin.comments_check', 'placement', placement, 'Placements', { placement: placement.id });

    expect(new Set(cases.map(([event]) => event))).toEqual(new Set(noticeRules.map(({ event }) => event)));
    for (const [event, record_kind, record, screen, params] of cases) {
      const urgency = noticeRules.find((rule) => rule.event === event)?.urgency ?? 'fyi';
      const { id } = await tell(['sam'], {
        event,
        urgency,
        record_kind,
        record_id: record.id,
        product_id: pad,
        params: { name: record_kind === 'prompt_set' ? '3' : 'The thing', reason: 'captcha', trip: 'budget' },
      });
      const notice = await read(id);
      expect(notice, `${event} of ${record_kind}`).toMatchObject({
        record: { id: record.id, state: record.state ?? null, is_gone: false },
        opens: { screen, params },
        product: { key: 'pad' },
      });
      for (const text of Object.values(notice.text)) {
        expect(text, event).not.toBe('');
        expect(text, event).not.toMatch(/[{}]|undefined|null/);
      }
      if (event === 'handoff.opened')
        expect(notice.text.why).toBe('The page asks a person to solve its check.');
      if (event === 'standing.paused') {
        expect(notice.text.why).toBe('The standing approval paused itself: its budget is spent.');
      }
      if (event === 'insight.saved') expect(notice.text.line).toBe('Pad: Answers name Pad twice as often.');
      if (event === 'pause.started') expect(notice.text.line).toBe('All outbound work of Codonic is paused.');
      if (record_kind === 'prompt_set') {
        expect(notice.text.line).toBe('Version 3 of the prompts was released without you.');
      }
    }
  });

  test('opens and words every unnamedNotice without throwing', async () => {
    const of = { org_id, product_id: pad };
    const thread = await app.build.row('chat_threads', {
      ...of,
      agent_type: 'supervisor',
      title: 'Pricing question',
      owner_identity_id: people.sam.identityId,
    });
    const placement = await buildPlacement(app.build, { ...of, venue_id: venue });
    const task = await buildTask(app.build, of);
    const source = await app.build.row('metric_sources', {
      ...of,
      source: 'search_console',
      target: 'sc-domain:pad.example',
      state: 'at_risk',
    });
    const cases = [
      ['chat.question_asked', 'chat_thread', thread.id, 'Chats', { thread: thread.id }],
      ['pull_request.opened', 'placement', placement.id, 'Placements', { placement: placement.id }],
      ['issue_reply.prepared', 'task', task.id, 'Main', {}],
      ['search.manual_action', 'product', pad, 'ProductSearch', { product: 'pad' }],
      ['metric_source.at_risk', 'metric_source', source.id, 'ProductNumbers', { product: 'pad' }],
    ] as const;
    expect(new Set(cases.map(([event]) => event))).toEqual(new Set(unnamedNotices.map(({ event }) => event)));
    for (const [event, record_kind, record_id, screen, params] of cases) {
      const urgency = unnamedNotices.find((entry) => entry.event === event)?.urgency ?? 'needs_you';
      const { id } = await tell(['sam'], {
        event,
        urgency,
        record_kind,
        record_id,
        product_id: pad,
        params: { name: 'Pricing question', who: 'Supervisor', reason: 'timeout' },
        ends_at: ago(-day),
      });
      const notice = await read(id);
      expect(notice, event).toMatchObject({
        record: { id: record_id, is_gone: false },
        opens: { screen, params },
      });
      for (const text of Object.values(notice.text)) {
        expect(text, event).not.toBe('');
        expect(text, event).not.toMatch(/[{}]|undefined|null/);
      }
    }
  });
});

describe('notification.read_mark', () => {
  test('marks every channel of the caller, for the caller alone, and is not acting', async () => {
    const notice = await tell(['sam', 'lin']);
    const push = await deliver(notice.id, 'sam', { channel: 'push' });
    const before = (await app.as.viewer.ok('notification.list', {})).counts;
    const { marked, new: left } = await app.as.viewer.ok('notification.read_mark', {
      notification_ids: [notice.id, notice.id],
    });
    expect({ marked, left }).toEqual({ marked: 1, left: before.new - 1 });
    expect(await app.find('notification_deliveries', push.id)).toMatchObject({ opened_at: app.clock.now() });
    expect(await read(notice.id)).toMatchObject({
      is_new: false,
      opened_at: app.clock.now().toISOString(),
      state: 'sent',
    });
    expect((await read(notice.id, 'lin')).is_new).toBe(true);
    expect((await app.as.viewer.ok('notification.list', {})).counts.open).toEqual(before.open);
  });

  test('is new again after a nudge', async () => {
    const notice = await tell(['sam']);
    await app.as.viewer.ok('notification.read_mark', { notification_ids: [notice.id] });
    await deliver(notice.id, 'sam', { step: 'nudge', due_at: ago(-minute) });
    expect((await read(notice.id)).is_new).toBe(true);
  });

  test('marks all, and writes nothing when nothing is new', async () => {
    await tell(['sam']);
    await tell(['sam']);
    const { marked } = await app.as.viewer.ok('notification.read_mark', { all: true });
    expect(marked).toBeGreaterThanOrEqual(2);
    const events = (await app.events()).length;
    expect(await app.as.viewer.ok('notification.read_mark', { all: true })).toEqual({ marked: 0, new: 0 });
    expect((await app.events()).length).toBe(events);
  });

  test('refuses a notice that never reached the caller, and an unclear question', async () => {
    const mine = await tell(['sam']);
    const omars = await tell(['omar']);
    const refused = (input: object) => app.as.viewer.refused('notification.read_mark', input);
    expect(await refused({ notification_ids: [mine.id, omars.id] })).toMatchObject({ reason: 'not_found' });
    expect((await read(mine.id)).is_new).toBe(true);
    expect(await refused({})).toMatchObject({ reason: 'invalid' });
    expect(await refused({ all: true, notification_ids: [mine.id] })).toMatchObject({ reason: 'invalid' });
  });
});

const switchOf = async (event: string) => {
  const { switches } = await app.as.admin.ok('notification.pref_get', {});
  const found = switches.find((row) => row.event === event);
  if (found === undefined) throw new Error(`No switch of ${event}`);
  return found;
};

describe('notification.pref_get', () => {
  test('has each rule against each channel, as the urgency has it', async () => {
    const { switches } = await app.as.admin.ok('notification.pref_get', {});
    expect(switches.map(({ event }) => event)).toEqual(noticeRules.map(({ event }) => event));
    const fyi = switches.find(({ event }) => event === 'placement.live');
    expect(fyi?.channels).toMatchObject({
      push: { is_on: false, by_default: false, sends: 'never', is_locked: true },
      email: { is_on: true, by_default: true, sends: 'in_digest', is_locked: false, why_locked: null },
      in_app: { is_on: true, is_locked: false },
    });
  });

  test('says when the caller was last told, and how often in a week', async () => {
    const sent = async (age: number, to: Person = 'omar') => {
      const notice = await tell([], { event: 'experiment.read', urgency: 'fyi' });
      await deliver(notice.id, to, { sent_at: ago(age) });
      await deliver(notice.id, to, { sent_at: ago(age), channel: 'digest' });
    };
    await sent(10 * day);
    await sent(2 * day);
    await sent(day, 'lin');
    expect(await switchOf('experiment.read')).toMatchObject({
      last_sent_at: ago(2 * day).toISOString(),
      last_7_days: 1,
    });
  });
});

describe('notification.pref_set', () => {
  const set = (
    event: 'placement.live' | 'standing.paused',
    channel: 'push' | 'email' | 'in_app',
    is_on: boolean,
  ) => app.as.admin.ok('notification.pref_set', { event, channel, is_on });

  test('switches one channel of one event, for the caller alone', async () => {
    const off = await set('placement.live', 'email', false);
    expect(off.channels.email).toMatchObject({ is_on: false, by_default: true });
    const { switches } = await app.as.owner.ok('notification.pref_get', {});
    expect(switches.find(({ event }) => event === 'placement.live')?.channels.email.is_on).toBe(true);
    const events = (await app.events()).length;
    await set('placement.live', 'email', false);
    expect((await app.events()).length, 'the same again is no change').toBe(events);
    expect((await set('placement.live', 'email', true)).channels.email.is_on).toBe(true);
  });

  test('refuses a channel that the rule does not have', async () => {
    const input = { event: 'placement.live', channel: 'push', is_on: true } as const;
    expect(await app.as.admin.refused('notification.pref_set', input)).toMatchObject({
      reason: 'invalid',
      field: 'channel',
    });
  });

  test('keeps the last channel by which a stop reaches a person', async () => {
    const refused = (channel: 'push' | 'email' | 'in_app') =>
      app.as.admin.refused('notification.pref_set', { event: 'standing.paused', channel, is_on: false });
    await set('standing.paused', 'in_app', false);
    // No device takes a push, so the email is the last way.
    expect((await switchOf('standing.paused')).channels.email).toMatchObject({
      is_locked: true,
      why_locked: expect.stringContaining('last way'),
    });
    expect(await refused('email')).toMatchObject({ reason: 'invalid', field: 'channel' });
    await buildDevice(app.build, { identity_id: people.omar.identityId, push_on: true });
    expect((await app.as.admin.ok('notification.pref_get', {})).push_devices).toBe(1);
    await set('standing.paused', 'email', false);
    expect(await refused('push')).toMatchObject({ reason: 'invalid', field: 'channel' });
    await set('standing.paused', 'in_app', true);
    expect((await set('standing.paused', 'push', false)).channels.in_app.is_locked).toBe(true);
  });
});

describe('notification.pref_reset', () => {
  test('goes back to the rules, for the caller alone', async () => {
    const membership_id = people.dana.membershipId;
    await buildNotificationPref(app.build, { org_id, membership_id, event: 'insight.saved' });
    await app.as.admin.ok('notification.pref_set', {
      event: 'insight.saved',
      channel: 'email',
      is_on: false,
    });
    const { switches } = await app.as.admin.ok('notification.pref_reset', {});
    for (const { channels } of switches) {
      for (const channel of Object.values(channels)) expect(channel.is_on).toBe(channel.by_default);
    }
    const danas = (await app.as.owner.ok('notification.pref_get', {})).switches;
    expect(danas.find(({ event }) => event === 'insight.saved')?.channels.email.is_on).toBe(false);
    const events = (await app.events()).length;
    await app.as.admin.ok('notification.pref_reset', {});
    expect((await app.events()).length).toBe(events);
  });
});

describe('notification.schedule_get and schedule_set', () => {
  const get = () => app.as.admin.ok('notification.schedule_get', {});
  const set = (input: object) => app.as.admin.ok('notification.schedule_set', input);

  test('begins with the starting values, and says what comes next', async () => {
    // Tuesday 12 January 2027, 10:00 in Berlin, the zone of the organization.
    expect(await get()).toEqual({
      quiet_hours: null,
      time_zone: 'Europe/Berlin',
      time_zone_is_own: false,
      digest_on: true,
      digest_at: '07:00',
      digest_at_is_own: false,
      next_digest_at: '2027-01-13T06:00:00.000Z',
      review_day: 'monday',
      review_day_is_own: false,
      next_review_on: '2027-01-18',
      last_review: null,
    });
  });

  test('changes what is named and leaves the rest', async () => {
    await set({ quiet_hours: { from: '21:30', until: '07:15' }, time_zone: 'America/New_York' });
    const changed = await set({ digest_at: '06:30', review_day: 'tuesday' });
    expect(changed).toMatchObject({
      quiet_hours: { from: '21:30', until: '07:15' },
      time_zone: 'America/New_York',
      time_zone_is_own: true,
      digest_at: '06:30',
      digest_at_is_own: true,
      // 04:00 in New York, so both are still to come today.
      next_digest_at: '2027-01-12T11:30:00.000Z',
      review_day: 'tuesday',
      next_review_on: '2027-01-12',
    });
    const events = (await app.events()).length;
    await set({ digest_at: '06:30' });
    expect((await app.events()).length, 'the same again is no change').toBe(events);
    expect(await set({ digest_on: false })).toMatchObject({ digest_on: false, next_digest_at: null });
    const back = await set({
      quiet_hours: null,
      time_zone: null,
      digest_on: true,
      digest_at: null,
      review_day: null,
    });
    expect(back).toMatchObject({
      quiet_hours: null,
      time_zone: 'Europe/Berlin',
      digest_at: '07:00',
      review_day: 'monday',
    });
  });

  test('moves what waits to the new time, and never promises a second digest on one day', async () => {
    const lin = (input: object) => app.as.member.ok('notification.schedule_set', input);
    const waits = await tell([], { event: 'insight.saved', urgency: 'fyi' });
    const values = { channel: 'digest', sent_at: null, due_at: new Date('2027-01-13T06:00:00Z') };
    const row = await deliver(waits.id, 'lin', values);
    const omars = await deliver(waits.id, 'omar', values);
    const due = async (id = row.id) => (await app.find('notification_deliveries', id))?.due_at;
    const expectNext = async (answer: { next_digest_at: string | null }, at: string) => {
      expect(answer.next_digest_at).toBe(at);
      expect(await due()).toEqual(new Date(at));
    };
    // It is 10:00 in Berlin and nothing went out today, so the later time is still to come.
    await expectNext(await lin({ digest_at: '18:00' }), '2027-01-12T17:00:00.000Z');
    await expectNext(await lin({ digest_at: null }), '2027-01-13T06:00:00.000Z');
    await expectNext(await lin({ digest_at: '06:00' }), '2027-01-13T05:00:00.000Z');
    // Today's digest went out at 07:00.
    const told = await tell([], { event: 'insight.saved', urgency: 'fyi' });
    const at = new Date('2027-01-12T06:00:00Z');
    const sent = await deliver(told.id, 'lin', { channel: 'digest', due_at: at, sent_at: at });
    await expectNext(await lin({ digest_at: '18:00' }), '2027-01-13T17:00:00.000Z');
    expect((await app.as.member.ok('notification.schedule_get', {})).next_digest_at).toBe(
      '2027-01-13T17:00:00.000Z',
    );
    await expectNext(await lin({ time_zone: 'UTC' }), '2027-01-13T18:00:00.000Z');
    // Switched off, it stays where it is, and goes with the next one when the digest is on again.
    await lin({ digest_on: false, digest_at: '09:30' });
    expect(await due()).toEqual(new Date('2027-01-13T18:00:00Z'));
    await expectNext(await lin({ digest_on: true }), '2027-01-13T09:30:00.000Z');
    await lin({ digest_at: null, time_zone: null });
    expect(await due(sent.id), 'what went out stays').toEqual(at);
    expect(await due(omars.id), 'and so does another person’s').toEqual(values.due_at);
  });

  test('refuses what cannot be', async () => {
    const refused = (input: object) => app.as.admin.refused('notification.schedule_set', input);
    expect(await refused({})).toMatchObject({ reason: 'invalid' });
    expect(await refused({ quiet_hours: { from: '08:00', until: '08:00' } })).toMatchObject({
      field: 'quiet_hours',
    });
    expect(await refused({ time_zone: 'Mars/Base' })).toMatchObject({ field: 'time_zone' });
    expect(await refused({ digest_at: '25:00' })).toMatchObject({ reason: 'invalid' });
  });

  test('shows the last review that the person closed', async () => {
    const membership_id = people.omar.membershipId;
    await buildWeeklyReview(app.build, {
      org_id,
      membership_id,
      opened_at: ago(day),
      closed_at: ago(minute),
    });
    await buildWeeklyReview(app.build, {
      org_id,
      membership_id,
      week_start: '2027-01-11',
      opened_at: ago(0),
    });
    expect((await get()).last_review).toEqual({
      opened_at: ago(day).toISOString(),
      closed_at: ago(minute).toISOString(),
    });
  });
});

test('Tidewater has its own notices, switches and times', async () => {
  await buildEvent(app.build, { org_id: tidewater.id });
  expect(await app.other.ok('notification.list', {})).toMatchObject({
    items: [],
    counts: { new: 0, open: { stop: 0, needs_you: 0 } },
  });
  const pushDevices = async () => (await app.other.ok('notification.pref_get', {})).push_devices;
  const before = await pushDevices();
  await device('dana');
  expect(await pushDevices()).toBe(before);
});

describe('notification.snooze', () => {
  const nudges = (id: string) =>
    app.fakes.jobs.of('notify.nudge').filter(({ payload }) => payload.notification_id === id);
  const snooze = (notification_id: string, until?: string | null) =>
    app.as.member.ok('notification.snooze', {
      notification_id,
      ...(until === undefined ? {} : { until }),
    });

  test('leaves a stop until the morning of that day, and the thing stays as it is', async () => {
    const at = app.clock.now();
    const hook = await buildWebhook(app.build, { org_id, state: 'paused', failing_since: at, paused_at: at });
    const notice = await tell(['omar', 'sam'], { record_id: hook.id, next_nudge_at: ago(-minute) });
    // 07:00 in Berlin, the time of his digest.
    const until = '2027-01-14T06:00:00.000Z';
    const answer = await app.as.admin.ok('notification.snooze', {
      notification_id: notice.id,
      until: '2027-01-14',
    });
    expect(answer).toMatchObject({
      id: notice.id,
      state: 'snoozed',
      left: { by: { name: 'Omar Haddad' }, until, is_on: true },
      nudged: { next_at: null },
      can_leave: true,
      why_not_leave: null,
    });
    expect((await app.events()).at(-1)).toMatchObject({
      name: 'notice.snoozed',
      record_kind: 'notification',
      record_id: notice.id,
      state_before: 'sent',
      state_after: 'snoozed',
      params: { snoozed_by: people.omar.membershipId, snoozed_until: until },
    });
    expect(await app.find('webhooks', hook.id)).toMatchObject({ state: 'paused' });
    expect((await read(notice.id)).left).toMatchObject({ by: { name: 'Omar Haddad' }, is_on: true });
  });

  test('takes another day, by whoever says it last, and names the agent too', async () => {
    const notice = await paused(['lin', 'dana'], { state: 'escalated' });
    await snooze(notice.id, inDays(2));
    const events = (await app.events()).length;
    await snooze(notice.id, inDays(2));
    expect((await app.events()).length, 'the same day is no change').toBe(events);
    const answer = await app.agent.operate.ok('notification.snooze', {
      notification_id: notice.id,
      until: inDays(5),
    });
    expect(answer.left).toMatchObject({ by: { name: 'Dana Reyes', via: expect.any(String) }, is_on: true });
    expect((await app.events()).at(-1)).toMatchObject({ name: 'notice.snoozed', state_before: 'snoozed' });
    expect(await app.find('notifications', notice.id)).toMatchObject({
      snoozed_by: people.dana.membershipId,
      snoozed_via_login_id: expect.any(String),
    });
  });

  test('ends with no date: the job of the date runs now', async () => {
    const notice = await paused(['lin']);
    await snooze(notice.id, inDays(3));
    const ended = await snooze(notice.id);
    expect(ended.left).toMatchObject({ until: app.clock.now().toISOString(), is_on: false });
    expect(nudges(notice.id)).toMatchObject([{ payload: { org_id, notification_id: notice.id } }]);
    const events = (await app.events()).length;
    await snooze(notice.id, null);
    expect((await app.events()).length, 'it has ended already').toBe(events);
    expect(nudges(notice.id)).toHaveLength(1);
  });

  test('refuses a day that is over or too far, and takes the last one', async () => {
    const notice = await paused(['lin']);
    const refused = (until?: string) =>
      app.as.member.refused('notification.snooze', { notification_id: notice.id, until });
    // It is 10:00 in Berlin, so the morning of today is over.
    for (const until of [inDays(-1), inDays(0), inDays(29)]) {
      expect(await refused(until), until).toMatchObject({ reason: 'invalid', field: 'until' });
    }
    expect(await refused(), 'nothing to end').toMatchObject({ reason: 'state' });
    expect((await snooze(notice.id, inDays(28))).state).toBe('snoozed');
  });

  test('never passes 28 days, where the digest of the last day is later than now', async () => {
    const notice = await paused(['lin']);
    await app.as.member.ok('notification.schedule_set', { digest_at: '20:00' });
    expect((await snooze(notice.id, inDays(28))).left?.until).toBe(ago(-28 * day).toISOString());
    await app.as.member.ok('notification.schedule_set', { digest_at: null });
  });

  test('refuses a notice that asks for nothing, that has ended, or that is not there', async () => {
    const refused = (notification_id: string) =>
      app.as.owner.refused('notification.snooze', { notification_id, until: inDays(2) });
    const fyi = await tell(['dana'], { event: 'budget.warned', urgency: 'fyi' });
    expect(await refused(fyi.id)).toMatchObject({ reason: 'state' });
    const acted = await tell(['dana'], { state: 'acted', acted_at: app.clock.now() });
    expect(await refused(acted.id)).toMatchObject({ reason: 'state' });
    expect(await refused(missing)).toMatchObject({ reason: 'not_found' });
    expect(
      await app.platformAgent('supervisor').call('notification.snooze', { notification_id: fyi.id }),
    ).toMatchObject({ status: 'refused' });
  });

  test('is for whoever may act on the thing, and for nobody else', async () => {
    const until = inDays(2);
    const may = async (who: 'member' | 'admin' | 'owner', id: string) => {
      const answer = await app.as[who].call('notification.snooze', { notification_id: id, until });
      if (answer.status === 'refused') expect(answer.refusal.reason).toBe('role');
      return answer.status === 'ok';
    };
    // A webhook is resumed by an admin, also one that belongs to a member.
    const hook = await tell(['lin'], { belongs_to: people.lin.membershipId });
    expect((await read(hook.id, 'lin')).can_leave).toBe(false);
    expect(await may('member', hook.id)).toBe(false);
    expect(await may('admin', hook.id), 'it did not reach him, and he may act').toBe(true);

    const connection = await buildConnection(app.build, { org_id });
    const mailbox = await buildMailbox(app.build, {
      org_id,
      owner_member_id: people.lin.membershipId,
      connection_id: connection.id,
    });
    const itself = () =>
      tell(['lin'], { event: 'mailbox.paused_itself', record_kind: 'mailbox', record_id: mailbox.id });
    const own = await itself();
    expect(await may('admin', own.id), 'an admin resumes no mailbox of another').toBe(false);
    expect(await may('member', own.id)).toBe(true);
    expect(await may('owner', own.id)).toBe(true);
  });

  test('is for those who may call the operation that ends the notice', async () => {
    const connection = await buildConnection(app.build, { org_id });
    const session = await buildBrowserSession(app.build, { org_id });
    const mailbox = async (state: string) =>
      buildMailbox(app.build, {
        org_id,
        owner_member_id: people.lin.membershipId,
        connection_id: (
          await buildConnection(app.build, { org_id, provider: 'gmail', kind: 'mail', state: 'healthy' })
        ).id,
        last_synced_at: app.clock.now(),
        state,
        ...(state === 'paused_itself' ? { paused_at: ago(0) } : {}),
      });
    const handoff = await buildHandoff(app.build, { org_id, session_id: session.id });
    const stopped = await mailbox('paused_itself');
    const sequence = await buildSequence(app.build, {
      org_id,
      product_id: pad,
      state: 'paused_itself',
      mailbox_id: stopped.id,
      approval_id: (await buildApproval(app.build, { org_id, product_id: pad })).id,
    });
    const lost = await mailbox('reconnect_needed');
    const hook = await buildWebhook(app.build, { org_id });
    const reconnect = ['connection.reconnect', { connection_id: connection.id }] as const;
    const cases = [
      ['connection.lost', 'connection', connection.id, ...reconnect],
      ['mailbox.access_lost', 'mailbox', lost.id, ...reconnect],
      ['mailbox.paused_itself', 'mailbox', stopped.id, 'outreach.mailbox_resume', { mailbox_id: stopped.id }],
      [
        'sequence.paused_itself',
        'sequence',
        sequence.id,
        'outreach.sequence_resume',
        { sequence_id: sequence.id },
      ],
      ['webhook.paused_itself', 'webhook', hook.id, 'event.webhook_resume', { webhook_id: hook.id }],
      ['handoff.opened', 'handoff', handoff.id, 'browser.handoff_take', { handoff_id: handoff.id }],
      ['handoff.lapsed', 'task', missing, 'browser.handoff_take', { handoff_id: handoff.id }],
      ['pause.started', 'feature_switch', missing, 'org.outbound_resume', {}],
    ] as const;
    const rule = (approver_rule: string) =>
      app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
        trx.updateTable('org_settings').set({ approver_rule }).where('org_id', '=', org_id).execute(),
      );
    await rule('admins');
    try {
      for (const [event, record_kind, record_id, operation, input] of cases) {
        // It belongs to Lin, which gives a member no more than the role has.
        const notice = await tell(['lin'], {
          event,
          record_kind,
          record_id,
          belongs_to: people.lin.membershipId,
        });
        const mayBy = async (as: 'member' | 'admin' | 'owner', name: typeof operation, given: object) => {
          const answer = await app.as[as].call(name, given as never);
          return !(answer.status === 'refused' && answer.refusal.reason === 'role');
        };
        const seen: Record<string, boolean> = {};
        for (const as of ['member', 'admin', 'owner'] as const) {
          const left = await app.as[as].call('notification.snooze', {
            notification_id: notice.id,
            until: inDays(2),
          });
          if (left.status === 'refused') expect(left.refusal.reason, event).toBe('role');
          seen[as] = left.status === 'ok';
          expect(seen[as], `${event} by the ${as}`).toBe(await mayBy(as, operation, input));
        }
        expect(seen.owner, event).toBe(true);
      }
    } finally {
      await rule('any_member');
    }
  });

  test('asks the approver rule for what a yes ends', async () => {
    const rule = (approver_rule: string) =>
      app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
        trx.updateTable('org_settings').set({ approver_rule }).where('org_id', '=', org_id).execute(),
      );
    const of = { org_id, product_id: pad };
    const connection = await buildConnection(app.build, { org_id });
    const mailbox = await buildMailbox(app.build, {
      org_id,
      owner_member_id: people.lin.membershipId,
      connection_id: connection.id,
    });
    const lead = await buildLead(app.build, of);
    const standing = (await standingOf({})).id;
    const thread = (await buildMailThread(app.build, { org_id, lead_id: lead.id, mailbox_id: mailbox.id }))
      .id;
    const approval = (await buildApproval(app.build, { ...of, mailbox_id: mailbox.id })).id;
    const cases = [
      ['standing.paused', 'standing_approval', standing, false],
      ['standing.proposed', 'standing_approval', standing, false],
      ['standing.ending_soon', 'standing_approval', standing, false],
      ['approval.requested', 'approval', approval, true],
      ['thread.reply_sorted', 'mail_thread', thread, true],
      ['thread.needs_reading', 'mail_thread', thread, true],
      ['lesson.proposed', 'org_lesson', (await buildOrgLesson(app.build, { org_id })).id, false],
    ] as const;
    try {
      for (const [event, record_kind, record_id, isLins] of cases) {
        const { id } = await tell(['lin', 'omar'], { event, record_kind, record_id, urgency: 'needs_you' });
        const seen = async () => [(await read(id, 'lin')).can_leave, (await read(id, 'omar')).can_leave];
        await rule('any_member');
        expect(await seen(), event).toEqual([true, true]);
        await rule('admins');
        expect(await seen(), event).toEqual([false, true]);
        await rule('account_owner');
        expect(await seen(), event).toEqual([isLins, !isLins]);
      }
    } finally {
      await rule('any_member');
    }
  });

  test('follows the approver rule in force', async () => {
    const rule = (approver_rule: string) =>
      app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
        trx.updateTable('org_settings').set({ approver_rule }).where('org_id', '=', org_id).execute(),
      );
    const connection = await buildConnection(app.build, { org_id });
    const mailbox = await buildMailbox(app.build, {
      org_id,
      owner_member_id: people.lin.membershipId,
      connection_id: connection.id,
    });
    const of = { org_id, product_id: (await buildProduct(app.build, { org_id })).id };
    const values = { event: 'standing.paused', record_kind: 'standing_approval' };
    const hers = await buildStandingApproval(app.build, {
      ...of,
      venue_id: venue,
      kind: 'email_first',
      mailbox_id: mailbox.id,
    });
    const general = await buildStandingApproval(app.build, { ...of, venue_id: venue });
    const ofHers = await tell(['lin', 'omar'], { ...values, record_id: hers.id });
    const ofAll = await tell(['lin', 'omar'], { ...values, record_id: general.id });
    const seen = async (as: Person) => [
      (await read(ofHers.id, as)).can_leave,
      (await read(ofAll.id, as)).can_leave,
    ];
    try {
      await rule('any_member');
      expect([await seen('lin'), await seen('omar')]).toEqual([
        [true, true],
        [true, true],
      ]);
      await rule('admins');
      expect([await seen('lin'), await seen('omar')]).toEqual([
        [false, false],
        [true, true],
      ]);
      await rule('account_owner');
      expect([await seen('lin'), await seen('omar')]).toEqual([
        [true, false],
        [false, true],
      ]);
      expect(
        await app.as.admin.refused('notification.snooze', { notification_id: ofHers.id, until: inDays(2) }),
      ).toMatchObject({ reason: 'role', needs: 'account owner' });
    } finally {
      await rule('any_member');
    }
  });
});

describe('leftUntilOf, for the other screens', () => {
  const leftOf = (ids: string[]) =>
    app.owner.transaction({ kind: 'job', app: 'app', orgId: org_id }, (trx) =>
      leftUntilOf({ trx, orgId: org_id, now: app.clock.now() } as ReadContext, 'webhook', ids),
    );

  test('says who left the thing and until when, and nothing once that is over', async () => {
    const until = ago(-2 * day);
    const values = { snoozed_by: people.lin.membershipId, state: 'snoozed' };
    const [left, over, open] = [
      await tell(['lin'], { ...values, snoozed_until: until }),
      await tell(['lin'], { ...values, snoozed_until: ago(minute) }),
      await tell(['lin']),
    ];
    const found = await leftOf([left.record_id, over.record_id, open.record_id]);
    expect([...found.keys()]).toEqual([left.record_id]);
    expect(found.get(left.record_id)).toMatchObject({
      notification_id: left.id,
      by: { name: 'Lin Wei' },
      until,
    });
    expect((await leftOf([])).size).toBe(0);
  });
});

describe('the devices', () => {
  const list = async (as: 'owner' | 'admin' | 'member' | 'viewer' = 'member') =>
    (await app.as[as].ok('notification.device_list', { limit: 200 })).items;
  const register = (input: object, as: 'owner' | 'admin' | 'member' | 'viewer' = 'member') =>
    app.as[as].ok('notification.device_register', {
      kind: 'ios',
      name: 'A phone',
      push_address: token(),
      ...input,
    });
  const web = {
    kind: 'web',
    name: 'Firefox on Linux',
    push_address: 'https://updates.push.services.mozilla.com/wpush/v2/abc',
    // The browser of the example in RFC 8291.
    web_push_keys: {
      p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
      auth: 'BTBZMqHH6r4Tts7J_aSIgg',
    },
  };

  test('a phone is registered on the session, and its address is never shown', async () => {
    const push_address = token();
    const made = await register({ name: "Lin's phone", push_address });
    expect(made).toEqual({
      id: expect.any(String),
      kind: 'ios',
      name: "Lin's phone",
      push_on: true,
      last_push_at: null,
      last_seen_at: app.clock.now().toISOString(),
      registered_at: app.clock.now().toISOString(),
      is_this_one: true,
    });
    expect(await app.find('devices', made.id)).toMatchObject({
      identity_id: people.lin.identityId,
      push_address,
    });
    const written = JSON.stringify([await list(), await app.audit('notification.device_register')]);
    expect(written).not.toContain(push_address);
    const stored = await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx.selectFrom('idempotency_keys').selectAll().execute(),
    );
    expect(stored).not.toHaveLength(0);
    expect(JSON.stringify(stored)).not.toContain(push_address);
  });

  test('registering again is no second device, and says when the device refuses push', async () => {
    const push_address = token();
    const made = await register({ push_address });
    const events = (await app.events()).length;
    const again = await register({ push_address });
    expect(again.id).toBe(made.id);
    expect((await app.events()).length, 'being seen is no change').toBe(events);
    const off = await register({ push_address, push_on: false });
    expect(off).toMatchObject({ id: made.id, push_on: false });
    expect((await app.events()).length).toBe(events + 1);
  });

  test('a new token of the same phone takes the place of the old one', async () => {
    const old = await register({});
    const fresh = await register({});
    const ids = (await list()).map(({ id }) => id);
    expect(ids).toContain(fresh.id);
    expect(ids).not.toContain(old.id);
  });

  test('a phone belongs to whoever signed in on it last', async () => {
    const push_address = token();
    const lin = await register({ push_address });
    const sam = await register({ push_address }, 'viewer');
    expect(sam.id).not.toBe(lin.id);
    expect((await list()).map(({ id }) => id)).not.toContain(lin.id);
  });

  test('a browser is registered with its keys', async () => {
    const made = await register(web, 'admin');
    expect(made).toMatchObject({ kind: 'web', name: 'Firefox on Linux', push_on: true });
    expect((await app.find('devices', made.id))?.web_push_keys).toEqual(web.web_push_keys);
    const events = (await app.events()).length;
    await register(web, 'admin');
    expect((await app.events()).length).toBe(events);
  });

  test('refuses what no push can reach', async () => {
    const refused = (input: object) =>
      app.as.member.refused('notification.device_register', {
        kind: 'android',
        name: 'A phone',
        push_address: token(),
        ...input,
      });
    const { web_push_keys, ...bare } = web;
    const cases: [object, string][] = [
      [{ push_address: 'https://example.com' }, 'push_address'],
      [{ web_push_keys }, 'web_push_keys'],
      [bare, 'web_push_keys'],
      [{ ...web, web_push_keys: { ...web_push_keys, auth: 'c2hvcnQ' } }, 'web_push_keys'],
      [{ ...web, web_push_keys: { ...web_push_keys, p256dh: web_push_keys.auth } }, 'web_push_keys'],
      [{ ...web, push_address: 'https://10.0.0.1/push' }, 'push_address'],
      [{ ...web, push_address: 'https://fcm.googleapis.com.evil.dev/x' }, 'push_address'],
      [{ ...web, push_address: 'http://fcm.googleapis.com/x' }, 'push_address'],
    ];
    for (const [input, field] of cases) {
      expect(await refused(input), JSON.stringify(input)).toMatchObject({ reason: 'invalid', field });
    }
  });

  test('are listed for their person alone, over the pages', async () => {
    const mine: string[] = [];
    for (let n = 0; n < 3; n += 1) {
      mine.unshift((await device('omar', { created_at: ago((3 - n) * minute) })).id);
    }
    const lins = await device('lin');
    const all = (await list('admin')).map(({ id }) => id);
    expect(all.filter((id) => mine.includes(id))).toEqual(mine);
    expect(all).not.toContain(lins.id);
    const first = await app.as.admin.ok('notification.device_list', { limit: 2 });
    const second = await app.as.admin.ok('notification.device_list', {
      limit: 200,
      cursor: first.next_cursor ?? '',
    });
    expect([...first.items, ...second.items].map(({ id }) => id)).toEqual(all);
  });

  test('one is removed by its person alone', async () => {
    const made = await device('omar');
    const input = { device_id: made.id };
    expect(await app.as.owner.refused('notification.device_remove', input)).toMatchObject({
      reason: 'not_found',
    });
    expect(await app.as.admin.ok('notification.device_remove', input)).toEqual({ ...input, removed: true });
    expect(await app.find('devices', made.id)).toBeUndefined();
    expect(await app.as.admin.refused('notification.device_remove', input)).toMatchObject({
      reason: 'not_found',
    });
  });

  test('a test goes to those that take a push, and needs one', async () => {
    for (const { id } of await list('viewer')) {
      await app.as.viewer.ok('notification.device_remove', { device_id: id });
    }
    await device('sam', { push_on: false });
    expect(await app.as.viewer.refused('notification.test_send', {})).toMatchObject({
      reason: 'state',
      next: {
        text: expect.stringContaining('Email alerts do not need a registered device'),
        operation: 'notification.device_register',
      },
    });
    const phone = await device('sam', { name: "Sam's phone" });
    expect(await app.as.viewer.ok('notification.test_send', {})).toEqual({
      devices: [{ id: phone.id, name: "Sam's phone" }],
    });
    const job = app.fakes.jobs.of('notify.send').at(-1);
    expect(job?.payload).toEqual({ org_id, membership_id: people.sam.membershipId });
  });
});

describe('notification.rule_list', () => {
  test('has the row of each event, and what each urgency does', async () => {
    const { urgencies, rules } = await app.as.viewer.ok('notification.rule_list', {});
    expect(urgencies.map(({ urgency }) => urgency)).toEqual(['stop', 'needs_you', 'fyi']);
    expect(urgencies[0]).toEqual({
      urgency: 'stop',
      chip: 'Stop',
      when: 'Work has stopped, or will within 2 days (48 hours)',
      sends: { in_app: 'at_once', push: 'at_once', email: 'at_once' },
      held_by_quiet_hours: false,
      can_be_left: true,
    });
    expect(rules.map(({ event }) => event)).toEqual(noticeRules.map(({ event }) => event));
    expect(rules.find(({ event }) => event === 'handoff.opened')).toEqual({
      event: 'handoff.opened',
      urgency: 'stop',
      channels: ['in_app', 'push', 'email'],
      when: null,
      nudges: { after_minutes: [5, 20], every_minutes: 1440, before_end_minutes: null },
      reaches: 'record_owner',
      backup_person_after_minutes: 240,
      owners_after_minutes: 1440,
    });
  });
});

describe('notification.delivery_list', () => {
  const list = (as: 'owner' | 'admin' | 'member' | 'viewer', input: object) =>
    app.as[as].ok('notification.delivery_list', { limit: 200, ...input });

  test("is the caller's own, or everyone's for an admin", async () => {
    const at = app.clock.now();
    const notice = await tell(['sam', 'lin'], {
      state: 'acted',
      acted_at: at,
      acted_by: people.dana.membershipId,
    });
    const of = { notification_id: notice.id };
    const names = async (as: 'admin' | 'member', input: object = {}) =>
      (await list(as, { ...of, ...input })).items.map(({ to }) => to.name).sort();
    expect(await names('member')).toEqual(['Lin Wei']);
    expect(await names('admin')).toEqual(
      ['Lin Wei', 'Sam Okafor'].map((name) => expect.stringContaining(name.slice(0, 3))),
    );
    expect(await names('admin', { membership_id: people.lin.membershipId })).toEqual(['Lin Wei']);
    expect(await names('member', { membership_id: people.lin.membershipId })).toEqual(['Lin Wei']);
    expect(
      await app.as.member.refused('notification.delivery_list', { membership_id: people.sam.membershipId }),
    ).toMatchObject({ reason: 'role', needs: 'admin' });
    expect(
      await app.as.admin.refused('notification.delivery_list', { membership_id: missing }),
    ).toMatchObject({ reason: 'not_found' });
    const [row] = (await list('member', of)).items;
    expect(row).toMatchObject({
      notice: {
        id: notice.id,
        event: 'webhook.paused_itself',
        state: 'acted',
        acted: { by: { name: 'Dana Reyes' }, at: at.toISOString() },
        text: { subject: 'Your webhook paused itself' },
        opens: { screen: 'Data' },
      },
      channel: 'in_app',
      step: 'first',
      state: 'sent',
      sent_at: at.toISOString(),
      opened_at: null,
      why_not: null,
    });
  });

  test('says what became of each send, and leaves out what never went', async () => {
    const notice = await tell([]);
    const row = async (values: object) => (await deliver(notice.id, 'lin', values)).id;
    const nudge = await row({ step: 'nudge', due_at: ago(minute), opened_at: ago(0) });
    const waiting = await row({ channel: 'push', sent_at: null, due_at: ago(-minute) });
    const dropped = await row({
      channel: 'email',
      sent_at: null,
      failed_reason: 'ended',
      due_at: ago(2 * minute),
    });
    const failed = await row({
      channel: 'push',
      sent_at: null,
      failed_reason: 'no_device',
      due_at: ago(3 * minute),
    });
    const bounced = await row({ channel: 'email', failed_reason: 'hard_bounce', due_at: ago(4 * minute) });
    const of = { notification_id: notice.id };
    const ids = async (input: object) =>
      (await list('member', { ...of, ...input })).items.map(({ id }) => id);
    const { items } = await list('member', of);
    expect(items.map(({ id }) => id)).toEqual([nudge, failed, bounced]);
    expect(items).toMatchObject([
      { step: 'nudge', state: 'sent', opened_at: ago(0).toISOString() },
      { state: 'failed', why_not: 'No device of the person takes a push.' },
      { state: 'failed', why_not: 'The address does not exist.' },
    ]);
    expect(await ids({ states: ['waiting'] })).toEqual([waiting]);
    const [gone] = (await list('member', { ...of, states: ['dropped'] })).items;
    expect(gone).toMatchObject({ id: dropped, state: 'dropped', why_not: expect.stringContaining('ended') });
    expect(await ids({ channels: ['email'] })).toEqual([bounced]);
  });

  test('filters by urgency and product, and turns the page', async () => {
    const product_id = (await buildProduct(app.build, { org_id })).id;
    const stop = await tell(['lin', 'sam'], { product_id });
    const fyi = await tell(['lin'], { product_id, event: 'budget.warned', urgency: 'fyi' });
    const of = { product_id };
    const notices = async (input: object) =>
      (await list('admin', { ...of, ...input })).items.map(({ notice }) => notice.id);
    expect((await notices({})).sort()).toEqual([stop.id, stop.id, fyi.id].sort());
    expect(await notices({ urgencies: ['fyi'] })).toEqual([fyi.id]);
    const first = await list('admin', { ...of, limit: 2 });
    const second = await list('admin', { ...of, limit: 2, cursor: first.next_cursor });
    expect(second.next_cursor).toBeNull();
    expect(new Set([...first.items, ...second.items].map(({ id }) => id)).size).toBe(3);
  });

  test('is of people: an agent of the platform has none', async () => {
    const answer = await app.platformAgent('supervisor').call('notification.delivery_list', {});
    expect(answer.status).toBe('refused');
  });
});
