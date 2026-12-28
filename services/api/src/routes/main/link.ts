import contracts from '@superseo/api-contract/ops/main/link';
import { mainRoutes } from '../../declare.ts';
import { windowOf } from '../../domain/metrics/window.ts';
import {
  findLink,
  listLinks,
  mintLink,
  retireLink,
  showLink,
  showLinks,
  showStats,
  wouldRetire,
} from '../../domain/placements/index.ts';
import { toPage } from '../../page.ts';

export default mainRoutes(contracts, {
  'link.mint': {
    async run(ctx, input) {
      return showLink(ctx, await findLink(ctx, await mintLink(ctx, input)));
    },
  },

  'link.list': {
    async run(ctx, input) {
      const rows = await listLinks(ctx, input);
      return toPage(rows, input.limit, (row) => [row.created_at, row.id], await showLinks(ctx, rows));
    },
  },

  'link.get': {
    async run(ctx, { link_id }) {
      return showLink(ctx, await findLink(ctx, link_id));
    },
  },

  'link.stats': {
    async run(ctx, input) {
      const window = await windowOf(ctx, input.window);
      if (input.link_id !== undefined) await findLink(ctx, input.link_id);
      const rows = await listLinks(ctx, input);
      return {
        ...toPage(rows, input.limit, (row) => [row.created_at, row.id], await showStats(ctx, rows, window)),
        window: window.days,
      };
    },
  },

  'link.retire': {
    would: (ctx, { link_id }) => wouldRetire(ctx, link_id),
    async run(ctx, { link_id }) {
      await retireLink(ctx, link_id);
      return showLink(ctx, await findLink(ctx, link_id));
    },
  },
});
