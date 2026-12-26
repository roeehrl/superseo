/** The rows a call leaves behind: audit_log, access_log and mcp_calls. Chapter 24 section 13. */
import type { ApiCaller } from '@superseo/api-contract/ports';
import type { Answer, Refusal } from '@superseo/api-contract/primitives';
import type { OperationEntry } from '@superseo/api-contract/registry';
import { type JsonObject, json, type Trx } from '@superseo/db';
import type { AboutRecord } from '../context.ts';
import { namedBy } from './who.ts';

export type Outcome = Answer<unknown>['status'] | 'failed';

export interface AuditRow {
  readonly entry: OperationEntry;
  readonly caller: ApiCaller;
  readonly orgId: string | null;
  /** The organization that a refused operation of the platform named and could not open. */
  readonly aboutOrgId?: string | null;
  readonly outcome: Outcome;
  readonly refusal?: Refusal | undefined;
  readonly record?: AboutRecord | undefined;
  readonly productId?: string | null;
  readonly reason?: string | undefined;
  readonly details?: Readonly<Record<string, unknown>>;
}

export async function writeAudit(trx: Trx, row: AuditRow): Promise<void> {
  await trx
    .insertInto('audit_log')
    .values({
      org_id: row.orgId,
      about_org_id: row.orgId === null ? (row.aboutOrgId ?? null) : null,
      operation: row.entry.name,
      effect: row.entry.effect,
      record_kind: row.record?.kind ?? null,
      record_id: row.record?.id ?? null,
      record_name: row.record?.name ?? '',
      product_id: row.record?.product_id ?? row.productId ?? null,
      channel: row.caller.channel,
      token_id: row.caller.kind === 'person_agent' ? row.caller.tokenId : null,
      ...namedBy(row.caller),
      outcome: row.outcome,
      refusal_reason: row.refusal?.reason ?? null,
      needed: row.refusal?.needs ?? null,
      reason: row.reason ?? null,
      details: json((row.details ?? {}) as JsonObject),
    })
    .execute();
}

/** An operation of the platform that named a customer shows in that customer's own access log (D48). */
export async function writeAdminAccess(
  trx: Trx,
  row: Pick<AuditRow, 'entry' | 'caller' | 'record' | 'reason'> & { orgId: string },
): Promise<void> {
  await trx
    .insertInto('access_log')
    .values({
      org_id: row.orgId,
      kind: 'admin_operation',
      operation: row.entry.name,
      record_kind: row.record?.kind ?? null,
      record_id: row.record?.id ?? null,
      subject: row.record?.name ?? '',
      reason: row.reason ?? null,
      ...namedBy(row.caller),
    })
    .execute();
}

export interface CallRow {
  readonly caller: Extract<ApiCaller, { kind: 'person_agent' }>;
  readonly tool: string;
  /** Null for a tool that calls no operation. */
  readonly entry: OperationEntry | null;
  readonly outcome: Outcome;
  readonly refusal?: Refusal | undefined;
  readonly durationMs: number;
}

/** One call through a connector, without its bodies. */
export async function writeCall(trx: Trx, row: CallRow): Promise<void> {
  const { caller } = row;
  await trx
    .insertInto('mcp_calls')
    .values({
      org_id: caller.server === 'main' ? caller.orgId : null,
      server: caller.server,
      identity_id: caller.identityId,
      login_id: caller.loginId,
      token_id: caller.loginId === null ? caller.tokenId : null,
      client_id: caller.clientId,
      client_name: caller.clientName,
      level: caller.level,
      tool: row.tool,
      operation: row.entry?.name ?? null,
      effect: row.entry?.effect ?? null,
      outcome: row.outcome,
      refusal_reason: row.refusal?.reason ?? null,
      needed: row.refusal?.needs ?? null,
      duration_ms: Math.max(0, Math.round(row.durationMs)),
    })
    .execute();
}
