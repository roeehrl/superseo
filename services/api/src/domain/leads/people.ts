/** The people of a lead and where their addresses come from. Chapter 14 sections 4.2, 5.3 and 7. */
import type { MxRecord } from 'node:dns';
import { resolveMx as nodeResolveMx } from 'node:dns/promises';
import { refuse } from '@superseo/api-contract/ops';
import type { leadPersonInputSchema } from '@superseo/api-contract/ops/main/lead';
import { type Clock, systemClock } from '@superseo/api-contract/primitives';
import type { LeadPeople } from '@superseo/db';
import type { Insertable } from 'kysely';
import type { z } from 'zod';
import type { ReadContext, WriteContext } from '../../context.ts';
import { knownTimeZone } from '../org_data/organization.ts';
import { entriesFor, plainValue, releasedStates } from '../outreach/index.ts';
import type { PersonRow } from './shared.ts';

export type PersonInput = z.output<typeof leadPersonInputSchema>;

/** Its terms forbid to take addresses from it for mail (chapter 14 section 5.3). A site on github.io is their own. */
const isGitHub = (host: string): boolean => /(?:^|\.)(?:github\.com|githubusercontent\.com)$/.test(host);
/** The page of a commit on any host of code: whoever wrote it did not publish the address to be written to. */
const isCommit = (path: string): boolean => /\/commits?\/|\/-\/commits?\/|\.patch$/.test(path);
/** The address that a host of code or a mail program puts in the place of a real one. */
const isNobody = (address: string): boolean =>
  /^(?:no-?reply|do-?not-?reply|mailer-daemon)@|@users\.noreply\.|[.@]noreply\./.test(address);

/** Refuses a page from which no address may be taken. */
export function checkAddressPage(page: string): void {
  const { hostname, pathname } = new URL(page);
  if (isGitHub(hostname) || isCommit(pathname)) {
    throw refuse.guardrail(
      'address_source',
      'No address is taken from GitHub or from a commit. Look for one that they publish on a page of their own.',
      { operation: 'lead.person_update' },
    );
  }
}

/** The plain form of an address that may be kept: a real one, and of nobody who asked us to stop. */
export async function checkAddress(ctx: ReadContext, email: string, field: string): Promise<string> {
  const address = plainValue('address', email, field);
  if (isNobody(address)) throw refuse.invalid(field, 'Nobody reads mail at this address.');
  const [entry] = await entriesFor(ctx.trx, ctx.orgId, { kind: 'address', value: address });
  if (entry !== undefined) {
    throw refuse.guardrail(
      'do_not_contact',
      entry.kind === 'domain'
        ? `Nobody at ${entry.value} is written to: the domain is on the do-not-contact list.`
        : 'This address is on the do-not-contact list.',
      { operation: 'suppression.check' },
    );
  }
  return address;
}

/** Only a person can say that they know somebody. Their own agent says it for them, the platform's cannot. */
export function checkKnown(ctx: ReadContext, known: boolean | undefined, field: string): void {
  if (known === true && ctx.who.membership_id === null) {
    throw refuse.invalid(field, 'Only a person can say that they know somebody.');
  }
}

export async function checkZone(ctx: ReadContext, zone: string | null | undefined, field: string) {
  if (zone != null && (await knownTimeZone(ctx.trx, zone)) === null) {
    throw refuse.invalid(field, 'Give the name of a time zone, such as Europe/Oslo.');
  }
}

/** A person as a row, without the lead: every check has passed, and nothing is written yet. */
export type ReadyPerson = Omit<Insertable<LeadPeople>, 'org_id' | 'lead_id' | 'is_primary'> & {
  readonly wants_first: boolean | undefined;
};

/** Shared role prefixes flagged as risky when a named person is expected (chapter 14 section 5.2). */
const sharedRolePrefixes = new Set([
  'info',
  'hello',
  'contact',
  'sales',
  'support',
  'admin',
  'team',
  'office',
]);

export const isSharedRoleAddress = (address: string): boolean => {
  const local = address.trim().toLowerCase().split('@', 1)[0] ?? '';
  return sharedRolePrefixes.has(local);
};

export type EmailCheckResult = 'ok' | 'risky' | 'bad';
/**
 * `true`: domain has at least one non-null MX record.
 * `false`: domain definitively has zero MX records (`ENOTFOUND`, `ENODATA`, empty, or RFC 7505 null MX).
 * `undefined`: transient DNS error or timeout (do not mark `'bad'`).
 */
export type MxLookup = (domain: string) => Promise<boolean | undefined>;

const mxTimeoutMs = 3_000;
const mxCacheTtlMs = 5 * 60_000;
const mxCacheMaxEntries = 1_000;
const absentMxCodes = new Set(['ENOTFOUND', 'ENODATA']);
const mxTimedOut = Symbol('mxTimedOut');

export interface MxResolverOptions {
  readonly resolveMx?: (domain: string) => Promise<MxRecord[]>;
  readonly timeoutMs?: number;
  readonly cacheTtlMs?: number;
  readonly clock?: Clock;
}

const isTestEnv = (): boolean => process.env.NODE_ENV === 'test' || process.env.RELEASE === 'test';

/**
 * Builds an injectable MX resolver using `node:dns/promises` `resolveMx` with a short timeout,
 * RFC 7505 null-MX filtering, brief per-domain caching for definitive answers, and safe fallback on
 * transient DNS failures (`ETIMEOUT`, `ESERVFAIL`, etc.).
 */
export function createMxResolver(options: MxResolverOptions = {}): MxLookup {
  const resolve = options.resolveMx ?? nodeResolveMx;
  const timeoutMs = options.timeoutMs ?? mxTimeoutMs;
  const cacheTtlMs = options.cacheTtlMs ?? mxCacheTtlMs;
  const clock = options.clock ?? systemClock;
  const cache = new Map<string, { readonly result: boolean; readonly expiresAt: number }>();

  const remember = (domain: string, result: boolean): boolean => {
    if (cacheTtlMs > 0) {
      if (cache.size >= mxCacheMaxEntries) {
        const oldest = cache.keys().next().value;
        if (oldest !== undefined) cache.delete(oldest);
      }
      cache.set(domain, { result, expiresAt: clock.now().getTime() + cacheTtlMs });
    }
    return result;
  };

  return async (rawDomain: string): Promise<boolean | undefined> => {
    const domain = rawDomain.trim().toLowerCase().replace(/\.$/, '');
    if (domain === '') return false;
    const cached = cache.get(domain);
    if (cached !== undefined && cached.expiresAt > clock.now().getTime()) return cached.result;
    const done = new AbortController();
    try {
      const records = await Promise.race([
        resolve(domain),
        clock.wait(timeoutMs, done.signal).then(
          () => mxTimedOut,
          () => mxTimedOut,
        ),
      ]);
      if (!Array.isArray(records)) return undefined;
      // RFC 7505 null MX (`.` or empty exchange) declares the domain accepts no mail.
      const hasMailServer = records.some(({ exchange }) => exchange.replace(/\.$/, '').trim() !== '');
      return remember(domain, hasMailServer);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException | null)?.code;
      if (code !== undefined && absentMxCodes.has(code)) return remember(domain, false);
      return undefined;
    } finally {
      done.abort();
    }
  };
}

const defaultMxResolver: MxLookup = createMxResolver();
let configuredMxResolver: MxLookup | null | undefined;

/** Overrides the MX resolver in tests (`null` disables MX lookups; `undefined` restores default). */
export function setMxResolverForTests(resolver: MxLookup | null | undefined): void {
  configuredMxResolver = resolver;
}

/** Active MX checker: injected resolver when set, disabled in test environments, live DNS in runtime. */
export function activeMxLookup(): MxLookup | undefined {
  if (configuredMxResolver !== undefined) return configuredMxResolver ?? undefined;
  return isTestEnv() ? undefined : defaultMxResolver;
}

/**
 * Extracts a candidate email address without refusing invalid input so pre-transaction MX checks can run
 * before `checkAddress` performs full validation and suppression checks inside the transaction.
 */
const candidateAddress = (raw: string): string | null => {
  const inside = /<([^<>]*)>\s*$/.exec(raw)?.[1] ?? raw;
  const address = inside
    .trim()
    .toLowerCase()
    .replace(/^mailto:/, '');
  const at = address.indexOf('@');
  if (at <= 0 || at !== address.lastIndexOf('@') || at === address.length - 1 || isNobody(address)) {
    return null;
  }
  return address;
};

/**
 * Pre-list email check (chapter 14 section 5.2): format and suppression are verified by `checkAddress`.
 * Only runs MX verification when `options.checkMx` is explicitly supplied, so callers inside a database
 * transaction cannot accidentally perform DNS I/O while holding locks.
 */
export async function preListEmailCheck(
  address: string,
  options: { readonly namedPerson?: boolean; readonly checkMx?: MxLookup } = {},
): Promise<EmailCheckResult> {
  if (options.checkMx !== undefined) {
    const domain = address.trim().toLowerCase().split('@')[1] ?? '';
    if (domain === '') return 'bad';
    const mx = await options.checkMx(domain);
    if (mx === false) return 'bad';
    if (mx === undefined) return 'risky';
  }
  if ((options.namedPerson ?? true) && isSharedRoleAddress(address)) return 'risky';
  return 'ok';
}

/**
 * Pre-transaction email check for route `before` hooks: runs the active MX resolver outside any database
 * transaction and returns `undefined` when DNS lookup is disabled or the input is not a candidate address.
 */
export async function resolveEmailCheck(
  rawAddress: string,
  options: { readonly namedPerson?: boolean; readonly checkMx?: MxLookup } = {},
): Promise<EmailCheckResult | undefined> {
  const checkMx = options.checkMx ?? activeMxLookup();
  if (checkMx === undefined) return undefined;
  const address = candidateAddress(rawAddress);
  if (address === null) return undefined;
  return preListEmailCheck(address, {
    ...(options.namedPerson === undefined ? {} : { namedPerson: options.namedPerson }),
    checkMx,
  });
}

/** `needs_source`: an address with neither its page nor somebody who knows them is refused. */
export async function readPerson(
  ctx: ReadContext,
  given: PersonInput,
  at: {
    readonly field: string;
    readonly needs_source: boolean;
    readonly namedPerson?: boolean;
    readonly checkMx?: MxLookup;
    readonly emailCheck?: EmailCheckResult;
  },
): Promise<ReadyPerson> {
  const field = (name: string) => `${at.field}${name}`;
  checkKnown(ctx, given.known_contact, field('known_contact'));
  await checkZone(ctx, given.timezone, field('timezone'));
  const page = given.email_source_url ?? null;
  const email = given.email == null ? null : await checkAddress(ctx, given.email, field('email'));
  if (email === null && page !== null) {
    throw refuse.invalid(field('email'), 'Give the address that this page shows.');
  }
  if (page !== null) checkAddressPage(page);
  if (at.needs_source && email !== null && page === null && given.known_contact !== true) {
    throw refuse.invalid(
      field('email_source_url'),
      'Give the page where they publish this address, or say that you know them with known_contact.',
    );
  }
  const namedOption = at.namedPerson === undefined ? {} : { namedPerson: at.namedPerson };
  const email_check =
    email === null
      ? undefined
      : at.checkMx !== undefined
        ? await preListEmailCheck(email, { ...namedOption, checkMx: at.checkMx })
        : (at.emailCheck ?? (await preListEmailCheck(email, namedOption)));
  return {
    name: given.name,
    role: given.role ?? null,
    email,
    ...(email_check === undefined ? {} : { email_check }),
    email_source_url: page,
    email_read_at: page === null ? null : ctx.now,
    timezone: given.timezone ?? null,
    language: given.language ?? null,
    known_contact_at: given.known_contact === true ? ctx.now : null,
    known_contact_by: given.known_contact === true ? ctx.who.membership_id : null,
    wants_first: given.is_primary,
  };
}

const peopleOf = (ctx: ReadContext, leadId: string) =>
  ctx.trx
    .selectFrom('lead_people')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('lead_id', '=', leadId)
    .where('removed_at', 'is', null)
    .orderBy('created_at')
    .orderBy('id')
    .execute();

/** Nobody of this lead comes first any more, so that somebody else can. */
const clearFirst = (ctx: WriteContext, leadId: string) =>
  ctx.trx
    .updateTable('lead_people')
    .set({ is_primary: false })
    .where('org_id', '=', ctx.orgId)
    .where('lead_id', '=', leadId)
    .where('removed_at', 'is', null)
    .where('is_primary', '=', true)
    .execute();

export async function makeFirst(ctx: WriteContext, leadId: string, personId: string): Promise<void> {
  await clearFirst(ctx, leadId);
  await ctx.trx
    .updateTable('lead_people')
    .set({ is_primary: true })
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', personId)
    .execute();
}

const samePerson = (held: PersonRow, given: ReadyPerson): boolean =>
  given.email == null
    ? held.name.trim().toLowerCase() === String(given.name).trim().toLowerCase()
    : held.email?.toLowerCase() === String(given.email).toLowerCase();

/** Adds those whom the lead does not have. The first person of a lead is the one who is written to first. */
export async function addPeople(
  ctx: WriteContext,
  leadId: string,
  given: readonly ReadyPerson[],
): Promise<PersonRow[]> {
  const held = await peopleOf(ctx, leadId);
  const added: PersonRow[] = [];
  for (const { wants_first, ...person } of given) {
    if (held.some((one) => samePerson(one, { ...person, wants_first }))) continue;
    const is_primary = wants_first === true || !held.some((one) => one.is_primary);
    if (is_primary) {
      await clearFirst(ctx, leadId);
      for (const one of held) one.is_primary = false;
    }
    const row = await ctx.trx
      .insertInto('lead_people')
      .values({ ...person, org_id: ctx.orgId, lead_id: leadId, is_primary })
      .returningAll()
      .executeTakeFirstOrThrow();
    held.push(row);
    added.push(row);
  }
  return added;
}

/** Refuses an address that somebody else at the lead has. */
export async function checkFree(
  ctx: ReadContext,
  leadId: string,
  email: string,
  personId: string | null,
): Promise<void> {
  const held = (await peopleOf(ctx, leadId)).find(
    (one) => one.id !== personId && one.email?.toLowerCase() === email,
  );
  if (held !== undefined) {
    throw refuse.invalid(
      'email',
      `${held.name === '' ? 'Somebody' : held.name} at this lead has this address.`,
    );
  }
}

/** The place of this person in a sequence that a person released or is asked to: its addresses are fixed. */
export const releasedPlace = (ctx: ReadContext, personId: string) =>
  ctx.trx
    .selectFrom('sequence_enrollments as e')
    .innerJoin('sequences as s', (join) =>
      join.onRef('s.org_id', '=', 'e.org_id').onRef('s.id', '=', 'e.sequence_id'),
    )
    .select(['s.id', 's.name', 's.state'])
    .where('e.org_id', '=', ctx.orgId)
    .where('e.lead_person_id', '=', personId)
    .where('e.state', 'in', ['scheduled', 'waiting', 'held'])
    .where('s.state', 'in', [...releasedStates, 'waiting_for_approval'])
    .orderBy('e.created_at', 'desc')
    .executeTakeFirst();
