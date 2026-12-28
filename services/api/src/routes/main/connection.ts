import { refuse } from '@superseo/api-contract/ops';
import contracts from '@superseo/api-contract/ops/main/connection';
import type { WriteContext } from '../../context.ts';
import { mainRoutes } from '../../declare.ts';
import {
  askForCheck,
  type ConnectionRow,
  changeConnection,
  disconnect,
  findConnection,
  nameOf,
  openConnection,
  pauseConnection,
  providerName,
  readCatalog,
  renewConnection,
  resumeConnection,
  sayDisconnect,
  servesProduct,
  showConnection,
  showConnections,
  showDetail,
  worksFor,
} from '../../domain/connections/index.ts';
import { isAfter, readCursor, toPage } from '../../page.ts';

/** The connection as it is now, and where the person goes when there is a consent to give. */
async function answer(
  ctx: WriteContext,
  { id, consent }: { readonly id: string; readonly consent: { url: string; expires_at: Date } | null },
) {
  const row = await findConnection(ctx, id);
  ctx.record({ kind: 'connection', id, name: nameOf(row) });
  return { connection: await showConnection(ctx, row), consent };
}

export default mainRoutes(contracts, {
  'connection.catalog': {
    run: async (ctx, input) => ({ providers: await readCatalog(ctx, input) }),
  },

  'connection.list': {
    async run(ctx, input) {
      const { product_id, kind, provider, states } = input;
      if (product_id !== undefined) {
        const product = await ctx.trx
          .selectFrom('products')
          .select('id')
          .where('org_id', '=', ctx.orgId)
          .where('id', '=', product_id)
          .executeTakeFirst();
        if (product === undefined) throw refuse.notFound('product');
      }
      const rows = await ctx.trx
        .selectFrom('connections as c')
        .selectAll('c')
        .where('c.org_id', '=', ctx.orgId)
        .where('c.state', '<>', 'removed')
        .$if(kind !== undefined, (query) => query.where('c.kind', '=', kind ?? ''))
        .$if(provider !== undefined, (query) => query.where('c.provider', '=', provider ?? ''))
        .$if(states !== undefined, (query) => query.where('c.state', 'in', [...(states ?? [])]))
        // An agent of one product sees what it may work with, and a person who names one what it uses.
        .$if(ctx.productId !== null, (query) => query.where(servesProduct(ctx.productId ?? '')))
        .$if(ctx.productId === null && product_id !== undefined, (query) =>
          query.where(worksFor(ctx.orgId, product_id ?? '')),
        )
        .where(isAfter('c.created_at', 'c.id', readCursor(input.cursor)))
        .orderBy('c.created_at', 'desc')
        .orderBy('c.id', 'desc')
        .limit(input.limit + 1)
        .execute();
      const place = (row: ConnectionRow) => [row.created_at, row.id] as const;
      const page = toPage(rows, input.limit, place, (row) => row);
      return { items: await showConnections(ctx, page.items), next_cursor: page.next_cursor };
    },
  },

  'connection.get': {
    run: async (ctx, input) => showDetail(ctx, await findConnection(ctx, input.connection_id)),
  },

  'connection.connect': {
    run: async (ctx, input) => answer(ctx, await openConnection(ctx, input)),
  },

  'connection.reconnect': {
    async run(ctx, input) {
      const row = await findConnection(ctx, input.connection_id);
      return answer(ctx, await renewConnection(ctx, row, input));
    },
  },

  'connection.check': {
    async run(ctx, input) {
      const asked = await askForCheck(ctx, input.connection_id);
      return { connections: await showConnections(ctx, asked), asked_at: ctx.now };
    },
  },

  'connection.update': {
    async run(ctx, { connection_id, ...change }) {
      await changeConnection(ctx, await findConnection(ctx, connection_id), change);
      return showDetail(ctx, await findConnection(ctx, connection_id));
    },
  },

  'connection.pause': {
    async run(ctx, { connection_id }) {
      await pauseConnection(ctx, await findConnection(ctx, connection_id));
      return showConnection(ctx, await findConnection(ctx, connection_id));
    },
  },

  'connection.resume': {
    async run(ctx, { connection_id }) {
      await resumeConnection(ctx, await findConnection(ctx, connection_id));
      return showConnection(ctx, await findConnection(ctx, connection_id));
    },
  },

  'connection.disconnect': {
    would: async (ctx, input) => sayDisconnect(ctx, await findConnection(ctx, input.connection_id)),
    async run(ctx, { connection_id }) {
      const row = await findConnection(ctx, connection_id);
      const { stopped, ...ended } = await disconnect(ctx, row);
      return {
        connection_id,
        provider: row.provider,
        provider_name: providerName(row.provider),
        label: row.label,
        removed_at: ctx.now,
        ...ended,
        stopped: [...stopped],
      };
    },
  },
});
