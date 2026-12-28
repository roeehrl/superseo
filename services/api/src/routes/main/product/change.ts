/** Registering a product and changing it, and the Learner that reads its sources. Chapter 18a section 7. */

import type { ProductState } from '@superseo/api-contract/manifest/machines/product';
import { refuse } from '@superseo/api-contract/ops';
import contracts from '@superseo/api-contract/ops/main/product';
import { mainPart } from '../../../declare.ts';
import { withdrawItem } from '../../../domain/planning/index.ts';
import {
  about,
  costOfLearning,
  createProduct,
  findProduct,
  learn,
  likelyType,
  mustBeInUse,
  showProduct,
  stayRegistered,
} from '../../../domain/products/index.ts';
import {
  findSource,
  reach,
  recognizeLink,
  seenRepository,
  showSources,
} from '../../../domain/sources/index.ts';

const notPublic = 'This is no address of the public web.';

export const change = mainPart(contracts, {
  'product.links_check': {
    async run(ctx, { links }) {
      const items = [];
      for (const given of links) {
        const link = recognizeLink(given);
        if (link === null) {
          items.push({ given, link, reachable: false, reason: notPublic });
          continue;
        }
        // The installation of the GitHub App reads a repository that nobody else can open.
        const seen =
          link.repository === null ? null : await seenRepository(ctx.trx, ctx.orgId, link.repository);
        items.push(
          seen === null
            ? { given, link, ...(await reach(ctx, link)) }
            : { given, link: { ...link, read_route: 'github_app' as const }, reachable: true, reason: null },
        );
      }
      const likely = likelyType(items.flatMap(({ link }) => (link === null ? [] : [link])));
      return { items, likely_type: likely?.type ?? null, likely_because: likely?.because ?? null };
    },
  },

  'product.register': {
    async run(ctx, input) {
      const { product, sources } = await createProduct(ctx, input);
      const started = await ctx.call('product.learn', { product_id: product.id });
      if (started.status !== 'ok') {
        const why =
          started.status === 'refused'
            ? (started.refusal.next?.text ?? 'The Learner could not start.')
            : 'Reading its sources waits for a yes.';
        await stayRegistered(ctx, product.id, why);
      }
      ctx.record(about(product));
      ctx.audit({ details: { sources: sources.length } });
      return {
        product_id: product.id,
        product: await showProduct(ctx, await findProduct(ctx, product.id)),
        sources: await showSources(ctx, sources),
        run_id: started.status === 'ok' ? started.data.run_id : null,
      };
    },
  },

  'product.update': {
    async run(ctx, input) {
      const { product_id: productId, languages, ...given } = input;
      if (Object.keys(input).length === 1) {
        throw refuse.invalid('name', 'Give name, type, languages or weekly_minutes.');
      }
      const product = await findProduct(ctx, productId, true);
      mustBeInUse(product);
      const wanted = {
        name: given.name ?? product.name,
        type: given.type ?? product.type,
        languages: languages === undefined ? product.languages : [...new Set(languages)],
        weekly_minutes: given.weekly_minutes ?? product.weekly_minutes,
      };
      const changed = (['name', 'type', 'languages', 'weekly_minutes'] as const).filter(
        (field) => String(wanted[field]) !== String(product[field]),
      );
      ctx.record(about({ id: product.id, name: wanted.name }));
      if (changed.length === 0) ctx.unchanged();
      else {
        await ctx.trx
          .updateTable('products')
          .set({
            ...wanted,
            // A type that a person sets stays when a later version of the profile proposes another.
            ...(changed.includes('type') ? { type_from_profile: false } : {}),
          })
          .where('org_id', '=', ctx.orgId)
          .where('id', '=', product.id)
          .execute();
        ctx.audit({ details: { changed } });
        if (changed.includes('type')) {
          const openItems = await ctx.trx
            .selectFrom('plan_items')
            .select('id')
            .where('org_id', '=', ctx.orgId)
            .where('product_id', '=', product.id)
            .where('state', 'in', ['proposed', 'accepted', 'running', 'disputed'])
            .execute();
          for (const item of openItems) {
            await withdrawItem(ctx, item.id, 'The product type changed');
          }
          if (!['registered', 'learning', 'profile_proposed'].includes(product.state)) {
            await ctx.call('plan.replan', { product_id: product.id });
          }
        }
      }
      return showProduct(ctx, await findProduct(ctx, product.id));
    },
  },

  'product.learn': {
    async acts_on(ctx, input) {
      const { id } = await findProduct(ctx, input.product_id);
      if (input.source_id !== undefined) await findSource(ctx, input.source_id);
      return {
        product_id: id,
        record: { kind: 'product', id },
        cost_micros: await costOfLearning(ctx, input),
      };
    },
    async run(ctx, input) {
      const { product, run_id, source_ids, was_running } = await learn(ctx, input);
      return {
        product_id: product.id,
        run_id,
        source_ids,
        state: product.state as ProductState,
        was_running,
      };
    },
  },
});
