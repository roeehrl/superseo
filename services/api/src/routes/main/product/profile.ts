/** The profile that the Learner proposes: saving it, answering its questions, confirming it. 19 section 6. */

import type { ProductState } from '@superseo/api-contract/manifest/machines/product';
import contracts from '@superseo/api-contract/ops/main/product';
import { mainPart } from '../../../declare.ts';
import {
  about,
  answerQuestion,
  confirmProfile,
  confirmWords,
  costOfPlanStart,
  findProduct,
  mustBeInUse,
  namesOfProfiles,
  saveProfile,
  showProduct,
  showProfile,
  showQuestion,
  showVersion,
  toConfirm,
  versionsOf,
} from '../../../domain/products/index.ts';
import { runwayJob } from '../../../domain/runway/index.ts';

export const profile = mainPart(contracts, {
  'product.profile_save': {
    async run(ctx, input) {
      const product = await findProduct(ctx, input.product_id, true);
      mustBeInUse(product);
      ctx.record(about(product));
      const saved = await saveProfile(ctx, product, input);
      const now = await findProduct(ctx, product.id);
      return {
        product_id: product.id,
        product_state: now.state as ProductState,
        profile: showProfile(ctx, saved.profile, await namesOfProfiles(ctx, [saved.profile])),
        proposed: { facts: saved.facts, audiences: saved.audiences },
        task_id: saved.task_id,
      };
    },
  },

  'product.question_answer': {
    async run(ctx, { product_id, question_id, answer, fact }) {
      const product = await findProduct(ctx, product_id, true);
      mustBeInUse(product);
      const answered = await answerQuestion(ctx, product, { question_id, answer, fact });
      ctx.record(about(product));
      // An open question stands on the runway with what waits for it.
      await ctx.enqueue(runwayJob(ctx.orgId));
      const [newest] = await versionsOf(ctx.trx, ctx.orgId, product.id);
      return {
        product_id: product.id,
        question: showQuestion(
          answered.question,
          ctx.now,
          await namesOfProfiles(ctx, newest === undefined ? [] : [newest]),
        ),
        fact: answered.fact,
        still_open: answered.still_open,
      };
    },
  },

  'product.profile_confirm': {
    async would(ctx, input) {
      const product = await findProduct(ctx, input.product_id);
      mustBeInUse(product);
      const found = await toConfirm(ctx, product, input);
      const cost = await costOfPlanStart(ctx, product);
      return { what: confirmWords(product, found, cost), ...(cost === null ? {} : { cost_micros: cost }) };
    },
    async run(ctx, input) {
      const product = await findProduct(ctx, input.product_id, true);
      mustBeInUse(product);
      const found = await confirmProfile(ctx, product, await toConfirm(ctx, product, input));
      ctx.record(about(product));
      await ctx.enqueue(runwayJob(ctx.orgId));
      const versions = await versionsOf(ctx.trx, ctx.orgId, product.id);
      const confirmed = versions.filter(({ version }) => version === input.version);
      const named = await namesOfProfiles(ctx, confirmed);
      const [version] = confirmed.map((row) => showVersion(row, named));
      if (version === undefined) throw new Error(`Version ${input.version} was confirmed and is not there`);
      return {
        product: await showProduct(ctx, await findProduct(ctx, product.id)),
        profile: version,
        confirmed: {
          facts: found.facts.kept.length,
          never_say: found.never_say.kept.length,
          audiences: found.audiences.length,
        },
        rejected: { facts: found.facts.out.length, never_say: found.never_say.out.length },
        open_questions: found.open_questions,
      };
    },
  },
});
