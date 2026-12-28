/** The people of a lead, with where each address was published. Chapter 14 sections 4.2 and 5.3. */
import { refuse } from '@superseo/api-contract/ops';
import contracts from '@superseo/api-contract/ops/main/lead';
import type { LeadPeople } from '@superseo/db';
import type { Updateable } from 'kysely';
import type { ReadContext } from '../../../context.ts';
import { beforeTx, mainPart } from '../../../declare.ts';
import {
  aboutLead,
  addPeople,
  checkAddress,
  checkAddressPage,
  checkFree,
  checkKnown,
  checkNoNoteLeaves,
  checkZone,
  findLead,
  findPerson,
  makeFirst,
  type PersonRow,
  preListEmailCheck,
  readPerson,
  releasedPlace,
  resolveEmailCheck,
  type ShownPerson,
  showPeople,
} from '../../../domain/leads/index.ts';
import { openStates } from '../../../domain/outreach/index.ts';
import { deskOf } from '../../../domain/release/desk.ts';
import { cancelAbout } from '../../../domain/release/requests.ts';
import { dataOf } from '../../../domain/sources/index.ts';

async function shown(ctx: ReadContext, personId: string): Promise<ShownPerson> {
  const row = await ctx.trx
    .selectFrom('lead_people')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', personId)
    .executeTakeFirstOrThrow();
  const [one] = await showPeople(ctx, [row]);
  return one as ShownPerson;
}

const placeOf = (ctx: ReadContext, personId: string) =>
  ctx.trx
    .selectFrom('sequence_enrollments')
    .select(['id', 'sequence_id'])
    .where('org_id', '=', ctx.orgId)
    .where('lead_person_id', '=', personId)
    .where('state', 'in', openStates)
    .executeTakeFirst();

/** The new address of a person who is written to is a change of what a person said yes to. */
async function checkCanChange(ctx: ReadContext, person: PersonRow, email: string | null): Promise<void> {
  const released = await releasedPlace(ctx, person.id);
  if (released !== undefined) {
    throw refuse.state(
      'in a sequence',
      `"${released.name}" was released for the address that is there. Take the person out first.`,
      'outreach.sequence_remove',
    );
  }
  if (email === null && (await placeOf(ctx, person.id)) !== undefined) {
    throw refuse.state(
      'in a sequence',
      'Somebody without an address cannot be in one. Take the person out first.',
      'outreach.sequence_remove',
    );
  }
}

export const people = mainPart(contracts, {
  'lead.person_add': beforeTx({
    before: (_ctx, input) => (input.email == null ? undefined : resolveEmailCheck(input.email)),
    async run(ctx, { lead_id, ...given }, emailCheck) {
      const lead = await findLead(ctx, lead_id, true);
      const ready = await readPerson(ctx, given, {
        field: '',
        needs_source: true,
        ...(emailCheck === undefined ? {} : { emailCheck }),
      });
      if (ready.email != null) await checkFree(ctx, lead.id, String(ready.email), null);
      const [added] = await addPeople(ctx, lead.id, [ready]);
      if (added === undefined) {
        throw refuse.invalid(
          'name',
          `${given.name} is at this lead already. Give the address, or change them.`,
        );
      }
      ctx.record(aboutLead(lead));
      ctx.audit({ details: { person_id: added.id } });
      return shown(ctx, added.id);
    },
  }),

  'lead.person_update': beforeTx({
    async before(ctx, input) {
      if (input.email == null || ctx.orgId === null) return undefined;
      const orgId = ctx.orgId;
      const existing = await ctx.read((trx) =>
        trx
          .selectFrom('lead_people')
          .select('email')
          .where('org_id', '=', orgId)
          .where('id', '=', input.person_id)
          .where('removed_at', 'is', null)
          .executeTakeFirst(),
      );
      if (existing === undefined) return undefined;
      const held = existing.email?.toLowerCase() ?? null;
      if (input.email.trim().toLowerCase() === held) return undefined;
      return resolveEmailCheck(input.email);
    },
    async run(ctx, { person_id, ...given }, emailCheck) {
      if (Object.values(given).every((value) => value === undefined)) {
        throw refuse.invalid('person_id', 'Give at least one thing to change.');
      }
      const { person, lead } = await findPerson(ctx, person_id);
      checkKnown(ctx, given.known_contact, 'known_contact');
      await checkZone(ctx, given.timezone, 'timezone');
      const set: Updateable<LeadPeople> = {};
      if (given.name !== undefined && given.name !== person.name) set.name = given.name;
      if (given.role !== undefined && given.role !== person.role) set.role = given.role;
      if (given.timezone !== undefined && given.timezone !== person.timezone) set.timezone = given.timezone;
      if (given.language !== undefined && given.language !== person.language) set.language = given.language;
      if (given.known_contact === true && person.known_contact_at === null) {
        set.known_contact_at = ctx.now;
        set.known_contact_by = ctx.who.membership_id;
      }
      if (given.known_contact === false && person.known_contact_at !== null) {
        set.known_contact_at = null;
        set.known_contact_by = null;
      }

      const held = person.email?.toLowerCase() ?? null;
      const named =
        given.email == null || given.email.trim().toLowerCase() === held
          ? given.email == null
            ? null
            : held
          : await checkAddress(ctx, given.email, 'email');
      const email = given.email === undefined ? held : named;
      const isNew = email !== held;
      if (isNew) {
        await checkCanChange(ctx, person, email);
        if (email !== null) await checkFree(ctx, lead.id, email, person.id);
        set.email = email;
        set.email_check = email === null ? 'unchecked' : (emailCheck ?? (await preListEmailCheck(email)));
      }
      const page =
        given.email_source_url !== undefined
          ? given.email_source_url
          : isNew
            ? null
            : person.email_source_url;
      if (email === null && given.email_source_url != null) {
        throw refuse.invalid('email', 'Give the address that this page shows.');
      }
      if (page !== null && page !== person.email_source_url) checkAddressPage(page);
      const isRead = page !== null && (isNew || given.email_source_url !== undefined);
      if (page !== person.email_source_url || isRead) {
        set.email_source_url = page;
        set.email_read_at = page === null ? null : ctx.now;
      }
      const known = given.known_contact ?? person.known_contact_at !== null;
      const losesSource =
        isNew || (page === null && person.email_source_url !== null) || given.known_contact === false;
      if (email !== null && losesSource && page === null && !known) {
        throw refuse.invalid(
          'email_source_url',
          'Give the page where they publish this address, or say that you know them with known_contact.',
        );
      }
      if (given.is_primary === false && person.is_primary) {
        throw refuse.invalid('is_primary', 'Say of somebody else that they come first.');
      }

      ctx.record(aboutLead(lead));
      const comesFirst = given.is_primary === true && !person.is_primary;
      const changed = Object.keys(set);
      if (changed.length === 0 && !comesFirst) ctx.unchanged();
      else {
        if (changed.length > 0) {
          await ctx.trx
            .updateTable('lead_people')
            .set(set)
            .where('org_id', '=', ctx.orgId)
            .where('id', '=', person.id)
            .execute();
        }
        if (comesFirst) await makeFirst(ctx, lead.id, person.id);
        ctx.audit({
          details: { person_id: person.id, changed: [...changed, ...(comesFirst ? ['is_primary'] : [])] },
        });
      }
      return shown(ctx, person.id);
    },
  }),

  'lead.person_remove': {
    async run(ctx, input) {
      const { person, lead } = await findPerson(ctx, input.person_id);
      await checkNoNoteLeaves(ctx, person.id);
      let sequence_id: string | null = null;
      let messages_cancelled = 0;
      if ((await placeOf(ctx, person.id)) !== undefined) {
        const taken = dataOf(await ctx.call('outreach.sequence_remove', { person_id: person.id }));
        sequence_id = taken.sequence_id;
        messages_cancelled = taken.messages_cancelled;
      }
      // A yes to a note was for this person at this lead.
      const { length: notes_withdrawn } = await cancelAbout(
        deskOf(ctx),
        { record: { kind: 'lead_person', id: person.id } },
        { reason: 'The person was taken out of the lead' },
      );
      await ctx.trx
        .updateTable('lead_people')
        .set({ removed_at: ctx.now, removed_by: ctx.who.membership_id, is_primary: false })
        .where('org_id', '=', ctx.orgId)
        .where('id', '=', person.id)
        .execute();
      const left = await ctx.trx
        .selectFrom('lead_people')
        .select('id')
        .where('org_id', '=', ctx.orgId)
        .where('lead_id', '=', lead.id)
        .where('removed_at', 'is', null)
        .orderBy('is_primary', 'desc')
        .orderBy('created_at')
        .orderBy('id')
        .limit(1)
        .executeTakeFirst();
      if (left !== undefined && person.is_primary) await makeFirst(ctx, lead.id, left.id);
      ctx.record(aboutLead(lead));
      ctx.audit({
        ...(input.reason === undefined ? {} : { reason: input.reason }),
        details: { person_id: person.id, messages: messages_cancelled, notes: notes_withdrawn },
      });
      return {
        person_id: person.id,
        lead_id: lead.id,
        sequence_id,
        messages_cancelled,
        notes_withdrawn,
        primary_person_id: left?.id ?? null,
      };
    },
  },
});
