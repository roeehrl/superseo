/** Where a lead stands, by hand: its stage, a snooze and what came of it. Chapter 21 section 10 rows 5, 6, 9, 10. */
import type { LeadState } from '@superseo/api-contract/manifest/machines/lead';
import { refuse } from '@superseo/api-contract/ops';
import contracts, { type ConversationStep } from '@superseo/api-contract/ops/main/lead';
import type { WriteContext } from '../../../context.ts';
import { mainPart } from '../../../declare.ts';
import {
  aboutLead,
  checkStep,
  closeThreads,
  dayToCome,
  findLead,
  goalOf,
  type LeadRow,
  type StoppedLead,
  showEvent,
  showLead,
  stopLead,
  todayOf,
  writeLine,
} from '../../../domain/leads/index.ts';
import { deskOf } from '../../../domain/release/desk.ts';
import { dataOf } from '../../../domain/sources/index.ts';

const nothing: StoppedLead = { people_stopped: 0, messages_cancelled: 0 };

/** One step along the conversation, with its line on the timeline. */
async function moveTo(ctx: WriteContext, lead: LeadRow, from: LeadState, to: LeadState): Promise<void> {
  await ctx.transition({ table: 'leads', id: lead.id, from: [from], to });
  await writeLine(deskOf(ctx), lead.id, { kind: 'stage_changed', from_stage: from, to_stage: to });
}

export const stages = mainPart(contracts, {
  'lead.snooze': {
    async run(ctx, { lead_id, until, note }) {
      const lead = await findLead(ctx, lead_id, true);
      const day = until === undefined ? null : await dayToCome(ctx, until, 'until');
      ctx.record(aboutLead(lead));
      // "Stop. Snoozed": nobody gets the next step of a sequence while the lead sleeps (chapter 14 section 8.2).
      const stopped = await stopLead(ctx, lead.id, { as: 'stage_set', reason: 'The lead was snoozed' });
      if (day !== null && day.getTime() === lead.snoozed_until?.getTime()) {
        if (stopped.people_stopped === 0) ctx.unchanged();
        else ctx.audit({ details: { until: day.toISOString(), ...stopped } });
        return { ...(await showLead(ctx, lead.id)), ...stopped };
      }
      const { row } = await ctx.transition({
        table: 'leads',
        id: lead.id,
        to: lead.stage,
        ...(day === null ? {} : { set: { snoozed_until: day } }),
      });
      const snoozed_until = (row.snoozed_until as Date).toISOString();
      await writeLine(deskOf(ctx), lead.id, {
        kind: 'snoozed',
        note: note === '' ? null : note,
        details: { until: snoozed_until },
      });
      ctx.audit({ details: { until: snoozed_until, ...stopped } });
      return { ...(await showLead(ctx, lead.id)), ...stopped };
    },
  },

  'lead.stage_set': {
    async run(ctx, { lead_id, stage, conversation_step, closed_reason, note }) {
      const lead = await findLead(ctx, lead_id, true);
      checkStep(lead.kind, stage, conversation_step);
      if (stage === 'closed' && closed_reason === undefined) {
        throw refuse.invalid('closed_reason', 'Say why the lead is closed.');
      }
      if (stage !== 'closed' && closed_reason !== undefined) {
        throw refuse.invalid('closed_reason', 'Only a lead that is closed has a reason.');
      }
      const words = note === '' ? null : note;
      const desk = deskOf(ctx);
      ctx.record(aboutLead(lead));
      if (stage === lead.stage) {
        const step = conversation_step === undefined ? lead.conversation_step : conversation_step;
        const reason = closed_reason ?? lead.closed_reason;
        if (step === lead.conversation_step && reason === lead.closed_reason) ctx.unchanged();
        else {
          await ctx.trx
            .updateTable('leads')
            .set({ conversation_step: step, closed_reason: reason })
            .where('org_id', '=', ctx.orgId)
            .where('id', '=', lead.id)
            .execute();
          await writeLine(desk, lead.id, {
            kind: 'stage_changed',
            from_stage: stage,
            to_stage: stage,
            note: words,
            details: stage === 'closed' ? { reason } : { step },
          });
          ctx.audit({ details: { stage, step, closed_reason: reason } });
        }
        return { lead: await showLead(ctx, lead.id), ...nothing };
      }
      const why = 'The stage of the lead was set by hand';
      const stopped = await stopLead(ctx, lead.id, { as: 'stage_set', reason: why });
      if (stage === 'closed') {
        await closeThreads(ctx, lead.id, { reason: 'The lead was closed', leavesHandled: false });
      }
      const goesOn = lead.stage === 'replied' && stage === 'in_conversation';
      const step: ConversationStep | null = conversation_step ?? null;
      await ctx.transition({
        table: 'leads',
        id: lead.id,
        to: stage,
        event: goesOn ? 'lead.in_conversation' : 'lead.stage_changed',
        set: {
          conversation_step: step,
          snoozed_until: null,
          ...(stage === 'closed' ? { closed_reason, closed_note: words } : {}),
        },
      });
      await writeLine(desk, lead.id, {
        kind: 'stage_changed',
        from_stage: lead.stage,
        to_stage: stage,
        note: words,
        details: {
          ...(step === null ? {} : { step }),
          ...(closed_reason === undefined ? {} : { reason: closed_reason }),
        },
      });
      ctx.audit({ details: { from: lead.stage, to: stage, step, ...stopped } });
      return { lead: await showLead(ctx, lead.id), ...stopped };
    },
  },

  'lead.outcome_record': {
    async run(ctx, { lead_id, type, on, note, reference_permission }) {
      const lead = await findLead(ctx, lead_id, true);
      const today = await todayOf(ctx);
      const outcome_on = on ?? today;
      if (outcome_on > today) throw refuse.invalid('on', 'An outcome is recorded once it has happened.');
      const is_goal = type === (await goalOf(ctx, lead));
      if ((is_goal || type === 'customer') && ctx.who.membership_id === null) {
        throw refuse.role('member', 'That a lead was won is recorded by a person.');
      }
      if (reference_permission !== undefined && ctx.who.membership_id === null) {
        throw refuse.role('member', 'What a customer allows us to say is recorded by a person.');
      }
      ctx.record(aboutLead(lead));
      if (reference_permission !== undefined && reference_permission !== lead.reference_permission) {
        await ctx.trx
          .updateTable('leads')
          .set({
            reference_permission,
            reference_permission_at: reference_permission === 'none' ? null : ctx.now,
          })
          .where('org_id', '=', ctx.orgId)
          .where('id', '=', lead.id)
          .execute();
      }
      const before = await ctx.trx
        .selectFrom('lead_events')
        .select('id')
        .where('org_id', '=', ctx.orgId)
        .where('lead_id', '=', lead.id)
        .where('kind', '=', 'outcome_recorded')
        .where('outcome_type', '=', type)
        .where('outcome_on', '=', outcome_on)
        .orderBy('created_at')
        .limit(1)
        .executeTakeFirst();
      const id =
        before?.id ??
        (await writeLine(deskOf(ctx), lead.id, {
          kind: 'outcome_recorded',
          outcome_type: type,
          outcome_on,
          note: note === '' ? null : note,
        }));
      const stage = lead.stage as LeadState;
      const wins = is_goal && stage !== 'won' && before === undefined;
      const isMeeting = !wins && type === 'demo_booked' && before === undefined;
      const talks = isMeeting && stage === 'replied';
      const meets = isMeeting && ['found', 'qualified', 'in_sequence'].includes(stage);
      if (talks || (wins && stage === 'replied')) await moveTo(ctx, lead, 'replied', 'in_conversation');
      if (wins && (stage === 'replied' || stage === 'in_conversation')) {
        // Nobody who said yes gets the next step of a sequence.
        await stopLead(ctx, lead.id, { as: 'stage_set', reason: 'The lead was won' });
        await moveTo(ctx, lead, 'in_conversation', 'won');
      } else if (wins) {
        // It was won past the stages in between, which is a stage that a person sets by hand (row 9).
        dataOf(await ctx.call('lead.stage_set', { lead_id: lead.id, stage: 'won' }));
      } else if (meets && ctx.who.membership_id !== null) {
        // A meeting that is booked is a conversation, whether they had answered here or not (chapter 14 section 3.3).
        dataOf(await ctx.call('lead.stage_set', { lead_id: lead.id, stage: 'in_conversation' }));
      } else if (meets) {
        // The stage past Replied is a person's to set. Whoever has a meeting gets no further step all the same.
        await stopLead(ctx, lead.id, { as: 'stage_set', reason: 'A meeting was booked' });
      }
      const isNew =
        before === undefined ||
        (reference_permission !== undefined && reference_permission !== lead.reference_permission);
      if (isNew) ctx.audit({ details: { event_id: id, type, on: outcome_on, is_goal } });
      else ctx.unchanged();
      return {
        lead: await showLead(ctx, lead.id),
        event: await showEvent(ctx, id),
        is_goal,
        was_there: before !== undefined,
      };
    },
  },
});
