import { createTestApp, people, type TestApp } from '@superseo/api/testing';
import { pauseCounts, sendingChecks } from '@superseo/api-contract/manifest/guardrails';
import { json, type Mailboxes } from '@superseo/db';
import { buildMailHealth, buildSequence } from '@superseo/testing/builders/outreach';
import { buildProduct } from '@superseo/testing/builders/product';
import type { Insertable } from 'kysely';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import type { StoredChecks, StoredPause } from '../../../../src/domain/outreach/shapes.ts';
import { complete, dayMs, mailbox, mailVenue, missing, org_id, person, sequence, started } from './world.ts';

let app: TestApp;
let pad: string;
let other: string;
beforeAll(async () => {
  app = await createTestApp();
  pad = (await buildProduct(app.build, { org_id, key: 'pad' })).id;
  other = (await buildProduct(app.build, { org_id, key: 'other' })).id;
  await mailVenue(app);
});
afterAll(() => app.close());

const today = '2027-01-12';
const { membershipId: dana } = people.dana;
const { membershipId: lin } = people.lin;
const now = () => app.clock.now();
const asJob = <Value>(work: Parameters<TestApp['owner']['transaction']>[1]) =>
  app.owner.transaction({ kind: 'job', app: 'app' }, work) as Promise<Value>;

const selfPaused = (values: Partial<Insertable<Mailboxes>> = {}) =>
  mailbox(app, {
    state: 'paused_itself',
    state_reason: '3 hard bounces today, and it pauses itself at 3.',
    paused_at: now(),
    ramp_step: 2,
    cap_today: 8,
    cap_ceiling: 20,
    ...values,
  });
const paused = (values: Partial<Insertable<Mailboxes>> = {}) =>
  mailbox(app, { state: 'paused', state_before: 'sending', paused_at: now(), paused_by: dana, ...values });

describe('outreach.mailbox_list', () => {
  test('lists the newest first in pages, without the removed ones, and filters by state', async () => {
    const own = await createTestApp();
    try {
      const at = (minutes: number) => new Date(own.clock.now().getTime() + minutes * 60_000);
      const first = await mailbox(own, { created_at: at(1) });
      const second = await mailbox(own, { created_at: at(2), state: 'ramping' });
      const third = await mailbox(own, { created_at: at(3) });
      const removed = await mailbox(own, { created_at: at(4), state: 'removed' });
      const page = await own.as.viewer.ok('outreach.mailbox_list', { limit: 2 });
      expect(page.items.map(({ id }) => id)).toEqual([third.id, second.id]);
      const rest = await own.as.viewer.ok('outreach.mailbox_list', { cursor: page.next_cursor ?? '' });
      expect(rest).toMatchObject({ items: [{ id: first.id }], next_cursor: null });
      const ramping = await own.as.viewer.ok('outreach.mailbox_list', { states: ['ramping'] });
      expect(ramping.items.map(({ id }) => id)).toEqual([second.id]);
      const gone = await own.as.viewer.ok('outreach.mailbox_list', { states: ['removed'] });
      expect(gone.items.map(({ id }) => id)).toEqual([removed.id]);
    } finally {
      await own.close();
    }
  });

  test('gives the cap, what was sent today and in 28 days, and the health', async () => {
    const { id, address } = await mailbox(app, { cap_today: 12, cap_ceiling: 20, ramp_step: 3 });
    await buildMailHealth(app.build, {
      org_id,
      mailbox_id: id,
      day: today,
      planned: 9,
      sent: 4,
      hard_bounces: 1,
    });
    await buildMailHealth(app.build, {
      org_id,
      mailbox_id: id,
      day: '2026-12-16',
      sent: 6,
      unsubscribes: 1,
      replies_from_people: 2,
    });
    await buildMailHealth(app.build, { org_id, mailbox_id: id, day: '2026-12-15', sent: 100 });
    const { items } = await app.as.viewer.ok('outreach.mailbox_list', {});
    expect(items.find((one) => one.id === id)).toMatchObject({
      address,
      provider: 'gmail',
      owner: { name: 'Dana Reyes' },
      cap: { today: 12, ceiling: 20, ramp_step: 3 },
      today: { day: today, planned: 9, sent: 4 },
      last_28_days: { sent: 10, hard_bounces: 1, hard_bounce_percent: 10, unsubscribes: 1, replies: 2 },
      platform_hold: null,
      access_ends_at: null,
    });
  });

  test('returns access_ends_at from the connection, or null when missing or disconnected', async () => {
    const expires = new Date('2027-01-19T09:00:00.000Z');
    const expiring = await mailbox(app);
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .updateTable('connections')
        .set({ access_ends_at: expires })
        .where('org_id', '=', org_id)
        .where('id', '=', expiring.connection_id ?? '')
        .execute(),
    );
    const noExpiry = await mailbox(app);
    const detached = await mailbox(app, { connection_id: null, state: 'removed' });
    const { items } = await app.as.viewer.ok('outreach.mailbox_list', { limit: 200 });
    const { items: removed } = await app.as.viewer.ok('outreach.mailbox_list', { states: ['removed'] });
    expect(items.find((one) => one.id === expiring.id)?.access_ends_at).toBe(expires.toISOString());
    expect(items.find((one) => one.id === noExpiry.id)?.access_ends_at).toBeNull();
    expect(removed.find((one) => one.id === detached.id)?.access_ends_at).toBeNull();
    expect((await app.as.viewer.ok('outreach.mailbox_get', { mailbox_id: expiring.id })).access_ends_at).toBe(
      expires.toISOString(),
    );
    expect(
      (await app.as.viewer.ok('outreach.mailbox_get', { mailbox_id: noExpiry.id })).access_ends_at,
    ).toBeNull();
    expect(
      (await app.as.viewer.ok('outreach.mailbox_get', { mailbox_id: detached.id })).access_ends_at,
    ).toBeNull();
  });

  test('says good, warning and stopped, each with its causes', async () => {
    const health = async (id: string) =>
      (await app.as.viewer.ok('outreach.mailbox_get', { mailbox_id: id })).health;
    expect(await health((await mailbox(app)).id)).toEqual({ level: 'good', causes: [] });
    const warned = await mailbox(app);
    await buildMailHealth(app.build, {
      org_id,
      mailbox_id: warned.id,
      day: today,
      sent: 1,
      google_spam_rate: '0.002',
    });
    expect(await health(warned.id)).toEqual({
      level: 'warning',
      causes: [expect.stringContaining('0.2%')],
    });
    const stopped = await selfPaused();
    expect(await health(stopped.id)).toEqual({
      level: 'stopped',
      causes: ['3 hard bounces today, and it pauses itself at 3.'],
    });
    const connecting = await mailbox(app, { state: 'connecting' });
    expect(await health(connecting.id)).toEqual({ level: 'warning', causes: [] });
  });
});

describe('outreach.mailbox_get', () => {
  test('holds the mailbox to the levels that the platform set', async () => {
    const own = await createTestApp();
    try {
      const { id } = await mailbox(own);
      await buildMailHealth(own.build, { org_id, mailbox_id: id, day: today, sent: 1, policy_blocks: 1 });
      const level = async () =>
        (await own.as.viewer.ok('outreach.mailbox_get', { mailbox_id: id })).levels.find(
          ({ key }) => key === 'policy_blocks_day',
        );
      const { pause_count } = pauseCounts.policy_block;
      expect(await level()).toMatchObject({ value: 1, pauses_at: pause_count });
      await own.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
        trx
          .insertInto('platform_settings')
          .values({
            key: 'abuse.levels',
            value: json({ policy_block: { ...pauseCounts.policy_block, pause_count: 9 } }),
          })
          .execute(),
      );
      expect(await level()).toMatchObject({ pauses_at: 9, state: 'under' });
    } finally {
      await own.close();
    }
  });

  test('gives every check, and says of one that never ran that it did not', async () => {
    const checks: StoredChecks = {
      spf: { result: 'passed', found: 'v=spf1 include:_spf.google.com ~all', at: now().toISOString() },
      dmarc: {
        result: 'failed',
        problem: 'The domain has no DMARC record.',
        record_to_add: { type: 'TXT', name: '_dmarc', value: 'v=DMARC1; p=none' },
        at: now().toISOString(),
      },
    };
    const { id } = await mailbox(app, { state: 'checks_failing', checks, checked_at: now() });
    const shown = await app.as.viewer.ok('outreach.mailbox_get', { mailbox_id: id });
    expect(shown.checks.map(({ check }) => check)).toEqual(sendingChecks.map(({ key }) => key));
    const of = (key: string) => shown.checks.find(({ check }) => check === key);
    expect(of('spf')).toMatchObject({ result: 'passed', checked_at: now().toISOString() });
    expect(of('dmarc')).toMatchObject({ result: 'failed', record_to_add: { name: '_dmarc' } });
    expect(of('dkim')).toMatchObject({ result: 'not_run', checked_at: null });
    expect(shown.failing_checks).toEqual(['dmarc']);
    expect(shown.resume).toBeNull();
  });

  test('gives the ramp with its next step, the levels and the days', async () => {
    const { id } = await mailbox(app, {
      state: 'ramping',
      cap_today: 5,
      cap_ceiling: 20,
      ramp_step: 1,
      ramp_started_at: now(),
      ramp_week_started_at: now(),
    });
    await buildMailHealth(app.build, {
      org_id,
      mailbox_id: id,
      day: '2027-01-11',
      cap: 5,
      sent: 5,
      planned: 5,
    });
    await buildMailHealth(app.build, { org_id, mailbox_id: id, day: today, sent: 2, hard_bounces: 2 });
    const shown = await app.as.viewer.ok('outreach.mailbox_get', { mailbox_id: id });
    expect(shown.ramp).toMatchObject({
      steps: [5, 8, 10, 12, 14, 16, 18, 20],
      next: { cap: 8, on: '2027-01-19' },
      ceiling_may_be: 20,
      ceiling_why: expect.stringContaining('4 clean weeks'),
    });
    expect(shown.levels.map(({ key }) => key)).toContain('google_spam_rate');
    expect(shown.levels.find(({ key }) => key === 'hard_bounces_day')).toMatchObject({ value: 2 });
    expect(shown.days.map(({ day, cap }) => [day, cap])).toEqual([
      ['2027-01-11', 5],
      [today, null],
    ]);
  });

  test('gives the sequences that have not ended, and to an agent those of its product', async () => {
    const { id } = await mailbox(app);
    const mine = await buildSequence(app.build, { org_id, product_id: pad, mailbox_id: id });
    const theirs = await buildSequence(app.build, { org_id, product_id: other, mailbox_id: id });
    await buildSequence(app.build, { org_id, product_id: pad, mailbox_id: id, state: 'stopped' });
    const ids = (shown: { sequences: readonly { id: string }[] }) =>
      shown.sequences.map((one) => one.id).sort();
    expect(ids(await app.as.viewer.ok('outreach.mailbox_get', { mailbox_id: id }))).toEqual(
      [mine.id, theirs.id].sort(),
    );
    const agent = app.platformAgent('supervisor', { productId: pad });
    expect(ids(await agent.ok('outreach.mailbox_get', { mailbox_id: id }))).toEqual([mine.id]);
  });

  test('refuses one that is not there', async () => {
    expect(await app.as.viewer.refused('outreach.mailbox_get', { mailbox_id: missing })).toMatchObject({
      reason: 'not_found',
    });
  });
});

describe('outreach.mailbox_check', () => {
  test('queues the checks of the mailbox once, and answers the ones before', async () => {
    const { id } = await mailbox(app, { state: 'checks_failing' });
    const asked = await app.as.member.ok('outreach.mailbox_check', { mailbox_id: id });
    expect(asked).toMatchObject({ mailbox_id: id, asked_at: now().toISOString() });
    expect(asked.checks).toHaveLength(sendingChecks.length);
    const jobs = app.fakes.jobs.of('mail.check_sending').filter(({ payload }) => payload.mailbox_id === id);
    expect(jobs).toMatchObject([
      { payload: { org_id, mailbox_id: id }, key: `mail.check_sending:${id}`, queue: `mailbox:${id}` },
    ]);
    expect((await app.find('mailboxes', id))?.state).toBe('checks_failing');
  });

  test('refuses one that was removed or that lost its access', async () => {
    for (const state of ['removed', 'reconnect_needed']) {
      const { id } = await mailbox(app, { state });
      expect(await app.as.member.refused('outreach.mailbox_check', { mailbox_id: id })).toMatchObject({
        reason: 'state',
      });
    }
  });
});

describe('outreach.mailbox_update', () => {
  test('sets the hours, the name and the header, and has the name checked', async () => {
    const { id } = await mailbox(app, { header_unsubscribe: false });
    const sending_hours = { days: [2, 3, 4], from: '10:00', to: '16:00' };
    const input = { mailbox_id: id, sending_hours, sender_name: 'Lin of Pad', header_unsubscribe: true };
    const shown = await app.as.admin.ok('outreach.mailbox_update', input);
    expect(shown).toMatchObject({ sending_hours, sender_name: 'Lin of Pad', header_unsubscribe: true });
    const jobs = () =>
      app.fakes.jobs.of('mail.check_sending').filter(({ payload }) => payload.mailbox_id === id);
    expect(jobs()).toHaveLength(1);
    await app.as.admin.ok('outreach.mailbox_update', { mailbox_id: id, header_unsubscribe: false });
    expect(jobs()).toHaveLength(1);
  });

  test('lowers the ceiling at once, and raises it only after four clean weeks at it', async () => {
    const { id } = await mailbox(app, { cap_today: 20, cap_ceiling: 20, clean_weeks_at_ceiling: 3 });
    expect(
      await app.as.admin.refused('outreach.mailbox_update', { mailbox_id: id, cap_ceiling: 30 }),
    ).toMatchObject({ reason: 'limit' });
    const ready = await mailbox(app, { cap_today: 20, cap_ceiling: 20, clean_weeks_at_ceiling: 4 });
    const raised = await app.as.admin.ok('outreach.mailbox_update', {
      mailbox_id: ready.id,
      cap_ceiling: 30,
    });
    expect(raised.cap).toMatchObject({ today: 20, ceiling: 30 });
    expect(await app.find('mailboxes', ready.id)).toMatchObject({ clean_weeks_at_ceiling: 0 });
    const lowered = await app.as.admin.ok('outreach.mailbox_update', { mailbox_id: id, cap_ceiling: 10 });
    expect(lowered.cap).toMatchObject({ today: 10, ceiling: 10 });
  });

  test('refuses nothing to change, hours that end before they begin, and a removed mailbox', async () => {
    const { id } = await mailbox(app);
    expect(await app.as.admin.refused('outreach.mailbox_update', { mailbox_id: id })).toMatchObject({
      reason: 'invalid',
    });
    expect(
      await app.as.admin.refused('outreach.mailbox_update', {
        mailbox_id: id,
        sending_hours: { days: [1], from: '17:00', to: '09:00' },
      }),
    ).toMatchObject({ reason: 'invalid', field: 'sending_hours.to' });
    const gone = await mailbox(app, { state: 'removed' });
    expect(
      await app.as.admin.refused('outreach.mailbox_update', { mailbox_id: gone.id, sender_name: 'Dana' }),
    ).toMatchObject({ reason: 'state' });
  });
});

describe('what waits for a yes when a mailbox changes', () => {
  const waiting = async (values: object = {}) => {
    const made = await complete(app, pad, { people: 1, input: values });
    const asked = await app.as.member.call('outreach.sequence_start', { sequence_id: made.id });
    if (asked.status !== 'pending_approval') throw new Error(JSON.stringify(asked));
    const state = async () => ({
      sequence: (await app.find('sequences', made.id))?.state,
      approval: (await app.find('approvals', asked.approval.id))?.state,
    });
    return { ...made, state };
  };
  const waits = { sequence: 'waiting_for_approval', approval: 'pending' };
  const withdrawn = { sequence: 'draft', approval: 'cancelled' };
  const hours = { days: [2, 3], from: '10:00', to: '16:00' };

  test('the hours withdraw it where the sequence has none of its own, and the name always', async () => {
    const goes = await waiting();
    const update = (mailbox_id: string, input: object) =>
      app.as.admin.ok('outreach.mailbox_update', { mailbox_id, ...input });
    await update(goes.mailbox.id, { header_unsubscribe: false });
    expect(await goes.state()).toEqual(waits);
    await update(goes.mailbox.id, { sending_hours: hours });
    expect(await goes.state()).toEqual(withdrawn);

    const own = await waiting({ sending_hours: { days: [1, 2, 3], from: '09:00', to: '12:00' } });
    await update(own.mailbox.id, { sending_hours: hours });
    expect(await own.state()).toEqual(waits);
    await update(own.mailbox.id, { sender_name: 'Dana of Pad' });
    expect(await own.state()).toEqual(withdrawn);
  });

  test('a sequence that runs keeps the hours that were approved', async () => {
    const runs = await started(app, pad, { people: 1 });
    const before = (await app.find('sequences', runs.id))?.sending_hours;
    expect(before).toMatchObject({ days: expect.any(Array), from: expect.any(String) });
    await app.as.admin.ok('outreach.mailbox_update', { mailbox_id: runs.mailbox.id, sending_hours: hours });
    expect(await app.find('sequences', runs.id)).toMatchObject({ state: 'running', sending_hours: before });
  });
});

describe('outreach.mailbox_pause', () => {
  test('stops the mailbox and holds the people of its sequences, who keep their place', async () => {
    const { id } = await mailbox(app, { cap_today: 12 });
    const of = await sequence(app, pad, { state: 'running', mailbox_id: id });
    const next = await person(app, pad, of);
    const between = await person(app, pad, of, { enrollment: { state: 'waiting', step_sent: 1 } });
    const last = await person(app, pad, of, { enrollment: { state: 'waiting', step_sent: 2 } });
    const away = await person(app, pad, of, {
      enrollment: {
        state: 'held',
        held_reason: 'out_of_office',
        held_until: new Date(now().getTime() + dayMs),
      },
    });
    const draft = await person(app, pad, await sequence(app, pad, { mailbox_id: id }));
    const answer = await app.as.member.ok('outreach.mailbox_pause', {
      mailbox_id: id,
      reason: 'A new domain',
    });
    expect(answer).toMatchObject({
      people_held: 2,
      mailbox: { state: 'paused', state_reason: 'A new domain', health: { level: 'stopped' } },
    });
    const held = async (one: { enrollment: { id: string } }) =>
      app.find('sequence_enrollments', one.enrollment.id);
    expect(await held(next)).toMatchObject({ state: 'held', held_reason: 'mailbox_stopped', step_sent: 0 });
    expect(await held(between)).toMatchObject({ state: 'held', step_sent: 1 });
    expect(await held(last)).toMatchObject({ state: 'waiting' });
    expect(await held(away)).toMatchObject({ state: 'held', held_reason: 'out_of_office' });
    expect(await held(draft)).toMatchObject({ state: 'scheduled' });
    // Chapter 21 section 12: a sequence whose mailbox stopped sending pauses itself, and a person resumes it.
    expect(answer.sequences_paused).toEqual([{ id: of.id, name: of.name }]);
    const row = await app.find('sequences', of.id);
    expect(row).toMatchObject({ state: 'paused_itself', paused_at: now() });
    expect(row?.state_reason).toContain('stopped sending');
    expect(await app.find('mailboxes', id)).toMatchObject({
      paused_by: lin,
      state_before: 'sending',
      pause_history: [{ why: 'A new domain', by: lin, signal: null, people_held: 2, cap_before: 12 }],
    });
    const told = (await app.events()).slice(-2).map(({ name, record_id }) => ({ name, record_id }));
    expect(told).toHaveLength(2);
    expect(told).toEqual(
      expect.arrayContaining([
        { name: 'mailbox.paused', record_id: id },
        { name: 'sequence.paused_itself', record_id: of.id },
      ]),
    );
    expect(JSON.stringify((await app.audit('outreach.mailbox_pause')).at(-1))).toContain('A new domain');
  });

  test('refuses one that sends nothing', async () => {
    for (const state of ['connecting', 'paused', 'removed'] as const) {
      const { id } = await mailbox(app, { state, ...(state === 'paused' ? { paused_at: now() } : {}) });
      expect(await app.as.member.refused('outreach.mailbox_pause', { mailbox_id: id })).toMatchObject({
        reason: 'state',
      });
    }
  });
});

describe('outreach.mailbox_resume', () => {
  test('any member starts one again that a person paused, at the cap it had', async () => {
    const { id } = await mailbox(app, { cap_today: 12, state: 'ramping' });
    const of = await sequence(app, pad, { state: 'running', mailbox_id: id });
    const due = await person(app, pad, of, {
      enrollment: { next_send_at: new Date(now().getTime() - dayMs) },
    });
    const later = new Date('2027-01-20T10:00:00Z');
    const ahead = await person(app, pad, of, { enrollment: { next_send_at: later } });
    const waits = await person(app, pad, of, {
      enrollment: { state: 'waiting', step_sent: 1, next_send_at: null },
    });
    await app.as.member.ok('outreach.mailbox_pause', { mailbox_id: id });
    const would = await app.as.member.call('outreach.mailbox_resume', { mailbox_id: id });
    expect(would).toMatchObject({
      status: 'needs_confirm',
      would: { what: expect.stringContaining('12 a day at most. People who were held and go on: 3') },
    });
    expect(JSON.stringify(would)).toContain('resumed one by one');
    const answer = await app.as.member.ok('outreach.mailbox_resume', { mailbox_id: id });
    expect(answer).toMatchObject({
      people_scheduled: 3,
      mailbox: { state: 'ramping', state_reason: null, cap: { today: 12 } },
      sequences_waiting: [{ id: of.id, name: of.name }],
    });
    expect((await app.find('sequences', of.id))?.state).toBe('paused_itself');
    const at = async (one: { enrollment: { id: string } }) => {
      const row = await app.find('sequence_enrollments', one.enrollment.id);
      expect(row).toMatchObject({ state: 'scheduled', held_reason: null });
      return new Date(String(row?.next_send_at?.toISOString())).getTime();
    };
    expect(await at(due)).toBeGreaterThanOrEqual(now().getTime());
    expect(await at(ahead)).toBeGreaterThanOrEqual(later.getTime());
    // Its second step waits three days from the send of the first.
    expect(await at(waits)).toBeGreaterThanOrEqual(now().getTime() + 3 * dayMs);
    const { pauses, resume } = await app.as.viewer.ok('outreach.mailbox_get', { mailbox_id: id });
    expect(resume).toBeNull();
    expect(pauses).toMatchObject([
      { by_itself: false, by: { name: 'Lin Wei' }, resumed: { by: { name: 'Lin Wei' }, cap_after: 12 } },
    ]);
    expect((await app.events()).at(-1)).toMatchObject({ name: 'mailbox.resumed', record_id: id });
  });

  test('after it paused itself its person or an owner starts it, one step lower', async () => {
    const pause: Partial<StoredPause> = {
      at: now().toISOString(),
      signal: 'hard_bounce',
      why: '3 hard bounces today',
      people_held: 0,
      cap_before: 8,
    };
    const { id } = await selfPaused({ pause_history: JSON.stringify([pause]) as never });
    const seen = await app.as.member.ok('outreach.mailbox_get', { mailbox_id: id });
    expect(seen.resume).toMatchObject({ may_you: false, why_not: expect.any(String), cap_after: 5 });
    expect(seen.pauses).toMatchObject([{ by_itself: true, by: null, signal: 'hard_bounce', resumed: null }]);
    for (const caller of [app.as.member, app.as.admin]) {
      expect(await caller.refused('outreach.mailbox_resume', { mailbox_id: id })).toMatchObject({
        reason: 'role',
      });
    }
    const answer = await app.as.owner.ok('outreach.mailbox_resume', { mailbox_id: id });
    expect(answer.mailbox).toMatchObject({ state: 'ramping', cap: { today: 5 } });
    expect(await app.find('mailboxes', id)).toMatchObject({
      paused_at: null,
      pause_history: [{ signal: 'hard_bounce', resumed_by: dana, cap_after: 5 }],
    });
    const own = await selfPaused({ owner_member_id: lin });
    expect((await app.as.member.ok('outreach.mailbox_resume', { mailbox_id: own.id })).mailbox.state).toBe(
      'ramping',
    );
  });

  test('a pause by hand leaves the week of the ramp as it is, and one of its own starts it anew', async () => {
    const began = new Date(now().getTime() - 4 * dayMs);
    const by_hand = await paused({ state_before: 'ramping', ramp_week_started_at: began });
    await app.as.member.ok('outreach.mailbox_resume', { mailbox_id: by_hand.id });
    expect(await app.find('mailboxes', by_hand.id)).toMatchObject({ ramp_week_started_at: began });
    const itself = await selfPaused({ ramp_week_started_at: began });
    await app.as.owner.ok('outreach.mailbox_resume', { mailbox_id: itself.id });
    expect(await app.find('mailboxes', itself.id)).toMatchObject({ ramp_week_started_at: now() });
  });

  test('tells each role whether it may', async () => {
    const { id } = await paused();
    const may = async (role: 'owner' | 'admin' | 'member' | 'viewer') =>
      (await app.as[role].ok('outreach.mailbox_get', { mailbox_id: id })).resume;
    for (const role of ['owner', 'admin', 'member'] as const) {
      expect(await may(role), role).toMatchObject({ may_you: true, why_not: null });
    }
    expect(await may('viewer')).toMatchObject({
      may_you: false,
      why_not: expect.stringContaining('A member'),
    });
  });

  test('waits for the daily limit of the provider', async () => {
    const until = new Date(now().getTime() + dayMs);
    const { id } = await selfPaused({ resume_not_before: until });
    expect(await app.as.owner.refused('outreach.mailbox_resume', { mailbox_id: id })).toMatchObject({
      reason: 'limit',
    });
    const shown = await app.as.owner.ok('outreach.mailbox_get', { mailbox_id: id });
    expect(shown.resume).toMatchObject({ may_you: false, not_before: until.toISOString() });
  });

  test('does not lift the hold of the platform, a failing check or lost access', async () => {
    const held = await paused();
    await asJob((trx) =>
      trx
        .insertInto('feature_switches')
        .values({ key: 'abuse.mailbox_suspend', org_id, mailbox_id: held.id, is_on: true, set_at: now() })
        .execute(),
    );
    expect(await app.as.owner.refused('outreach.mailbox_resume', { mailbox_id: held.id })).toMatchObject({
      reason: 'switch',
    });
    expect((await app.as.viewer.ok('outreach.mailbox_get', { mailbox_id: held.id })).platform_hold).toEqual({
      since: now().toISOString(),
    });
    const checks: StoredChecks = { spf: { result: 'failed', at: now().toISOString() } };
    const failing = await paused({ checks });
    const silent = await paused({ last_synced_at: new Date(now().getTime() - 2 * dayMs) });
    const lost = await mailbox(app, { state: 'reconnect_needed' });
    const sends = await mailbox(app);
    for (const { id } of [failing, silent, lost, sends]) {
      expect(await app.as.owner.refused('outreach.mailbox_resume', { mailbox_id: id })).toMatchObject({
        reason: 'state',
      });
    }
  });

  test('is a person alone, and never an agent', async () => {
    const { id } = await paused();
    expect(await app.agent.administer.refused('outreach.mailbox_resume', { mailbox_id: id })).toMatchObject({
      reason: 'never',
    });
  });

  test('goes by its cap when nobody knows whether it was still ramping', async () => {
    const low = await paused({ state_before: null, cap_today: 8, cap_ceiling: 20 });
    const full = await paused({ state_before: null, cap_today: 20, cap_ceiling: 20 });
    const state = async (id: string) =>
      (await app.as.owner.ok('outreach.mailbox_resume', { mailbox_id: id })).mailbox.state;
    expect(await state(low.id)).toBe('ramping');
    expect(await state(full.id)).toBe('sending');
  });
});
