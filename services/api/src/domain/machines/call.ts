/** The call of a job that works outside the pipeline: its own transaction, its events and its jobs. */
import type { JobKind } from '@superseo/api-contract/manifest/jobs';
import type { JobPort, PortCall } from '@superseo/api-contract/ports';
import type { Clock, IdSource } from '@superseo/api-contract/primitives';
import { type Database, type JsonObject, json, type Trx } from '@superseo/db';
import { jobCall } from '../../hub/write.ts';
import { databaseCaller, namedBy } from '../../pipeline/who.ts';

export interface JobParts {
  /** As the role that owns the work: the main app's for an organization, the admin app's for the platform. */
  readonly database: Database;
  readonly clock: Clock;
  readonly ids: IdSource;
  readonly jobs: JobPort<Trx>;
}

export interface JobOf {
  readonly server: 'main' | 'admin';
  readonly orgId: string | null;
  readonly jobKind: string;
}

/** Runs `work` in one transaction as a job. What it writes, its events and its jobs stand or fall together. */
export function asJob<Result>(
  parts: JobParts,
  { server, orgId, jobKind }: JobOf,
  work: (call: PortCall<Trx>) => Promise<Result>,
): Promise<Result> {
  const { database, clock, ids, jobs } = parts;
  const caller = { kind: 'job', server, channel: null, orgId, jobKind } as const;
  return database.transaction(databaseCaller(caller, orgId), (trx) =>
    work(jobCall({ trx, jobKind: jobKind as JobKind, orgId, clock, ids, jobs, server })),
  );
}

export interface AboutDecision {
  readonly record: { readonly kind: string; readonly id: string };
  readonly name: string;
  readonly productId: string | null;
  readonly details: Readonly<Record<string, unknown>>;
}

/** The audit row of a decision by default. It names the platform and no person and no agent (21 section 26). */
export async function auditDecision(call: PortCall<Trx>, about: AboutDecision): Promise<void> {
  await call.trx
    .insertInto('audit_log')
    .values({
      org_id: call.orgId,
      operation: 'decision.default',
      effect: 'WRITE',
      record_kind: about.record.kind,
      record_id: about.record.id,
      record_name: about.name,
      product_id: about.productId,
      channel: null,
      ...namedBy(call.caller),
      outcome: 'ok',
      details: json(about.details as JsonObject),
    })
    .execute();
}
