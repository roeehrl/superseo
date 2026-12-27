/**
 * Nine weeks of a mailbox on a clock that is moved, against a Gmail of the test: chapter 23 section 17. The ramp goes
 * up step by step, no day goes over its cap, and a day off is not made up for.
 */
import { createTestApp, type TestApp } from '@superseo/api/testing';
import { emailPacing } from '@superseo/api-contract/manifest/guardrails';
import { sql } from 'kysely';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { mailVenue, optOut, studio } from '../../api/test/routes/main/outreach/world.ts';
import { createTestWorker, type TestWorker } from '../src/testing.ts';
import { day, find, minute, query, setGoogleApp } from './mailbox_reading/world.ts';
import { createSendingGmail, type SendingGmail } from './sequence_mail/outside.ts';
import { at, type Open, openSequence, overWaits, sendTo } from './sequence_mail/world.ts';

let app: TestApp;
let worker: TestWorker;
let gmail: SendingGmail;

beforeAll(async () => {
  app = await createTestApp({ outside: (input, init) => gmail.reach(input, init) });
  gmail = createSendingGmail(app.clock);
  worker = await createTestWorker(app);
  await setGoogleApp(app);
  await mailVenue(app);
});
afterAll(async () => {
  await worker?.close();
  await app?.close();
});

/** Whoever is signed in stays so over the weeks. */
const staySignedIn = () =>
  query(
    app,
    sql`update sessions set signed_in_at = ${app.clock.now()}, last_used_at = ${app.clock.now()},
      expires_at = ${new Date(app.clock.now().getTime() + 14 * day)}`,
  );

const works = [
  'bakery',
  'museum',
  'ferry line',
  'bike shop',
  'choir',
  'vineyard',
  'library',
  'harbour',
  'theatre',
  'school',
];
const parts = [
  'opening page',
  'timetable',
  'print style',
  'colour picker',
  'photo wall',
  'search field',
  'booking form',
  'site map',
  'footer',
  'news page',
  'map',
  'price list',
  'menu',
  'archive',
  'contact page',
];
let people = 0;
/** A sentence for each person that is written to nobody else. */
const lineOf = (person: number): string =>
  `The ${parts[person % parts.length]} that you made for the ${works[Math.floor(person / parts.length) % works.length]} reads well.`;
/** The hours of every reader are open then, with the ten minutes over which a morning begins. */
const opens = (morning: Date) => new Date(morning.getTime() + 130 * minute);

/** One more sequence of the mailbox, whose people are all due on this day: one more than the day has room for. */
async function start(open: Open, cap: number): Promise<void> {
  await staySignedIn();
  const { id } = await app.as.member.ok('outreach.sequence_create', {
    product_id: open.product.id,
    lead_kind: 'buyer',
    name: `Studios of ${app.clock.now().toISOString().slice(0, 10)}`,
    mailbox_id: open.mailbox.id,
    cap_per_day: cap,
    steps: [
      {
        subject: 'A question for {{lead_name}}',
        body: 'Hi {{first_name}},\n\n{{personal_line}}\n\nWould a plain HTML editor help your studio?',
      },
    ],
    opt_out_line: optOut,
  });
  for (let turn = 0; turn <= cap; turn += 1) {
    people += 1;
    const one = await studio(app, open.product.id);
    await app.as.member.ok('outreach.sequence_enroll', {
      sequence_id: id,
      lead_id: one.lead.id,
      personal_line: lineOf(people),
      lead_fact_id: one.fact.id,
    });
  }
  const asked = await app.as.member.call('outreach.sequence_start', { sequence_id: id });
  if (asked.status !== 'pending_approval') throw new Error(JSON.stringify(asked));
  await app.approve(asked.approval.id);
  expect(await app.runApproved(asked.approval.id)).toMatchObject({ status: 'ok' });
  // Further apart than the longest gap between two mails, so that each is looked at once.
  await query(
    app,
    sql`update sequence_enrollments e set next_send_at = ${opens(app.clock.now())}::timestamptz
        + interval '9 minutes' * (select count(*) from sequence_enrollments o
            where o.sequence_id = e.sequence_id and o.id < e.id)
      where e.sequence_id = ${id}`,
  );
}

/** One day of the worker: the sweep in the morning, and then each person at their time, as the sweep queues them. */
async function workDay(open: Open, morning: Date): Promise<void> {
  const ends = new Date(morning.getTime() + 12 * 60 * minute);
  await at(app, open, morning);
  await overWaits(app, worker.tick());
  for (;;) {
    const [next] = await query<{ id: string; sequence_id: string; next_send_at: Date }>(
      app,
      sql`select e.id, e.sequence_id, e.next_send_at from sequence_enrollments e join sequences s on s.id = e.sequence_id
        where s.mailbox_id = ${open.mailbox.id} and s.state = 'running' and e.state in ('scheduled', 'waiting')
          and e.next_send_at < ${ends} order by e.next_send_at, e.id limit 1`,
    );
    if (next === undefined) return;
    await at(app, open, next.next_send_at);
    await sendTo(app, worker, { ...open, id: next.sequence_id }, next.id);
  }
}

test('the ramp goes up a step each clean week, no day goes over its cap, and nothing is caught up', async () => {
  const cap = 5;
  const open = await openSequence(app, gmail, {
    people: 1,
    mailbox: {
      state: 'ramping',
      cap_today: cap,
      ramp_step: 1,
      cap_ceiling: 20,
      checked_at: new Date('2030-01-01'),
    },
  });
  const box = () => find(app, 'mailboxes', open.mailbox.id);
  const sentOn = (from: Date) =>
    gmail.state.mails.filter(({ labels, at: time }) => {
      const passed = time.getTime() - from.getTime();
      return labels.includes('SENT') && passed >= 0 && passed < day;
    });
  // Wednesday, before the hours open in Lisbon and everywhere else that the people are.
  const wednesday = new Date('2027-01-13T06:00:00Z');
  const caps: number[] = [];
  for (let week = 0; week < 9; week += 1) {
    const morning = new Date(wednesday.getTime() + week * 7 * day);
    const thursday = new Date(morning.getTime() + day);
    await at(app, open, morning);
    // The week is over a little after its first mail. The sweep of the next minutes sees it.
    const { ramp_week_started_at } = await box();
    if (ramp_week_started_at !== null) {
      const due = new Date((ramp_week_started_at as Date).getTime() + 7 * day);
      expect(due.getTime()).toBeLessThanOrEqual(thursday.getTime());
      await at(app, open, due);
      await overWaits(app, worker.tick());
    }
    const { cap_today } = await box();
    caps.push(Number(cap_today));
    const today = week === 0 ? morning : thursday;
    await at(app, open, today);
    await start(open, Number(cap_today));
    // In the fourth week the worker is down for the whole of that day.
    const first = week === 3 ? new Date(today.getTime() + day) : today;
    if (week === 3) await at(app, open, first);
    await workDay(open, first);
    expect(sentOn(first)).toHaveLength(Number(cap_today));
    if (week === 3) expect(sentOn(today)).toEqual([]);
  }
  expect(caps).toEqual([...emailPacing.ramp, 20]);
  expect(await box()).toMatchObject({ state: 'sending', cap_today: 20 });
  // Uneven gaps of several minutes, and nobody was written to twice.
  const times = gmail.state.mails.map(({ at: time }) => time.getTime());
  const gaps = times.slice(1).map((time, index) => time - Number(times[index]));
  expect(Math.min(...gaps)).toBeGreaterThanOrEqual(3 * minute);
  const written = gmail.sending.sent.map(({ to, subject }) => `${to} ${subject}`);
  expect(new Set(written).size).toBe(written.length);
}, 600_000);
