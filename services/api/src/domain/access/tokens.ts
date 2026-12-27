/** The tokens of scripts, by label and expiry. A value is nowhere: the table holds its hash alone. */
import type { LoginLevel } from '@superseo/api-contract/manifest/access';
import type { apiTokenSchema } from '@superseo/api-contract/ops/main/mcp';
import { sql } from 'kysely';
import type { z } from 'zod';
import type { ReadContext } from '../../context.ts';
import { isAfter, readCursor, toPage } from '../../page.ts';

type TokenState = z.infer<typeof apiTokenSchema>['state'];

export interface TokenFilter {
  readonly state?: TokenState | undefined;
  readonly cursor?: string | undefined;
  readonly limit: number;
}

/** The caller's own, the newest first. A caller with no person behind it has none. */
export async function listTokens(ctx: ReadContext, { state, cursor, limit }: TokenFilter) {
  // A token whose time ran out opens nothing, whether or not the sweep has been there.
  const stateNow = sql<TokenState>`case when state = 'active' and expires_at <= ${ctx.now} then 'expired'
    else state end`;
  let query = ctx.trx
    .selectFrom('api_tokens')
    .select(['id', 'label', 'level', 'created_at', 'expires_at', 'last_used_at', 'revoked_at'])
    .select(stateNow.as('state'))
    .where('org_id', '=', ctx.orgId)
    .where('identity_id', '=', ctx.who.identity_id)
    .where('kind', '=', 'script')
    .where(isAfter('created_at', 'id', readCursor(cursor)));
  if (state !== undefined) query = query.where(sql<boolean>`${stateNow} = ${state}`);
  const rows = await query
    .orderBy('created_at', 'desc')
    .orderBy('id', 'desc')
    .limit(limit + 1)
    .execute();
  return toPage(
    rows,
    limit,
    (row) => [row.created_at, row.id],
    (row) => ({ ...row, label: row.label ?? '', level: row.level as LoginLevel }),
  );
}
