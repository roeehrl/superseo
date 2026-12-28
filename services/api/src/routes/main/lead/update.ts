/** What a lead is, who looks after it, and a second reading of its facts. Chapter 14 sections 3 and 5.2. */
import { refuse } from '@superseo/api-contract/ops';
import contracts from '@superseo/api-contract/ops/main/lead';
import type { Leads } from '@superseo/db';
import type { Updateable } from 'kysely';
import type { ReadContext } from '../../../context.ts';
import { mainPart } from '../../../declare.ts';
import {
  audienceToRead,
  campaignOf,
  checkAudience,
  checkDomain,
  costOfOutreach,
  findLead,
  type LeadRow,
  openRunOn,
  placeAndSize,
  showLead,
  startOutreach,
} from '../../../domain/leads/index.ts';
import { entriesFor, openStates } from '../../../domain/outreach/index.ts';
import { findProduct, mustBeInUse } from '../../../domain/products/index.ts';
import { assertOwner } from '../../../domain/tasks_drafts/tasks.ts';

/** The texts of a sequence are written for one kind of lead. */
async function checkNotWritten(ctx: ReadContext, row: LeadRow): Promise<void> {
  const place = await ctx.trx
    .selectFrom('sequence_enrollments')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('lead_id', '=', row.id)
    .where('state', 'in', openStates)
    .limit(1)
    .executeTakeFirst();
  if (place !== undefined) {
    throw refuse.state(
      'in a sequence',
      `Its emails are written for the kind ${row.kind}. Take its people out first.`,
      'outreach.sequence_remove',
    );
  }
}

async function checkNotAnother(ctx: ReadContext, row: LeadRow, domain: string): Promise<void> {
  const other = await ctx.trx
    .selectFrom('leads')
    .select('name')
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', row.product_id)
    .where('domain', '=', domain)
    .where('id', '<>', row.id)
    .limit(1)
    .executeTakeFirst();
  if (other !== undefined) {
    throw refuse.invalid('domain', `${other.name} has this domain. Two leads that are one can be merged.`);
  }
}

const isSame = (held: unknown, given: unknown): boolean =>
  String(held ?? '') === String(given ?? '') && (held === null) === (given === null);

/** The run that reads the facts of a lead again, and whom it is measured against. */
async function secondReading(ctx: ReadContext, row: LeadRow) {
  const audience = await audienceToRead(ctx, {
    product_id: row.product_id,
    audience_id: row.audience_id,
    campaign_id: row.audience_id === null ? row.campaign_id : null,
  });
  return {
    running: await openRunOn(ctx, { lead_id: row.id }),
    outing: {
      product_id: row.product_id,
      campaign_id: row.campaign_id,
      mode: 'qualify' as const,
      brief: { lead_id: row.id, audience_id: audience.id },
    },
  };
}

export const update = mainPart(contracts, {
  'lead.update': {
    async run(ctx, { lead_id, ...given }) {
      if (Object.values(given).every((value) => value === undefined)) {
        throw refuse.invalid('lead_id', 'Give at least one thing to change.');
      }
      const row = await findLead(ctx, lead_id, true);
      const set: Updateable<Leads> = {};
      const put = <Key extends keyof typeof row & keyof Updateable<Leads>>(
        key: Key,
        value: Updateable<Leads>[Key],
      ) => {
        if (value !== undefined && !isSame(row[key], value)) set[key] = value;
      };
      put('name', given.name);
      put('country', given.country === '' ? null : given.country);
      const about = placeAndSize(ctx, given);
      for (const key of Object.keys(about) as (keyof typeof about)[]) put(key, about[key]);
      put('source_url', given.source_url);
      put('kind', given.kind);
      if (set.kind !== undefined) await checkNotWritten(ctx, row);
      const kind = given.kind ?? row.kind;
      if (given.editor_type != null && kind !== 'editor') {
        throw refuse.invalid('editor_type', 'Only a lead of the kind editor has one.');
      }
      put('editor_type', kind === 'editor' ? given.editor_type : null);
      if (given.domain !== undefined) {
        const domain =
          given.domain === null || given.domain === ''
            ? null
            : await checkDomain(ctx, given.domain, 'domain');
        if (domain !== null) await checkNotAnother(ctx, row, domain);
        put('domain', domain);
      }
      if (given.campaign_id != null) await campaignOf(ctx, given.campaign_id, row.product_id);
      put('campaign_id', given.campaign_id);
      if (given.audience_id != null) await checkAudience(ctx, given.audience_id, row.product_id);
      put('audience_id', given.audience_id);
      if (given.owner_member_id != null) await assertOwner(ctx, given.owner_member_id);
      put('owner_member_id', given.owner_member_id);
      put('next_step', given.next_step);
      const next = given.next_step === undefined ? row.next_step : given.next_step;
      if (given.next_step_due != null && next === null) {
        throw refuse.invalid('next_step_due', 'Say what the next step is.');
      }
      put('next_step_due', next === null ? null : given.next_step_due);
      put('reference_permission', given.reference_permission);
      if (set.reference_permission !== undefined) {
        set.reference_permission_at = set.reference_permission === 'none' ? null : ctx.now;
      }
      ctx.record({ kind: 'lead', id: row.id, name: set.name ?? row.name, product_id: row.product_id });
      const changed = Object.keys(set);
      if (changed.length === 0) ctx.unchanged();
      else {
        await ctx.trx
          .updateTable('leads')
          .set(set)
          .where('org_id', '=', ctx.orgId)
          .where('id', '=', row.id)
          .execute();
        ctx.audit({ details: { changed } });
      }
      return showLead(ctx, row.id);
    },
  },

  'lead.refresh': {
    async acts_on(ctx, input) {
      const row = await findLead(ctx, input.lead_id);
      const { running, outing } = await secondReading(ctx, row);
      return {
        product_id: row.product_id,
        record: { kind: 'lead', id: row.id },
        cost_micros: running === null ? await costOfOutreach(ctx, outing) : 0,
      };
    },
    async run(ctx, input) {
      // The lock makes the second of two that come at once see the run of the first.
      const row = await findLead(ctx, input.lead_id, true);
      mustBeInUse(await findProduct(ctx, row.product_id));
      if (row.stage === 'closed') {
        throw refuse.state('closed', 'Open it again before its facts are read again.', 'lead.reopen');
      }
      if (row.domain !== null) {
        const [entry] = await entriesFor(ctx.trx, ctx.orgId, {
          kind: 'domain',
          value: row.domain.toLowerCase(),
        });
        if (entry !== undefined) {
          throw refuse.guardrail('do_not_contact', `${entry.value} is on the do-not-contact list.`, {
            operation: 'suppression.check',
          });
        }
      }
      const { facts } = await ctx.trx
        .selectFrom('lead_facts')
        .select(({ fn }) => fn.countAll<string>().as('facts'))
        .where('org_id', '=', ctx.orgId)
        .where('lead_id', '=', row.id)
        .where('removed_at', 'is', null)
        .where('changed_at', 'is', null)
        .executeTakeFirstOrThrow();
      const { running, outing } = await secondReading(ctx, row);
      ctx.record({ kind: 'lead', id: row.id, name: row.name, product_id: row.product_id });
      const answer = { lead_id: row.id, facts: Number(facts) };
      if (running !== null) {
        ctx.unchanged();
        return { run_id: running, was_running: true, ...answer };
      }
      const run_id = await startOutreach(ctx, outing);
      ctx.audit({ details: { run_id, facts: Number(facts) } });
      return { run_id, was_running: false, ...answer };
    },
  },
});
