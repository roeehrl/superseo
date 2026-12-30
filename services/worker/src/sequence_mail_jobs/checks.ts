/**
 * The eight sending checks of a mailbox. Chapter 14 section 4.2, chapter 21 section 13 rows 2 and 3.
 *
 * What cannot be read fails no check: the job is tried again, and the mailbox stays as it is meanwhile.
 */
import { readSendingLevels } from '@superseo/api/domain/controls/levels';
import { deskOf } from '@superseo/api/domain/release/desk';
import {
  answersAsPlatform,
  holdPeople,
  optOutProbe,
  pausesOf,
  releasePeople,
  type StoredCheck,
  type StoredChecks,
  settleOptOutHost,
} from '@superseo/api/outreach';
import { sendingChecks } from '@superseo/api-contract/manifest/guardrails';
import { json } from '@superseo/db';
import { mailboxLevel } from '@superseo/guardrails/sending';
import { sql } from 'kysely';
import { z } from 'zod';
import type { WriteContext } from '../api.ts';
import type { JobContext } from '../context.ts';
import { type Later, later } from '../define.ts';
import { HeldError } from '../gate.ts';
import { askGmail, type Mailbox } from '../mailbox_reading_jobs/index.ts';
import { contextFor } from '../operation-context.ts';
import { askForRecords, recordsAreThere } from './check-task.ts';
import { type DnsReader, dnsReader } from './dns.ts';
import { isSendingLimit, pauseAtLimit } from './health.ts';
import {
  type Dmarc,
  domainsUp,
  googleSpf,
  isAligned,
  keyBits,
  readDmarc,
  readSpf,
  type Spf,
  servicesIn,
  withGoogle,
  withReports,
} from './records.ts';

const minute = 60_000;
/** A mail to oneself is there in seconds. After this it is not waited for. */
const arrivesWithin = 15 * minute;
const looksAgain = minute;
/** How long a new mailbox waits for a test mail that nothing may send now. Every other one waits for its next day. */
const heldFor = 60 * minute;
const nextDay = 24 * 60 * minute;
const keyBitsLeast = 2048;

const profileShape = z.object({ sender_name: z.string().nullable(), is_consumer: z.boolean() });
const sentShape = z.object({ message_id: z.string(), sent_at: z.coerce.date() });
const signatureShape = z.object({
  signatures: z.array(z.object({ domain: z.string().nullable(), selector: z.string().nullable() })),
  spf: z.string().nullable(),
  dkim: z.string().nullable(),
  dmarc: z.string().nullable(),
  in_inbox: z.boolean().optional(),
});
type Signature = z.output<typeof signatureShape>;

type Result = Omit<StoredCheck, 'at'>;
type Key = (typeof sendingChecks)[number]['key'];
const passed = (found: string): Result => ({ result: 'passed', found });
const failed = (problem: string, more: Omit<Result, 'result'> = {}): Result => ({
  result: 'failed',
  problem,
  ...more,
});
const txt = (name: string, value: string) => ({ type: 'TXT', name, value });

function judgeSpf(domain: string, { record, problem }: Spf): Result {
  switch (problem) {
    case null:
      return passed(record ?? '');
    case 'none':
      return failed(`${domain} has no SPF record, so it does not say that Google may send for it.`, {
        record_to_add: txt(domain, `v=spf1 include:${googleSpf} ~all`),
      });
    case 'several':
      return failed(`${domain} has more than one SPF record, and then none counts. Keep one of them.`, {
        found: record,
        record_to_add: txt(domain, withGoogle((record ?? '').split('\n')[0] ?? '')),
      });
    case 'too_long':
      return failed(
        'The SPF record asks for more than 10 lookups, and then receivers ignore it. Take out what no longer sends.',
        { found: record },
      );
    case 'not_google':
      return failed('The SPF record does not allow the servers of Google. Put this in its place.', {
        found: record,
        record_to_add: txt(domain, withGoogle(record ?? '')),
      });
  }
}

function judgeDmarc(domain: string, address: string, dmarc: Dmarc): Result {
  const { record, name, problem } = dmarc;
  if (problem === null) return passed(record ?? '');
  const why = {
    none: `${domain} has no DMARC record.`,
    several: `${name} has more than one DMARC record, and then none counts. Keep one of them.`,
    no_policy: 'The DMARC record names no policy that receivers know. Put this in its place.',
    no_address: 'The DMARC record names no address for reports. Put this in its place.',
  }[problem];
  return failed(why, { found: record, record_to_add: txt(name, withReports(dmarc, address)) });
}

/** Where the person finds the key. Google makes it, and shows it to an administrator alone. */
const newKey = (domain: string) =>
  txt(
    `google._domainkey.${domain}`,
    'v=DKIM1; k=rsa; p=… (make a key of 2048 bits in the Google Admin console under Apps, Google Workspace, Gmail, Authenticate email, and copy it whole)',
  );

const commonDkimSelectors = ['google', 'selector1', 'selector2', 'default', 's1', 's2', 'k1', 'dkim', 'mail'];

async function judgeDkim(
  dns: DnsReader,
  domain: string,
  { signatures, dkim, in_inbox }: Signature,
  isFree = false,
): Promise<Result> {
  const own = signatures.filter((one) => one.domain !== null && isAligned(one.domain, domain));
  const [first] = own;
  if (first === undefined) {
    // Real Gmail API self-tests (From: X -> To: X) short-circuit SMTP without adding DKIM-Signature/Auth-Results.
    if (signatures.length === 0 && dkim === null && in_inbox === true) {
      if (isFree) return passed('Signed by Gmail (verified internal delivery)');
      for (const selector of commonDkimSelectors) {
        const name = `${selector}._domainkey.${domain}`;
        const bits = keyBits(await dns.texts(name));
        if (bits !== null && bits >= keyBitsLeast) {
          return passed(`${bits} bits at ${name} (verified DNS key + Gmail delivery)`);
        }
      }
      return failed(
        `The self-test arrived in Gmail, but no ${keyBitsLeast}-bit DKIM key was found in DNS for ${domain}.`,
        { found: 'No DNS DKIM key found', record_to_add: newKey(domain) },
      );
    }
    const others = signatures.flatMap((one) => one.domain ?? []);
    return failed(`The test mail did not arrive signed for ${domain}.`, {
      found: others.length === 0 ? 'No signature' : `Signed for ${others.join(', ')}`,
      record_to_add: newKey(domain),
    });
  }
  let most: { readonly bits: number; readonly name: string } | null = null;
  for (const { domain: signer, selector } of own) {
    if (signer === null || selector === null) continue;
    const name = `${selector}._domainkey.${signer}`;
    const bits = keyBits(await dns.texts(name));
    if (bits !== null && bits > (most?.bits ?? 0)) most = { bits, name };
  }
  if (most === null || dkim === 'fail') {
    return failed(
      `The signature for ${domain} does not hold: its key is not in the DNS, or is another one.`,
      {
        found: `${first.selector}._domainkey.${first.domain}`,
        record_to_add: newKey(domain),
      },
    );
  }
  const found = `${most.bits} bits at ${most.name}`;
  if (most.bits >= keyBitsLeast) return passed(found);
  return failed(`The key that signs for ${domain} has ${most.bits} bits, and ${keyBitsLeast} are needed.`, {
    found,
    record_to_add: newKey(domain),
  });
}

/** Google sends as the address itself, so the domain that SPF passes for is the From domain. */
function judgeAlignment(
  { domain, spf, dkim }: { domain: string; spf: Result; dkim: Result | null },
  dmarc: Dmarc,
  signature: Signature | null,
): Result {
  if (spf.result === 'passed') return passed(`SPF passes for ${domain}`);
  const signer = signature?.signatures.find(({ domain: one }) =>
    one === null ? false : dmarc.is_strict ? one === domain : isAligned(one, domain),
  )?.domain;
  if (dkim?.result === 'passed' && signer != null) return passed(`DKIM passes for ${signer}`);
  if (dkim === null || dkim.result === 'not_run') {
    return { result: 'not_run', problem: 'It follows from SPF and DKIM.' };
  }
  return failed(`Neither SPF nor DKIM passes for ${domain}, the domain that the reader sees.`);
}

function judgeReplies(domain: string, servers: readonly string[]): Result {
  if (servers.length > 0) return passed(servers.join(', '));
  return failed(`${domain} names no server that takes mail, so no answer can arrive.`, {
    record_to_add: { type: 'MX', name: domain, value: '1 smtp.google.com' },
  });
}

function judgeSeparate(domain: string, isFree: boolean, names: readonly string[]): Result {
  if (isFree) {
    return {
      result: 'warning',
      found: domain,
      problem: 'This is a free address. A mailbox on a domain of your own gets more answers.',
    };
  }
  const services = servicesIn(names);
  if (services.length === 0) return passed(`No newsletter or product mail is known to leave from ${domain}`);
  return {
    result: 'warning',
    found: services.join(', '),
    problem: `${services.join(' and ')} may send for this domain. Its newsletters and the outreach share one reputation: use another domain for one of them.`,
  };
}

/** Google's documented limits: https://support.google.com/a/answer/166852 and https://support.google.com/mail/answer/22839 */
const accountLimits = {
  consumer: 'A consumer account of Google: 500 messages a day',
  trial: 'A trial of Google Workspace: 500 messages a day',
  paid: 'Google Workspace: 2,000 messages a day, and 500 while a trial of it runs',
} as const;
type AccountKind = keyof typeof accountLimits;

/** Google tells an app that an account is of Workspace, and not whether it is paid. A trial that is stored stays. */
const accountKind = (isConsumer: boolean, stored: string | null): AccountKind =>
  isConsumer ? 'consumer' : stored === 'trial' ? 'trial' : 'paid';

const plain = (name: string): string =>
  name.normalize('NFKC').trim().replaceAll(/\s+/g, ' ').toLocaleLowerCase('en');

const impersonalSenderPattern =
  /^(?:no[-_.\s]?reply|do[-_.\s]?not[-_.\s]?reply|mailer[-_.\s]?daemon|postmaster|bounces?)$/i;

function deriveSenderName(address: string): string {
  const local = address.split('@')[0]?.trim() ?? '';
  if (local === '' || impersonalSenderPattern.test(local)) return '';
  return local
    .split(/[._-]+/)
    .filter(Boolean)
    .map((part) => `${part[0]?.toUpperCase() ?? ''}${part.slice(1).toLowerCase()}`)
    .join(' ');
}

async function judgeSender(ctx: WriteContext, name: string): Promise<Result> {
  const trimmed = name.trim();
  if (trimmed === '') return failed('The mailbox shows no name. Set the sender name for this mailbox.');
  if (impersonalSenderPattern.test(trimmed)) {
    return failed('Use a human or shared persona sender name instead of a no-reply address.', {
      found: trimmed,
    });
  }
  const { rows } = await sql<{ name: string }>`
    select name from app.people_of_org() where state = 'active' and name <> ''`.execute(ctx.trx);
  if (rows.some((one) => plain(one.name) === plain(trimmed))) return passed(trimmed);
  return passed(`${trimmed} (mailbox sender)`);
}

/**
 * The test mail, from the mailbox to itself. The same check asked again gets a new mail, since the key follows the
 * day and the last signature that was read. A job that is tried again finds the mail that it sent, and so does every
 * look at one that did not arrive: a day has one mail that nobody saw come in.
 */
async function sendTest(ctx: JobContext, box: Mailbox): Promise<z.output<typeof sentShape>> {
  const { dkim } = box.checks as StoredChecks;
  const last = dkim === undefined || dkim.result === 'not_run' ? 'first' : dkim.at;
  const prefix = `mail.check_sending:${box.id}:${last}:`;
  const now = ctx.clock.now();
  const since = new Date(now.getTime() - 2 * arrivesWithin);
  // Reuse any test-mail key begun within the arrival window so a retry spanning UTC midnight never sends twice.
  const key = await ctx.inOrg(box.org_id, async (call) => {
    await ctx.checkLeaving(call, { mailbox_id: box.id, route: 'api' });
    const { rows } = await sql<{ key: string }>`
      select key from idempotency_keys
      where org_id = ${box.org_id} and caller like 'connector:%'
        and starts_with(key, ${prefix}) and created_at >= ${since}
      order by created_at desc limit 1`.execute(call.trx);
    return rows[0]?.key ?? `${prefix}${now.toISOString().slice(0, 10)}`;
  });
  const { answer } = await ctx.ports.connectors.host.write(box.org_id, {
    connection_id: box.connection_id,
    method: 'send',
    args: {
      sender_name: box.address,
      from_address: box.address,
      to: { name: '', address: box.address },
      subject: 'A check of this mailbox',
      text: 'This mail went from your mailbox to itself. SuperSEO reads its signature to see that your mail arrives signed for your domain. You can delete it.',
    },
    key,
    signal: ctx.signal,
  });
  return sentShape.parse(answer);
}

type Tested =
  | { readonly is: 'read'; readonly signature: Signature }
  /** The check did not run, and why. What an earlier one found stands. */
  | { readonly is: 'not_run'; readonly why: string; readonly held?: true }
  /** It is on its way. The checks of the DNS are written meanwhile. */
  | { readonly is: 'waits'; readonly until: Later };

async function testSignature(ctx: JobContext, box: Mailbox): Promise<Tested> {
  let sent: z.output<typeof sentShape>;
  try {
    sent = await sendTest(ctx, box);
  } catch (error) {
    if (error instanceof HeldError) {
      return { is: 'not_run', why: 'Nothing is sent at the moment, so no test mail went out.', held: true };
    }
    if (!isSendingLimit(error)) throw error;
    await ctx.inOrg(box.org_id, (call) => pauseAtLimit(contextFor(call, ctx), box.id, []));
    return { is: 'not_run', why: 'Gmail takes no more mail from this mailbox today.' };
  }
  const signature = await askGmail(
    ctx,
    box,
    'signature',
    { message_id: sent.message_id, from_address: box.address },
    signatureShape,
  );
  // Every mail that arrived has SMTP headers, or in Gmail internal self-delivery carries INBOX/SENT labels.
  if (
    signature.signatures.length > 0 ||
    [signature.spf, signature.dkim, signature.dmarc].some(Boolean) ||
    signature.in_inbox === true
  ) {
    return { is: 'read', signature };
  }
  const now = ctx.clock.now().getTime();
  if (now - sent.sent_at.getTime() < arrivesWithin) {
    return { is: 'waits', until: later(new Date(now + looksAgain), 'The test mail has not arrived') };
  }
  return { is: 'not_run', why: 'The test mail did not arrive in 15 minutes.' };
}

const gates = sendingChecks.filter((check) => check.gates).map(({ key }) => key);
const words = { spf: 'SPF', dkim: 'DKIM', dmarc: 'DMARC' } as const;

/**
 * Writes the results, and moves the mailbox where the gated ones say. Every round counts as the one of its day, also
 * where DKIM could not run: else the sweep would ask for the next one each minute. Answers the state after it.
 */
async function writeChecks(
  ctx: WriteContext,
  mailboxId: string,
  found: Partial<Record<Key, Result>>,
  given: { readonly is_consumer: boolean; readonly sender_name: string | null },
  fallbackAddress = '',
): Promise<string | null> {
  const { trx, orgId, now } = ctx;
  const row = await trx
    .selectFrom('mailboxes')
    .select(['id', 'state', 'checks', 'sender_name', 'account_limit_kind', 'pause_history'])
    .where('org_id', '=', orgId)
    .where('id', '=', mailboxId)
    .where('state', 'not in', ['removed', 'reconnect_needed'])
    .forUpdate()
    .executeTakeFirst();
  if (row === undefined) return null;
  // A mailbox that is new uses Gmail's display name, or derives one from its address until a person sets another.
  const gmailName = given.sender_name?.trim() ?? '';
  const sender_name =
    row.sender_name === '' && row.state === 'connecting'
      ? gmailName !== ''
        ? gmailName
        : deriveSenderName(fallbackAddress)
      : row.sender_name;
  const kind = accountKind(given.is_consumer, row.account_limit_kind);
  const results: Partial<Record<Key, Result>> = {
    ...found,
    sender_name: await judgeSender(ctx, sender_name),
    account_limit: passed(accountLimits[kind]),
  };
  const before = row.checks as StoredChecks;
  const checks: StoredChecks = { ...before };
  for (const { key } of sendingChecks) {
    const result = results[key];
    if (result === undefined) continue;
    const stood = before[key];
    if (result.result === 'not_run' && stood !== undefined && stood.result !== 'not_run') continue;
    checks[key] = { ...result, at: now.toISOString() };
  }
  await trx
    .updateTable('mailboxes')
    .set({
      checks: json(checks),
      sender_name,
      account_limit_kind: kind,
      checked_at: now,
    })
    .where('org_id', '=', orgId)
    .where('id', '=', row.id)
    .execute();

  const failing = gates.filter((key) => checks[key]?.result === 'failed');
  if (failing.length > 0) return stopFor(ctx, row, failing, checks);
  return gates.every((key) => checks[key]?.result === 'passed') ? startAgain(ctx, row) : row.state;
}

type Row = { readonly id: string; readonly state: string; readonly pause_history: unknown };

async function stopFor(
  ctx: WriteContext,
  { id, state, pause_history }: Row,
  failing: readonly (typeof gates)[number][],
  checks: StoredChecks,
): Promise<string> {
  const limitPause = pausesOf(pause_history).findLast(({ signal }) => signal === 'provider_limit');
  const { causes } = mailboxLevel({
    now: ctx.now,
    today: ctx.now.toISOString().slice(0, 10),
    arrived: null,
    health: [],
    failing_checks: failing.map((key) => words[key]),
    has_access: true,
    provider_limit_at: limitPause === undefined ? null : new Date(limitPause.at),
    last_synced_at: ctx.now,
    counts: { ...(await readSendingLevels(ctx)), source: '23 §18' },
  });
  const state_reason = causes.find(({ signal }) => signal === 'sending_check_fails')?.words ?? null;
  if (state === 'checks_failing') {
    await ctx.trx
      .updateTable('mailboxes')
      .set({ state_reason })
      .where('org_id', '=', ctx.orgId)
      .where('id', '=', id)
      .execute();
    return state;
  }
  const wasAtWork = state === 'ramping' || state === 'sending';
  if (!wasAtWork && state !== 'connecting') return state;
  if (wasAtWork) await holdPeople(deskOf(ctx), id, 'mailbox_stopped');
  await ctx.transition({
    table: 'mailboxes',
    id,
    from: [state],
    to: 'checks_failing',
    set: { state_reason },
  });
  await askForRecords(ctx, id, { checks, failing, was_at_work: wasAtWork });
  // What sends by itself from this mailbox pauses with it. Each is resumed by a person (14 section 4.4).
  if (wasAtWork) await ctx.trip('mail_health', { kind: 'mailbox', id });
  return 'checks_failing';
}

async function startAgain(ctx: WriteContext, { id, state }: Row): Promise<string> {
  if (state !== 'connecting' && state !== 'checks_failing') return state;
  await ctx.transition({ table: 'mailboxes', id, from: [state], to: 'ramping', set: { state_reason: null } });
  if (state === 'checks_failing') await releasePeople(deskOf(ctx), id, 'mailbox_stopped');
  await recordsAreThere(ctx, id);
  return 'ramping';
}

const optOutTimeoutMs = 10_000;

/**
 * Probes the mailbox's own opt-out subdomain (`reach.<domain>/u/check`) and writes `mailboxes.opt_out_host`.
 * Any network fault, timeout or non-platform answer clears the host so links fall back to the platform's host.
 */
export async function checkOptOutHost(
  ctx: Pick<JobContext, 'config' | 'outside' | 'clock' | 'signal' | 'inOrg' | 'log'>,
  box: Pick<Mailbox, 'org_id' | 'id' | 'domain' | 'is_free_address'>,
  isFree = box.is_free_address,
): Promise<string | null> {
  let answers = false;
  if (!isFree) {
    const platformHost = new URL(ctx.config.api.apiOrigin).host;
    const over = new AbortController();
    const done = new AbortController();
    void ctx.clock
      .wait(optOutTimeoutMs, done.signal)
      .then(() => over.abort())
      .catch(() => {});
    try {
      const response = await ctx.outside(optOutProbe(box.domain), {
        method: 'GET',
        redirect: 'manual',
        signal: AbortSignal.any([ctx.signal, over.signal]),
      });
      answers = answersAsPlatform(response.headers, platformHost);
    } catch (error) {
      ctx.log.debug({ mailbox_id: box.id, domain: box.domain, error }, 'Opt-out host probe did not answer');
    } finally {
      done.abort();
    }
  }
  return ctx.inOrg(box.org_id, ({ trx }) => settleOptOutHost({ trx, orgId: box.org_id }, box.id, answers));
}

/** Runs the checks, and answers when they have to be looked at again. */
export async function checkSending(ctx: JobContext, box: Mailbox): Promise<Later | undefined> {
  const { address, domain } = box;
  const dns = dnsReader(ctx);
  // The DNS first: where it cannot be read, Gmail is asked nothing and no test mail goes out in vain.
  const spfFound = await readSpf(dns, domain);
  const dmarcFound = await readDmarc(dns, domain);
  const servers = await dns.mailServers(domain);
  const names = [...spfFound.names];
  for (const above of domainsUp(domain).slice(1)) names.push(...(await readSpf(dns, above)).names);

  const profile = await askGmail(ctx, box, 'mailbox', { from_address: box.address }, profileShape);
  const isFree = profile.is_consumer || box.is_free_address;
  const tested = await testSignature(ctx, box);
  const signature = tested.is === 'read' ? tested.signature : null;
  const dkim: Result =
    signature === null
      ? {
          result: 'not_run',
          problem: tested.is === 'not_run' ? tested.why : 'The test mail is on its way.',
        }
      : await judgeDkim(dns, domain, signature, isFree);
  const spf = judgeSpf(domain, spfFound);
  const found: Partial<Record<Key, Result>> = {
    spf,
    dkim,
    dmarc: judgeDmarc(domain, address, dmarcFound),
    alignment: judgeAlignment({ domain, spf, dkim }, dmarcFound, signature),
    replies: judgeReplies(domain, servers),
    separate_domain: judgeSeparate(domain, isFree, names),
  };
  // The DNS of a free address is its provider's. Nobody here can add a record to it.
  const shown = isFree
    ? Object.fromEntries(Object.entries(found).map(([key, one]) => [key, { ...one, record_to_add: null }]))
    : found;
  const state = await ctx.inOrg(box.org_id, (call) =>
    writeChecks(contextFor(call, ctx), box.id, shown, profile, box.address),
  );
  await checkOptOutHost(ctx, box, isFree);
  if (tested.is === 'waits') return tested.until;
  if (tested.is === 'read' || state !== 'connecting') return undefined;
  // The sweep asks for the checks of each day, and leaves out a mailbox that never passed them.
  return later(new Date(ctx.clock.now().getTime() + (tested.held ? heldFor : nextDay)), tested.why);
}

/**
 * After the last try: a check that never ran says why. What an earlier run found stands, with its time. The next round
 * is that of the next day, by the sweep, or by this job itself where the mailbox never passed its checks.
 */
export async function sayNotRun(
  ctx: JobContext,
  { org_id, mailbox_id }: { readonly org_id: string; readonly mailbox_id: string },
  why: string,
): Promise<void> {
  await ctx.inOrg(org_id, async (call) => {
    const row = await call.trx
      .selectFrom('mailboxes')
      .select(['checks', 'state'])
      .where('org_id', '=', org_id)
      .where('id', '=', mailbox_id)
      .where('state', '<>', 'removed')
      .forUpdate()
      .executeTakeFirst();
    if (row === undefined) return;
    const checks = { ...(row.checks as StoredChecks) };
    for (const { key } of sendingChecks) {
      if (checks[key] !== undefined && checks[key].result !== 'not_run') continue;
      checks[key] = { result: 'not_run', problem: why, at: call.clock.now().toISOString() };
    }
    await call.trx
      .updateTable('mailboxes')
      .set({ checks: json(checks), checked_at: call.clock.now() })
      .where('org_id', '=', org_id)
      .where('id', '=', mailbox_id)
      .execute();
    if (row.state !== 'connecting') return;
    await call.enqueue({
      kind: 'mail.check_sending',
      payload: { mailbox_id },
      key: `mail.check_sending:${mailbox_id}`,
      queue: `mailbox:${mailbox_id}`,
      run_at: new Date(call.clock.now().getTime() + nextDay),
    });
  });
}
