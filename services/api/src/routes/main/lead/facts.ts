/** What speaks for a lead: a fact taken away, a note, and Qualified. Chapter 14 sections 3.3, 5 and 17. */
import { refuse } from '@superseo/api-contract/ops';
import contracts from '@superseo/api-contract/ops/main/lead';
import type { Leads } from '@superseo/db';
import type { Updateable } from 'kysely';
import { beforeTx, mainPart } from '../../../declare.ts';
import {
  aboutLead,
  addedTo,
  checkFacts,
  checkRun,
  dropCapture,
  findLead,
  forgetFact,
  isSecondReading,
  judgeLead,
  keepContact,
  noAddress,
  placeAndSize,
  recordFactsWithChanged,
  resolveEmailCheck,
  sayLack,
  showEvent,
  showLead,
  writeLine,
} from '../../../domain/leads/index.ts';
import { deskOf } from '../../../domain/release/desk.ts';

export const facts = mainPart(contracts, {
  'lead.fact_remove': {
    async run(ctx, { fact_id, reason }) {
      const named = await ctx.trx
        .selectFrom('lead_facts')
        .select('lead_id')
        .where('org_id', '=', ctx.orgId)
        .where('id', '=', fact_id)
        .executeTakeFirst();
      if (named === undefined) throw refuse.notFound('fact');
      const lead = await findLead(ctx, named.lead_id, true);
      const { numUpdatedRows } = await ctx.trx
        .updateTable('lead_facts')
        .set({ removed_at: ctx.now, removed_by: ctx.who.membership_id })
        .where('org_id', '=', ctx.orgId)
        .where('id', '=', fact_id)
        .where('removed_at', 'is', null)
        .executeTakeFirst();
      ctx.record(aboutLead(lead));
      const about = { fact_id, lead_id: lead.id };
      if (numUpdatedRows === 0n) {
        ctx.unchanged();
        return { ...about, messages_held: 0, sequences_returned: [], drafts_stale: [] };
      }
      const forgotten = await forgetFact(ctx, fact_id);
      await dropCapture(ctx, fact_id);
      const { score } = await judgeLead(ctx, lead);
      await ctx.trx
        .updateTable('leads')
        .set({ fit_score: score })
        .where('org_id', '=', ctx.orgId)
        .where('id', '=', lead.id)
        .execute();
      ctx.audit({
        ...(reason === undefined ? {} : { reason }),
        details: {
          fact_id,
          messages_held: forgotten.messages_held,
          sequences_returned: forgotten.sequences_returned.length,
          drafts_stale: forgotten.drafts_stale.length,
        },
      });
      return {
        ...about,
        messages_held: forgotten.messages_held,
        sequences_returned: [...forgotten.sequences_returned],
        drafts_stale: [...forgotten.drafts_stale],
      };
    },
  },

  'lead.note_add': {
    async run(ctx, { lead_id, note }) {
      const lead = await findLead(ctx, lead_id, true);
      const id = await writeLine(deskOf(ctx), lead.id, { kind: 'note', note });
      ctx.record(aboutLead(lead));
      ctx.audit({ details: { event_id: id } });
      return { lead_id: lead.id, event: await showEvent(ctx, id) };
    },
  },

  'lead.qualify': beforeTx({
    async before(ctx, input) {
      const { contact } = input;
      if (
        contact === undefined ||
        contact.route !== 'email' ||
        contact.address === null ||
        contact.shown_as === 'guessed' ||
        contact.shown_as === 'commit' ||
        contact.source_url === null ||
        ctx.orgId === null
      ) {
        return undefined;
      }
      const orgId = ctx.orgId;
      const lead = await ctx.read((trx) =>
        trx
          .selectFrom('leads')
          .select(['stage', 'kind'])
          .where('org_id', '=', orgId)
          .where('id', '=', input.lead_id)
          .executeTakeFirst(),
      );
      if (lead === undefined || lead.stage === 'closed') return undefined;
      const effectiveKind = lead.stage === 'found' && input.kind !== undefined ? input.kind : lead.kind;
      if (effectiveKind === 'maintainer' || effectiveKind === 'contributor') return undefined;
      return resolveEmailCheck(contact.address);
    },
    async run(ctx, { lead_id, kind, fit_summary, facts: given, contact, run_id, ...about }, emailCheck) {
      const lead = await findLead(ctx, lead_id, true);
      if (lead.stage === 'closed') {
        throw refuse.state('closed', 'Open it again before it is qualified.', 'lead.reopen');
      }
      checkFacts(given);
      if (run_id !== undefined) await checkRun(ctx, run_id, lead.product_id);
      const reading = run_id ?? ctx.who.run_id;
      const isSecond = await isSecondReading(ctx, lead, reading);
      const { product_id } = lead;
      const { recorded, changed_ids } = await recordFactsWithChanged(
        ctx,
        lead.id,
        given,
        { run_id: reading, product_id },
        isSecond,
      );
      for (const changedId of changed_ids) {
        await forgetFact(ctx, changedId);
      }
      const set: Updateable<Leads> = { ...addedTo(lead, placeAndSize(ctx, about)).set };
      // The texts of a sequence are written for one kind, so the kind is settled before there is one.
      if (kind !== undefined && kind !== lead.kind && lead.stage === 'found') {
        set.kind = kind;
        if (kind !== 'editor') set.editor_type = null;
      }
      if (fit_summary !== undefined && fit_summary !== '' && fit_summary !== lead.fit_summary) {
        set.fit_summary = fit_summary;
      }
      const now = { ...lead, ...set } as typeof lead;
      const brought = given.length > 0 || contact !== undefined || Object.keys(set).length > 0;
      if (contact !== undefined) await keepContact(ctx, now, contact, emailCheck);
      const { score, lacks } = await judgeLead(ctx, now);
      if (score !== lead.fit_score) set.fit_score = score;
      const isFound = lead.stage === 'found';
      if (isFound && lacks.length === 1 && lacks[0]?.what === 'address' && lead.next_step === null) {
        set.next_step = noAddress;
      }
      if (!lacks.some(({ what }) => what === 'address') && lead.next_step === noAddress) {
        set.next_step = null;
        set.next_step_due = null;
      }
      const [first] = lacks;
      if (first !== undefined && isFound && !brought) {
        // A refusal undoes everything, so what a reading found is kept with an answer instead.
        throw refuse.state('not ready to be qualified', sayLack(first), 'lead.get');
      }
      if (Object.keys(set).length > 0) {
        await ctx.trx
          .updateTable('leads')
          .set(set)
          .where('org_id', '=', ctx.orgId)
          .where('id', '=', lead.id)
          .execute();
      }
      const qualifies = isFound && first === undefined;
      if (qualifies) {
        await ctx.transition({ table: 'leads', id: lead.id, from: ['found'], to: 'qualified' });
        await writeLine(deskOf(ctx), lead.id, {
          kind: 'qualified',
          from_stage: 'found',
          to_stage: 'qualified',
          details: { fit_score: score },
          ...(run_id === undefined ? {} : { run_id }),
        });
      }
      ctx.record(aboutLead(lead));
      if (!qualifies && Object.keys(set).length === 0 && !brought) ctx.unchanged();
      else ctx.audit({ details: { qualified: qualifies, lacks: lacks.length, ...recorded } });
      return {
        lead: await showLead(ctx, lead.id),
        qualified: first === undefined,
        lacks: [...lacks],
        facts: recorded,
      };
    },
  }),
});
