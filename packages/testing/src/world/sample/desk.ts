/**
 * What a person sees and is told: chats, notices with what was sent, their times and their phones, the weekly
 * reviews, budgets, settings, how long each product runs alone, and what an integration set up. Chapters 05, 14
 * and 28, the screens Chats, Notifications, WeeklyReview, Control, Settings and Data.
 */
import { buildApiToken } from '../../builders/access.ts';
import {
  buildAgentNote,
  buildBudget,
  buildChatMessage,
  buildChatThread,
} from '../../builders/knowledge_agents.ts';
import {
  buildExportSchedule,
  buildQueryRun,
  buildSavedQuery,
  buildTraceDestination,
  buildWebhook,
  buildWebhookDelivery,
} from '../../builders/mcp_events_platform.ts';
import {
  buildDevice,
  buildGuiPrefs,
  buildInvitation,
  buildNotification,
  buildNotificationDelivery,
  buildNotificationPref,
  buildNotificationSchedule,
  buildWeeklyReview,
} from '../../builders/tenancy.ts';
import { fixedId } from '../../ids.ts';
import { codonic, loginIdOf, people } from '../index.ts';
import {
  accounts,
  agents,
  approvals,
  campaigns,
  connections,
  drafts,
  facts,
  handoffs,
  insights,
  lessons,
  mailboxes,
  mailThreads,
  notifications,
  products,
  standing,
  tasks,
  threads,
  webhooks,
} from './ids.ts';
import type { Kit } from './kit.ts';
import type { Places } from './venues.ts';

const org_id = codonic.id;
const { dana, omar, lin } = people;
type Person = (typeof people)[keyof typeof people];

const membershipOf = (identityId: string): string | null =>
  Object.values(people).find((one) => one.identityId === identityId)?.membershipId ?? null;

type Said = readonly [
  author: 'person' | 'agent' | 'system',
  body: string,
  minutes: number,
  refs?: readonly { readonly kind: string; readonly id: string }[],
];

export async function writeThread(
  kit: Kit,
  thread: Parameters<typeof buildChatThread>[1] & { readonly id: string },
  began: Date,
  said: readonly Said[],
): Promise<void> {
  const at = (minutes: number) =>
    new Date(Math.min(began.getTime() + minutes * 60_000, kit.now.getTime() - 30_000));
  const last = said.at(-1)?.[2] ?? 0;
  await buildChatThread(kit, { ...thread, created_at: began, last_message_at: at(last) });
  for (const [author, body, minutes, refs = []] of said) {
    await buildChatMessage(kit, {
      org_id: thread.org_id,
      thread_id: thread.id,
      owner_identity_id: thread.owner_identity_id,
      is_shared: thread.is_shared ?? false,
      author,
      body,
      refs: refs as never,
      ...(author === 'person' ? { sent_by: membershipOf(thread.owner_identity_id) } : {}),
      ...(author === 'agent' ? { agent_id: thread.agent_id ?? null } : {}),
      created_at: at(minutes),
    } as Parameters<typeof buildChatMessage>[1]);
  }
}

export async function seedChats(kit: Kit): Promise<void> {
  const { moment } = kit;
  const mrfix = { product_id: products.mrfix, agent_id: agents.mrfix, agent_type: 'supervisor' } as const;
  const write = async (
    key: keyof typeof threads,
    owner: Person,
    values: Partial<Parameters<typeof buildChatThread>[1]>,
    began: Date,
    said: readonly Said[],
  ) =>
    writeThread(
      kit,
      { id: threads[key], org_id, owner_identity_id: owner.identityId, agent_type: 'supervisor', ...values },
      began,
      said,
    );
  await write(
    'clash_dispute',
    dana,
    {
      ...mrfix,
      title: 'Is the price per seat public?',
      opened_by_agent: true,
      subject: 'fact:price',
      anchor_kind: 'fact',
      anchor_id: facts.price,
    },
    moment(0, '07:37'),
    [
      [
        'agent',
        'In two forum threads someone asks what MrFix costs for each seat. Your site has no pricing page, and the sales deck you uploaded gives a figure. I do not carry a number from a deck to a public place without asking you.',
        0,
        [{ kind: 'draft', id: drafts.forum_price }],
      ],
      [
        'person',
        'No, it is not public. Say “pricing on request” and offer a short call. Never quote a number, not even a range.',
        67,
      ],
      [
        'agent',
        'Understood. I proposed the fact and the phrase, and only you can confirm them. Both replies have a second version. Nothing was sent: they are yours to post.',
        67,
        [
          { kind: 'fact', id: facts.price },
          { kind: 'draft', id: drafts.forum_price },
        ],
      ],
    ],
  );
  await write(
    'plan_qa',
    dana,
    { ...mrfix, title: 'Why the door tag example?', anchor_kind: 'draft', anchor_id: drafts.linkedin_post },
    moment(0, '05:20'),
    [
      ['person', 'Why the door tag example, and not one with a beam?', 0],
      [
        'agent',
        'It is a finding that the fact sheet holds, and a reader without an engineer beside them sees at once why it matters.',
        1,
        [{ kind: 'fact', id: facts.checks_across }],
      ],
    ],
  );
  await write(
    'nordic_timing',
    omar,
    {
      ...mrfix,
      title: 'When does the second wave leave?',
      anchor_kind: 'campaign',
      anchor_id: campaigns.nordic,
    },
    moment(1, '15:10'),
    [
      ['person', 'When does the second wave leave?', 0],
      [
        'agent',
        'When somebody says yes to it. It waits in Approvals, with the text of every first email.',
        1,
      ],
    ],
  );
  await write(
    'pad_reviews',
    lin,
    {
      product_id: products.pad,
      agent_id: agents.pad,
      title: 'Which short description goes into experiment B',
    },
    moment(1, '10:12'),
    [
      ['person', 'Which short description goes into experiment B?', 0],
      ['agent', 'The one that says “pressure-sensitive” and “Free”. The current one names neither.', 1],
    ],
  );
  await write(
    'orchestrator_budget',
    dana,
    {
      agent_type: 'orchestrator',
      agent_id: agents.orchestrator,
      title: 'January’s budget, split by product',
    },
    moment(8, '08:30'),
    [
      ['person', 'How is the budget of January split?', 0],
      ['agent', 'hopsesh gets more this month, for the launch. MrFix keeps the largest part.', 1],
      ['system', 'The thread was summarised. It goes on from here.', 2],
    ],
  );
  await write(
    'shared_launch',
    lin,
    {
      product_id: products.hopsesh,
      agent_id: agents.hopsesh,
      is_shared: true,
      title: 'If they ask about Windows on Thursday',
      summary: 'What to say about Windows in the launch thread.',
    },
    moment(1, '09:40'),
    [
      ['person', 'If they ask about Windows on Thursday, what do we say?', 0],
      ['agent', 'Say it is tested on two systems until your own run is in.', 1],
    ],
  );
  await write(
    'archived',
    dana,
    {
      product_id: products.hopsesh,
      agent_id: agents.hopsesh,
      title: 'Recording the demo for the README',
      archived_at: moment(5, '10:00'),
    },
    moment(10, '09:00'),
    [
      ['person', 'What should the demo show in twenty seconds?', 0],
      ['agent', 'One session that begins on a laptop and goes on in another terminal.', 1],
    ],
  );
  await write(
    'lin_private',
    lin,
    { product_id: products.pad, agent_id: agents.pad, title: 'Left-handed layout' },
    moment(6, '13:00'),
    [
      ['person', 'How many people asked for a left-handed layout?', 0],
      ['agent', 'Three reviews in this window, all on Google Play.', 1],
    ],
  );
  const note = (agent_id: string, n: number, body: string, days: number, values = {}) =>
    buildAgentNote(kit, {
      org_id,
      agent_id,
      note_id: fixedId('agent_note', `${agent_id} ${n}`),
      body,
      created_at: moment(days, '10:44'),
      ...values,
    });
  await note(
    agents.mrfix,
    1,
    'The price per seat is not public. In public text say “pricing on request” and offer a short call.',
    0,
    { source: 'chat', source_thread_id: threads.clash_dispute, written_by: dana.membershipId },
  );
  await note(agents.mrfix, 2, 'Dana posts in forums herself, on weekday mornings.', 21);
  await note(agents.pad, 1, 'Lin answers in r/ipad with her own account.', 14, {
    source: 'person',
    written_by: lin.membershipId,
  });
  await note(agents.hopsesh, 1, 'The launch day belongs to the thread on Hacker News.', 4);
  await note(agents.pad, 2, 'Old: ask before each reply to a review.', 40, {
    removed_at: moment(8, '09:10'),
    removed_by: dana.membershipId,
  });
}

/** One notice, with what was sent of it: to whom, by which way, when, and whether it was opened. */
export async function seedNotices(kit: Kit): Promise<void> {
  const { moment, ahead } = kit;
  interface Notice {
    readonly key: string;
    readonly event: string;
    readonly record: readonly [kind: string, id: string];
    readonly product_id?: string;
    readonly urgency: 'stop' | 'needs_you' | 'fyi';
    readonly at: Date;
    readonly params: Record<string, unknown>;
    readonly to?: readonly Person[];
    readonly opened?: boolean;
    readonly values?: Partial<Parameters<typeof buildNotification>[1]>;
    readonly nudged?: readonly Date[];
    readonly backup?: readonly [Person, Date];
  }
  const tell = async (given: Notice) => {
    const id =
      (notifications as Readonly<Record<string, string>>)[given.key] ?? fixedId('notification', given.key);
    const { to = [dana], opened = false, nudged = [], backup } = given;
    await buildNotification(kit, {
      id,
      org_id,
      event: given.event,
      record_kind: given.record[0],
      record_id: given.record[1],
      product_id: given.product_id ?? null,
      urgency: given.urgency,
      belongs_to: to[0]?.membershipId ?? null,
      params: given.params as never,
      nudge_count: nudged.length,
      created_at: given.at,
      ...given.values,
    });
    const send = async (
      who: Person,
      channel: 'in_app' | 'push' | 'email' | 'digest',
      step: 'first' | 'nudge' | 'escalation',
      at: Date,
      isOpened: boolean,
    ) =>
      buildNotificationDelivery(kit, {
        org_id,
        notification_id: id,
        membership_id: who.membershipId,
        channel,
        step,
        due_at: at,
        sent_at: at,
        ...(isOpened
          ? { opened_at: new Date(Math.min(at.getTime() + 480_000, kit.now.getTime() - 1_000)) }
          : {}),
        ...(channel === 'in_app' ? {} : { provider_message_id: `m-${given.key}-${channel}-${step}` }),
        created_at: at,
      });
    for (const who of to) {
      await send(who, 'in_app', 'first', given.at, opened);
      if (given.urgency === 'fyi') await send(who, 'digest', 'first', given.at, opened);
      else await send(who, 'push', 'first', given.at, opened);
      if (given.urgency === 'stop') await send(who, 'email', 'first', given.at, false);
    }
    for (const at of nudged) {
      const [who] = to;
      if (who === undefined) continue;
      await send(who, 'in_app', 'nudge', at, false);
      await send(who, 'push', 'nudge', at, false);
    }
    if (backup !== undefined) await send(backup[0], 'email', 'escalation', backup[1], false);
  };

  await tell({
    key: 'handoff',
    event: 'handoff.opened',
    record: ['handoff', handoffs.sms_code],
    product_id: products.pad,
    urgency: 'stop',
    at: moment(0, '08:40'),
    params: { place: 'Google Play', name: 'Google Play', reason: 'sign_in_code', try: 1, event_number: 1 },
    nudged: [moment(0, '08:45')],
    values: { state: 'nudged', next_nudge_at: ahead(0, '10:00'), ends_at: ahead(0, '10:30') },
  });
  await tell({
    key: 'mastodon_paused',
    event: 'standing.paused',
    record: ['standing_approval', standing.hopsesh_mastodon],
    product_id: products.hopsesh,
    urgency: 'stop',
    at: moment(3, '16:40'),
    params: {
      name: 'hopsesh on Mastodon',
      product: 'hopsesh',
      place: 'Mastodon',
      trip: 'removed',
      event_number: 2,
    },
    opened: true,
    nudged: [moment(3, '17:40'), moment(3, '20:40'), moment(2, '16:40')],
    backup: [omar, moment(3, '20:40')],
    values: {
      state: 'snoozed',
      snoozed_until: ahead(2, '09:00'),
      snoozed_by: dana.membershipId,
      told_backup_at: moment(3, '20:40'),
    },
  });
  await tell({
    key: 'mailbox_paused',
    event: 'mailbox.paused_itself',
    record: ['mailbox', mailboxes.omar_reach],
    product_id: products.mrfix,
    urgency: 'stop',
    at: moment(4, '10:12'),
    params: {
      address: 'omar@reach.codonic.dev',
      name: 'omar@reach.codonic.dev',
      cause: 'two addresses bounced in one day',
      event_number: 3,
    },
    to: [omar, dana],
    opened: true,
    values: { state: 'acted', acted_at: moment(4, '10:31'), acted_by: omar.membershipId },
  });
  const asked = (
    key: string,
    id: string,
    product_id: string,
    at: Date,
    name: string,
    place: string,
    opened = false,
  ) =>
    tell({
      key,
      event: 'approval.requested',
      record: ['approval', id],
      product_id,
      urgency: 'needs_you',
      at,
      params: { name, product: place, place, decided: 'no', event_number: 4 },
      opened,
      values: { ends_at: new Date(at.getTime() + 7 * 86_400_000), next_nudge_at: ahead(5, '05:00') },
    });
  await asked(
    'second_wave',
    approvals.second_wave,
    products.mrfix,
    moment(1, '22:14'),
    '38 first emails, “Nordic studios, second wave”',
    'Email',
    true,
  );
  await asked(
    'experiment_b',
    approvals.play_experiment_b,
    products.pad,
    moment(0, '04:52'),
    '“Google Play listing, experiment B”',
    'Google Play',
  );
  await asked(
    'linkedin_post',
    approvals.linkedin_post,
    products.mrfix,
    moment(0, '05:10'),
    '“A door tag that nobody sees”',
    'LinkedIn',
  );
  await asked(
    'launch_posts',
    approvals.launch_posts,
    products.hopsesh,
    moment(0, '07:26'),
    '“Posts for hopsesh 0.9”',
    'Bluesky',
  );
  await tell({
    key: 'interested_reply',
    event: 'thread.reply_sorted',
    record: ['mail_thread', mailThreads.vindfang],
    product_id: products.mrfix,
    urgency: 'needs_you',
    at: moment(0, '08:12'),
    params: { name: 'Marit Solberg', product: 'MrFix', kind: 'interested', event_number: 5 },
    opened: true,
  });
  await tell({
    key: 'fact_question',
    event: 'lesson.proposed',
    record: ['org_lesson', lessons.proposed],
    product_id: products.pad,
    urgency: 'needs_you',
    at: moment(0, '06:10'),
    params: {
      name: 'An answer to a person who asked brings installs',
      product: 'Pad',
      decided: 'yes',
      event_number: 6,
    },
    values: { ends_at: ahead(0, '16:20') },
  });
  await tell({
    key: 'lesson_applied',
    event: 'decision.defaulted',
    record: ['org_lesson', lessons.weekday_notes],
    product_id: products.hopsesh,
    urgency: 'fyi',
    at: moment(2, '20:15'),
    params: {
      name: 'A weekly note gets answers on a weekday morning',
      product: 'hopsesh',
      record: 'org_lesson',
      event_number: 7,
    },
    opened: true,
  });
  await tell({
    key: 'released',
    event: 'standing.released',
    record: ['approval', approvals.hopsesh_reply_two],
    product_id: products.hopsesh,
    urgency: 'fyi',
    at: moment(1, '21:52'),
    params: { name: 'A reply in a thread', product: 'hopsesh', place: 'Bluesky', event_number: 8 },
  });
  await tell({
    key: 'insight',
    event: 'insight.saved',
    record: ['insight', insights.answers_up],
    product_id: products.mrfix,
    urgency: 'fyi',
    at: moment(0, '05:40'),
    params: { name: 'How-to questions name MrFix', product: 'MrFix', event_number: 9 },
  });
  await tell({
    key: 'task by hand',
    event: 'task.due',
    record: ['task', tasks.hop_show_hn],
    product_id: products.hopsesh,
    urgency: 'fyi',
    at: moment(1, '14:10'),
    params: { name: 'Show HN for hopsesh 0.9', product: 'hopsesh', place: 'Hacker News', event_number: 10 },
  });
  await tell({
    key: 'connection lost before',
    event: 'connection.lost',
    record: ['connection', connections.bing],
    product_id: products.mrfix,
    urgency: 'stop',
    at: moment(1, '18:02'),
    params: { name: 'Bing Webmaster Tools', provider: 'Bing Webmaster Tools', event_number: 11 },
    to: [omar],
    values: { state: 'closed', closed_at: moment(1, '19:10'), closed_event: 'connection.healthy' },
  });

  const web_push_keys = { p256dh: 'BNcRdreALRFXTkOOUHK1', auth: 'tBHItJI5svbpez7KI4CCXg' };
  await buildDevice(kit, {
    identity_id: dana.identityId,
    kind: 'ios',
    name: 'Dana’s iPhone',
    push_address: 'ExponentPushToken[sample-dana]',
    last_push_at: moment(0, '08:45'),
    last_seen_at: moment(0, '08:20'),
    created_at: moment(80, '09:30'),
  });
  await buildDevice(kit, {
    identity_id: dana.identityId,
    kind: 'web',
    name: 'Firefox on the office Mac',
    push_address: 'https://push.example/sample-dana',
    web_push_keys,
    push_on: false,
    last_seen_at: moment(0, '08:50'),
    created_at: moment(60, '09:30'),
  });
  await buildDevice(kit, {
    identity_id: lin.identityId,
    kind: 'android',
    name: 'Lin’s Pixel',
    push_address: 'ExponentPushToken[sample-lin]',
    last_push_at: moment(1, '07:00'),
    last_seen_at: moment(0, '08:14'),
    created_at: moment(50, '09:30'),
  });
  await buildNotificationSchedule(kit, {
    org_id,
    membership_id: dana.membershipId,
    quiet_from: '22:00',
    quiet_until: '07:00',
    digest_at: '07:00',
    review_day: 'monday',
    created_at: moment(80, '09:40'),
  });
  await buildNotificationSchedule(kit, {
    org_id,
    membership_id: omar.membershipId,
    digest_on: false,
    review_day: 'tuesday',
    created_at: moment(70, '09:40'),
  });
  for (const [event, channel, is_on] of [
    ['placement.live', 'push', false],
    ['thread.reply_sorted', 'email', true],
    ['approval.requested', 'email', false],
  ] as const) {
    await buildNotificationPref(kit, {
      org_id,
      membership_id: dana.membershipId,
      event,
      channel,
      is_on,
      created_at: moment(40, '10:00'),
    });
  }
}

/** The Monday of the week `ago` weeks before the one of today. */
const mondayOf = (kit: Kit, ago: number): number => ((kit.now.getUTCDay() + 6) % 7) + ago * 7;

export async function seedDesk(kit: Kit, places: Places): Promise<void> {
  const { moment, day, ahead } = kit;
  await buildWeeklyReview(kit, {
    org_id,
    membership_id: dana.membershipId,
    week_start: day(mondayOf(kit, 1)),
    opened_at: moment(1, '08:16'),
    went_out_count: 16,
    decided_without_count: 4,
    asked_count: 11,
    created_at: moment(1, '07:00'),
  });
  for (const ago of [2, 3]) {
    const opened = mondayOf(kit, ago - 1);
    await buildWeeklyReview(kit, {
      org_id,
      membership_id: dana.membershipId,
      week_start: day(mondayOf(kit, ago)),
      opened_at: moment(opened, '08:10'),
      closed_at: moment(opened, '08:24'),
      closed_by: dana.membershipId,
      went_out_count: 9 - ago,
      decided_without_count: 1,
      asked_count: 8 + ago,
      created_at: moment(opened, '07:00'),
    });
  }

  const budget = (values: Omit<Parameters<typeof buildBudget>[1], 'org_id'>) =>
    buildBudget(kit, { org_id, set_by: dana.membershipId, created_at: moment(60, '09:00'), ...values });
  await budget({ subject: 'organization', period: 'day', amount_micros: 6_000_000 });
  await budget({ subject: 'product', product_id: products.mrfix, period: 'day', amount_micros: 2_500_000 });
  await budget({ subject: 'product', product_id: products.pad, period: 'day', amount_micros: 1_750_000 });
  await budget({ subject: 'product', product_id: products.hopsesh, period: 'day', amount_micros: 1_250_000 });
  await budget({
    subject: 'campaign',
    campaign_id: campaigns.small_studios,
    period: 'day',
    amount_micros: 1_200_000,
  });
  await budget({
    subject: 'connection',
    connection_id: connections.x,
    period: 'month',
    amount_micros: 25_000_000,
  });

  await kit.trx
    .updateTable('org_settings')
    .set({
      backup_person_id: omar.membershipId,
      reminder_times: ['09:00', '14:00'],
      raw_files_kept_days: 180,
      recordings_kept_days: 30,
    })
    .where('org_id', '=', org_id)
    .execute();
  await buildGuiPrefs(kit, { identity_id: dana.identityId, mode: 'power', created_at: moment(80, '09:20') });
  await buildGuiPrefs(kit, {
    identity_id: lin.identityId,
    showing_level: 'result',
    theme: 'night',
    created_at: moment(60, '09:20'),
  });
  await buildInvitation(kit, {
    org_id,
    email: 'kai@codonic.dev',
    role: 'member',
    invited_by: omar.membershipId,
    sent_at: moment(3, '10:00'),
    expires_at: ahead(4, '10:00'),
    created_at: moment(3, '10:00'),
  });
  await buildInvitation(kit, {
    org_id,
    email: 'mara@codonic.dev',
    role: 'viewer',
    invited_by: dana.membershipId,
    state: 'expired',
    sent_at: moment(40, '10:00'),
    expires_at: moment(33, '10:00'),
    created_at: moment(40, '10:00'),
  });
  await seedIntegrations(kit);
  await seedRunway(kit, places);
}

async function seedIntegrations(kit: Kit): Promise<void> {
  const { moment, ahead } = kit;
  const token = (label: string, level: string, days: number, values: object) =>
    buildApiToken(kit, `sample script ${label}`, {
      org_id,
      identity_id: dana.identityId,
      kind: 'script',
      label,
      level,
      expires_at: new Date(moment(days, '09:00').getTime() + 90 * 86_400_000),
      created_at: moment(days, '09:00'),
      ...values,
    });
  await token('Release script', 'operate', 28, { last_used_at: moment(1, '18:04') });
  await token('Numbers to our wiki', 'read_only', 61, { last_used_at: moment(0, '04:00') });
  await token('Old laptop', 'read_only', 80, { state: 'revoked', revoked_at: moment(31, '10:12') });

  const by = { made_by: dana.membershipId } as const;
  await buildWebhook(kit, {
    ...by,
    id: webhooks.main,
    org_id,
    url: 'https://hooks.codonic.dev/superseo',
    events: ['handoff.opened', 'approval.requested'],
    last_ok_at: moment(0, '08:40'),
    created_at: moment(70, '10:00'),
  });
  await buildWebhook(kit, {
    ...by,
    id: webhooks.leads,
    org_id,
    url: 'https://ops.codonic.dev/hooks/leads',
    events: ['lead.replied', 'mailbox.paused_itself'],
    state: 'failing',
    failing_since: moment(0, '08:12'),
    last_ok_at: moment(1, '12:06'),
    created_at: moment(29, '10:00'),
  });
  await buildWebhook(kit, {
    ...by,
    id: webhooks.old,
    org_id,
    url: 'https://old.codonic.dev/superseo-hook',
    events: ['placement.recorded'],
    state: 'paused',
    paused_at: moment(3, '14:02'),
    failing_since: moment(4, '14:00'),
    created_at: moment(75, '10:00'),
  });
  const delivery = (webhook_id: string, event_number: number, at: Date, values = {}) =>
    buildWebhookDelivery(kit, { org_id, webhook_id, event_number, at, ...values });
  for (let n = 0; n < 12; n += 1)
    await delivery(webhooks.main, 11 + n, moment(Math.floor(n / 2), `0${1 + (n % 8)}:40`));
  await delivery(webhooks.leads, 8, moment(1, '12:06'), { duration_ms: 240 });
  await delivery(webhooks.leads, 21, moment(0, '08:12'), {
    response_code: 503,
    state: 'retrying',
    next_try_at: ahead(0, '10:12'),
  });
  for (const [n, time] of ['14:00', '14:02', '14:30'].entries()) {
    await delivery(webhooks.old, 5, moment(4 - Math.min(n, 1), time), {
      try: n === 0 ? 1 : 10 + n,
      response_code: 410,
      state: n === 2 ? 'failed' : 'retrying',
      ...(n === 2 ? {} : { next_try_at: moment(3, '14:30') }),
    });
  }

  const placed = 'select route, count(*) as placements from placements group by route order by 2 desc';
  await buildSavedQuery(kit, {
    org_id,
    name: 'Placements by route',
    query: placed,
    saved_by: dana.membershipId,
    created_at: moment(12, '09:00'),
  });
  await buildSavedQuery(kit, {
    org_id,
    name: 'Leads by stage',
    query: 'select stage, count(*) from leads group by stage',
    saved_by: omar.membershipId,
    created_at: moment(9, '09:00'),
  });
  await buildQueryRun(kit, {
    org_id,
    ran_by: dana.membershipId,
    at: moment(0, '08:52'),
    query: placed,
    row_count: 4,
    duration_ms: 41,
  });
  await buildQueryRun(kit, {
    org_id,
    ran_by: dana.membershipId,
    ran_via_login_id: loginIdOf(dana.identityId, 'operate'),
    at: moment(1, '16:02'),
    query: 'select count(*) from samples',
    row_count: 1,
    duration_ms: 12,
  });
  await buildExportSchedule(kit, {
    org_id,
    name: 'Placements with visits',
    holds: { records: ['placements'], window_days: 28 },
    last_run_at: moment(1, '06:00'),
    next_run_at: ahead(6, '06:00'),
    set_by: dana.membershipId,
    created_at: moment(50, '10:00'),
  });
  await buildExportSchedule(kit, {
    org_id,
    name: 'Numbers with their sources',
    holds: { records: ['metric_snapshots'], window_days: 28 },
    every: 'month',
    last_run_at: moment(11, '02:00'),
    next_run_at: ahead(20, '02:00'),
    set_by: omar.membershipId,
    created_at: moment(50, '10:05'),
  });
  await buildTraceDestination(kit, {
    org_id,
    url: 'https://otel.codonic.dev/v1/traces',
    set_by: dana.membershipId,
    created_at: moment(70, '10:20'),
  });
}

/** How long each product runs alone, as the job `runway.compute` leaves it. Chapter 21 section 28. */
async function seedRunway(kit: Kit, places: Places): Promise<void> {
  const { ahead } = kit;
  const under = (words: string, id: string) => ({
    words,
    operation: 'standing.renew',
    record: { kind: 'standing_approval', id },
  });
  const stream = (values: {
    key: string;
    name: string;
    work: string;
    venue_id: string;
    account_id?: string;
    mailbox_id?: string;
    end?: { why: string; at: Date; move: object };
    held?: { why: string; waits_for: string; move: object };
  }) => {
    const { end, held, ...named } = values;
    return {
      account_id: null,
      mailbox_id: null,
      ...named,
      until: end?.at.toISOString() ?? null,
      stopped: end === undefined,
      why: end?.why ?? held?.why ?? null,
      waits_for: end === undefined ? (held?.waits_for ?? null) : null,
      move: end?.move ?? held?.move ?? null,
      ends: end === undefined ? [] : [{ why: end.why, at: end.at.toISOString() }],
      held: held === undefined ? [] : [held],
      low_since: null,
    };
  };
  const wave = {
    words: 'Say yes to the second wave',
    operation: 'approval.give',
    record: { kind: 'approval', id: approvals.second_wave },
  };
  const outreach = stream({
    key: 'email_first:nordic',
    name: 'MrFix email outreach',
    work: 'email_first',
    venue_id: places.buyers,
    mailbox_id: mailboxes.dana_reach,
    end: { why: 'approvals_run_out', at: ahead(2, '11:30'), move: wave },
  });
  const listings = stream({
    key: 'review_reply:google_play',
    name: 'Pad on Google Play',
    work: 'review_reply',
    venue_id: places.google_play,
    account_id: accounts.google_play_codonic,
    end: {
      why: 'standing_approval_ends',
      at: ahead(20, '00:00'),
      move: under('Renew the standing approval', standing.pad_reviews),
    },
  });
  const posts = stream({
    key: 'post_api:x',
    name: 'Pad on X',
    work: 'post_api',
    venue_id: places.x,
    account_id: accounts.x_codonic,
    end: {
      why: 'standing_approval_ends',
      at: ahead(23, '00:00'),
      move: under('Renew the standing approval', standing.pad_x),
    },
  });
  const bluesky = stream({
    key: 'reply_api:bluesky',
    name: 'hopsesh on Bluesky',
    work: 'reply_api',
    venue_id: places.bluesky,
    account_id: accounts.bluesky_hopsesh,
    end: {
      why: 'standing_approval_ends',
      at: ahead(20, '00:00'),
      move: under('Renew the standing approval', standing.hopsesh_bluesky),
    },
  });
  const mastodon = stream({
    key: 'post_api:mastodon',
    name: 'hopsesh on Mastodon',
    work: 'post_api',
    venue_id: places.mastodon,
    account_id: accounts.mastodon_hopsesh,
    held: {
      why: 'standing_approval_paused',
      waits_for: dana.name,
      move: {
        words: 'Read why, and resume it or end it',
        operation: 'standing.resume',
        record: { kind: 'standing_approval', id: standing.hopsesh_mastodon },
      },
    },
  });
  const stopOf = (one: ReturnType<typeof stream>, product_id: string) => {
    const move = one.move as { words: string; operation: string; record: object };
    return {
      stream: one.key,
      name: one.name,
      why: one.why,
      move: move.words,
      at: one.until,
      product_id,
      operation: move.operation,
      record: move.record,
    };
  };
  const set = async (product_id: string, streams: readonly ReturnType<typeof stream>[]) => {
    const [first] = streams.filter(({ stopped }) => !stopped);
    if (first?.until == null) return;
    await kit.trx
      .updateTable('products')
      .set({
        streams: JSON.stringify(streams) as never,
        runs_alone_until: new Date(first.until),
        first_stop_at: new Date(first.until),
        first_stop: stopOf(first, product_id) as never,
      })
      .where('id', '=', product_id)
      .execute();
  };
  await set(products.mrfix, [outreach]);
  await set(products.pad, [listings, posts]);
  await set(products.hopsesh, [bluesky, mastodon]);
  // Outreach waits for a yes that was asked for, so the organization runs alone as long as the rest does.
  await kit.trx
    .updateTable('organizations')
    .set({
      runs_alone_until: ahead(20, '00:00'),
      first_stop_at: ahead(2, '11:30'),
      first_stop: stopOf(outreach, products.mrfix) as never,
    })
    .where('id', '=', org_id)
    .execute();
}
