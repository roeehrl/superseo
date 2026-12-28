/** How a lead ends, and how it is taken up again. Chapter 14 section 3.3, chapter 21 section 10 rows 7 and 8. */
import { refuse } from '@superseo/api-contract/ops';
import contracts from '@superseo/api-contract/ops/main/lead';
import { mainPart } from '../../../declare.ts';
import {
  aboutLead,
  closeThreads,
  findLead,
  showLead,
  stopLead,
  writeLine,
} from '../../../domain/leads/index.ts';
import { deskOf } from '../../../domain/release/desk.ts';

export const closing = mainPart(contracts, {
  'lead.close': {
    async run(ctx, { lead_id, reason, note }) {
      const lead = await findLead(ctx, lead_id, true);
      ctx.record(aboutLead(lead));
      const nothing = { people_stopped: 0, messages_cancelled: 0, threads_closed: 0 };
      if (lead.stage === 'won') {
        throw refuse.state('won', 'A lead that was won is moved by hand.', 'lead.stage_set');
      }
      const closed_note = note === '' ? null : note;
      if (lead.stage === 'closed') {
        const isSame =
          lead.closed_reason === reason && (closed_note ?? lead.closed_note) === lead.closed_note;
        // Only a person corrects why it was closed.
        if (isSame || ctx.who.membership_id === null) ctx.unchanged();
        else {
          await ctx.trx
            .updateTable('leads')
            .set({ closed_reason: reason, closed_note: closed_note ?? lead.closed_note })
            .where('org_id', '=', ctx.orgId)
            .where('id', '=', lead.id)
            .execute();
          ctx.audit({ details: { closed_reason: reason } });
        }
        return { lead: await showLead(ctx, lead.id), ...nothing };
      }
      if (
        ctx.caller.kind === 'platform_agent' &&
        reason === 'does_not_fit' &&
        ['in_sequence', 'replied', 'in_conversation'].includes(lead.stage)
      ) {
        // Such a stage is left by what they do or by a person (chapter 14 section 3.3). A reading of their pages that
        // finds they do not fit is told on the timeline, and the run that found it goes on.
        await writeLine(deskOf(ctx), lead.id, {
          kind: 'note',
          note: closed_note ?? 'A reading of their pages found that they do not fit.',
          details: { reason },
        });
        ctx.audit({ details: { reason, kept_stage: lead.stage } });
        return { lead: await showLead(ctx, lead.id), ...nothing };
      }
      const why = 'The lead was closed';
      const stopped = await stopLead(ctx, lead.id, { as: 'stage_set', reason: why });
      const threads_closed = await closeThreads(ctx, lead.id, {
        reason: why,
        leavesHandled: ctx.caller.kind === 'platform_agent',
      });
      await ctx.transition({
        table: 'leads',
        id: lead.id,
        to: 'closed',
        set: { closed_reason: reason, closed_note, conversation_step: null, snoozed_until: null },
        params: { reason },
      });
      await writeLine(deskOf(ctx), lead.id, {
        kind: 'closed',
        from_stage: lead.stage,
        to_stage: 'closed',
        note: closed_note,
        details: { reason },
      });
      ctx.audit({ details: { reason, ...stopped, threads_closed } });
      return { lead: await showLead(ctx, lead.id), ...stopped, threads_closed };
    },
  },

  'lead.reopen': {
    async run(ctx, { lead_id, note }) {
      const lead = await findLead(ctx, lead_id, true);
      const { do_not_contact } = await showLead(ctx, lead.id);
      if (lead.stage === 'closed' && do_not_contact) {
        throw refuse.guardrail('do_not_contact', `${lead.name} is on the do-not-contact list.`, {
          operation: 'suppression.check',
        });
      }
      // Any other stage is refused here, with the state it is in.
      await ctx.transition({
        table: 'leads',
        id: lead.id,
        from: ['closed'],
        to: 'qualified',
        set: { snoozed_until: null },
      });
      await writeLine(deskOf(ctx), lead.id, {
        kind: 'reopened',
        from_stage: 'closed',
        to_stage: 'qualified',
        note: note === '' ? null : note,
        details: { closed_reason: lead.closed_reason },
      });
      ctx.record(aboutLead(lead));
      ctx.audit({ details: { closed_reason: lead.closed_reason } });
      return showLead(ctx, lead.id);
    },
  },
});
