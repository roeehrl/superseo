/** Two records of one lead, and the end of a record. Chapter 14 section 14, chapter 20 `lead.merge` and `lead.delete`. */
import { refuse } from '@superseo/api-contract/ops';
import contracts from '@superseo/api-contract/ops/main/lead';
import { mainPart } from '../../../declare.ts';
import {
  aboutLead,
  checkNothingLeaves,
  countHeld,
  deleteLead,
  findLead,
  mergeLeads,
  showLead,
} from '../../../domain/leads/index.ts';

const some = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`;

export const records = mainPart(contracts, {
  'lead.merge': {
    async run(ctx, { lead_id, other_lead_id }) {
      if (lead_id === other_lead_id) throw refuse.invalid('other_lead_id', 'Name two different leads.');
      // In the order of the ids, so that two merges of the same pair wait for each other.
      const rows = new Map<string, Awaited<ReturnType<typeof findLead>>>();
      for (const id of [lead_id, other_lead_id].sort()) rows.set(id, await findLead(ctx, id, true));
      const kept = rows.get(lead_id);
      const other = rows.get(other_lead_id);
      if (kept === undefined || other === undefined) throw refuse.notFound('lead');
      if (kept.product_id !== other.product_id) {
        throw refuse.invalid('other_lead_id', 'It is a lead of another product.');
      }
      await checkNothingLeaves(ctx, other);
      const { moved, people_joined, stopped } = await mergeLeads(ctx, kept, other);
      ctx.record(aboutLead(kept));
      ctx.audit({ details: { merged_lead_id: other.id, ...moved, people_joined, ...stopped } });
      return {
        lead: await showLead(ctx, kept.id),
        merged_lead_id: other.id,
        moved,
        people_joined,
        ...stopped,
      };
    },
  },

  'lead.delete': {
    async would(ctx, input) {
      const lead = await findLead(ctx, input.lead_id);
      await checkNothingLeaves(ctx, lead);
      const { people, threads, messages, entries } = await countHeld(ctx, lead);
      const parts = [
        some(people, 'person', 'people'),
        some(threads, 'conversation', 'conversations'),
        ...(messages === 0 ? [] : [`${some(messages, 'email', 'emails')} that had not left`]),
      ];
      const stays =
        entries === 0
          ? 'Do-not-contact entries stay.'
          : `${some(entries, 'do-not-contact entry stays', 'do-not-contact entries stay')}.`;
      return {
        what: `Deletes ${lead.name} with ${parts.join(', ')}, and its facts and history. It cannot be undone. ${stays}`,
      };
    },
    async run(ctx, { lead_id, reason }) {
      const lead = await findLead(ctx, lead_id, true);
      await checkNothingLeaves(ctx, lead);
      const { people, threads, entries } = await countHeld(ctx, lead);
      const { files, ...stopped } = await deleteLead(ctx, lead);
      ctx.record(aboutLead(lead));
      ctx.audit({
        ...(reason === undefined ? {} : { reason }),
        details: { people, threads, files, ...stopped, do_not_contact_kept: entries },
      });
      return { lead_id, name: lead.name, people, threads, ...stopped, do_not_contact_kept: entries };
    },
  },
});
