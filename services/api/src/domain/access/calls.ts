/** Calls through a connector as a list shows them: `mcp.call_list` and `audit.call_list`. No bodies are kept. */
import type { LoginLevel } from '@superseo/api-contract/manifest/access';
import type { Server } from '@superseo/api-contract/ops';
import type { RefusalReason } from '@superseo/api-contract/primitives';
import type { Effect } from '@superseo/api-contract/registry';
import { sql } from 'kysely';
import type { ReadContext } from '../../context.ts';
import { isAfter, readCursor, toPage } from '../../page.ts';
import { inRange, inScopeOf, type Range } from './filters.ts';
import type { CallOutcome } from './logins.ts';
import { peopleAt } from './people.ts';

export interface CallFilter extends Range {
  readonly server?: Server | undefined;
  readonly outcome?: CallOutcome | undefined;
  readonly operation?: string | undefined;
  readonly org_id?: string | undefined;
  readonly identity_id?: string | undefined;
  readonly login_id?: string | undefined;
  readonly token_id?: string | undefined;
}

function matching(ctx: ReadContext, { from, to, ...equal }: CallFilter) {
  let query = ctx.trx
    .selectFrom('mcp_calls')
    .where(inScopeOf(ctx, 'org_id'))
    .where(inRange('at', { from, to }));
  for (const [column, value] of Object.entries(equal)) {
    if (value !== undefined) query = query.where(column as keyof typeof equal, '=', value);
  }
  return query;
}

/** The calls that match, on whatever page. */
export async function countCalls(ctx: ReadContext, filter: CallFilter) {
  const { total, refused, waiting } = await matching(ctx, filter)
    .select([
      sql<string>`count(*)`.as('total'),
      sql<string>`count(*) filter (where outcome = 'refused')`.as('refused'),
      sql<string>`count(*) filter (where outcome = 'pending_approval')`.as('waiting'),
    ])
    .executeTakeFirstOrThrow();
  return { total: Number(total), refused: Number(refused), waiting: Number(waiting) };
}

/** What the calls that match did: by effect, without those that were refused. */
export async function callsByEffect(ctx: ReadContext, filter: CallFilter) {
  const rows = await matching(ctx, filter)
    .select(['effect', sql<string>`count(*)`.as('count')])
    .where('outcome', '<>', 'refused')
    .groupBy('effect')
    .execute();
  const of = (effect: Effect | null) => Number(rows.find((row) => row.effect === effect)?.count ?? 0);
  return { READ: of('READ'), WRITE: of('WRITE'), DANGER: of('DANGER'), none: of(null) };
}

const hour = 3_600_000;

/** The last 24 hours of the range, those without a call too. */
export async function callsByHour(ctx: ReadContext, filter: CallFilter) {
  const end =
    filter.to === undefined ? ctx.now.getTime() : Math.min(Date.parse(filter.to) - 1, ctx.now.getTime());
  const first = (Math.floor(end / hour) - 23) * hour;
  const rows = await matching(ctx, filter)
    .select([
      sql<string>`floor(extract(epoch from at) / 3600)`.as('hour'),
      sql<string>`count(*) filter (where outcome <> 'refused')`.as('ran'),
      sql<string>`count(*) filter (where outcome = 'refused')`.as('refused'),
    ])
    .where('at', '>=', new Date(first))
    .groupBy(sql`1`)
    .execute();
  const found = new Map(rows.map((row) => [Number(row.hour) * hour, row]));
  return Array.from({ length: 24 }, (_, n) => {
    const at = first + n * hour;
    const row = found.get(at);
    return { at: new Date(at), ran: Number(row?.ran ?? 0), refused: Number(row?.refused ?? 0) };
  });
}

/** A page of calls, the newest first. The caller of the function says whose, in `identity_id`. */
export async function listCalls(
  ctx: ReadContext,
  { cursor, limit, ...filter }: CallFilter & { cursor?: string | undefined; limit: number },
) {
  const rows = await matching(ctx, filter)
    .selectAll()
    .where(isAfter('at', 'id', readCursor(cursor)))
    .orderBy('at', 'desc')
    .orderBy('id', 'desc')
    .limit(limit + 1)
    .execute();
  const named = await peopleAt(
    ctx,
    rows.flatMap(({ identity_id, org_id }) => (identity_id === null ? [] : [{ identity_id, org_id }])),
  );
  return toPage(
    rows,
    limit,
    (row) => [row.at, row.id],
    (row) => ({
      org_id: row.org_id,
      server: row.server as Server,
      call: {
        id: row.id,
        at: row.at,
        login_id: row.login_id,
        token_id: row.token_id,
        client: row.client_name,
        person:
          row.identity_id === null
            ? null
            : {
                identity_id: row.identity_id,
                name: named({ identity_id: row.identity_id, org_id: row.org_id }).name,
              },
        level: row.level as LoginLevel | null,
        tool: row.tool,
        operation: row.operation,
        effect: row.effect as Effect | null,
        outcome: row.outcome as CallOutcome,
        refusal:
          row.refusal_reason === null
            ? null
            : { reason: row.refusal_reason as RefusalReason, needs: row.needed },
        duration_ms: row.duration_ms,
      },
    }),
  );
}
