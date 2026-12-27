/** The caller of a row of `audit_log` and of `access_log`, as AccessLog names them. Chapter 24 section 13. */
import type { MainRole } from '@superseo/api-contract/manifest/access';
import { adminOperations, mainOperations } from '@superseo/api-contract/registry';
import { sql } from 'kysely';
import type { ReadContext } from '../../context.ts';

export type CallerKind = 'person' | 'person_agent' | 'platform_agent' | 'job' | 'support';

/**
 * What the platform's own team changes is its own log (24 section 13). That it named the organization is a row
 * of `access_log`. So the operations that only the admin server has are not among the organization's changes,
 * except what a support session did. AccessLog and the query console both keep to this.
 */
const inMain = new Set<string>(mainOperations.map(({ name }) => name));
export const platformOnly: readonly string[] = adminOperations
  .map(({ name }) => name as string)
  .filter((name) => !inMain.has(name));

/** The columns that both logs have. */
export const callerColumns = [
  'caller_kind',
  'membership_id',
  'person_name',
  'login_id',
  'client_name',
  'agent_type',
  'run_id',
  'job_kind',
  'support_session_id',
] as const;

export interface LoggedColumns {
  readonly caller_kind: string;
  readonly membership_id: string | null;
  readonly person_name: string;
  readonly login_id: string | null;
  readonly client_name: string;
  readonly agent_type: string | null;
  readonly run_id: string | null;
  readonly job_kind: string | null;
  readonly support_session_id: string | null;
  /** The product of the row, which only `audit_log` has. */
  readonly product_id?: string | null;
}

const agentName = (type: string | null): string =>
  type === null ? 'An agent' : type === 'custom' ? 'An own agent' : `The ${type}`;

/**
 * For which product each agent of the platform worked: that of its run, or else that of the row. "The
 * supervisor of Pad" and "the supervisor of Lamp" are two callers.
 */
async function productsOf(ctx: ReadContext, rows: readonly LoggedColumns[]) {
  const ofAgents = rows.filter((row) => row.caller_kind === 'platform_agent');
  const present = (ids: (string | null | undefined)[]) => [...new Set(ids.filter((id) => id != null))];
  const runIds = present(ofAgents.map(({ run_id }) => run_id));
  const runs = new Map(
    runIds.length === 0
      ? []
      : (
          await ctx.trx
            .selectFrom('runs')
            .select(['id', 'product_id'])
            .where('org_id', '=', ctx.orgId)
            .where('id', 'in', runIds)
            .execute()
        ).map(({ id, product_id }) => [id, product_id] as const),
  );
  const productId = (row: LoggedColumns): string | null =>
    row.caller_kind === 'platform_agent' ? (runs.get(row.run_id ?? '') ?? row.product_id ?? null) : null;
  const ids = present(ofAgents.map(productId));
  const products = new Map(
    ids.length === 0
      ? []
      : (
          await ctx.trx
            .selectFrom('products')
            .select(['id', 'key', 'name'])
            .where('org_id', '=', ctx.orgId)
            .where('id', 'in', ids)
            .execute()
        ).map((product) => [product.id, product] as const),
  );
  return (row: LoggedColumns) => products.get(productId(row) ?? '') ?? null;
}

/** Reads the roles of today, and answers how to show a caller. The names are those that the log has kept. */
export async function showCallers(ctx: ReadContext, shown: readonly LoggedColumns[]) {
  const productOf = await productsOf(ctx, shown);
  const { rows } = await sql<{ membership_id: string; role: MainRole }>`
    select membership_id, role from app.people_of_org() where state = 'active'`.execute(ctx.trx);
  const roles = new Map(rows.map(({ membership_id, role }) => [membership_id, role]));
  return (row: LoggedColumns) => {
    const kind = row.caller_kind as CallerKind;
    const person = row.person_name === '' ? 'A person' : row.person_name;
    return {
      kind,
      name: kind === 'platform_agent' ? agentName(row.agent_type) : kind === 'job' ? 'The platform' : person,
      membership_id: row.membership_id,
      role: roles.get(row.membership_id ?? '') ?? null,
      client: row.client_name === '' ? null : row.client_name,
      login_id: row.login_id,
      agent_type: row.agent_type,
      product: productOf(row),
      run_id: row.run_id,
      job_kind: row.job_kind,
      support_session_id: row.support_session_id,
    };
  };
}
