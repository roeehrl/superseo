/**
 * Agent logins as a list shows them, for `mcp.login_list` of both servers and `audit.login_list`, and as the audit
 * row of a change names them.
 */
import type { LoginLevel } from '@superseo/api-contract/manifest/access';
import { refuse, type Server } from '@superseo/api-contract/ops';
import type {
  callOutcomeSchema,
  listedLoginStateSchema,
  loginEndSchema,
} from '@superseo/api-contract/ops/main/mcp';
import { sql } from 'kysely';
import type { z } from 'zod';
import type { ReadContext, WriteContext } from '../../context.ts';
import { lasts } from '../../oauth/levels.ts';
import { isAfter, readCursor, toPage } from '../../page.ts';
import { inScopeOf } from './filters.ts';
import { peopleAt } from './people.ts';

export type LoginState = z.infer<typeof listedLoginStateSchema>;
export type CallOutcome = z.infer<typeof callOutcomeSchema>;

export interface LoginFilter {
  readonly server?: Server | undefined;
  readonly state?: LoginState | undefined;
  readonly org_id?: string | undefined;
  /** The person who approved it. */
  readonly identity_id?: string | undefined;
  readonly login_id?: string | undefined;
  readonly cursor?: string | undefined;
  readonly limit: number;
}

/** What each login called: how often, how often in vain, and the last time. */
async function callsOf(ctx: ReadContext, loginIds: readonly string[], org_id: string | undefined) {
  if (loginIds.length === 0) return new Map<string, never>();
  const counts = await ctx.trx
    .selectFrom('mcp_calls')
    .select([
      'login_id',
      sql<string>`count(*)`.as('total'),
      sql<string>`count(*) filter (where outcome = 'refused')`.as('refused'),
    ])
    .$if(org_id !== undefined, (query) => query.where('org_id', '=', org_id ?? ''))
    .where('login_id', 'in', loginIds)
    .groupBy('login_id')
    .execute();
  const last = await ctx.trx
    .selectFrom('mcp_calls')
    .distinctOn('login_id')
    .select(['login_id', 'at', 'tool', 'operation', 'outcome'])
    .$if(org_id !== undefined, (query) => query.where('org_id', '=', org_id ?? ''))
    .where('login_id', 'in', loginIds)
    .orderBy('login_id')
    .orderBy('at', 'desc')
    .orderBy('id', 'desc')
    .execute();
  return new Map(
    counts.map(({ login_id, total, refused }) => {
      const found = last.find((row) => row.login_id === login_id);
      return [
        login_id ?? '',
        {
          calls: { total: Number(total), refused: Number(refused) },
          last_call:
            found === undefined
              ? null
              : {
                  at: found.at,
                  tool: found.tool,
                  operation: found.operation,
                  outcome: found.outcome as CallOutcome,
                },
        },
      ];
    }),
  );
}

/** A login whose time ran out a moment ago cannot call, whether or not the sweep has been there. */
const stateNow = (now: Date) =>
  sql<LoginState>`case when login.state = 'active' and login.expires_at <= ${now} then 'expired'
    else login.state end`;

/**
 * A page of logins, the newest first. Those that were never answered, or were refused, are not listed (chapter
 * 21 section 17). The filter is all that keeps one person's logins from another: the caller sets `identity_id`.
 */
export async function listLogins(ctx: ReadContext, filter: LoginFilter) {
  const { server, state, org_id, identity_id, login_id, cursor, limit } = filter;
  let query = ctx.trx
    .selectFrom('mcp_logins as login')
    .innerJoin('mcp_clients as client', 'client.id', 'login.client_id')
    .select([
      'login.id',
      'login.server',
      'login.org_id',
      'login.identity_id',
      'login.level',
      stateNow(ctx.now).as('state'),
      'login.approved_at',
      'login.renewed_at',
      'login.expires_at',
      'login.ended_at',
      'login.ended_by',
      'login.ended_reason',
      'client.id as client_id',
      'client.name as client_name',
      'client.is_verified',
    ])
    .where('login.state', 'in', ['active', 'expired', 'ended'])
    .where(inScopeOf(ctx, 'login.org_id'))
    .where(isAfter('login.approved_at', 'login.id', readCursor(cursor)));
  if (server !== undefined) query = query.where('login.server', '=', server);
  if (state !== undefined) query = query.where(sql<boolean>`${stateNow(ctx.now)} = ${state}`);
  if (org_id !== undefined) query = query.where('login.org_id', '=', org_id);
  if (identity_id !== undefined) query = query.where('login.identity_id', '=', identity_id);
  if (login_id !== undefined) query = query.where('login.id', '=', login_id);
  const found = await query
    .orderBy('login.approved_at', 'desc')
    .orderBy('login.id', 'desc')
    .limit(limit + 1)
    .execute();
  // The table demands both of every login that was approved.
  const rows = found.flatMap((row) =>
    row.identity_id === null || row.approved_at === null
      ? []
      : [{ ...row, identity_id: row.identity_id, approved_at: row.approved_at }],
  );
  const calls = await callsOf(
    ctx,
    rows.map(({ id }) => id),
    org_id,
  );
  const named = await peopleAt(
    ctx,
    rows.flatMap(({ identity_id: by, ended_by, org_id: at }) => [
      { identity_id: by, org_id: at },
      ...(ended_by === null ? [] : [{ identity_id: ended_by, org_id: at }]),
    ]),
  );
  return toPage(
    rows,
    limit,
    (row) => [row.approved_at, row.id],
    (row) => {
      const level = row.level as LoginLevel;
      return {
        org_id: row.org_id,
        server: row.server as Server,
        login: {
          id: row.id,
          client: { id: row.client_id, name: row.client_name, is_verified: row.is_verified },
          person: named({ identity_id: row.identity_id, org_id: row.org_id }),
          level,
          state: row.state,
          approved_at: row.approved_at,
          renewed_at: row.renewed_at,
          expires_at: row.expires_at,
          renews: lasts(row.server as Server, level).renews,
          ended:
            row.ended_at === null
              ? null
              : {
                  at: row.ended_at,
                  why: row.ended_reason as z.infer<typeof loginEndSchema>,
                  by:
                    row.ended_by === null
                      ? null
                      : named({ identity_id: row.ended_by, org_id: row.org_id }).name,
                },
          ...(calls.get(row.id) ?? { calls: { total: 0, refused: 0 }, last_call: null }),
        },
      };
    },
  );
}

/**
 * Before a request is answered: that it is one of this server and still open, and the name of its client for the
 * audit row, which holds ids and names (chapter 24 section 13). The function of the database sees the requests of
 * the calling server alone, so nobody answers one of the other (chapter 24 section 5).
 */
export async function nameRequest(ctx: WriteContext, login_id: string): Promise<void> {
  const { rows } = await sql<{ name: string; expires_at: Date }>`
    select client.name, request.expires_at from app.login_request(${login_id}) request
    join mcp_clients client on client.id = request.client_id`.execute(ctx.trx);
  const [request] = rows;
  if (request === undefined || request.expires_at <= ctx.now) {
    throw refuse.expired('This request was answered, or it is out of date. Start again from the agent.');
  }
  ctx.record({ kind: 'mcp_login', id: login_id, name: request.name });
}

/** Before a login is ended: its client by name, and whose it is where that is somebody else. */
export async function nameLogin(ctx: WriteContext, login_id: string): Promise<void> {
  const login = await ctx.trx
    .selectFrom('mcp_logins as login')
    .innerJoin('mcp_clients as client', 'client.id', 'login.client_id')
    .select(['client.name', 'login.identity_id'])
    .where('login.id', '=', login_id)
    .where('login.server', '=', ctx.server)
    // A login of the admin server belongs to no organization.
    .$if(ctx.server === 'main', (query) => query.where('login.org_id', '=', ctx.orgId))
    .executeTakeFirst();
  // `mcp.login_end` itself says that there is none.
  if (login === undefined) return;
  ctx.record({ kind: 'mcp_login', id: login_id, name: login.name });
  if (login.identity_id !== ctx.who.identity_id) {
    ctx.audit({ details: { of_identity_id: login.identity_id } });
  }
}
