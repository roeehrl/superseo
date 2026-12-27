import { createTestApp, type TestApp, people } from '@superseo/api/testing';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { mailVenue, mailbox } from '../../api/test/routes/main/outreach/world.ts';
import { createTestWorker, type TestWorker } from '../src/testing.ts';
import { find, minute, org_id, query, overWaits, setGoogleApp, type Row, eventsOf } from './mailbox_reading/world.ts';
import { createSendingGmail, createDns, refusal, type SendingGmail } from './sequence_mail/outside.ts';
import { at, connectMailbox, mailsOf, openSequence, places, sendTo, timeOf } from './sequence_mail/world.ts';
import { appendFileSync } from 'node:fs'; import { inspect } from 'node:util';
const log = (...a: any[]) => appendFileSync('/tmp/claude-0/s/395672907396/scratchpad/seqrev.log', a.map((x) => typeof x === 'string' ? x : inspect(x, { depth: 5, breakLength: 200 })).join(' ') + '\n');
const start = new Date('2027-01-12T09:00:00Z');
let app: TestApp; let worker: TestWorker; let gmail: SendingGmail; let dns: any;
const asked: string[] = [];
beforeAll(async () => {
  app = await createTestApp({ outside: (i, n) => { const r = new Request(i as any, n as any); asked.push(new URL(r.url).pathname + new URL(r.url).search); return gmail.reach(r); } });
  gmail = createSendingGmail(app.clock); dns = createDns();
  worker = await createTestWorker(app, { parts: { fetch: (i: any, n: any) => dns.reach(i, n) } });
  await setGoogleApp(app); await mailVenue(app);
});
afterAll(async () => { await worker?.close(); await app?.close(); });
beforeEach(async () => {
  await worker.pool.query('delete from graphile_worker._private_jobs');
  await query(app, sql`update mailboxes set state = 'removed', connection_id = null`);
  app.clock.set(start); dns = createDns();
});
const seqTicks = async (n: number, kind: string) => {
  const out: any[] = [];
  for (let i = 0; i < n; i++) {
    app.clock.advance(minute); 
    await query(app, sql`update mailboxes set last_synced_at = ${app.clock.now()}, last_full_check_at=${app.clock.now()}`);
    asked.length = 0; const d0 = dns.state.asked.length;
    const ends = (await overWaits(app, worker.tick())).filter((e) => e.kind === kind);
    out.push([ends.map((e: any) => e.outcome).join(), asked.filter(a => !a.includes('profile')).map(a=>a.slice(0,60)), dns.state.asked.length - d0]);
  }
  return out;
};
test('T1 503 then removed', async () => {
  const open = await openSequence(app, gmail, { people: 2 });
  const [first] = await places(app, open); const id = String(first?.id);
  await at(app, open, await timeOf(app, id));
  gmail.sending.trouble = () => refusal(503, 'backendError');
  await sendTo(app, worker, open, id);
  gmail.sending.trouble = null;
  const { lead_person_id } = await find(app, 'sequence_enrollments', id);
  await app.as.member.ok('outreach.sequence_remove', { sequence_id: open.id, person_id: String(lead_person_id) });
  // the other far away
  await query(app, sql`update sequence_enrollments set next_send_at = ${new Date('2027-01-20T09:00:00Z')} where sequence_id=${open.id} and id <> ${id}`);
  app.clock.advance(70 * minute);
  log('T1', JSON.stringify(await seqTicks(4, 'send.sequence_message')), (await mailsOf(app, id)).map((m) => m.state), (await find(app, 'sequence_enrollments', id)).state);
});
test('T2 cut, changed, released again', async () => {
  const open = await openSequence(app, gmail, { people: 1 });
  const [first] = await places(app, open); const id = String(first?.id);
  await at(app, open, await timeOf(app, id));
  gmail.sending.trouble = 'cut';
  await sendTo(app, worker, open, id);
  log('T2 after cut', gmail.sending.sent.length, (await mailsOf(app, id)).map((m) => [m.state, m.attempts]));
  await app.as.member.ok('outreach.sequence_update', { sequence_id: open.id, steps: [{ subject: 'A question for {{lead_name}}', body: 'Hi {{first_name}},\n\n{{personal_line}}\n\nWe make a text editor that saves one plain HTML file. Would that help your studio at all?' }, { body: 'Did you see my note, {{first_name}}? One line back is enough.', wait_days: 4 }] } as never);
  await query(app, sql`update mailboxes set checked_at=${app.clock.now()}`);
  const a: any = await app.as.member.call('outreach.sequence_start', { sequence_id: open.id });
  log(a.status, a.approval?.id, JSON.stringify(a).slice(0, 300));
  await app.approve(a.approval.id); const d: any = await app.runApproved(a.approval.id);
  log(d.status, JSON.stringify(d).slice(0,200));
  for (let i = 0; i < 4 && gmail.sending.sent.length < 2; i++) {
    const [m] = await mailsOf(app, id); const t = await timeOf(app, id);
    const n = (m?.next_try_at as Date) ?? t; await at(app, open, n > t ? n : t);
    await sendTo(app, worker, open, id);
  }
  log('T2 sent', gmail.sending.sent.map((s) => [s.to, s.subject, s.id]), (await mailsOf(app, id)).map((m) => m.state));
});
let k = 0;
async function box(values: Row = {}) {
  k++; const domain = `rev-${k}.example`; const address = `dana${k}@${domain}`;
  const { id } = await mailbox(app, { state: 'ramping', address, domain, sender_name: people.dana.name, checked_at: new Date(app.clock.now().getTime() - 25 * 60 * minute), ...values } as any);
  gmail.reset(); await connectMailbox(app, gmail, id, address);
  dns.set('TXT', domain, 'v=spf1 include:_spf.google.com ~all'); dns.set('TXT', `_dmarc.${domain}`, `v=DMARC1; p=none; rua=mailto:r@${domain}`); dns.set('MX', domain, '1 smtp.google.com.');
  return id;
}
test('T3 outbound paused: how often', async () => {
  const id = await box();
  await app.as.owner.ok('org.outbound_pause', {} as never);
  log('T3 paused', JSON.stringify(await seqTicks(5, 'mail.check_sending')), (await find(app, 'mailboxes', id)).checked_at);
  await app.as.owner.ok('org.outbound_resume', {} as never);
});
test('T4 not arrived', async () => {
  const id = await box(); gmail.sending.arrivesWith = {};
  await seqTicks(17, 'mail.check_sending');
  log('T4', JSON.stringify(await seqTicks(5, 'mail.check_sending')), gmail.sending.sent.length, JSON.stringify((await find(app, 'mailboxes', id)).checks).slice(0,400));
});
test('T5 dns gives up; connecting never again', async () => {
  const id = await box({ state: 'connecting', checked_at: null });
  dns.state.trouble = () => Response.json({ Status: 2 });
  await worker.add('mail.check_sending', { org_id, mailbox_id: id }, { key: `mail.check_sending:${id}`, queue: `mailbox:${id}` });
  let last: any = (await overWaits(app, worker.work())).find((e) => e.kind === 'mail.check_sending');
  while (last?.outcome === 'tried_again') { app.clock.set(last.next); last = (await overWaits(app, worker.work())).find((e) => e.kind === 'mail.check_sending'); }
  dns.state.trouble = null;
  const r = [];
  for (let i = 0; i < 3; i++) { app.clock.advance(24 * 60 * minute); r.push(...(await seqTicks(2, 'mail.check_sending'))); }
  log('T5', last?.outcome, JSON.stringify(r), (await find(app, 'mailboxes', id)).state);
  // the same for one that sends
  const two = await box(); dns.state.trouble = () => Response.json({ Status: 2 });
  await worker.add('mail.check_sending', { org_id, mailbox_id: two }, { key: `mail.check_sending:${two}`, queue: `mailbox:${two}` });
  last = (await overWaits(app, worker.work())).find((e) => e.kind === 'mail.check_sending');
  while (last?.outcome === 'tried_again') { app.clock.set(last.next); last = (await overWaits(app, worker.work())).find((e) => e.kind === 'mail.check_sending'); }
  log('T5b', last?.outcome, JSON.stringify(await seqTicks(3, 'mail.check_sending')));
});
test('T6 check fails: who is told', async () => {
  const id = await box({ checked_at: null }); const d = String((await find(app, 'mailboxes', id)).domain);
  dns.set('TXT', d);
  await worker.add('mail.check_sending', { org_id, mailbox_id: id }, { key: `mail.check_sending:${id}`, queue: `mailbox:${id}` });
  await overWaits(app, worker.work()); 
  gmail.sending.arrivesWith = {};
  app.clock.advance(16 * minute); await overWaits(app, worker.work());
  await seqTicks(3, 'x');
  log('T6', (await find(app, 'mailboxes', id)).state, await eventsOf(app, id), await query(app, sql`select kind from tasks where record_id=${id}`), await query(app, sql`select * from notifications where record_id=${id}`));
});
