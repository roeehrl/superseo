/** Who is in a sequence. Chapter 14 sections 5.3 and 6.4. */
import contracts from '@superseo/api-contract/ops/main/outreach';
import { mainPart } from '../../../declare.ts';
import {
  contactOf,
  enrollPeople,
  findSequence,
  givenPeople,
  openStates,
  removePerson,
  writerOf,
} from '../../../domain/outreach/index.ts';

export const people = mainPart(contracts, {
  'outreach.sequence_enroll': {
    async run(ctx, input) {
      const given = givenPeople(input);
      const row = await findSequence(ctx, input.sequence_id, true);
      const writer = await writerOf(ctx.trx, ctx.orgId, ctx.caller, input.run_id);
      return enrollPeople(ctx, row, given, writer);
    },
  },

  'outreach.sequence_remove': {
    async run(ctx, input) {
      const person = await contactOf(ctx, { person_id: input.person_id });
      if (input.sequence_id !== undefined) await findSequence(ctx, input.sequence_id);
      let query = ctx.trx
        .selectFrom('sequence_enrollments')
        .select(['id', 'sequence_id'])
        .where('org_id', '=', ctx.orgId)
        .where('lead_person_id', '=', person.id)
        .where('state', 'in', openStates);
      if (input.sequence_id !== undefined) query = query.where('sequence_id', '=', input.sequence_id);
      const place = await query.executeTakeFirst();
      const sequence_id = place?.sequence_id ?? input.sequence_id ?? null;
      if (sequence_id !== null) ctx.show({ sequence: sequence_id });
      if (place === undefined) {
        ctx.unchanged();
        return { sequence_id, person_id: person.id, removed: false, messages_cancelled: 0 };
      }
      const row = await findSequence(ctx, place.sequence_id, true);
      const { messages_cancelled } = await removePerson(ctx, row, place.id);
      ctx.record({ kind: 'sequence', id: row.id, name: row.name, product_id: row.product_id });
      ctx.audit({ details: { person_id: person.id, messages: messages_cancelled } });
      return { sequence_id: row.id, person_id: person.id, removed: true, messages_cancelled };
    },
  },
});
