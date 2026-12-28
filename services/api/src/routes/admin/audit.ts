import contracts from '@superseo/api-contract/ops/admin/audit';
import { adminRoutes } from '../../declare.ts';
import { countRows, platformRows, showRows } from '../../domain/access/audit.ts';
import { countCalls, listCalls } from '../../domain/access/calls.ts';
import { startAuditExport } from '../../domain/access/export.ts';
import { listLogins } from '../../domain/access/logins.ts';
import { organizationsNamed } from '../../domain/access/people.ts';
import { countSecurityEvents, listSecurityEvents } from '../../domain/access/security.ts';
import { isAfter, readCursor, toPage } from '../../page.ts';

export default adminRoutes(contracts, {
  'audit.list': {
    async run(ctx, input) {
      const { cursor, limit, ...filter } = input;
      const rows = await platformRows(ctx, filter)
        .selectAll()
        .where(isAfter('at', 'id', readCursor(cursor)))
        .orderBy('at', 'desc')
        .orderBy('id', 'desc')
        .limit(limit + 1)
        .execute();
      return {
        ...toPage(rows, limit, (row) => [row.at, row.id], await showRows(ctx, rows)),
        counts: cursor === undefined ? await countRows(ctx, filter) : null,
      };
    },
  },

  'audit.login_list': {
    async run(ctx, input) {
      const { items, next_cursor } = await listLogins(ctx, input);
      const organization = await organizationsNamed(
        ctx,
        items.map(({ org_id }) => org_id),
      );
      return {
        items: items.map(({ login, server, org_id }) => ({
          ...login,
          server,
          organization: organization(org_id),
        })),
        next_cursor,
      };
    },
  },

  'audit.call_list': {
    async run(ctx, input) {
      const { cursor, limit, ...filter } = input;
      const { items, next_cursor } = await listCalls(ctx, input);
      const organization = await organizationsNamed(
        ctx,
        items.map(({ org_id }) => org_id),
      );
      return {
        items: items.map(({ call, server, org_id }) => ({
          ...call,
          server,
          organization: organization(org_id),
        })),
        next_cursor,
        counts: cursor === undefined ? await countCalls(ctx, filter) : null,
      };
    },
  },

  'audit.security_list': {
    async run(ctx, input) {
      const { cursor, limit: _, ...filter } = input;
      return {
        ...(await listSecurityEvents(ctx, input)),
        counts: cursor === undefined ? await countSecurityEvents(ctx, filter) : null,
      };
    },
  },

  'audit.export': { run: startAuditExport },
});
