/**
 * The platform's own audit log: `audit.list`, and what `audit.export` counts. Chapter 24 section 13. The job that
 * writes the file has to take the rows of `isPlatforms` and no others. It names the columns of `audit_log` alone, so
 * it fits every query of that one table.
 */
import type { RefusalReason } from '@superseo/api-contract/primitives';
import { adminOperations, type Effect, mainOperations } from '@superseo/api-contract/registry';
import type { AuditLog } from '@superseo/db';
import { type RawBuilder, type Selectable, sql } from 'kysely';
import type { ReadContext } from '../../context.ts';
import { inRange, type Range } from './filters.ts';
import type { CallOutcome } from './logins.ts';
import { organizationsNamed } from './people.ts';

export interface AuditFilter extends Range {
  readonly words?: string | undefined;
  readonly group?: string | undefined;
  readonly operation?: string | undefined;
  readonly effect?: Effect | undefined;
  readonly outcome?: CallOutcome | undefined;
  readonly org_id?: string | undefined;
  readonly identity_id?: string | undefined;
  readonly login_id?: string | undefined;
}

type AuditRow = Selectable<AuditLog>;

const inMain = new Set<string>(mainOperations.map(({ name }) => name));
const adminOnly = adminOperations.map(({ name }) => name).filter((name) => !inMain.has(name));

/**
 * Which rows are the platform's own (18b section 5.5). The table holds the changes of the customers too, and
 * those are read on their own access log. A row is the platform's when the admin app wrote it, "View as" and the
 * sign-ins of the team included. What a job did is the platform's too when it is of no organization, or when only
 * the admin server has its operation. In the main app a person of the team is a member, or nobody (24 section 3).
 */
export const isPlatforms: RawBuilder<boolean> = sql<boolean>`(app = 'admin'
  or operation = any (${adminOnly}::text[])
  or (caller_kind = 'job' and org_id is null))`;

/** A scoped admin sees no row that names an organization outside the scope. */
function inScope({ scopeOrgIds }: ReadContext): RawBuilder<boolean> {
  if (scopeOrgIds === null) return sql<boolean>`true`;
  const named = sql`coalesce(org_id, about_org_id)`;
  return sql<boolean>`(${named} is null or ${named} = any (${[...scopeOrgIds]}::uuid[]))`;
}

/** The rows that match, without an order and with nothing selected. */
export function platformRows(ctx: ReadContext, filter: AuditFilter) {
  const { from, to, words, group, org_id, ...equal } = filter;
  // What was refused, failed or only asked for is a row of no organization, which names the one it was about. While a
  // call names an organization, the policies show no row of none, so a function of the database gives these.
  const rows =
    org_id === undefined
      ? sql<AuditRow>`(select * from audit_log)`
      : sql<AuditRow>`(select * from audit_log where org_id = ${org_id}
          union all select * from app.audit_rows_about_org())`;
  let query = ctx.trx
    .selectFrom(rows.as('audit_log'))
    .where(isPlatforms)
    .where(inScope(ctx))
    .where(inRange('at', { from, to }));
  for (const [column, value] of Object.entries(equal)) {
    if (value !== undefined) query = query.where(column as keyof typeof equal, '=', value);
  }
  if (group !== undefined) query = query.where(sql<boolean>`split_part(operation, '.', 1) = ${group}`);
  for (const word of (words ?? '').toLowerCase().split(/\s+/).filter(Boolean)) {
    query = query.where(sql<boolean>`position(${word} in lower(concat_ws(' ', operation, person_name,
      client_name, job_kind, reason))) > 0`);
  }
  return query;
}

export async function countRows(ctx: ReadContext, filter: AuditFilter) {
  const { total, writes, dangers, named } = await platformRows(ctx, filter)
    .select([
      sql<string>`count(*)`.as('total'),
      sql<string>`count(*) filter (where effect = 'WRITE')`.as('writes'),
      sql<string>`count(*) filter (where effect = 'DANGER')`.as('dangers'),
      sql<string>`count(*) filter (where coalesce(org_id, about_org_id) is not null)`.as('named'),
    ])
    .executeTakeFirstOrThrow();
  return { total: Number(total), writes: Number(writes), dangers: Number(dangers), named: Number(named) };
}

/** Reads the names of the organizations of these rows, and answers how to show one. */
export async function showRows(ctx: ReadContext, rows: readonly AuditRow[]) {
  const aboutOf = (row: AuditRow) => row.org_id ?? row.about_org_id;
  const organization = await organizationsNamed(ctx, rows.map(aboutOf));
  return (row: AuditRow) => {
    const kind = row.caller_kind as 'person' | 'person_agent' | 'platform_agent' | 'job' | 'support';
    const agent = kind === 'platform_agent' ? `The ${row.agent_type}` : 'The platform';
    const person = row.person_name === '' ? 'A person' : row.person_name;
    return {
      id: row.id,
      at: row.at,
      operation: row.operation,
      effect: row.effect as Effect | null,
      outcome: row.outcome as CallOutcome,
      caller: {
        kind,
        name: kind === 'job' || kind === 'platform_agent' ? agent : person,
        identity_id: row.identity_id,
        client: row.client_name === '' ? null : row.client_name,
        login_id: row.login_id,
        job_kind: row.job_kind,
        support_session_id: row.support_session_id,
      },
      channel: row.channel as 'app' | 'phone' | 'approval_page' | 'connector' | 'ops' | null,
      organization: organization(aboutOf(row)),
      record:
        row.record_kind === null ? null : { kind: row.record_kind, id: row.record_id, name: row.record_name },
      refusal:
        row.refusal_reason === null
          ? null
          : { reason: row.refusal_reason as RefusalReason, needs: row.needed },
      reason: row.reason,
      details: row.details as Record<string, unknown>,
    };
  };
}
