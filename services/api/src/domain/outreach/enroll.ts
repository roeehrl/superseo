/** Putting people into a sequence and taking them out. Chapter 14 sections 5.3, 5.4 and 6.4. */
import { emailPacing } from '@superseo/api-contract/manifest/guardrails';
import { type InputOf, refuse } from '@superseo/api-contract/ops';
import type contracts from '@superseo/api-contract/ops/main/outreach';
import type { WriteContext } from '../../context.ts';
import { deskOf } from '../release/desk.ts';
import { withdrawEmpty } from './list.ts';
import { writeMessages } from './messages.ts';
import { openStates, stopPeople, unsentStates } from './people.ts';
import { type Contact, contactOf, mayWriteTo, orWhyNot } from './reach.ts';
import type { SequenceRow } from './sequence.ts';
import { type Writer, writtenOver } from './text.ts';
import { keepText, keepTextsOfFewer } from './text-draft.ts';

type Input = InputOf<(typeof contracts)['operations']['outreach.sequence_enroll']>;
export interface GivenPerson {
  readonly lead_id?: string | undefined;
  readonly person_id?: string | undefined;
  readonly personal_line: string | null;
  readonly lead_fact_id: string | null;
}

/** The people of a call, and whether it names one alone, whose refusal is the refusal of the call. */
export function givenPeople(input: Input): { people: readonly GivenPerson[]; alone: boolean } {
  const { lead_id, person_id, personal_line, lead_fact_id, people } = input;
  const alone = lead_id !== undefined || person_id !== undefined;
  if (alone === (people !== undefined)) {
    throw refuse.invalid('people', 'Name one lead or one person, or give `people`, and not both.');
  }
  return alone
    ? { people: [{ lead_id, person_id, personal_line, lead_fact_id }], alone }
    : { people: people ?? [], alone };
}

const readIn = (ctx: WriteContext, sequenceId: string) =>
  ctx.trx
    .selectFrom('sequence_enrollments as e')
    .innerJoin('lead_people as p', (join) =>
      join.onRef('p.org_id', '=', 'e.org_id').onRef('p.id', '=', 'e.lead_person_id'),
    )
    .select(['e.id', 'e.lead_id', 'e.lead_person_id', 'e.state', 'e.step_sent', 'p.email'])
    .where('e.org_id', '=', ctx.orgId)
    .where('e.sequence_id', '=', sequenceId)
    .execute();
type PersonIn = Awaited<ReturnType<typeof readIn>>[number];

const unsent: ReadonlySet<string> = new Set(unsentStates);
const isOpen = ({ state }: PersonIn): boolean => (openStates as readonly string[]).includes(state);

/** Whoever is in it, and whoever it wrote to: it holds so many people in its whole life. Chapter 23 section 17. */
const counts = (person: PersonIn): boolean => isOpen(person) || person.step_sent > 0;

/** What belongs to this sequence: its product, its kind of lead, and how many fit. */
function checkPlace(row: SequenceRow, person: Contact, inIt: readonly PersonIn[]): void {
  if (person.product_id !== row.product_id) {
    throw refuse.invalid('lead_id', `${person.lead_name} is a lead of another product.`);
  }
  if (person.lead_kind !== row.lead_kind) {
    throw refuse.invalid(
      'lead_id',
      `${person.lead_name} is a ${person.lead_kind}, and this sequence is written for the kind ${row.lead_kind}.`,
    );
  }
  if (person.stage !== 'qualified' && person.stage !== 'in_sequence') {
    throw refuse.state(
      person.stage.replaceAll('_', ' '),
      `A sequence takes leads that are qualified, and ${person.lead_name} is further or not yet there.`,
      'lead.get',
    );
  }
  const open = inIt.filter(isOpen);
  const all = inIt.filter(counts);
  if (all.length >= emailPacing.sequence_people_most) {
    throw refuse.limit(`A sequence holds ${emailPacing.sequence_people_most} people. Make another one.`);
  }
  if (all.filter(({ lead_id }) => lead_id === person.lead_id).length >= emailPacing.people_per_lead_most) {
    throw refuse.limit(
      `${emailPacing.people_per_lead_most} people of ${person.lead_name} are or were in it, and that is the most.`,
    );
  }
  if (open.some(({ email }) => email?.toLowerCase() === person.email?.toLowerCase())) {
    throw refuse.limit('Somebody with the same address is in it already.');
  }
}

async function checkFact(ctx: WriteContext, person: Contact, given: GivenPerson): Promise<void> {
  if (given.personal_line === null) {
    if (given.lead_fact_id === null) return;
    throw refuse.invalid('personal_line', 'Give the sentence that rests on this fact.');
  }
  // The sentence is written from one public fact about the lead. Chapter 14 section 6.1.
  if (given.lead_fact_id === null) {
    throw refuse.invalid('lead_fact_id', 'Name the public fact about the lead that the sentence rests on.');
  }
  const fact = await ctx.trx
    .selectFrom('lead_facts')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', given.lead_fact_id)
    .where('lead_id', '=', person.lead_id)
    .where('removed_at', 'is', null)
    .executeTakeFirst();
  if (fact === undefined) throw refuse.notFound('fact about the lead');
}

/** Keeps the personal sentence, its fact and who wrote it, on the row of the person's first email. */
async function writeLine(
  ctx: WriteContext,
  row: SequenceRow,
  enrollmentId: string,
  given: GivenPerson,
  writer: Writer,
): Promise<void> {
  if (given.personal_line === null) return;
  const step = await ctx.trx
    .selectFrom('sequence_steps')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('sequence_id', '=', row.id)
    .where('position', '=', 1)
    .executeTakeFirst();
  if (step === undefined) {
    throw refuse.invalid('personal_line', 'Write the first email before the sentence that goes into it.');
  }
  const held = await ctx.trx
    .selectFrom('sequence_messages')
    .select(['id', 'state', 'variable_line', 'line_author_kind', 'line_author_provider', 'suggested_line'])
    .where('org_id', '=', ctx.orgId)
    .where('enrollment_id', '=', enrollmentId)
    .where('position', '=', 1)
    .executeTakeFirst();
  if (held !== undefined && !unsent.has(held.state)) {
    throw refuse.state(held.state, 'The first email to this person went out with the sentence it had.');
  }
  const by = writtenOver(
    held === undefined || held.variable_line === null
      ? null
      : {
          text: held.variable_line,
          author_kind: held.line_author_kind,
          author_provider: held.line_author_provider,
          suggested: held.suggested_line,
        },
    given.personal_line,
    writer,
  );
  const values = {
    variable_line: given.personal_line,
    lead_fact_id: given.lead_fact_id,
    line_author_kind: by.author_kind,
    line_author_provider: by.author_provider,
    suggested_line: by.suggested,
  };
  if (held === undefined) {
    await ctx.trx
      .insertInto('sequence_messages')
      .values({
        org_id: ctx.orgId,
        sequence_id: row.id,
        enrollment_id: enrollmentId,
        step_id: step.id,
        position: 1,
        ...values,
      })
      .execute();
  } else {
    await ctx.trx
      .updateTable('sequence_messages')
      .set(values)
      .where('org_id', '=', ctx.orgId)
      .where('id', '=', held.id)
      .execute();
  }
}

export interface Enrolled {
  readonly enrollment_id: string;
  readonly person: { readonly id: string; readonly name: string };
  readonly lead: { readonly id: string; readonly name: string };
  readonly was_in: boolean;
}

/** Checks one person and puts them in, or writes their sentence anew. Nothing is written before all is checked. */
async function enrollOne(
  ctx: WriteContext,
  row: SequenceRow,
  given: GivenPerson,
  writer: Writer,
): Promise<Enrolled> {
  const person = await contactOf(ctx, given);
  const inIt = await readIn(ctx, row.id);
  const held = inIt.find(({ lead_person_id }) => lead_person_id === person.id);
  const answer = {
    person: { id: person.id, name: person.name },
    lead: { id: person.lead_id, name: person.lead_name },
  };
  if (held !== undefined && !isOpen(held)) {
    throw refuse.limit(
      'This person was in this sequence and gets no more of it. A new sequence can write to them.',
    );
  }
  if (held === undefined) checkPlace(row, person, inIt);
  await checkFact(ctx, person, given);
  if (held !== undefined) {
    if (given.personal_line === null) {
      throw refuse.limit('This person is in it already. Give a sentence to write theirs anew.');
    }
    await writeLine(ctx, row, held.id, given, writer);
    return { enrollment_id: held.id, ...answer, was_in: true };
  }
  await mayWriteTo(ctx, person, { sequence_id: row.id });
  if (given.personal_line !== null) {
    const steps = await ctx.trx
      .selectFrom('sequence_steps')
      .select('id')
      .where('org_id', '=', ctx.orgId)
      .where('sequence_id', '=', row.id)
      .limit(1)
      .execute();
    if (steps.length === 0) {
      throw refuse.invalid('personal_line', 'Write the first email before the sentence that goes into it.');
    }
  }
  const { id } = await ctx.trx
    .insertInto('sequence_enrollments')
    .values({
      id: ctx.ids.next(),
      org_id: ctx.orgId,
      sequence_id: row.id,
      lead_id: person.lead_id,
      lead_person_id: person.id,
      // The trigger of the table sets it from the address of the person.
      address_hash: Buffer.alloc(32),
      created_at: ctx.now,
      added_by: ctx.who.membership_id,
      added_via_login_id: ctx.who.login_id,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  await writeLine(ctx, row, id, given, writer);
  return { enrollment_id: id, ...answer, was_in: false };
}

/** `outreach.sequence_enroll`. Of a list, whoever cannot be in it is answered with the reason. */
export async function enrollPeople(
  ctx: WriteContext,
  row: SequenceRow,
  { people, alone }: ReturnType<typeof givenPeople>,
  writer: Writer,
) {
  if (row.state !== 'draft') {
    throw refuse.state(
      row.state.replaceAll('_', ' '),
      row.state === 'waiting_for_approval'
        ? 'People are added in Draft. Withdraw the request first.'
        : 'People are added in Draft, before the release. Make a new sequence for them.',
      row.state === 'waiting_for_approval' ? 'approval.cancel' : 'outreach.sequence_create',
    );
  }
  const added: Enrolled[] = [];
  const left_out: { lead_id: string | null; person_id: string | null; why: string }[] = [];
  for (const given of people) {
    const { lead_id = null, person_id = null } = given;
    if (alone) {
      added.push(await enrollOne(ctx, row, given, writer));
    } else if (lead_id === null && person_id === null) {
      left_out.push({ lead_id, person_id, why: 'Neither a lead nor a person was named.' });
    } else {
      const done = await orWhyNot(() => enrollOne(ctx, row, given, writer));
      if ('ok' in done) added.push(done.ok);
      else left_out.push({ lead_id, person_id, why: done.why });
    }
  }
  if (added.length === 0) ctx.unchanged();
  else {
    await writeMessages(ctx, row.id);
    await keepText(ctx, row.id);
    ctx.record({ kind: 'sequence', id: row.id, name: row.name, product_id: row.product_id });
    ctx.audit({ details: { people: added.length, enrollment_ids: added.map((one) => one.enrollment_id) } });
  }
  const now = await readIn(ctx, row.id);
  return { sequence_id: row.id, added, left_out, people_in_it: now.filter(counts).length };
}

/**
 * `outreach.sequence_remove`. In a draft that nobody was ever written from, the place itself goes, so that the
 * person can be added again. After that it ends as `removed`, and what had not left is cancelled.
 */
export async function removePerson(
  ctx: WriteContext,
  row: SequenceRow,
  enrollmentId: string,
): Promise<{ readonly messages_cancelled: number }> {
  if (row.state === 'draft' && row.started_at === null) {
    const { count } = await ctx.trx
      .selectFrom('sequence_messages')
      .select(({ fn }) => fn.countAll<string>().as('count'))
      .where('org_id', '=', ctx.orgId)
      .where('enrollment_id', '=', enrollmentId)
      .executeTakeFirstOrThrow();
    await ctx.trx
      .deleteFrom('sequence_enrollments')
      .where('org_id', '=', ctx.orgId)
      .where('id', '=', enrollmentId)
      .execute();
    await keepText(ctx, row.id);
    return { messages_cancelled: Number(count) };
  }
  const { messages } = await stopPeople(
    deskOf(ctx),
    [enrollmentId],
    'removed',
    'This person was taken out of the sequence',
  );
  await withdrawEmpty(deskOf(ctx), [row.id], 'Everybody was taken out of it');
  await keepTextsOfFewer(ctx, [row.id]);
  return { messages_cancelled: messages };
}
