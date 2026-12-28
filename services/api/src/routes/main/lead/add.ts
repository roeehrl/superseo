/** Leads that come in: a run that looks for them, one by hand, and a list. Chapter 14 section 5. */
import { type MainInput, RefusedError, refuse } from '@superseo/api-contract/ops';
import contracts, { type LeadNotTaken } from '@superseo/api-contract/ops/main/lead';
import type { ReadContext } from '../../../context.ts';
import { beforeTx, mainPart } from '../../../declare.ts';
import {
  addLead,
  audienceOfRun,
  audienceToRead,
  type Batch,
  campaignOf,
  checkAudience,
  checkRun,
  costOfOutreach,
  type EmailCheckResult,
  findLead,
  openRunOn,
  readLead,
  resolveEmailCheck,
  showLead,
  startOutreach,
} from '../../../domain/leads/index.ts';
import { findProduct, mustBeInUse } from '../../../domain/products/index.ts';
import { assertOwner } from '../../../domain/tasks_drafts/tasks.ts';

type AddInput = MainInput<'lead.add'>;

/** The records that a lead belongs to. Its audience is the one that is named, or that of its run or campaign. */
async function batchOf(
  ctx: ReadContext,
  input: Pick<AddInput, 'product_id' | 'campaign_id' | 'audience_id' | 'run_id'> &
    Partial<Pick<AddInput, 'referred_from_lead_id' | 'owner_member_id'>>,
  source: Batch['source'],
): Promise<Batch> {
  const run_id = input.run_id ?? ctx.who.run_id;
  if (input.run_id !== undefined) await checkRun(ctx, input.run_id, input.product_id);
  if (source === 'found' && run_id === null) {
    throw refuse.invalid('source', 'Only a run finds leads. A lead that you add has the source person.');
  }
  const campaign =
    input.campaign_id == null ? null : await campaignOf(ctx, input.campaign_id, input.product_id);
  const audience_id =
    input.audience_id ??
    (source === 'found' && run_id !== null ? await audienceOfRun(ctx, run_id) : null) ??
    campaign?.audience_id ??
    null;
  if (audience_id !== null) await checkAudience(ctx, audience_id, input.product_id);
  if (input.owner_member_id !== undefined) await assertOwner(ctx, input.owner_member_id);
  if ((source === 'referred') !== (input.referred_from_lead_id !== undefined)) {
    throw refuse.invalid(
      'referred_from_lead_id',
      source === 'referred'
        ? 'Name the lead that referred you to this one.'
        : 'A lead that another one named has the source referred.',
    );
  }
  const referred_from =
    input.referred_from_lead_id === undefined ? null : await findLead(ctx, input.referred_from_lead_id);
  if (referred_from !== null && referred_from.product_id !== input.product_id) {
    throw refuse.invalid('referred_from_lead_id', 'That lead belongs to another product.');
  }
  return {
    product_id: input.product_id,
    campaign_id: campaign?.id ?? null,
    audience_id,
    source,
    owner_member_id: input.owner_member_id ?? null,
    referred_from,
    run_id,
  };
}

/** What a run is sent out for, and the same run when it is out already. */
async function searchFor(ctx: ReadContext, input: MainInput<'lead.find'>) {
  const audience = await audienceToRead(ctx, input);
  const campaign_id = input.campaign_id ?? null;
  const brief = {
    audience_id: audience.id,
    most: input.most ?? 20,
    ...(campaign_id === null ? {} : { campaign_id }),
  };
  const same = { audience_id: audience.id, ...(campaign_id === null ? {} : { campaign_id }) };
  return {
    audience,
    running: await openRunOn(ctx, same),
    outing: { product_id: input.product_id, campaign_id, mode: 'find' as const, brief },
  };
}

export const adding = mainPart(contracts, {
  'lead.find': {
    async acts_on(ctx, input) {
      const product = await findProduct(ctx, input.product_id);
      const { audience, running, outing } = await searchFor(ctx, input);
      return {
        product_id: product.id,
        record: { kind: 'audience', id: audience.id },
        cost_micros: running === null ? await costOfOutreach(ctx, outing) : 0,
      };
    },
    async run(ctx, input) {
      // The lock makes the second of two that come at once see the run of the first.
      const product = await findProduct(ctx, input.product_id, true);
      mustBeInUse(product);
      const { audience, running, outing } = await searchFor(ctx, input);
      const { most } = outing.brief;
      ctx.record({ kind: 'audience', id: audience.id, name: audience.name, product_id: product.id });
      if (running !== null) {
        ctx.unchanged();
        return { run_id: running, was_running: true, audience_id: audience.id, most };
      }
      const run_id = await startOutreach(ctx, outing);
      ctx.audit({ details: { run_id, most } });
      return { run_id, was_running: false, audience_id: audience.id, most };
    },
  },

  'lead.add': beforeTx({
    async before(_ctx, input) {
      const checks = new Map<string, EmailCheckResult>();
      for (const person of input.people) {
        if (person.email == null) continue;
        const result = await resolveEmailCheck(person.email);
        if (result !== undefined) checks.set(person.email, result);
      }
      return checks;
    },
    async run(ctx, input, emailChecks) {
      const product = await findProduct(ctx, input.product_id, true);
      mustBeInUse(product);
      const batch = await batchOf(ctx, input, input.source);
      const { row, was_there, changed, not_taken } = await addLead(
        ctx,
        await readLead(ctx, input, batch, {
          field: '',
          needs_source: true,
          ...(emailChecks === undefined ? {} : { emailChecks }),
        }),
        batch,
      );
      ctx.record({ kind: 'lead', id: row.id, name: row.name, product_id: product.id });
      if (!changed) ctx.unchanged();
      return { lead: await showLead(ctx, row.id), was_there, not_taken };
    },
  }),

  'lead.import': beforeTx({
    async before(_ctx, input) {
      const checks = new Map<string, EmailCheckResult>();
      for (const lead of input.leads) {
        for (const person of lead.people) {
          if (person.email == null || checks.has(person.email)) continue;
          const result = await resolveEmailCheck(person.email);
          if (result !== undefined) checks.set(person.email, result);
        }
      }
      return checks;
    },
    async run(ctx, input, emailChecks) {
      const product = await findProduct(ctx, input.product_id, true);
      mustBeInUse(product);
      const batch = await batchOf(ctx, input, 'import');
      const added: { id: string; name: string }[] = [];
      const were_there: { id: string; name: string; not_taken: LeadNotTaken[] }[] = [];
      const not_added: { row: number; name: string; why: string }[] = [];
      let changes = 0;
      for (const [row, given] of input.leads.entries()) {
        try {
          // An address without its page comes in. It cannot be written to until the page is recorded.
          const ready = await readLead(ctx, given, batch, {
            field: '',
            needs_source: false,
            ...(emailChecks === undefined ? {} : { emailChecks }),
          });
          const one = await addLead(ctx, ready, batch);
          const named = { id: one.row.id, name: one.row.name };
          if (!one.was_there) added.push(named);
          else if (![...were_there, ...added].some(({ id }) => id === named.id)) {
            were_there.push({ ...named, not_taken: one.not_taken });
          }
          if (one.changed) changes += 1;
        } catch (error) {
          // `readLead` refuses before anything of the row is written, and `addLead` refuses nothing.
          if (!(error instanceof RefusedError)) throw error;
          not_added.push({ row, name: given.name, why: error.refusal.next?.text ?? '' });
        }
      }
      if (added.length + were_there.length === 0) {
        throw refuse.invalid('leads', `None of these was taken. The first: ${not_added[0]?.why ?? ''}`);
      }
      const ids = [...added, ...were_there].map(({ id }) => id);
      const without_source = await ctx.trx
        .selectFrom('lead_people')
        .select(['lead_id', 'id as person_id', 'name'])
        .where('org_id', '=', ctx.orgId)
        .where('lead_id', 'in', ids)
        .where('removed_at', 'is', null)
        .where('email', 'is not', null)
        .where('email_source_url', 'is', null)
        .where('known_contact_at', 'is', null)
        .orderBy('created_at')
        .orderBy('id')
        .execute();
      ctx.record({ kind: 'product', id: product.id, name: product.name, product_id: product.id });
      ctx.audit({
        details: { added: added.length, were_there: were_there.length, not_added: not_added.length },
      });
      if (changes === 0) ctx.unchanged();
      return { added, were_there, not_added, without_source };
    },
  }),
});
