import { refuse } from '@superseo/api-contract/ops';
import contracts from '@superseo/api-contract/ops/main/audience';
import { json } from '@superseo/db';
import { mainRoutes } from '../../declare.ts';
import { waits } from '../../domain/machines/default-for.ts';
import {
  aboutAudience,
  confirmAudience,
  endStandingFor,
  findAudience,
  findProduct,
  lockAudience,
  mayRemoveAudience,
  mustBeInUse,
  placesIn,
  removeAudience,
  showAudience,
  showAudiences,
  some,
  writtenFromOf,
} from '../../domain/products/index.ts';
import { runwayJob } from '../../domain/runway/index.ts';
import { isAfter, readCursor, toPage } from '../../page.ts';

export default mainRoutes(contracts, {
  'audience.list': {
    async run(ctx, input) {
      const { product_id: productId, states } = input;
      if (productId !== undefined) await findProduct(ctx, productId);
      const rows = await ctx.trx
        .selectFrom('audiences')
        .selectAll()
        .where('org_id', '=', ctx.orgId)
        .where('state', '<>', 'removed')
        .where(isAfter('created_at', 'id', readCursor(input.cursor)))
        .$if(productId !== undefined, (query) => query.where('product_id', '=', productId ?? ''))
        .$if(states !== undefined, (query) => query.where('state', 'in', states ?? []))
        .orderBy('created_at', 'desc')
        .orderBy('id', 'desc')
        .limit(input.limit + 1)
        .execute();
      const page = toPage(
        rows,
        input.limit,
        (row) => [row.created_at, row.id],
        (row) => row,
      );
      return { ...page, items: await showAudiences(ctx, page.items) };
    },
  },

  'audience.get': {
    async run(ctx, input) {
      const audience = await findAudience(ctx, input.audience_id);
      await findProduct(ctx, audience.product_id);
      const shown = await showAudience(ctx, audience.id);
      const [campaign] = shown.campaigns.filter(({ state }) => state !== 'discarded');
      if (campaign !== undefined) ctx.show({ campaign: campaign.id });
      return shown;
    },
  },

  'audience.save': {
    async run(ctx, input) {
      const { audience_id: id, product_id: givenProductId, written_from: givenFrom, ...given } = input;
      const locked = id === undefined ? undefined : await lockAudience(ctx, id);
      const held = locked?.audience;
      if (held !== undefined && givenProductId !== undefined && held.product_id !== givenProductId) {
        throw refuse.invalid('product_id', 'An audience keeps its product.');
      }
      const productId = held?.product_id ?? givenProductId;
      if (productId === undefined) throw refuse.invalid('product_id', 'A new audience needs its product.');
      const product = locked?.product ?? (await findProduct(ctx, productId, true));
      mustBeInUse(product);
      const wanted = {
        name: given.name ?? held?.name ?? '',
        description: given.description ?? held?.description ?? '',
        traits: given.traits ?? held?.traits ?? [],
        roles: given.roles ?? held?.roles ?? [],
        disqualifiers: given.disqualifiers ?? held?.disqualifiers ?? [],
        signals: given.signals ?? held?.signals ?? [],
      };
      const sameName = await ctx.trx
        .selectFrom('audiences')
        .select('id')
        .where('org_id', '=', ctx.orgId)
        .where('product_id', '=', product.id)
        .where('state', '<>', 'removed')
        .where((eb) => eb(eb.fn('lower', ['name']), '=', wanted.name.toLowerCase()))
        .$if(held !== undefined, (query) => query.where('id', '<>', held?.id ?? ''))
        .executeTakeFirst();
      if (sameName !== undefined) {
        throw refuse.invalid(
          'name',
          `The product has an audience with this name. Change it with the audience_id ${sameName.id}.`,
        );
      }
      const about = (audienceId: string) =>
        aboutAudience({ id: audienceId, name: wanted.name, product_id: product.id });
      const changed = (Object.keys(wanted) as (keyof typeof wanted)[]).filter(
        (field) => JSON.stringify(wanted[field]) !== JSON.stringify(held?.[field]),
      );
      const heldFrom = held === undefined ? [] : writtenFromOf(held.written_from);
      const isReworded = changed.includes('name') || changed.includes('description');
      const writtenFrom =
        givenFrom !== undefined ? await placesIn(ctx, product.id, givenFrom) : isReworded ? [] : heldFrom;
      if (held !== undefined && changed.length === 0) {
        ctx.record(about(held.id));
        if (JSON.stringify(writtenFrom) === JSON.stringify(heldFrom)) ctx.unchanged();
        else {
          // Where it was read says nothing new about whom it is for, so its answer stands.
          await ctx.trx
            .updateTable('audiences')
            .set({ written_from: json(writtenFrom) })
            .where('org_id', '=', ctx.orgId)
            .where('id', '=', held.id)
            .execute();
          ctx.audit({ details: { changed: ['written_from'] } });
        }
        return showAudience(ctx, held.id);
      }
      const asked = await waits.audience(ctx.port, { product_id: product.id });
      // `wait` stays until a person answers: also the undo of a default left it (21 section 26). And no time takes
      // back what a person confirmed: an agent's change to it waits for a person (23 section 15.1).
      const needsPerson =
        (held?.state === 'proposed' && held.default_action === 'wait') ||
        (held?.state === 'confirmed' && held.confirmed_by !== null && ctx.caller.kind === 'platform_agent');
      const proposed = {
        ...wanted,
        state: 'proposed',
        ...asked,
        ...(needsPerson ? { default_action: 'wait' } : {}),
        defaulted_at: null,
        written_from: json(writtenFrom),
        proposed_at: ctx.now,
        proposed_by: ctx.who.membership_id,
        proposed_via_login_id: ctx.who.login_id,
        proposed_run_id: ctx.who.run_id,
        confirmed_at: null,
        confirmed_by: null,
        confirmed_via_login_id: null,
      };
      const saved =
        held === undefined
          ? await ctx.trx
              .insertInto('audiences')
              .values({ org_id: ctx.orgId, product_id: product.id, ...proposed })
              .returning('id')
              .executeTakeFirstOrThrow()
          : await ctx.trx
              .updateTable('audiences')
              .set(proposed)
              .where('org_id', '=', ctx.orgId)
              .where('id', '=', held.id)
              .returning('id')
              .executeTakeFirstOrThrow();
      ctx.record(about(saved.id));
      if (held !== undefined) {
        const standing_approvals_ended = await endStandingFor(ctx, { ...wanted, id: held.id }, wanted);
        ctx.audit({ details: { changed, was: held.state, standing_approvals_ended } });
      }
      // The runway says until when the agents have work, and what waits for a person (28 section 6).
      await ctx.enqueue(runwayJob(ctx.orgId));
      return showAudience(ctx, saved.id);
    },
  },

  'audience.confirm': {
    async run(ctx, input) {
      const { audience } = await lockAudience(ctx, input.audience_id);
      ctx.record(aboutAudience(audience));
      // One that was accepted by default is unconfirmed until a person says yes (28 section 6).
      if (audience.state === 'confirmed' && audience.defaulted_at === null) ctx.unchanged();
      else {
        await confirmAudience(ctx, audience.id);
        await ctx.enqueue(runwayJob(ctx.orgId));
        ctx.audit({ details: { defaulted: audience.defaulted_at !== null } });
      }
      const shown = await showAudience(ctx, audience.id);
      const [campaign] = shown.campaigns.filter(({ state }) => state !== 'discarded');
      if (campaign !== undefined) ctx.show({ campaign: campaign.id });
      return shown;
    },
  },

  'audience.remove': {
    async would(ctx, input) {
      const audience = await findAudience(ctx, input.audience_id);
      mustBeInUse(await findProduct(ctx, audience.product_id));
      const { leads } = await mayRemoveAudience(ctx, audience);
      const kept =
        leads === 0
          ? ''
          : ` ${some(leads, 'lead that was found for it stays', 'leads that were found for it stay')}, without an audience.`;
      return { what: `Removes the audience "${audience.name}".${kept}` };
    },
    async run(ctx, input) {
      const { audience } = await lockAudience(ctx, input.audience_id);
      const { leads, ended_campaigns } = await mayRemoveAudience(ctx, audience);
      const standing_approvals_ended = await endStandingFor(ctx, audience, null);
      await removeAudience(ctx, audience, ended_campaigns);
      ctx.record(aboutAudience(audience));
      ctx.audit({
        ...(input.reason === undefined ? {} : { reason: input.reason }),
        details: { state: audience.state, leads_kept: leads, standing_approvals_ended },
      });
      await ctx.enqueue(runwayJob(ctx.orgId));
      return {
        audience_id: audience.id,
        product_id: audience.product_id,
        name: audience.name,
        leads_kept: leads,
      };
    },
  },
});
