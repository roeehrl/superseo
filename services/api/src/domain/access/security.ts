/** The security events of the platform and of its customers. Chapter 24 section 13. */
import type { securityEventKindSchema } from '@superseo/api-contract/ops/admin/audit';
import { sql } from 'kysely';
import type { z } from 'zod';
import type { ReadContext } from '../../context.ts';
import { isAfter, readCursor, toPage } from '../../page.ts';
import { inRange, inScopeOf, type Range } from './filters.ts';
import { organizationsNamed, peopleAt } from './people.ts';

type SecurityEventKind = z.infer<typeof securityEventKindSchema>;

export interface SecurityFilter extends Range {
  readonly kind?: SecurityEventKind | undefined;
  readonly org_id?: string | undefined;
  readonly identity_id?: string | undefined;
}

function matching(ctx: ReadContext, { from, to, kind, org_id, identity_id }: SecurityFilter) {
  let query = ctx.trx
    .selectFrom('security_events')
    .where(inScopeOf(ctx, 'org_id'))
    .where(inRange('at', { from, to }));
  if (kind !== undefined) query = query.where('kind', '=', kind);
  if (org_id !== undefined) query = query.where('org_id', '=', org_id);
  if (identity_id !== undefined) query = query.where('identity_id', '=', identity_id);
  return query;
}

/** Every event that matches, and how many there are of each kind, the most first. */
export async function countSecurityEvents(ctx: ReadContext, filter: SecurityFilter) {
  const rows = await matching(ctx, filter)
    .select(['kind', sql<string>`count(*)`.as('count')])
    .groupBy('kind')
    .orderBy(sql`count(*)`, 'desc')
    .orderBy('kind')
    .execute();
  const by_kind = rows.map(({ kind, count }) => ({ kind: kind as SecurityEventKind, count: Number(count) }));
  return { total: by_kind.reduce((sum, { count }) => sum + count, 0), by_kind };
}

export async function listSecurityEvents(
  ctx: ReadContext,
  { cursor, limit, ...filter }: SecurityFilter & { cursor?: string | undefined; limit: number },
) {
  const rows = await matching(ctx, filter)
    .selectAll()
    .where(isAfter('at', 'id', readCursor(cursor)))
    .orderBy('at', 'desc')
    .orderBy('id', 'desc')
    .limit(limit + 1)
    .execute();
  const organization = await organizationsNamed(
    ctx,
    rows.map(({ org_id }) => org_id),
  );
  const named = await peopleAt(
    ctx,
    rows.flatMap(({ identity_id, org_id }) => (identity_id === null ? [] : [{ identity_id, org_id }])),
  );
  return toPage(
    rows,
    limit,
    (row) => [row.at, row.id],
    ({ identity_id, org_id, record_kind, record_id, ...row }) => ({
      id: row.id,
      at: row.at,
      kind: row.kind as SecurityEventKind,
      organization: organization(org_id),
      record: record_kind === null || record_id === null ? null : { kind: record_kind, id: record_id },
      person: identity_id === null ? null : { identity_id, name: named({ identity_id, org_id }).name },
      login_id: row.login_id,
      run_id: row.run_id,
    }),
  );
}
