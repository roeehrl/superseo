/** The people of a lead and where their addresses come from. Chapter 14 sections 4.2, 5.3 and 7. */
import { refuse } from '@superseo/api-contract/ops';
import type { leadPersonInputSchema } from '@superseo/api-contract/ops/main/lead';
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
export type MxLookup = (domain: string) => Promise<boolean>;

/**
 * Pre-list email check (chapter 14 section 5.2): format and suppression are verified by `checkAddress`, an
 * optional MX hook marks domains accepting no mail as `'bad'`, shared role prefixes are flagged `'risky'`
 * when a named person is expected, and valid individual addresses are `'ok'`.
 */
export async function preListEmailCheck(
  address: string,
  options: { readonly namedPerson?: boolean; readonly checkMx?: MxLookup } = {},
): Promise<EmailCheckResult> {
  if (options.checkMx !== undefined) {
    const domain = address.trim().toLowerCase().split('@')[1] ?? '';
    if (domain === '' || !(await options.checkMx(domain))) return 'bad';
  }
  if ((options.namedPerson ?? true) && isSharedRoleAddress(address)) return 'risky';
  return 'ok';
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
  const email_check =
    email === null
      ? undefined
      : await preListEmailCheck(email, {
          ...(at.namedPerson === undefined ? {} : { namedPerson: at.namedPerson }),
          ...(at.checkMx === undefined ? {} : { checkMx: at.checkMx }),
        });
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
