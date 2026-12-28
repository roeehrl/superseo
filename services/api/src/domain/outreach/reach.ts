/**
 * Who may be written to at all: chapter 14 sections 5.2, 5.3, 6.6 and 7. A place in a sequence and a single note
 * ask the same, when they are made and once more when they are released.
 */
import { emailPacing } from '@superseo/api-contract/manifest/guardrails';
import { RefusedError, refuse } from '@superseo/api-contract/ops';
import type { ReadContext } from '../../context.ts';
import { entriesFor } from './list.ts';
import { openStates } from './people.ts';

const dayMs = 24 * 3_600_000;
const day = (at: Date): string => at.toISOString().slice(0, 10);

const people = (ctx: ReadContext) =>
  ctx.trx
    .selectFrom('lead_people as p')
    .innerJoin('leads as l', (join) =>
      join.onRef('l.org_id', '=', 'p.org_id').onRef('l.id', '=', 'p.lead_id'),
    )
    .select([
      'p.id',
      'p.lead_id',
      'p.name',
      'p.email',
      'p.email_source_url',
      'p.email_check',
      'p.known_contact_at',
      'p.removed_at',
      'p.timezone',
      'l.name as lead_name',
      'l.kind as lead_kind',
      'l.stage',
      'l.product_id',
      'l.campaign_id',
    ])
    .where('p.org_id', '=', ctx.orgId);

export type Contact = Awaited<ReturnType<typeof contactOf>>;

/** One person of a lead: the one that is named, or the lead's first one who was not taken out. */
export async function contactOf(
  ctx: ReadContext,
  named: { readonly person_id?: string | undefined; readonly lead_id?: string | undefined },
) {
  let query = people(ctx);
  if (named.person_id !== undefined) query = query.where('p.id', '=', named.person_id);
  if (named.lead_id !== undefined) query = query.where('l.id', '=', named.lead_id);
  if (named.person_id === undefined) query = query.where('p.removed_at', 'is', null);
  const row = await query
    .orderBy('p.is_primary', 'desc')
    .orderBy('p.created_at')
    .orderBy('p.id')
    .limit(1)
    .executeTakeFirst();
  if (row !== undefined) {
    ctx.inScope(row.product_id);
    return row;
  }
  if (named.person_id !== undefined) throw refuse.notFound('person');
  const lead = await ctx.trx
    .selectFrom('leads')
    .select('product_id')
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', named.lead_id ?? null)
    .executeTakeFirst();
  if (lead === undefined) throw refuse.notFound('lead');
  ctx.inScope(lead.product_id);
  throw refuse.invalid('lead_id', 'This lead has no person yet. Add one first.');
}

/** These people, whether they were taken out of their lead or not. */
export const contactsOf = (ctx: ReadContext, ids: readonly string[]) =>
  people(ctx)
    .where('p.id', 'in', [...ids])
    .execute();

export interface Reaching {
  /** The sequence that the person is in or comes into. */
  readonly sequence_id?: string;
  /** The draft of the note that asks. */
  readonly draft_id?: string;
  /** A second note in a thread that is there: a person asked for it, and the 90 days are not for it. */
  readonly goes_on?: boolean;
}

/** Refuses a person who may not be written to now. Answers the address. */
export async function mayWriteTo(ctx: ReadContext, person: Contact, about: Reaching): Promise<string> {
  const { trx, orgId, now } = ctx;
  const who = person.name === '' ? 'This person' : person.name;
  if (person.removed_at !== null) {
    throw refuse.invalid('person_id', `${who} was taken out of the lead.`);
  }
  if (person.lead_kind === 'maintainer' || person.lead_kind === 'contributor') {
    throw refuse.guardrail(
      'rulebook',
      `${who} is a ${person.lead_kind}, who is written to in the project's own channel and never by email.`,
    );
  }
  if (person.stage === 'found' && person.known_contact_at === null) {
    throw refuse.state('found', `${person.lead_name} was not qualified yet.`, 'lead.qualify');
  }
  if (person.stage === 'closed') {
    throw refuse.state('closed', `${person.lead_name} is closed. Open it again first.`, 'lead.reopen');
  }
  const { email } = person;
  if (email === null) {
    throw refuse.invalid('person_id', `${who} has no published address, and none is ever guessed.`);
  }
  if (person.email_source_url === null && person.known_contact_at === null) {
    throw refuse.invalid(
      'person_id',
      `Nobody recorded where the address of ${who} was published. Record the page, or say that you know them.`,
    );
  }
  if (person.email_check === 'bad') {
    throw refuse.invalid('person_id', `The address of ${who} did not pass its check.`);
  }
  if (person.email_check === 'risky') {
    throw refuse.invalid(
      'person_id',
      `The address of ${who} is flagged as risky and needs a person's check.`,
    );
  }
  const [entry] = await entriesFor(trx, orgId, { kind: 'address', value: email.toLowerCase() });
  if (entry !== undefined) {
    throw refuse.guardrail('do_not_contact', `${who} is on the do-not-contact list.`, {
      operation: 'suppression.check',
    });
  }
  const other = await trx
    .selectFrom('sequence_enrollments as e')
    .innerJoin('lead_people as p', (join) =>
      join.onRef('p.org_id', '=', 'e.org_id').onRef('p.id', '=', 'e.lead_person_id'),
    )
    .innerJoin('sequences as s', (join) =>
      join.onRef('s.org_id', '=', 'e.org_id').onRef('s.id', '=', 'e.sequence_id'),
    )
    .select(['s.name', 's.product_id'])
    .where('e.org_id', '=', orgId)
    .where('p.email', '=', email)
    .where('e.state', 'in', openStates)
    .$if(about.sequence_id !== undefined, (query) => query.where('s.id', '<>', about.sequence_id ?? ''))
    .limit(1)
    .executeTakeFirst();
  if (other !== undefined) {
    const named = ctx.productId === null || other.product_id === ctx.productId;
    throw refuse.limit(
      `${who} is in ${named ? `the sequence "${other.name}"` : 'a sequence of another product'}, and one person is in one at a time.`,
    );
  }
  const note = await trx
    .selectFrom('approvals as a')
    .innerJoin('draft_versions as v', (join) =>
      join.onRef('v.org_id', '=', 'a.org_id').onRef('v.id', '=', 'a.draft_version_id'),
    )
    .innerJoin('drafts as d', (join) =>
      join.onRef('d.org_id', '=', 'v.org_id').onRef('d.id', '=', 'v.draft_id'),
    )
    .innerJoin('lead_people as p', (join) =>
      join.onRef('p.org_id', '=', 'd.org_id').onRef('p.id', '=', 'd.lead_person_id'),
    )
    .select('a.id')
    .where('a.org_id', '=', orgId)
    .where('a.operation', '=', 'outreach.note_send')
    .where('a.state', 'in', ['pending', 'approved'])
    .where('p.email', '=', email)
    .$if(about.draft_id !== undefined, (query) => query.where('d.id', '<>', about.draft_id ?? ''))
    .limit(1)
    .executeTakeFirst();
  if (note !== undefined) {
    throw refuse.limit(`A note to ${who} is on its way, and one person hears of one thing at a time.`);
  }
  if (about.goes_on !== true) {
    const { last } = await trx
      .selectFrom('lead_people as p')
      .select(({ fn }) => fn.max('p.last_written_at').as('last'))
      .where('p.org_id', '=', orgId)
      .where('p.email', '=', email)
      // Whoever is in this very sequence already was written to by it.
      .$if(about.sequence_id !== undefined, (query) =>
        query.where((eb) =>
          eb.not(
            eb.exists(
              eb
                .selectFrom('sequence_enrollments as e')
                .select('e.id')
                .whereRef('e.org_id', '=', 'p.org_id')
                .whereRef('e.lead_person_id', '=', 'p.id')
                .where('e.sequence_id', '=', about.sequence_id ?? '')
                .where('e.step_sent', '>', 0),
            ),
          ),
        ),
      )
      .executeTakeFirstOrThrow();
    const again =
      last === null ? null : new Date(last.getTime() + emailPacing.days_before_writing_again * dayMs);
    if (again !== null && again > now) {
      throw refuse.limit(
        `${who} was written to on ${day(last ?? now)}. Write again from ${day(again)}.`,
        again,
      );
    }
  }
  return email;
}

/** The reason of a refusal in words, or the answer. Any other fault goes on. */
export async function orWhyNot<Result>(
  work: () => Promise<Result>,
): Promise<{ readonly ok: Result } | { readonly why: string; readonly check?: string }> {
  try {
    return { ok: await work() };
  } catch (error) {
    if (error instanceof RefusedError) {
      const { reason, field } = error.refusal;
      return {
        why: error.message,
        ...(reason === 'guardrail' && field !== undefined ? { check: field } : {}),
      };
    }
    throw error;
  }
}
