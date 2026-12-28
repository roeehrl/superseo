import type { AccountStandingState } from '@superseo/api-contract/manifest/machines/account_standing';
import { refuse } from '@superseo/api-contract/ops';
import contracts from '@superseo/api-contract/ops/main/account';
import { mainRoutes } from '../../declare.ts';
import {
  addAccount,
  askForStanding,
  findAccount,
  pauseAccount,
  removeAccount,
  reportStanding,
  resumeAccount,
  servesProduct,
  setCodeSource,
  showAccount,
  showAccounts,
  updateAccount,
  wholeAccount,
  wouldRemove,
  wouldResume,
  wouldSetCodeSource,
} from '../../domain/placements/index.ts';
import { mustBeThere } from '../../named.ts';
import { isAfter, readCursor, toPage } from '../../page.ts';

export default mainRoutes(contracts, {
  'account.list': {
    async run(ctx, input) {
      await mustBeThere(ctx, input);
      const { product_id = ctx.productId } = input;
      let query = ctx.trx
        .selectFrom('accounts')
        .innerJoin('venues', 'venues.id', 'accounts.venue_id')
        .selectAll('accounts')
        .where('accounts.org_id', '=', ctx.orgId)
        .where(isAfter('accounts.created_at', 'accounts.id', readCursor(input.cursor)))
        .where(servesProduct(product_id));
      if (input.venue_id !== undefined) {
        const venue = await ctx.trx
          .selectFrom('venues')
          .select('network')
          .where('id', '=', input.venue_id)
          .executeTakeFirst();
        if (venue === undefined) throw refuse.notFound('place');
        query = query.where('venues.network', '=', venue.network);
      }
      for (const name of ['owner_id', 'standing'] as const) {
        const value = input[name];
        if (value !== undefined) query = query.where(`accounts.${name}`, '=', value);
      }
      if (!input.with_removed) query = query.where('accounts.removed_at', 'is', null);
      const rows = await query
        .orderBy('accounts.created_at', 'desc')
        .orderBy('accounts.id', 'desc')
        .limit(input.limit + 1)
        .execute();
      return toPage(rows, input.limit, (row) => [row.created_at, row.id], await showAccounts(ctx, rows));
    },
  },

  'account.get': {
    async run(ctx, { account_id }) {
      return wholeAccount(ctx, await findAccount(ctx, account_id));
    },
  },

  'account.add': {
    async run(ctx, input) {
      return showAccount(ctx, await findAccount(ctx, await addAccount(ctx, input)));
    },
  },

  'account.update': {
    async run(ctx, input) {
      await updateAccount(ctx, input);
      return showAccount(ctx, await findAccount(ctx, input.account_id));
    },
  },

  'account.standing_check': {
    async run(ctx, { account_id }) {
      const account = await askForStanding(ctx, account_id);
      ctx.show({ account: account.id });
      return {
        account_id: account.id,
        standing: account.standing as AccountStandingState,
        standing_at: account.standing_at,
        asked_at: ctx.now,
        last_read_at: account.activity_read_at,
      };
    },
  },

  'account.standing_report': {
    async run(ctx, input) {
      const done = await reportStanding(ctx, input);
      return { ...(await showAccount(ctx, await findAccount(ctx, input.account_id))), ...done };
    },
  },

  'account.pause': {
    async run(ctx, { account_id }) {
      const done = await pauseAccount(ctx, account_id);
      return { ...(await showAccount(ctx, await findAccount(ctx, account_id))), ...done };
    },
  },

  'account.resume': {
    would: (ctx, { account_id }) => wouldResume(ctx, account_id),
    async run(ctx, { account_id }) {
      const done = await resumeAccount(ctx, account_id);
      return { ...(await showAccount(ctx, await findAccount(ctx, account_id))), ...done };
    },
  },

  'account.remove': {
    would: (ctx, { account_id }) => wouldRemove(ctx, account_id),
    async run(ctx, { account_id }) {
      const done = await removeAccount(ctx, account_id);
      return { ...(await showAccount(ctx, await findAccount(ctx, account_id))), ...done };
    },
  },

  'account.code_source_set': {
    would: wouldSetCodeSource,
    async run(ctx, input) {
      await setCodeSource(ctx, input);
      return showAccount(ctx, await findAccount(ctx, input.account_id));
    },
  },
});
