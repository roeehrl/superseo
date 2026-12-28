import { codonic, createTestApp, people, staff, type TestApp, tidewater } from '@superseo/api/testing';
import { buildConnection } from '@superseo/testing/builders/connections_browser';
import {
  buildApproval,
  buildDraft,
  buildPlacement,
  buildStandingApproval,
} from '@superseo/testing/builders/draft';
import { buildRun } from '@superseo/testing/builders/knowledge_agents';
import {
  buildAbuseFlag,
  buildEvent,
  buildFeatureSwitch,
  buildPlatformSetting,
  buildProviderNotice,
} from '@superseo/testing/builders/mcp_events_platform';
import {
  buildLead,
  buildLeadPerson,
  buildMailbox,
  buildMailHealth,
  buildSequence,
  buildSequenceEnrollment,
  buildSequenceMessage,
  buildSequenceStep,
} from '@superseo/testing/builders/outreach';
import { buildProduct } from '@superseo/testing/builders/product';
import { buildVenue } from '@superseo/testing/builders/venue';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { conforms } from '../../conforms.ts';

const reason = 'Complaints went up this week';
const address = 'dana.private@studio.example';
let app: TestApp;
let mailbox: string;
let second: string;
let elsewhere: string;
let product: string;

const day = (back: number) => `2027-01-${String(12 - back).padStart(2, '0')}`;
const owner = () => app.database.pool('superseo_owner');
const switches = () => owner().query('delete from feature_switches');

async function connected(org_id: string, member: string, label: string, more: object = {}) {
  const connection = await buildConnection(app.build, { org_id, provider: 'gmail', kind: 'mail', label });
  const { id } = await buildMailbox(app.build, {
    org_id,
    owner_member_id: member,
    connection_id: connection.id,
    state: 'sending',
    ...more,
  });
  return id;
}

/** A sequence that was released, with so many messages that have not left. */
async function released(state: 'running' | 'paused', messages: number) {
  const { build } = app;
  const org_id = codonic.id;
  const approval = await buildApproval(build, { org_id, product_id: product });
  const { id: sequence_id } = await buildSequence(build, {
    org_id,
    product_id: product,
    state,
    mailbox_id: mailbox,
    approval_id: approval.id,
  });
  const step = await buildSequenceStep(build, { org_id, sequence_id });
  for (let made = 0; made < messages; made += 1) {
    const lead = await buildLead(build, { org_id, product_id: product });
    const person = await buildLeadPerson(build, { org_id, lead_id: lead.id });
    const enrollment = await buildSequenceEnrollment(build, {
      org_id,
      sequence_id,
      lead_id: lead.id,
      lead_person_id: person.id,
    });
    await buildSequenceMessage(build, {
      org_id,
      sequence_id,
      enrollment_id: enrollment.id,
      step_id: step.id,
      body: 'A private text',
    });
  }
}

beforeAll(async () => {
  app = await createTestApp();
  const { build } = app;
  const org_id = codonic.id;
  product = (await buildProduct(build, { org_id })).id;
  mailbox = await connected(org_id, people.dana.membershipId, 'First mailbox', { address, cap_today: 14 });
  second = await connected(org_id, people.omar.membershipId, '', {
    state: 'paused_itself',
    paused_at: build.at(),
    cap_today: 20,
  });
  elsewhere = await connected(tidewater.id, people.ravi.membershipId, 'Their mailbox');
  const health = (mailbox_id: string, back: number, counts: object) =>
    buildMailHealth(build, { org_id, mailbox_id, day: day(back), ...counts });
  await health(mailbox, 0, { sent: 40, hard_bounces: 1, soft_bounces: 2, google_spam_rate: '0.002' });
  await health(mailbox, 3, { sent: 80, hard_bounces: 1, complaints: 1, unsubscribes: 3 });
  await health(mailbox, 10, { sent: 30, policy_blocks: 1 });
  await health(second, 1, { sent: 10, hard_bounces: 3 });
  await buildMailHealth(build, { org_id, mailbox_id: mailbox, day: '2026-12-13', sent: 1000 });
  await buildMailHealth(build, { org_id: tidewater.id, mailbox_id: elsewhere, day: day(0), sent: 5 });
  await released('running', 2);
  await released('paused', 1);
  await switches();
});
beforeEach(switches);
afterAll(() => app.close());

describe('the counts', () => {
  test('abuse.list with limit 1 and flagged true returns empty when there are zero open flags', async () => {
    const empty = await app.staff.support.ok('abuse.list', { limit: 1, flagged: true });
    expect(empty).toMatchObject({ items: [], next_cursor: null, totals: { open_flags: 0 } });
  });

  test('abuse.list has each organization against the levels, those with an open flag first', async () => {
    await buildAbuseFlag(app.build, { org_id: tidewater.id });
    const list = await app.staff.support.ok('abuse.list', {});
    expect(list.items.map(({ org_name }) => org_name)).toEqual(['Tidewater', 'Codonic']);
    const mine = list.items[1];
    expect(mine).toMatchObject({
      plan: 'internal',
      counts: {
        sent: 160,
        hard_bounces: 5,
        soft_bounces: 2,
        policy_blocks: 1,
        complaints: 1,
        unsubscribes: 3,
        hard_bounce_share: 5 / 160,
        complaint_share: 1 / 160,
      },
      outbound: { email: 160, api: 0, by_hand: 0 },
      mailboxes: { all: 2, sending: 1, paused_itself: 1, stopped_by_platform: 0 },
      sending_stopped: null,
      suspended: null,
      flags: [],
    });
    const line = (key: string) => mine?.against.find((one) => one.key === key);
    // The nearest mailbox to each line. One without a label is named by its domain, never by its address.
    expect(line('hard_bounces_day')).toMatchObject({
      value: 1,
      warns_at: 1,
      pauses_at: 2,
      state: 'warning',
      mailbox: { id: mailbox, label: 'First mailbox' },
    });
    expect(line('hard_bounces_days')).toMatchObject({
      value: 3,
      days: 7,
      state: 'passed',
      mailbox: { id: second, label: 'Mailbox at studio.example' },
    });
    // 2 of 120 in 7 days. The other mailbox sent too few for a rate.
    expect(line('hard_bounce_rate')).toMatchObject({
      value: (2 / 120) * 100,
      pauses_at: 2,
      state: 'under',
      mailbox: { id: mailbox },
    });
    expect(line('policy_blocks_day')).toMatchObject({ value: 0, pauses_at: 1, state: 'under' });
    expect(line('complaints_days')).toMatchObject({ value: 1, days: 30, pauses_at: 2, state: 'under' });
    expect(line('google_spam_rate')).toMatchObject({ value: 0.2, unit: 'percent', state: 'warning' });
    // What a mailbox sends against what it may send: 40 of 14 on this day.
    expect(mine?.volume).toEqual({
      mailbox: { id: mailbox, label: 'First mailbox' },
      sent_today: 40,
      cap_today: 14,
      most_in_a_day: 80,
      plan_limit: null,
      state: 'passed',
    });
    expect(list.totals).toMatchObject({
      organizations: 2,
      suspended: 0,
      sending_stopped: 0,
      open_flags: 1,
      mailboxes: 3,
      mailboxes_paused_themselves: 1,
      counts: { sent: 165, hard_bounces: 5 },
    });
    expect(JSON.stringify(list)).not.toContain(address);
  });

  test('the volume is held by the cap of the mailbox and by the limit of the plan', async () => {
    const org_id = tidewater.id;
    const volumes = async () => {
      const list = await app.staff.support.ok('abuse.list', {});
      const one = await app.staff.support.ok('abuse.get', { org_id });
      const found = list.items.find((item) => item.org_id === org_id)?.volume;
      const { mailbox: _mailbox, ...volume } = found ?? {};
      expect(one.volume).toEqual(found);
      expect(one.mailbox_list[0]?.volume).toEqual(volume);
      return volume;
    };
    const cap = (value: number) =>
      owner().query('update mailboxes set cap_today = $2 where id = $1', [elsewhere, value]);
    await cap(20);
    expect(await volumes()).toEqual({
      sent_today: 5,
      cap_today: 20,
      most_in_a_day: 5,
      plan_limit: null,
      state: 'under',
    });
    await cap(5);
    expect(await volumes()).toMatchObject({ state: 'reached' });
    await cap(20);
    const limit = (value: number) =>
      app.staff.admin.ok('plan.limit_set', { org_id, key: 'emails_a_day', value, reason });
    await limit(5);
    expect(await volumes()).toMatchObject({ plan_limit: 5, state: 'reached' });
    await limit(4);
    expect(await volumes()).toMatchObject({ plan_limit: 4, state: 'passed' });
    await owner().query("delete from plan_limits where source = 'own'");
  });

  test('its days, its pages and its filter', async () => {
    const week = await app.staff.support.ok('abuse.list', { days: 7 });
    expect(week.items.find(({ org_id }) => org_id === codonic.id)?.counts.sent).toBe(130);
    const all = await app.staff.support.ok('abuse.list', { days: 90 });
    expect(all.items.find(({ org_id }) => org_id === codonic.id)?.counts.sent).toBe(1160);
    const first = await app.staff.support.ok('abuse.list', { limit: 1 });
    expect(first.items).toHaveLength(1);
    const rest = await app.staff.support.ok('abuse.list', { limit: 1, cursor: first.next_cursor ?? '' });
    expect(rest).toMatchObject({ items: [{ org_name: 'Codonic' }], next_cursor: null });
    const flagged = await app.staff.support.ok('abuse.list', { flagged: true });
    expect(flagged.items.map(({ org_name }) => org_name)).toEqual(['Tidewater']);
    const scoped = await app.staff.scoped.ok('abuse.list', {});
    expect(scoped.items.map(({ org_name }) => org_name)).toEqual(['Codonic']);
    expect(scoped.totals).toMatchObject({
      organizations: 1,
      open_flags: 0,
      mailboxes: 2,
      counts: { sent: 160 },
    });
    expect(await app.staff.support.refused('abuse.list', { cursor: 'x' })).toMatchObject({ field: 'cursor' });
  });

  test('the levels are those of the setting, where it has them', async () => {
    const { levels } = await app.staff.support.ok('abuse.list', {});
    expect(levels).toMatchObject({ hard_bounce: { pause_in_day: 2 }, self_pauses: { count: 3, days: 28 } });
    const setting = await buildPlatformSetting(app.build, {
      key: 'abuse.levels',
      value: JSON.stringify({ google_spam_rate_percent: { warn: 0.05, pause: 0.2 } }),
    });
    const list = await app.staff.support.ok('abuse.list', {});
    expect(list.levels).toMatchObject({
      google_spam_rate_percent: { pause: 0.2 },
      hard_bounce: { pause_in_day: 2 },
    });
    expect(
      list.items
        .find(({ org_id }) => org_id === codonic.id)
        ?.against.find(({ key }) => key === 'google_spam_rate')?.state,
    ).toBe('passed');
    await owner().query('delete from platform_settings where id = $1', [setting.id]);
  });

  test('abuse.get has the days, the mailboxes, the ways out and what a check stopped', async () => {
    const { build } = app;
    const org_id = codonic.id;
    const venue = await buildVenue(build, { network: 'mastodon' });
    const standing = await buildStandingApproval(build, { org_id, product_id: product, venue_id: venue.id });
    const approval = await buildApproval(build, {
      org_id,
      product_id: product,
      kind: 'standing',
      standing_approval_id: standing.id,
      waits_because: null,
      state: 'approved',
      second_reader: 'agreed',
      leaves_at: build.at(),
      use_by: build.at(3_600_000),
    });
    const place = { org_id, product_id: product, venue_id: venue.id };
    await buildPlacement(build, { ...place, approval_id: approval.id });
    await buildPlacement(build, place);
    // 23:30 UTC on the 9th is the 10th in Berlin.
    await buildPlacement(build, { ...place, route: 'browser', posted_at: new Date('2027-01-09T23:30:00Z') });
    await buildPlacement(build, { ...place, route: 'by_hand', posted_at: new Date('2026-11-01T10:00:00Z') });
    const { version } = await buildDraft(build, { org_id, product_id: product });
    await owner().query(
      `update guardrail_checks set result = 'fail', ran_at = $2
       where draft_version_id = $1 and check_key = 'never_say'`,
      [version.id, app.clock.now()],
    );
    for (const back of [1, 15]) {
      await buildEvent(build, {
        org_id,
        name: 'mailbox.paused_itself',
        record_kind: 'mailbox',
        record_id: second,
        at: new Date(app.clock.now().getTime() - back * 86_400_000),
      });
    }
    // It paused itself on each of these days, where Codonic is. The last one is 29 days ago and counts no more.
    const now = app.clock.now();
    for (const at of ['2026-12-14T10:00:00Z', '2026-12-15T23:30:00Z', '2027-01-11T10:00:00Z']) {
      await owner().query("update mailboxes set state = 'sending', paused_at = null where id = $1", [second]);
      app.clock.set(at);
      await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
        trx
          .updateTable('mailboxes')
          .set({ state: 'paused_itself', paused_at: new Date(at) })
          .where('id', '=', second)
          .execute(),
      );
    }
    app.clock.set(now);
    await buildEvent(build, {
      org_id,
      name: 'pause.started',
      record_kind: 'org_settings',
      record_id: org_id,
      params: JSON.stringify({ paused: 'agents' }),
    });
    await buildProviderNotice(build, { org_id, mailbox_id: mailbox });

    const health = await app.staff.support.ok('abuse.get', { org_id, days: 7 });
    expect(health).toMatchObject({
      org_name: 'Codonic',
      time_zone: 'Europe/Berlin',
      from: '2027-01-06',
      to: '2027-01-12',
      counts: { sent: 130 },
      outbound: { email: 130, api: 2, browser: 1, by_hand: 0, pull_request: 0 },
      stopped_before_leaving: [{ check: 'never_say', versions: 1 }],
      signs: {
        complaint_share: 1 / 160,
        complaint_share_line: 0.003,
        provider_notices: 1,
        most_self_pauses: 2,
        self_pauses_line: 3,
      },
    });
    expect(health.by_day.map((one) => one.day)).toEqual([6, 5, 4, 3, 2, 1, 0].map(day));
    expect(health.by_day.find((one) => one.day === day(2))?.outbound.browser).toBe(1);
    expect(health.by_day.at(-1)).toMatchObject({
      sent: 40,
      hard_bounces: 1,
      by_mailbox: [{ mailbox_id: mailbox, sent: 40 }],
      hard_bounce_share: 5 / 130,
      outbound: { email: 40, api: 2 },
    });
    // The first day of the series counts the seven that end with it: the 30 emails of the 2nd.
    expect(health.by_day[0]).toMatchObject({ sent: 0, hard_bounce_share: 0 });
    expect(health.ways_out).toMatchObject([
      { route: 'email', sent: 130, most_in_a_day: 80, under_standing: null, networks: [] },
      {
        route: 'api',
        sent: 2,
        most_in_a_day: 2,
        under_standing: 1,
        networks: [{ network: 'mastodon', sent: 2 }],
      },
      { route: 'pull_request', sent: 0, most_in_a_day: 0, networks: [] },
      { route: 'browser', sent: 1 },
      { route: 'by_hand', sent: 0 },
    ]);
    const [one, two] = health.mailbox_list;
    expect(one).toMatchObject({
      label: 'First mailbox',
      state: 'sending',
      cap_today: 14,
      counts: { sent: 120 },
      self_pauses: 0,
      stopped_by_platform: null,
      // It may send, so only the message of the paused sequence is held.
      held: { sequences: 1, messages: 1 },
    });
    expect(two).toMatchObject({
      state: 'paused_itself',
      self_pauses: 2,
      held: { sequences: 0, messages: 0 },
    });
    expect(health.history_from).toBe('2026-12-29T09:00:00.000Z');
    // An event that is older than the 14 days may still be in its month, and is not half a history.
    expect(health.history).toHaveLength(1);
    expect(health.history[0]).toMatchObject({
      event: 'mailbox.paused_itself',
      mailbox: { label: 'Mailbox at studio.example' },
    });
    // Counts and labels: never an address, never a message.
    expect(JSON.stringify(health)).not.toContain(address);
    expect(JSON.stringify(health)).not.toContain('A private text');
  });

  test('a stop of the platform is shown where it holds, and holds what was released', async () => {
    const stop = (key: string, mailbox_id: string | null = null) =>
      buildFeatureSwitch(app.build, {
        key,
        org_id: codonic.id,
        mailbox_id,
        is_on: true,
        reason,
        set_by: staff.admin.identityId,
      });
    await stop('abuse.mailbox_suspend', mailbox);
    const one = await app.staff.support.ok('abuse.get', { org_id: codonic.id });
    const by = { reason, by: staff.admin.email };
    expect(one.mailbox_list[0]).toMatchObject({
      stopped_by_platform: by,
      held: { sequences: 2, messages: 3 },
    });
    expect(one.mailboxes).toMatchObject({ sending: 0, stopped_by_platform: 1 });
    await switches();
    await stop('abuse.suspend');
    const all = await app.staff.support.ok('abuse.list', {});
    expect(all.totals.suspended).toBe(1);
    expect(all.items.find(({ org_id }) => org_id === codonic.id)).toMatchObject({
      suspended: by,
      sending_stopped: null,
      mailboxes: { sending: 0, stopped_by_platform: 0 },
    });
  });
});

describe('flags', () => {
  test('abuse.flag_resolve closes one with a note', async () => {
    const { id } = await buildAbuseFlag(app.build, {
      org_id: codonic.id,
      mailbox_id: mailbox,
      kind: 'complaints',
      counts: JSON.stringify({ complaints: 2, from: 'person@lead.example' }),
      level_passed: JSON.stringify({ complaints: 2, days: 30 }),
    });
    const before = await app.staff.support.ok('abuse.get', { org_id: codonic.id });
    // A flag holds numbers. Anything else in it is not shown.
    expect(before.flags[0]).toMatchObject({
      id,
      kind: 'complaints',
      mailbox: { label: 'First mailbox' },
      counts: { complaints: 2 },
      level_passed: { complaints: 2, days: 30 },
      held: { sequences: 1, messages: 1 },
      state: 'open',
      note: null,
    });
    expect(JSON.stringify(before.flags)).not.toContain('person@lead.example');

    const input = { org_id: codonic.id, flag_id: id, note: 'They wrote to old addresses' };
    expect(await app.staff.scoped.ok('abuse.flag_resolve', input)).toMatchObject({
      id,
      state: 'resolved',
      resolved_at: app.clock.now().toISOString(),
      resolved_by: staff.scoped.email,
      note: input.note,
      held: { sequences: 0, messages: 0 },
    });
    expect((await app.audit('abuse.flag_resolve')).at(-1)).toMatchObject({
      record_id: id,
      reason: input.note,
      details: { mailbox_id: mailbox },
    });
    const after = await app.staff.support.ok('abuse.get', { org_id: codonic.id });
    expect(after.flags.find((flag) => flag.id === id)?.state).toBe('resolved');
    expect((await app.staff.scoped.ok('abuse.list', {})).totals.open_flags).toBe(0);

    expect(await app.staff.scoped.refused('abuse.flag_resolve', input)).toMatchObject({ reason: 'state' });
    expect(await app.staff.admin.refused('abuse.flag_resolve', { ...input, note: '' })).toMatchObject({
      reason: 'invalid',
      field: 'note',
    });
  });

  test('a flag of the organization counts all its mailboxes, and one of another is not found', async () => {
    await buildAbuseFlag(app.build, { org_id: codonic.id, kind: 'mailboxes_paused' });
    const { flags } = await app.staff.support.ok('abuse.get', { org_id: codonic.id });
    expect(flags[0]).toMatchObject({ mailbox: null, held: { sequences: 1, messages: 1 } });
    const theirs = await buildAbuseFlag(app.build, { org_id: tidewater.id, kind: 'complaints' });
    const input = { org_id: codonic.id, flag_id: theirs.id, note: 'Not theirs' };
    expect(await app.staff.admin.refused('abuse.flag_resolve', input)).toMatchObject({ reason: 'not_found' });
    expect(
      await app.staff.scoped.refused('abuse.flag_resolve', { ...input, org_id: tidewater.id }),
    ).toMatchObject({ reason: 'not_found' });
  });
});

describe('notices of providers', () => {
  test('a person reads them, and an agent does not', async () => {
    await owner().query('delete from provider_notices');
    const old = await buildProviderNotice(app.build, { noticed_on: '2027-01-02', kind: 'policy' });
    const mine = await buildProviderNotice(app.build, {
      org_id: codonic.id,
      mailbox_id: mailbox,
      noticed_on: '2027-01-10',
    });
    const theirs = await buildProviderNotice(app.build, {
      org_id: tidewater.id,
      noticed_on: '2027-01-11',
      provider: 'postmaster',
    });
    const list = (input: object = {}) => app.staff.support.ok('abuse.notice_list', input);
    const agent = await app.staffAgent.read_only.ok('abuse.notice_list', {});
    expect(agent.items.map(({ id }) => id)).toEqual([theirs.id, mine.id, old.id]);

    // A scoped admin sees those of their organizations and those of nobody.
    const scoped = await app.staff.scoped.ok('abuse.notice_list', {});
    expect(scoped.items).toMatchObject([
      {
        id: mine.id,
        org_name: 'Codonic',
        mailbox: { id: mailbox, label: 'First mailbox' },
        noticed_on: '2027-01-10',
        state: 'new',
        read_at: null,
      },
      { id: old.id, org_id: null, org_name: null, mailbox: null, kind: 'policy' },
    ]);
    const all = await list();
    expect(all.items.map(({ state }) => state)).toEqual(['new', 'read', 'read']);
    expect(all.items[1]).toMatchObject({
      read_by: staff.scoped.email,
      read_at: app.clock.now().toISOString(),
    });
    expect((await list({ state: 'new' })).items).toEqual([]);

    expect((await list({ provider: 'postmaster' })).items).toMatchObject([{ id: theirs.id }]);
    expect((await list({ org_id: codonic.id })).items).toMatchObject([{ id: mine.id }]);
    const first = await list({ limit: 2 });
    expect(first.items).toHaveLength(2);
    expect(await list({ limit: 2, cursor: first.next_cursor ?? '' })).toMatchObject({
      items: [{ id: old.id }],
      next_cursor: null,
    });
  });
});

describe('the question what a stop would do', () => {
  test.each(['abuse.suspend', 'abuse.sending_suspend'] as const)(
    '%s without a yes is in the access log of the customer, as a question',
    async (operation) => {
      const read = async () =>
        (await app.as.owner.ok('org.access_list', { kind: 'admin_operation', limit: 100 })).items.filter(
          (row) => row.operation === operation,
        );
      const before = (await read()).map(({ id }) => id);
      const asked = await app.staff.owner.call(operation, { org_id: codonic.id, reason });
      expect(asked.status).toBe('needs_confirm');
      expect((await read()).filter(({ id }) => !before.includes(id))).toMatchObject([
        {
          record: { kind: 'organization', id: codonic.id },
          subject: 'Asked what it would do. Nothing was done.',
          reason: null,
        },
      ]);
      expect((await app.audit(operation)).at(-1)).toMatchObject({
        outcome: 'needs_confirm',
        about_org_id: codonic.id,
      });
      // A line that names nobody leaves nothing there.
      await app.staff.owner.call('kill.outbound', { on: true, reason });
      expect((await read()).filter(({ id }) => !before.includes(id))).toHaveLength(1);
    },
  );
});

describe('the stop of all sending', () => {
  test('abuse.sending_suspend stops it for one organization, and abuse.sending_resume ends it', async () => {
    const input = { org_id: codonic.id, reason };
    expect(await app.staff.admin.call('abuse.sending_suspend', input)).toMatchObject({
      status: 'needs_confirm',
      would: {
        what: 'Codonic would send nothing until the platform lifts it: no email, no post and no browser write. 3 released emails of 2 sequences would wait, and none is lost. Reading, measuring and drafting go on.',
      },
    });
    expect(await app.staff.admin.ok('abuse.sending_suspend', input)).toMatchObject({
      key: 'abuse.sending_suspend',
      org_id: codonic.id,
      is_on: true,
      reason,
      set_by: staff.admin.email,
    });
    expect((await app.events()).at(-1)).toMatchObject({
      name: 'pause.started',
      record_kind: 'feature_switch',
      params: { paused: 'platform', kind_of_work: 'outbound' },
    });
    const health = await app.staff.support.ok('abuse.get', { org_id: codonic.id });
    expect(health).toMatchObject({
      sending_stopped: { reason, by: staff.admin.email },
      mailboxes: { sending: 0 },
      mailbox_list: [{ held: { sequences: 2, messages: 3 } }, {}],
    });
    expect(health.history[0]).toMatchObject({ event: 'pause.started', mailbox: null });
    const { rows } = await owner().query('select operation, reason from access_log where org_id = $1', [
      codonic.id,
    ]);
    expect(rows).toContainEqual({ operation: 'abuse.sending_suspend', reason });

    // The same again is no second event.
    const events = (await app.events()).length;
    const since = app.clock.now().toISOString();
    await app.clock.advance(60_000);
    // Nor does it say another reason, another person or a later day.
    expect(await app.staff.owner.ok('abuse.sending_suspend', { ...input, reason: 'Again' })).toMatchObject({
      is_on: true,
      reason,
      set_by: staff.admin.email,
      set_at: since,
    });
    expect((await app.audit('abuse.sending_suspend')).at(-1)).toMatchObject({
      reason: 'Again',
      details: { before: true, after: true },
    });
    expect(await app.events()).toHaveLength(events);
    expect(await app.staff.admin.call('abuse.sending_suspend', input)).toMatchObject({
      would: { what: 'All sending of Codonic is stopped by the platform already.' },
    });

    expect(await app.staff.admin.call('abuse.sending_resume', input)).toMatchObject({
      would: {
        what: 'Codonic would send again. 2 released emails would leave, at the pace of their mailboxes. 1 more waits because its mailbox or sequence is paused.',
      },
    });
    expect(await app.staff.admin.ok('abuse.sending_resume', input)).toMatchObject({ is_on: false });
    expect(await app.staff.admin.call('abuse.sending_resume', input)).toMatchObject({
      would: { what: 'The sending of Codonic is not stopped by the platform.' },
    });
    expect((await app.events()).at(-1)?.name).toBe('pause.ended');
    expect((await app.staff.support.ok('abuse.get', { org_id: codonic.id })).sending_stopped).toBeNull();
  });

  test('it is for an admin, with a reason', async () => {
    const input = { org_id: codonic.id, reason };
    for (const name of ['abuse.sending_suspend', 'abuse.sending_resume'] as const) {
      expect(await app.staff.scoped.refused(name, input)).toMatchObject({ reason: 'role', needs: 'admin' });
      expect(await app.staff.admin.refused(name, { ...input, reason: '' })).toMatchObject({
        reason: 'invalid',
        field: 'reason',
      });
    }
  });
});

describe('the stop of one mailbox', () => {
  test('abuse.mailbox_suspend stops it alone, by its label, and abuse.mailbox_resume lifts it', async () => {
    const input = { org_id: codonic.id, mailbox_id: mailbox, reason };
    const first = await app.staff.admin.call('abuse.mailbox_suspend', input);
    expect(first).toMatchObject({
      status: 'needs_confirm',
      would: {
        what: `"First mailbox" of Codonic would send nothing until the platform lifts it. 3 released emails of 2 sequences would wait, and none is lost. The rest of the organization's sending goes on.`,
      },
    });
    const set = await app.staff.admin.ok('abuse.mailbox_suspend', input);
    expect(set).toMatchObject({
      key: 'abuse.mailbox_suspend',
      org_id: codonic.id,
      mailbox_id: mailbox,
      is_on: true,
      reason,
      set_by: staff.admin.email,
      // It keeps its own state under the stop.
      mailbox: { id: mailbox, label: 'First mailbox', state: 'sending' },
    });
    expect(JSON.stringify([first, set])).not.toContain(address);
    expect((await app.events()).at(-1)).toMatchObject({
      name: 'pause.started',
      params: { paused: 'platform', kind_of_work: 'outbound' },
    });
    const health = await app.staff.support.ok('abuse.get', { org_id: codonic.id });
    expect(health).toMatchObject({
      sending_stopped: null,
      suspended: null,
      mailboxes: { sending: 0, stopped_by_platform: 1 },
    });
    expect(health.history[0]).toMatchObject({
      event: 'pause.started',
      mailbox: { id: mailbox, label: 'First mailbox' },
    });
    // The customer is told, and is not told by whom.
    const told = await app.as.owner.ok('org.get', {});
    expect(told.platform_stops).toMatchObject([
      {
        mailbox_id: mailbox,
        what: 'Sending from one mailbox is stopped by the platform. Ask SuperSEO support.',
      },
    ]);
    const { rows } = await owner().query('select operation, reason from access_log where org_id = $1', [
      codonic.id,
    ]);
    expect(rows).toContainEqual({ operation: 'abuse.mailbox_suspend', reason });

    const events = (await app.events()).length;
    expect(await app.staff.admin.call('abuse.mailbox_suspend', input)).toMatchObject({
      would: { what: '"First mailbox" of Codonic is stopped by the platform already.' },
    });
    expect(await app.staff.admin.ok('abuse.mailbox_suspend', { ...input, reason: 'Again' })).toMatchObject({
      reason,
      set_at: set.set_at,
    });
    expect(await app.events()).toHaveLength(events);

    expect(await app.staff.admin.call('abuse.mailbox_resume', input)).toMatchObject({
      would: { what: '"First mailbox" of Codonic would send again.' },
    });
    expect(await app.staff.admin.ok('abuse.mailbox_resume', input)).toMatchObject({ is_on: false });
    expect((await app.events()).at(-1)?.name).toBe('pause.ended');
    expect(await app.staff.admin.call('abuse.mailbox_resume', input)).toMatchObject({
      would: { what: '"First mailbox" of Codonic is not stopped by the platform.' },
    });
  });

  test('one that paused itself still waits for its customer, and a wider stop still holds', async () => {
    const input = { org_id: codonic.id, mailbox_id: second, reason };
    await app.staff.admin.ok('abuse.mailbox_suspend', input);
    expect(await app.staff.admin.call('abuse.mailbox_resume', input)).toMatchObject({
      would: { what: expect.stringContaining('It also paused itself, and that waits for its customer.') },
    });
    expect(await app.staff.admin.ok('abuse.mailbox_resume', input)).toMatchObject({
      is_on: false,
      mailbox: { state: 'paused_itself' },
    });
    expect((await app.find('mailboxes', second))?.state).toBe('paused_itself');

    const sending = { org_id: codonic.id, mailbox_id: mailbox, reason };
    await app.staff.admin.ok('abuse.mailbox_suspend', sending);
    await app.staff.admin.ok('abuse.sending_suspend', { org_id: codonic.id, reason });
    const say = () => app.staff.admin.call('abuse.mailbox_resume', sending);
    expect(await say()).toMatchObject({
      would: { what: expect.stringContaining("All of the organization's sending is stopped") },
    });
    await app.staff.owner.ok('abuse.suspend', { org_id: codonic.id, reason });
    expect(await say()).toMatchObject({
      would: { what: expect.stringContaining('The organization is suspended') },
    });
  });

  test('what the configuration turned off is named too', async () => {
    const off = await createTestApp({ environment: { OUTBOUND: 'off', AGENTS: 'off' } });
    try {
      const say = async (name: 'abuse.sending_suspend' | 'abuse.suspend') => {
        const input = { org_id: codonic.id, reason };
        await off.staff.owner.ok(name, input);
        const lift = name === 'abuse.suspend' ? 'abuse.unsuspend' : 'abuse.sending_resume';
        const answer = await off.staff.owner.call(lift, input);
        await off.staff.owner.ok(lift, input);
        return answer.status === 'needs_confirm' ? answer.would.what : JSON.stringify(answer);
      };
      expect(await say('abuse.sending_suspend')).toContain('OUTBOUND is off in the configuration.');
      expect(await say('abuse.suspend')).toContain('AGENTS is off in the configuration.');
    } finally {
      await off.close();
    }
  });

  test('every wider stop that still holds is named, for one mailbox and for all sending', async () => {
    const org_id = codonic.id;
    const mine = { org_id, mailbox_id: mailbox, reason };
    await app.staff.admin.ok('abuse.mailbox_suspend', mine);
    await app.staff.admin.ok('abuse.sending_suspend', { org_id, reason });
    const what = async (name: 'abuse.mailbox_resume' | 'abuse.sending_resume' | 'abuse.unsuspend') => {
      const answer = await app.staff.owner.call(
        name,
        (name === 'abuse.mailbox_resume' ? mine : { org_id, reason }) as never,
      );
      return answer.status === 'needs_confirm' ? answer.would.what : JSON.stringify(answer);
    };
    const on = (key: string, of: string | null) =>
      buildFeatureSwitch(app.build, { key, org_id: of, is_on: true, reason });
    const off = (key: string) => owner().query('delete from feature_switches where key = $1', [key]);

    await on('kill.outbound', null);
    for (const name of ['abuse.mailbox_resume', 'abuse.sending_resume'] as const) {
      expect(await what(name)).toContain('would be lifted, and it would still send nothing.');
      expect(await what(name)).toContain('The switch "Stop all sending" is on.');
    }
    await off('kill.outbound');
    await owner().query(
      'update org_settings set outbound_paused = true, outbound_paused_at = now() where org_id = $1',
      [org_id],
    );
    expect(await what('abuse.sending_resume')).toContain('The organization paused its outbound work itself.');
    await owner().query(
      'update org_settings set outbound_paused = false, outbound_paused_at = null where org_id = $1',
      [org_id],
    );

    // A suspension that is lifted: what goes on, and what each stop still holds.
    await app.staff.owner.ok('abuse.suspend', { org_id, reason });
    await on('kill.org_agents', org_id);
    const said = await what('abuse.unsuspend');
    expect(said).toContain('its work would go on, but not all of it.');
    expect(said).toContain(
      'Its agents would stay stopped. The switch "Stop the agents of one organization" is on.',
    );
    expect(said).toContain("Its sending would stay stopped. All of the organization's sending is stopped.");
    expect(said).not.toContain('Its browser work');
  });

  test('what is refused', async () => {
    const { admin, scoped } = app.staff;
    const input = { org_id: codonic.id, mailbox_id: mailbox, reason };
    for (const name of ['abuse.mailbox_suspend', 'abuse.mailbox_resume'] as const) {
      expect(await admin.refused(name, { ...input, mailbox_id: elsewhere })).toMatchObject({
        reason: 'not_found',
      });
      expect(await admin.refused(name, { ...input, reason: '' })).toMatchObject({ field: 'reason' });
      expect(await scoped.refused(name, input)).toMatchObject({ reason: 'role', needs: 'admin' });
    }
    const gone = await connected(codonic.id, people.dana.membershipId, 'Gone', { state: 'removed' });
    expect(await admin.refused('abuse.mailbox_suspend', { ...input, mailbox_id: gone })).toMatchObject({
      reason: 'state',
    });
    expect(
      await app.staffAgent.administer.call('abuse.mailbox_suspend', { ...input, mailbox_id: gone }),
    ).toMatchObject({ status: 'refused', refusal: { reason: 'state' } });
  });
});

describe('a suspension', () => {
  test('abuse.suspend stops everything of the organization, and abuse.unsuspend lifts it', async () => {
    const input = { org_id: codonic.id, reason };
    const { owner: platformOwner, admin, support } = app.staff;
    await buildRun(app.build, { org_id: codonic.id, state: 'running' });
    expect(await platformOwner.call('abuse.suspend', input)).toMatchObject({
      status: 'needs_confirm',
      would: {
        what: 'Codonic would be suspended: its sign-in shows a notice and all its work stops. 1 run would stop after the step that is worked now and go on once the suspension is lifted, and 3 agent logins would be refused. 3 released emails of 2 sequences would wait, and none is lost. Nothing is deleted.',
      },
    });
    expect((await app.as.owner.call('settings.get', {})).status).toBe('ok');
    expect(await platformOwner.ok('abuse.suspend', input)).toMatchObject({
      key: 'abuse.suspend',
      is_on: true,
    });
    expect((await app.events()).at(-1)).toMatchObject({
      name: 'pause.started',
      params: { paused: 'platform', kind_of_work: 'everything' },
    });
    const { rows } = await owner().query(
      "select reason from access_log where org_id = $1 and operation = 'abuse.suspend'",
      [codonic.id],
    );
    expect(rows).toContainEqual({ reason });
    // People and their agent logins are refused, with a notice that names nobody. Others go on.
    for (const caller of [app.as.owner, app.agent.administer]) {
      expect(await caller.refused('settings.get', {})).toMatchObject({
        reason: 'switch',
        next: { text: 'This organization is suspended. Ask SuperSEO support.' },
      });
    }
    expect((await app.other.call('settings.get', {})).status).toBe('ok');
    expect((await support.ok('abuse.get', { org_id: codonic.id })).suspended).toMatchObject({
      reason,
      by: staff.owner.email,
    });
    expect(await platformOwner.call('abuse.suspend', input)).toMatchObject({
      would: { what: 'Codonic is suspended already.' },
    });
    expect(await platformOwner.ok('abuse.suspend', { ...input, reason: 'Again' })).toMatchObject({ reason });

    await admin.ok('abuse.sending_suspend', input);
    expect(await platformOwner.call('abuse.unsuspend', input)).toMatchObject({
      would: { what: expect.stringContaining('Its sending would stay stopped.') },
    });
    expect(await platformOwner.ok('abuse.unsuspend', input)).toMatchObject({ is_on: false });
    expect((await app.events()).at(-1)?.name).toBe('pause.ended');
    expect((await app.agent.administer.call('settings.get', {})).status).toBe('ok');
    expect(await platformOwner.call('abuse.unsuspend', input)).toMatchObject({
      would: { what: 'Codonic is not suspended.' },
    });
  });

  test('it is for the platform owner, with a reason', async () => {
    const input = { org_id: codonic.id, reason };
    for (const name of ['abuse.suspend', 'abuse.unsuspend'] as const) {
      expect(await app.staff.admin.refused(name, input)).toMatchObject({ reason: 'role', needs: 'owner' });
      expect(await app.staff.owner.refused(name, { ...input, reason: '' })).toMatchObject({
        field: 'reason',
      });
    }
  });
});

describe('the levels', () => {
  const google = { warn: 0.05, pause: 0.2 };

  test('abuse.limit_set changes the parts that are given, for every organization', async () => {
    const { owner: platformOwner, support } = app.staff;
    const before = (await support.ok('abuse.list', {})).levels;
    const input = {
      levels: { google_spam_rate_percent: google, self_pauses: { count: 2, days: 28 } },
      reason,
    };
    expect(await platformOwner.call('abuse.limit_set', input)).toMatchObject({
      status: 'needs_confirm',
      would: {
        what: 'For every organization, from the next count: google_spam_rate_percent.warn from 0.1 to 0.05, google_spam_rate_percent.pause from 0.3 to 0.2, self_pauses.count from 3 to 2.',
      },
    });
    expect((await support.ok('abuse.list', {})).levels).toEqual(before);
    const set = await platformOwner.ok('abuse.limit_set', input);
    expect(set).toEqual({
      levels: { ...before, ...input.levels },
      changed_by: staff.owner.email,
      changed_at: app.clock.now().toISOString(),
    });
    const list = await support.ok('abuse.list', {});
    expect(list.levels).toEqual(set.levels);
    const mine = list.items.find(({ org_id }) => org_id === codonic.id);
    expect(mine?.against.find(({ key }) => key === 'google_spam_rate')?.state).toBe('passed');
    expect((await app.audit('abuse.limit_set')).at(-1)).toMatchObject({
      reason,
      details: { changes: [{ key: 'google_spam_rate_percent.warn', before: 0.1, after: 0.05 }, {}, {}] },
    });

    // A later change keeps what the first one set. The same again is no change.
    const more = { levels: { policy_block: { pause_count: 2 } }, reason };
    expect((await platformOwner.ok('abuse.limit_set', more)).levels).toMatchObject({
      google_spam_rate_percent: google,
      policy_block: { pause_count: 2 },
    });
    const events = (await app.events(null)).length;
    expect(await platformOwner.call('abuse.limit_set', more)).toMatchObject({
      would: { what: 'The levels are so already.' },
    });
    await platformOwner.ok('abuse.limit_set', more);
    expect(await app.events(null)).toHaveLength(events);
    await owner().query("delete from platform_settings where key = 'abuse.levels'");
  });

  test('what is refused', async () => {
    const refused = (levels: object) => app.staff.owner.refused('abuse.limit_set', { levels, reason });
    expect(await refused({})).toMatchObject({ reason: 'invalid', field: 'levels' });
    expect(await refused({ google_spam_rate_percent: { warn: 0.3, pause: 0.2 } })).toMatchObject({
      field: 'levels.google_spam_rate_percent.warn',
    });
    expect(await refused({ unsubscribes: { warn: 4, pause_sequence: 3 } })).toMatchObject({
      field: 'levels.unsubscribes.warn',
    });
    const { hard_bounce } = (await app.staff.support.ok('abuse.list', {})).levels;
    expect(await refused({ hard_bounce: { ...hard_bounce, warn_in_day: 9 } })).toMatchObject({
      field: 'levels.hard_bounce.warn_in_day',
    });
    // A level of nothing would pause what did nothing, and part of a part says too little.
    expect(await refused({ policy_block: { pause_count: 0 } })).toMatchObject({ reason: 'invalid' });
    expect(await refused({ hard_bounce: { pause_in_day: 3 } })).toMatchObject({ reason: 'invalid' });
    expect(
      await app.staff.admin.refused('abuse.limit_set', {
        levels: { policy_block: { pause_count: 2 } },
        reason,
      }),
    ).toMatchObject({ reason: 'role', needs: 'owner' });
  });
});

const org_id = codonic.id;
let level = 1;

test('abuse flags report stopped_by_platform for mailbox, sending, and org stops', async () => {
  await switches();
  const box = await connected(org_id, people.dana.membershipId, 'Flag check');
  const flag = await buildAbuseFlag(app.build, { org_id, mailbox_id: box });
  const readFlag = async () =>
    (await app.staff.support.ok('abuse.get', { org_id })).flags.find(({ id }) => id === flag.id);
  expect((await readFlag())?.stopped_by_platform).toBe(false);
  await buildFeatureSwitch(app.build, {
    key: 'abuse.mailbox_suspend',
    org_id,
    mailbox_id: box,
    is_on: true,
    reason,
  });
  expect((await readFlag())?.stopped_by_platform).toBe(true);
  await switches();
  await buildFeatureSwitch(app.build, { key: 'abuse.sending_suspend', org_id, is_on: true, reason });
  expect((await readFlag())?.stopped_by_platform).toBe(true);
  await switches();
  await buildFeatureSwitch(app.build, { key: 'abuse.suspend', org_id, is_on: true, reason });
  expect((await readFlag())?.stopped_by_platform).toBe(true);
  await switches();
});

conforms('admin', 'abuse', () => app, {
  'abuse.list': () => ({}),
  'abuse.get': () => ({ org_id }),
  'abuse.notice_list': () => ({}),
  'abuse.flag_resolve': async ({ build }) => ({
    org_id,
    // An organization has one open flag of a kind for a mailbox.
    flag_id: (
      await buildAbuseFlag(build, {
        org_id,
        mailbox_id: await connected(org_id, people.dana.membershipId, 'Another'),
      })
    ).id,
    note: 'Looked at with them',
  }),
  'abuse.sending_suspend': async () => {
    await switches();
    return { org_id, reason };
  },
  'abuse.sending_resume': async ({ build }) => {
    await switches();
    await buildFeatureSwitch(build, { key: 'abuse.sending_suspend', org_id, is_on: true, reason });
    return { org_id, reason };
  },
  'abuse.mailbox_suspend': async () => {
    await switches();
    return { org_id, mailbox_id: mailbox, reason };
  },
  'abuse.mailbox_resume': async ({ build }) => {
    await switches();
    const key = 'abuse.mailbox_suspend';
    await buildFeatureSwitch(build, { key, org_id, mailbox_id: mailbox, is_on: true, reason });
    return { org_id, mailbox_id: mailbox, reason };
  },
  'abuse.suspend': async () => {
    await switches();
    return { org_id, reason };
  },
  'abuse.unsuspend': async ({ build }) => {
    await switches();
    await buildFeatureSwitch(build, { key: 'abuse.suspend', org_id, is_on: true, reason });
    return { org_id, reason };
  },
  'abuse.limit_set': () => {
    level += 1;
    return { levels: { policy_block: { pause_count: level } }, reason };
  },
});
