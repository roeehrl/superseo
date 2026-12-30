/** `mail.check_sending` over the real adapter of Gmail and a DNS that is scripted: chapter 14 section 4.2. */
import { generateKeyPairSync } from 'node:crypto';
import type { StoredChecks } from '@superseo/api/outreach';
import { createTestApp, people, type TestApp } from '@superseo/api/testing';
import { sendingChecks } from '@superseo/api-contract/manifest/guardrails';
import { json } from '@superseo/db';
import { buildStandingApproval } from '@superseo/testing/builders/draft';
import { buildProduct } from '@superseo/testing/builders/product';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { mailbox, mailVenue, person, sequence } from '../../api/test/routes/main/outreach/world.ts';
import { joinText } from '../src/sequence_mail_jobs/dns.ts';
import { keyBits } from '../src/sequence_mail_jobs/records.ts';
import { createTestWorker, type TestWorker } from '../src/testing.ts';
import { eventsOf, find, minute, org_id, query, type Row, setGoogleApp } from './mailbox_reading/world.ts';
import {
  createDns,
  createSendingGmail,
  type FakeDns,
  refusal,
  type SendingGmail,
} from './sequence_mail/outside.ts';
import { alone, connectMailbox, overWaits } from './sequence_mail/world.ts';

const day = 24 * 60 * minute;
let app: TestApp;
let worker: TestWorker;
let gmail: SendingGmail;
let dns: FakeDns;

const keyOf = (bits: number) =>
  generateKeyPairSync('rsa', { modulusLength: bits })
    .publicKey.export({ type: 'spki', format: 'der' })
    .toString('base64');
const long = keyOf(2048);
const short = keyOf(1024);

beforeAll(async () => {
  app = await createTestApp({ outside: (input, init) => gmail.reach(input, init) });
  gmail = createSendingGmail(app.clock);
  worker = await createTestWorker(app, { parts: { fetch: (input, init) => dns.reach(input, init) } });
  await setGoogleApp(app);
});
afterAll(async () => {
  await worker?.close();
  await app?.close();
});
beforeEach(async () => {
  await worker.pool.query('delete from graphile_worker._private_jobs');
  dns = createDns();
  gmail.reset();
});

let made = 0;
/** A mailbox whose domain has everything right, unless the test takes something away. */
async function open(values: Row = {}, given: { domain?: string } = {}) {
  made += 1;
  const domain = given.domain ?? `check-${made}.example`;
  const address = `dana${made}@${domain}`;
  const { id } = await mailbox(app, {
    state: 'connecting',
    address,
    domain,
    sender_name: people.dana.name,
    ...values,
  });
  await connectMailbox(app, gmail, id, address);
  gmail.sending.arrivesWith = {
    'DKIM-Signature': `v=1; a=rsa-sha256; c=relaxed/relaxed; d=${domain}; s=google; b=abc`,
    'Authentication-Results': `mx.google.com; dkim=pass header.i=@${domain}; spf=pass; dmarc=pass`,
  };
  dns.set('TXT', domain, 'google-site-verification=x', 'v=spf1 include:_spf.google.com ~all');
  // A key of 2048 bits is longer than one part of a record may be.
  dns.set(
    'TXT',
    `google._domainkey.${domain}`,
    `"v=DKIM1; k=rsa; p=${long.slice(0, 200)}" "${long.slice(200)}"`,
  );
  dns.set('TXT', `_dmarc.${domain}`, `v=DMARC1; p=none; rua=mailto:reports@${domain}`);
  dns.set('MX', domain, '5 b.example.', '1 smtp.google.com.');
  return { id, domain, address };
}
type Open = Awaited<ReturnType<typeof open>>;

async function check({ id }: Pick<Open, 'id'>) {
  await worker.add(
    'mail.check_sending',
    { org_id, mailbox_id: id },
    { key: `mail.check_sending:${id}`, queue: `mailbox:${id}` },
  );
  return (await overWaits(app, worker.work())).filter(({ kind }) => kind === 'mail.check_sending');
}
const row = ({ id }: Pick<Open, 'id'>) => find(app, 'mailboxes', id);
const checksOf = async (of: Open) => (await row(of)).checks as Required<StoredChecks>;
const done = [{ outcome: 'done' }];
const tasksOf = ({ id }: Pick<Open, 'id'>) =>
  query<Row>(app, sql`select * from tasks where record_id = ${id} order by created_at`);
/** So many turns of the sweep, a minute or more apart, with how each round of the checks ended. */
async function minutes(count: number, apart = 1): Promise<string[]> {
  const ends: string[] = [];
  for (let turn = 0; turn < count; turn += 1) {
    if (turn > 0) app.clock.advance(apart * minute);
    for (const { kind, outcome } of await overWaits(app, worker.tick())) {
      if (kind === 'mail.check_sending') ends.push(outcome);
    }
  }
  return ends;
}

describe('a mailbox whose checks pass', () => {
  test('is asked for by a person, starts its ramp, and keeps what each check found', async () => {
    const of = await open();
    await app.as.member.ok('outreach.mailbox_check', { mailbox_id: of.id });
    // The job that the operation queued, as it queued it.
    const [asked] = app.fakes.jobs.of('mail.check_sending').slice(-1);
    await worker.add('mail.check_sending', { ...asked?.payload }, { key: String(asked?.key) });
    expect(
      (await overWaits(app, worker.work())).filter(({ kind }) => kind === 'mail.check_sending'),
    ).toMatchObject(done);
    const after = await row(of);
    expect(after).toMatchObject({
      state: 'ramping',
      checked_at: app.clock.now(),
      account_limit_kind: 'paid',
      state_reason: null,
    });
    const checks = await checksOf(of);
    expect(Object.keys(checks).sort()).toEqual(sendingChecks.map(({ key }) => key).sort());
    expect(Object.values(checks).map(({ result }) => result)).toEqual(sendingChecks.map(() => 'passed'));
    expect(checks.spf.found).toBe('v=spf1 include:_spf.google.com ~all');
    expect(checks.dkim.found).toBe(`2048 bits at google._domainkey.${of.domain}`);
    expect(checks.replies.found).toBe('smtp.google.com, b.example');
    expect(checks.account_limit.found).toContain('2,000 messages a day');
    expect(await eventsOf(app, of.id)).toEqual(['outreach.mailbox_check', 'mailbox.checks_passed']);
    expect(gmail.sending.sent).toMatchObject([{ to: of.address }]);
    const shown = await app.as.viewer.ok('outreach.mailbox_get', { mailbox_id: of.id });
    expect(shown.failing_checks).toEqual([]);
  });

  test('stays as it is on the next day, with a mail of that day', async () => {
    const of = await open({ state: 'sending', checked_at: null });
    await check(of);
    app.clock.advance(day);
    expect(await check(of)).toMatchObject(done);
    expect(await row(of)).toMatchObject({ state: 'sending', checked_at: app.clock.now() });
    expect(gmail.sending.sent).toHaveLength(2);
    expect(await eventsOf(app, of.id)).toEqual([]);
  });

  test('is looked at each day by the sweep', async () => {
    const of = await open({
      state: 'ramping',
      checked_at: new Date(app.clock.now().getTime() - 25 * 60 * minute),
    });
    await overWaits(app, worker.tick());
    expect(await row(of)).toMatchObject({ state: 'ramping', checked_at: expect.any(Date) });
    expect((await checksOf(of)).dkim.result).toBe('passed');
  });

  test('takes the name of the account while it is new, and holds it against the members list', async () => {
    const of = await open({ sender_name: '' });
    await check(of);
    // Accepts human or shared-persona mailbox sender names (only blank/impersonal addresses fail).
    expect(await row(of)).toMatchObject({ state: 'ramping', sender_name: 'Dana' });
    expect((await checksOf(of)).sender_name).toMatchObject({
      result: 'passed',
      found: 'Dana (mailbox sender)',
    });
  });
});

describe('a record that is missing or wrong', () => {
  const cases: [string, (of: Open) => void, 'spf' | 'dkim' | 'dmarc', RegExp, (of: Open) => object | null][] =
    [
      [
        'no SPF',
        ({ domain }) => dns.set('TXT', domain, 'something else'),
        'spf',
        /has no SPF record/,
        ({ domain }) => ({ type: 'TXT', name: domain, value: 'v=spf1 include:_spf.google.com ~all' }),
      ],
      [
        'an SPF without Google',
        ({ domain }) => {
          dns.set('TXT', domain, 'v=spf1 include:mail.example -all');
          dns.set('TXT', 'mail.example', 'v=spf1 ip4:192.0.2.1 -all');
        },
        'spf',
        /does not allow the servers of Google/,
        ({ domain }) => ({
          type: 'TXT',
          name: domain,
          value: 'v=spf1 include:_spf.google.com include:mail.example -all',
        }),
      ],
      [
        'Google after the word for everybody',
        ({ domain }) => dns.set('TXT', domain, 'v=spf1 -all include:_spf.google.com'),
        'spf',
        /does not allow/,
        ({ domain }) => expect.objectContaining({ name: domain }),
      ],
      [
        'two SPF records',
        ({ domain }) => dns.set('TXT', domain, 'v=spf1 include:_spf.google.com ~all', 'v=spf1 -all'),
        'spf',
        /more than one SPF record/,
        ({ domain }) => expect.objectContaining({ name: domain }),
      ],
      [
        'an SPF with too many lookups',
        ({ domain }) => {
          const names = Array.from({ length: 11 }, (_, index) => `s${index}.example`);
          dns.set('TXT', domain, `v=spf1 ${names.map((name) => `include:${name}`).join(' ')} ~all`);
        },
        'spf',
        /more than 10 lookups/,
        () => null,
      ],
      [
        'no DMARC',
        ({ domain }) => dns.state.records.delete(`TXT _dmarc.${domain}`),
        'dmarc',
        /has no DMARC record/,
        ({ domain, address }) => ({
          type: 'TXT',
          name: `_dmarc.${domain}`,
          value: `v=DMARC1; p=none; rua=mailto:${address}`,
        }),
      ],
      [
        'a DMARC without an address',
        ({ domain }) => dns.set('TXT', `_dmarc.${domain}`, 'v=DMARC1; p=reject; adkim=r'),
        'dmarc',
        /names no address for reports/,
        ({ domain, address }) => ({
          type: 'TXT',
          name: `_dmarc.${domain}`,
          value: `v=DMARC1; p=reject; adkim=r; rua=mailto:${address}`,
        }),
      ],
      [
        'the key that Google signs with by itself',
        ({ domain }) => {
          gmail.sending.arrivesWith = {
            'DKIM-Signature': `v=1; a=rsa-sha256; d=${domain.replace('.', '-')}.20230601.gappssmtp.com; s=20230601; b=x`,
            'Authentication-Results': 'mx.google.com; dkim=pass; spf=pass',
          };
        },
        'dkim',
        /did not arrive signed/,
        ({ domain }) => expect.objectContaining({ name: `google._domainkey.${domain}` }),
      ],
      [
        'a short key',
        ({ domain }) => dns.set('TXT', `google._domainkey.${domain}`, `v=DKIM1; k=rsa; p=${short}`),
        'dkim',
        /has 1024 bits, and 2048 are needed/,
        ({ domain }) => expect.objectContaining({ name: `google._domainkey.${domain}` }),
      ],
      [
        'a key that is gone',
        ({ domain }) => dns.set('TXT', `google._domainkey.${domain}`, 'v=DKIM1; k=rsa; p='),
        'dkim',
        /does not hold/,
        ({ domain }) => expect.objectContaining({ name: `google._domainkey.${domain}` }),
      ],
    ];
  test.each(cases)(
    '%s keeps it from sending and names the record',
    async (_name, change, key, problem, record) => {
      const of = await open();
      change(of);
      expect(await check(of)).toMatchObject(done);
      const words = { spf: 'SPF', dkim: 'DKIM', dmarc: 'DMARC' }[key];
      expect(await row(of)).toMatchObject({ state: 'checks_failing', state_reason: `Failing: ${words}.` });
      const found = (await checksOf(of))[key];
      expect(found).toMatchObject({ result: 'failed', problem: expect.stringMatching(problem) });
      expect(found.record_to_add ?? null).toEqual(record(of));
      expect(await eventsOf(app, of.id)).toEqual(['mailbox.check_failed']);
    },
  );

  test('what does not gate is said, and it sends', async () => {
    const of = await open({ sender_name: 'The Codonic team' });
    dns.state.records.delete(`MX ${of.domain}`);
    dns.set('TXT', of.domain, 'v=spf1 include:_spf.google.com include:sendgrid.net ~all');
    dns.set('TXT', 'sendgrid.net', 'v=spf1 ip4:192.0.2.0/24 ~all');
    await check(of);
    expect(await row(of)).toMatchObject({ state: 'ramping' });
    const checks = await checksOf(of);
    expect(checks.replies).toMatchObject({
      result: 'failed',
      record_to_add: { type: 'MX', name: of.domain },
    });
    expect(checks.sender_name).toMatchObject({ result: 'passed' });
    expect(checks.separate_domain).toMatchObject({ result: 'warning', found: 'SendGrid' });
  });

  test('a domain under another takes the DMARC of the one above, and a nested SPF counts', async () => {
    const of = await open({}, { domain: `mail.above-${made}.example` });
    const above = of.domain.replace('mail.', '');
    dns.state.records.delete(`TXT _dmarc.${of.domain}`);
    dns.set('TXT', `_dmarc.${above}`, 'v=DMARC1; p=none; sp=quarantine; rua=mailto:r@reports.example');
    dns.set('TXT', of.domain, `v=spf1 redirect=${above}`);
    dns.set('TXT', above, 'v=spf1 include:all.example ~all');
    dns.set('TXT', 'all.example', 'v=spf1 include:_spf.google.com -all');
    await check(of);
    expect(await row(of)).toMatchObject({ state: 'ramping' });
  });

  test('a free address is a consumer account, and nobody is told to change its DNS', async () => {
    const of = await open({ is_free_address: true });
    const { state } = gmail;
    state.address = `dana${made}@gmail.com`;
    await query(
      app,
      sql`update mailboxes set address = ${state.address}, domain = 'gmail.com' where id = ${of.id}`,
    );
    await query(
      app,
      sql`update connections set external_id = ${state.address} where id =
      (select connection_id from mailboxes where id = ${of.id})`,
    );
    dns.set('TXT', 'gmail.com', 'v=spf1 redirect=_spf.google.com');
    dns.set(
      'TXT',
      '_dmarc.gmail.com',
      'v=DMARC1; p=none; sp=quarantine; rua=mailto:mailauth-reports@google.com',
    );
    await check(of);
    expect(await row(of)).toMatchObject({ account_limit_kind: 'consumer', state: 'checks_failing' });
    const checks = await checksOf(of);
    expect(checks.account_limit.found).toContain('500 messages a day');
    expect(checks.separate_domain.result).toBe('warning');
    expect(checks.dkim).toMatchObject({ result: 'failed', record_to_add: null });
  });
});

describe('a mailbox that was sending', () => {
  test('stops with everybody in it, and its people go on when the record is back', async () => {
    const of = await open({ state: 'sending', checked_at: null });
    const product = await buildProduct(app.build, { org_id, state: 'planned' });
    const running = await sequence(app, product.id, { state: 'running', mailbox_id: of.id });
    const { enrollment } = await person(app, product.id, running, { frozen: false });
    dns.set('TXT', of.domain);
    await check(of);
    expect(await row(of)).toMatchObject({ state: 'checks_failing' });
    expect(await find(app, 'sequence_enrollments', enrollment.id)).toMatchObject({
      state: 'held',
      held_reason: 'mailbox_stopped',
    });
    expect(await find(app, 'sequences', running.id)).toMatchObject({ state: 'paused_itself' });

    dns.set('TXT', of.domain, 'v=spf1 include:_spf.google.com ~all');
    await check(of);
    expect(await row(of)).toMatchObject({ state: 'ramping', state_reason: null });
    expect(await find(app, 'sequence_enrollments', enrollment.id)).toMatchObject({ state: 'scheduled' });
    // A person looks at the sequence before it goes on (21 section 12 row 9).
    expect(await find(app, 'sequences', running.id)).toMatchObject({ state: 'paused_itself' });
    expect(await eventsOf(app, of.id)).toEqual(['mailbox.check_failed', 'mailbox.checks_passed']);
  });

  test('asks its owner for the record, pauses what sends from it by itself, and closes the task', async () => {
    const of = await open({ state: 'ramping', checked_at: null });
    const product = await buildProduct(app.build, { org_id, state: 'planned' });
    await sequence(app, product.id, { state: 'running', mailbox_id: of.id });
    const venue = await mailVenue(app);
    const standing = await buildStandingApproval(app.build, {
      org_id,
      product_id: product.id,
      venue_id: venue.id,
      mailbox_id: of.id,
      kind: 'email_first',
      state: 'active',
      given_by: people.dana.membershipId,
      given_at: app.clock.now(),
      starts_at: app.clock.now(),
      examples: json([{}, {}, {}]) as never,
    });
    dns.set('TXT', of.domain);
    await check(of);
    const [task, ...more] = await tasksOf(of);
    expect(more).toEqual([]);
    expect(task).toMatchObject({
      kind: 'outreach.reconnect',
      state: 'needs_person',
      queue_group: 'unblock',
      product_id: product.id,
      owner_id: people.dana.membershipId,
      reason: expect.stringContaining(`The TXT record at ${of.domain}: v=spf1 include:_spf.google.com ~all`),
    });
    expect(await find(app, 'standing_approvals', standing.id)).toMatchObject({ state: 'paused' });
    // Another round that fails asks for nothing more.
    await check(of);
    expect(await tasksOf(of)).toHaveLength(1);

    dns.set('TXT', of.domain, 'v=spf1 include:_spf.google.com ~all');
    await check(of);
    expect(await tasksOf(of)).toMatchObject([{ id: task?.id, state: 'done' }]);
    // A person resumes it, and nobody else (14 section 4.4).
    expect(await find(app, 'standing_approvals', standing.id)).toMatchObject({ state: 'paused' });
  });

  test('a new mailbox that fails is a task of setting it up', async () => {
    await buildProduct(app.build, { org_id, state: 'planned' });
    const of = await open();
    dns.state.records.delete(`TXT _dmarc.${of.domain}`);
    await check(of);
    expect(await tasksOf(of)).toMatchObject([
      { kind: 'outreach.mailbox_setup', reason: expect.stringContaining(`_dmarc.${of.domain}`) },
    ]);
  });

  test.each(['paused', 'paused_itself'])(
    'one that is %s keeps its state, with new results',
    async (state) => {
      const of = await open({ state, paused_at: app.clock.now() });
      dns.set('TXT', of.domain);
      await check(of);
      expect(await row(of)).toMatchObject({ state, checked_at: app.clock.now() });
      expect((await checksOf(of)).spf.result).toBe('failed');
      expect(await eventsOf(app, of.id)).toEqual([]);
    },
  );

  test('one that was removed or lost its access is left alone', async () => {
    const of = await open({ state: 'reconnect_needed' });
    expect(await check(of)).toMatchObject(done);
    expect(await row(of)).toMatchObject({ state: 'reconnect_needed', checked_at: null });
    expect(gmail.state.asked.filter((path) => path !== '/profile')).toEqual([]);
  });
});

describe('what cannot be read', () => {
  test('a DNS that does not answer fails no check, sends no mail, and is said after the last try', async () => {
    const of = await open();
    dns.state.trouble = () => Response.json({ Status: 2 });
    const [first] = await check(of);
    expect(first).toMatchObject({ outcome: 'tried_again' });
    expect(await row(of)).toMatchObject({ state: 'connecting', checked_at: null, checks: {} });
    let last = first;
    for (let turn = 0; last?.outcome === 'tried_again' && turn < 10; turn += 1) {
      app.clock.set(last.next as Date);
      [last] = (await overWaits(app, worker.work())).filter(({ kind }) => kind === 'mail.check_sending');
    }
    expect(last).toMatchObject({ outcome: 'failed' });
    const failedAt = app.clock.now();
    expect(await row(of)).toMatchObject({ state: 'connecting', checked_at: failedAt });
    expect((await checksOf(of)).spf).toMatchObject({
      result: 'not_run',
      problem: expect.stringContaining('It is tried again tomorrow'),
    });
    expect(gmail.sending.sent).toEqual([]);

    // The sweep knows nothing of a mailbox that never passed, so the job is there for the next day.
    dns.state.trouble = null;
    await alone(app, of.id);
    expect(await minutes(3)).toEqual([]);
    expect(await row(of)).toMatchObject({ state: 'connecting' });
    app.clock.set(new Date(failedAt.getTime() + day));
    expect(await minutes(1)).toEqual(['done']);
    expect(await row(of)).toMatchObject({ state: 'ramping' });
  });

  test('a mailbox at work whose DNS cannot be read is left alone until the next day', async () => {
    const of = await open({ state: 'ramping', checked_at: null });
    await alone(app, of.id);
    dns.state.trouble = () => Response.json({ Status: 2 });
    let last = (await minutes(1)).at(-1);
    for (let turn = 0; last === 'tried_again' && turn < 10; turn += 1) {
      const [job] = await worker.queued('mail.check_sending');
      app.clock.set(job?.run_at as Date);
      last = (await minutes(1)).at(-1);
    }
    expect(last).toBe('failed');
    const asked = dns.state.asked.length;
    expect(await minutes(5)).toEqual([]);
    expect(dns.state.asked).toHaveLength(asked);
    dns.state.trouble = null;
    app.clock.advance(day);
    expect(await minutes(1)).toEqual(['done']);
    expect(await row(of)).toMatchObject({ state: 'ramping' });
    expect((await checksOf(of)).dkim.result).toBe('passed');
  });

  test.each([
    ['a resolver that is away', () => new TypeError('fetch failed')],
    ['a refusal', () => new Response('no', { status: 500 })],
    ['no form', () => Response.json({ nothing: true })],
  ])('%s is tried again', async (_name, trouble) => {
    const of = await open({ state: 'sending', checked_at: null });
    dns.state.trouble = trouble;
    expect(await check(of)).toMatchObject([{ outcome: 'tried_again' }]);
    expect(await row(of)).toMatchObject({ state: 'sending' });
  });

  test('a test mail that did not arrive yet is waited for, once sent, and for 15 minutes', async () => {
    const of = await open();
    const arrives = gmail.sending.arrivesWith;
    gmail.sending.arrivesWith = {};
    expect(await check(of)).toMatchObject([{ outcome: 'waits' }]);
    // What the DNS says is there meanwhile.
    expect(await row(of)).toMatchObject({ state: 'connecting', checked_at: app.clock.now() });
    const early = await checksOf(of);
    expect([early.spf.result, early.dmarc.result, early.dkim.result]).toEqual([
      'passed',
      'passed',
      'not_run',
    ]);
    app.clock.advance(minute);
    const mail = gmail.state.mails.at(-1);
    Object.assign(mail?.headers ?? {}, arrives);
    expect(await check(of)).toMatchObject(done);
    expect(gmail.sending.sent).toHaveLength(1);
    expect(await row(of)).toMatchObject({ state: 'ramping' });

    const other = await open();
    gmail.sending.arrivesWith = {};
    await check(other);
    app.clock.advance(16 * minute);
    expect(await check(other)).toMatchObject([
      { outcome: 'waits', next: new Date(app.clock.now().getTime() + day) },
    ]);
    expect(await row(other)).toMatchObject({ state: 'connecting' });
    expect((await checksOf(other)).dkim).toMatchObject({
      result: 'not_run',
      problem: 'The test mail did not arrive in 15 minutes.',
    });
  });

  test.each(['connecting', 'sending'])(
    'a test mail that never arrives is one mail a day for a mailbox that is %s',
    async (state) => {
      const of = await open({ state, checked_at: null });
      await alone(app, of.id);
      const arrives = gmail.sending.arrivesWith;
      gmail.sending.arrivesWith = {};
      if (state === 'connecting') await check(of);
      await minutes(9, 5);
      expect(gmail.sending.sent).toHaveLength(1);
      expect((await checksOf(of)).dkim).toMatchObject({
        result: 'not_run',
        problem: 'The test mail did not arrive in 15 minutes.',
      });
      const asked = dns.state.asked.length;
      expect(await minutes(5)).toEqual([]);
      expect(dns.state.asked).toHaveLength(asked);
      gmail.sending.arrivesWith = arrives;
      app.clock.advance(day);
      expect((await minutes(1)).at(-1)).toBe('done');
      expect(gmail.sending.sent).toHaveLength(2);
      expect(await row(of)).toMatchObject({ state: state === 'connecting' ? 'ramping' : state });
      expect((await checksOf(of)).dkim.result).toBe('passed');
    },
    60_000,
  );

  test('a long stop of all sending asks for nothing each minute', async () => {
    const of = await open({ state: 'sending', checked_at: null });
    await alone(app, of.id);
    await app.as.owner.ok('org.outbound_pause', {} as never);
    try {
      expect(await minutes(6)).toEqual(['done']);
      expect(await row(of)).toMatchObject({ state: 'sending' });
      const fresh = await open();
      await alone(app, fresh.id);
      await check(fresh);
      expect(await minutes(6)).toEqual([]);
      app.clock.advance(60 * minute);
      expect(await minutes(1)).toEqual(['waits']);
      expect(gmail.sending.sent).toEqual([]);
      await app.as.owner.ok('org.outbound_resume', {} as never);
      app.clock.advance(60 * minute);
      expect(await minutes(1)).toEqual(['done']);
      expect(await row(fresh)).toMatchObject({ state: 'ramping' });
    } finally {
      await app.as.owner.ok('org.outbound_resume', {} as never).catch(() => undefined);
    }
  });

  test('a stop of all sending holds the test mail alone', async () => {
    const of = await open();
    await app.as.owner.ok('org.outbound_pause', {} as never);
    try {
      expect(await check(of)).toMatchObject([{ outcome: 'waits' }]);
      expect(gmail.sending.sent).toEqual([]);
      const checks = await checksOf(of);
      expect([checks.spf.result, checks.dmarc.result, checks.dkim.result]).toEqual([
        'passed',
        'passed',
        'not_run',
      ]);
      expect(await row(of)).toMatchObject({ state: 'connecting' });
    } finally {
      await app.as.owner.ok('org.outbound_resume', {} as never);
    }
  });

  test('the limit of Gmail pauses the mailbox, and the last word on DKIM stands', async () => {
    const at = '2027-01-11T09:00:00.000Z';
    const checks: StoredChecks = { dkim: { result: 'passed', found: '2048 bits', at } };
    const of = await open({ state: 'sending', checks });
    gmail.sending.trouble = () => refusal(429, 'User-rate limit exceeded: mail sending quota');
    expect(await check(of)).toMatchObject(done);
    expect(await row(of)).toMatchObject({ state: 'paused_itself' });
    expect((await checksOf(of)).dkim).toMatchObject({ result: 'passed', at });
  });

  test('a lost access loses the mailbox', async () => {
    const of = await open();
    gmail.state.trouble = () => refusal(401, 'authError');
    const [first] = await check(of);
    expect(first).toMatchObject({ outcome: 'waits' });
    app.clock.advance(10 * minute);
    expect(await check(of)).toMatchObject([{ outcome: 'failed' }]);
    expect(await row(of)).toMatchObject({ state: 'reconnect_needed' });
  });

  test('waits 5 seconds instead of giving up when the mail connection is still connecting', async () => {
    const of = await open();
    await query(
      app,
      sql`update connections set state = 'connecting', consent_expires_at = ${new Date(app.clock.now().getTime() + 10 * minute)}
          where id = (select connection_id from mailboxes where id = ${of.id})`,
    );
    const [result] = await check(of);
    expect(result).toMatchObject({ outcome: 'waits' });
    expect(await row(of)).toMatchObject({ state: 'connecting' });
    const queued = await worker.queued('mail.check_sending');
    expect(queued.some((job) => job.payload.mailbox_id === of.id)).toBe(true);
  });
});

test('the forms of a record', () => {
  expect(joinText('"v=spf1 " "-all"')).toBe('v=spf1 -all');
  expect(joinText('v=spf1 -all')).toBe('v=spf1 -all');
  expect(joinText(String.raw`"a \"b\""`)).toBe('a "b"');
  expect(keyBits([`v=DKIM1; k=ed25519; p=${short}`])).toBeNull();
  expect(keyBits(['v=DKIM1; p=nonsense'])).toBeNull();
  expect(keyBits([`v=DKIM1; p=${long}`])).toBe(2048);
});
