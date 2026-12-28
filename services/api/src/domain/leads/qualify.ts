/** What makes a lead Qualified: chapter 14 sections 3.3 and 5, chapter 21 section 10 row 2. */
import { RefusedError } from '@superseo/api-contract/ops';
import type { LeadKind, leadContactSchema, leadLacksSchema } from '@superseo/api-contract/ops/main/lead';
import { sql } from 'kysely';
import type { z } from 'zod';
import type { ReadContext, WriteContext } from '../../context.ts';
import { addPeople, type EmailCheckResult, type PersonInput, readPerson } from './people.ts';
import { isAddressListed, type LeadRow } from './shared.ts';

export type Lack = z.output<typeof leadLacksSchema>;
type Contact = z.output<typeof leadContactSchema>;

const plain = (text: string): string => text.trim().toLowerCase();

/** They are written to in their project, and never by email. Chapter 14 section 5.3. */
const inTheirProject: ReadonlySet<string> = new Set<LeadKind>(['maintainer', 'contributor']);

/** What a reading that found no address says is to be done. Chapter 14 section 5.3. */
export const noAddress = 'No public address';

/**
 * Keeps the address that a page shows, with the name and the role that stand beside it. Without a name it goes to the
 * first person when they have no address, or else to somebody without a name, for whom a lead is not Qualified.
 */
export async function keepContact(
  ctx: WriteContext,
  lead: LeadRow,
  contact: Contact,
  emailCheck?: EmailCheckResult,
): Promise<void> {
  if (contact.route !== 'email' || contact.address === null || inTheirProject.has(lead.kind)) return;
  // An address that was guessed, or taken from a commit, is nobody's published one.
  if (contact.shown_as === 'guessed' || contact.shown_as === 'commit' || contact.source_url === null) return;
  const given: PersonInput = {
    name: contact.name ?? '',
    ...(contact.role === null ? {} : { role: contact.role }),
    email: contact.address,
    email_source_url: contact.source_url,
  };
  const ready = await readPerson(ctx, given, {
    field: 'contact.',
    needs_source: true,
    ...(emailCheck === undefined ? {} : { emailCheck }),
  }).catch((error) => {
    // A run is not lost for an address that nobody may use: its facts are kept, and the lead lacks an address.
    if (error instanceof RefusedError && ctx.who.membership_id === null) return null;
    throw error;
  });
  if (ready === null) return;
  const held = await ctx.trx
    .selectFrom('lead_people')
    .select(['id', 'email', 'name', 'role'])
    .where('org_id', '=', ctx.orgId)
    .where('lead_id', '=', lead.id)
    .where('removed_at', 'is', null)
    .orderBy('is_primary', 'desc')
    .orderBy('created_at')
    .orderBy('id')
    .execute();
  const same = held.find(({ email }) => email?.toLowerCase() === String(ready.email).toLowerCase());
  const named = held.find(({ name }) => plain(name) !== '' && plain(name) === plain(String(ready.name)));
  const [first] = held;
  const whose =
    named ?? (first !== undefined && (ready.name === '' || first.name === '') ? first : undefined);
  const one = same ?? (whose?.email === null ? whose : undefined);
  if (one === undefined) {
    await addPeople(ctx, lead.id, [ready]);
    return;
  }
  await ctx.trx
    .updateTable('lead_people')
    .set({
      email_source_url: ready.email_source_url,
      email_read_at: ready.email_read_at,
      ...(same === undefined ? { email: ready.email, email_check: ready.email_check ?? 'unchecked' } : {}),
      ...(one.name === '' ? { name: ready.name } : {}),
      role: one.role ?? ready.role ?? null,
    })
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', one.id)
    .execute();
}

/**
 * What is missing in the people: an address that somebody publishes or a person knows, or with one the name and a
 * role that the audience wants (chapter 14 section 5.2 point 5). An audience without roles wants any.
 */
async function lackOfPeople(
  ctx: ReadContext,
  lead: LeadRow,
  wanted: readonly string[],
): Promise<Lack | null> {
  if (inTheirProject.has(lead.kind)) return null;
  const { rows } = await sql<{ name: string; role: string | null }>`
    select p.name, p.role from lead_people p where p.org_id = ${ctx.orgId} and p.lead_id = ${lead.id} and p.removed_at is null
      and p.email is not null and (p.email_source_url is not null or p.known_contact_at is not null)
      and p.email_check not in ('bad', 'risky') and not ${isAddressListed(sql`p.email`, ctx.orgId)}`.execute(
    ctx.trx,
  );
  if (rows.length === 0) return { what: 'address', criterion: null };
  const isWanted = (role: string | null) =>
    wanted.length === 0 || (role !== null && wanted.some((one) => plain(one) === plain(role)));
  if (rows.some(({ name, role }) => name.trim() !== '' && isWanted(role))) return null;
  return { what: 'role', criterion: wanted.length === 0 ? null : wanted.join(', ') };
}

/** How long a fact counts as read (chapter 14 section 5.2 point 6). A signal is a reason to write now. */
const freshDays = 90;
/** What one signal adds to the score. The chapter says that a signal raises it, and not by how much. */
const signalPoints = 5;

export interface Judged {
  /**
   * The share of the traits that a dated fact settles, raised by the signals, from 0 to 100. Null: there is no
   * audience to measure by.
   */
  readonly score: number | null;
  readonly lacks: readonly Lack[];
}

/** Measures a lead against its audience, by the facts that stand. */
export async function judgeLead(ctx: ReadContext, lead: LeadRow): Promise<Judged> {
  const audience =
    lead.audience_id === null
      ? undefined
      : await ctx.trx
          .selectFrom('audiences')
          .select(['traits', 'roles', 'disqualifiers'])
          .where('org_id', '=', ctx.orgId)
          .where('id', '=', lead.audience_id)
          .executeTakeFirst();
  const facts = await ctx.trx
    .selectFrom('lead_facts')
    .select(['used_for', 'criterion', 'result', 'claim', 'read_at'])
    .where('org_id', '=', ctx.orgId)
    .where('lead_id', '=', lead.id)
    .where('removed_at', 'is', null)
    .where('changed_at', 'is', null)
    .orderBy('read_at', 'desc')
    .orderBy('id')
    .execute();
  // A reading may find a disqualifier that the audience does not name. Its claim is its criterion then.
  const wordsOf = ({ used_for, criterion, claim }: (typeof facts)[number]) =>
    criterion ?? (used_for === 'disqualifier' ? claim : null);
  // Where two pages say opposite things of one criterion, the one that was read last holds.
  const settled = new Map<string, string>();
  for (const fact of facts) {
    const words = wordsOf(fact);
    if (words === null || (fact.result !== 'met' && fact.result !== 'not_met')) continue;
    if (!settled.has(plain(words))) settled.set(plain(words), fact.result);
  }
  const isMet = (criterion: string) => settled.get(plain(criterion)) === 'met';
  const traits = audience?.traits ?? [];
  const ruledOut = new Map<string, string>();
  const found = facts.flatMap((fact) => (fact.used_for === 'disqualifier' ? [wordsOf(fact) ?? ''] : []));
  for (const words of [...(audience?.disqualifiers ?? []), ...found]) {
    if (isMet(words) && !ruledOut.has(plain(words))) ruledOut.set(plain(words), words);
  }
  const lacks: Lack[] = [
    ...[...ruledOut.values()].map((criterion) => ({ what: 'disqualifier' as const, criterion })),
    ...traits
      .filter((criterion) => !isMet(criterion))
      .map((criterion) => ({ what: 'trait' as const, criterion })),
  ];
  const speaksForThem = facts.some(
    ({ used_for, result }) => used_for !== 'disqualifier' && result !== 'not_met',
  );
  if (!speaksForThem && traits.length === 0) lacks.push({ what: 'reason', criterion: null });
  const missing = await lackOfPeople(ctx, lead, audience?.roles ?? []);
  if (missing !== null) lacks.push(missing);
  const since = ctx.now.getTime() - freshDays * 86_400_000;
  const signals = new Set(
    facts
      .filter(
        ({ used_for, result, read_at }) =>
          used_for === 'signal' && (result === null || result === 'met') && read_at.getTime() >= since,
      )
      .map(({ criterion, claim }) => plain(criterion ?? claim)),
  );
  const share = traits.length === 0 ? null : (traits.filter(isMet).length / traits.length) * 100;
  // A signal is not part of the rule by which a lead fits: it settles no trait (chapter 14 section 5.4).
  return {
    score: share === null ? null : Math.min(100, Math.round(share) + signals.size * signalPoints),
    lacks,
  };
}

/** The first thing that is missing, as a person reads it. */
export function sayLack({ what, criterion }: Lack): string {
  if (what === 'disqualifier') return `This rules it out: ${criterion}.`;
  if (what === 'trait') return `No dated fact shows this: ${criterion}.`;
  if (what === 'reason') return 'No public fact says why they fit.';
  if (what === 'role') {
    return criterion === null
      ? 'An address is known, and not whose it is. Name the person.'
      : `Nobody whose address is known has a role that you want: ${criterion}.`;
  }
  return 'Nobody there has an address that they publish.';
}
