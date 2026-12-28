/**
 * The rows of `guardrail_checks`. Chapter 21 section 7 and chapter 27 section 8. One row for each version and
 * each of the eight checks, written only from a state that the machine allows a check to run in.
 */
import {
  type CheckOutcome,
  checkRetry,
  type GuardrailCheckKey,
  guardrailCheckSchema,
  guardrailChecks,
} from '@superseo/api-contract/manifest/guardrails';
import type { PortCall } from '@superseo/api-contract/ports';
import { type JsonObject, json, type Trx } from '@superseo/db';
import { z } from 'zod';
import { allAccepted } from './overrides.ts';
import { type Finding, toStored } from './result.ts';
import { type StoredFlag, storedFlagShape } from './shapes.ts';

export type CheckStand = CheckOutcome | 'pending' | 'overridden' | 'stale';

export interface CheckRow {
  readonly id: string;
  readonly check: GuardrailCheckKey;
  readonly result: CheckStand;
  readonly flags: readonly StoredFlag[];
  readonly evidence: Readonly<Record<string, unknown>>;
  readonly not_run_since: Date | null;
}

export type Call = PortCall<Trx>;

const evidenceShape = z.record(z.string(), z.unknown());

/** The rows of one version, locked, so that two callers never write one check at once. */
export async function readRows(call: Call, versionId: string): Promise<Map<GuardrailCheckKey, CheckRow>> {
  const rows = await call.trx
    .selectFrom('guardrail_checks')
    .where('draft_version_id', '=', versionId)
    .select(['id', 'check_key', 'result', 'flags', 'evidence', 'not_run_since'])
    .orderBy('id')
    .forUpdate()
    .execute();
  return new Map(
    rows.map((row) => {
      const check = guardrailCheckSchema.parse(row.check_key);
      return [
        check,
        {
          id: row.id,
          check,
          result: row.result as CheckStand,
          flags: z.array(storedFlagShape).parse(row.flags),
          evidence: evidenceShape.parse(row.evidence),
          not_run_since: row.not_run_since,
        },
      ];
    }),
  );
}

/** Makes the rows that a version does not have yet, in the order of the checks. */
export async function makeRows(call: Call, version: { id: string; product_id: string }): Promise<void> {
  await call.trx
    .insertInto('guardrail_checks')
    .values(
      guardrailChecks.map(({ key }) => ({
        org_id: call.orgId ?? '',
        product_id: version.product_id,
        draft_version_id: version.id,
        check_key: key,
      })),
    )
    .onConflict((conflict) => conflict.columns(['org_id', 'draft_version_id', 'check_key']).doNothing())
    .execute();
}

const plain = (value: Readonly<Record<string, unknown>>): JsonObject =>
  JSON.parse(JSON.stringify(value)) as JsonObject;

/** A flag that a person accepted stays accepted when the same words are flagged again on the same version. */
function carriedOver(flags: readonly StoredFlag[], held: readonly StoredFlag[]): StoredFlag[] {
  return flags.map((flag) => {
    const accepted = held.find(
      (one) => one.accepted !== undefined && one.flag === flag.flag && one.words === flag.words,
    )?.accepted;
    return accepted === undefined || !flag.can_override ? flag : { ...flag, accepted };
  });
}

/** Writes what a check answered, and the event of it. */
export async function writeFinding(
  call: Call,
  row: CheckRow,
  finding: Finding,
  productId: string,
): Promise<CheckRow> {
  const now = call.clock.now();
  const flags = carriedOver(toStored(finding.flags), row.flags);
  const isAccepted = (finding.state === 'warn' || finding.state === 'fail') && allAccepted(flags);
  const result: CheckStand = isAccepted ? 'overridden' : finding.state;
  const isNotRun = result === 'not_run';
  const evidence = plain(finding.evidence);
  await call.trx
    .updateTable('guardrail_checks')
    .set({
      result,
      flags: json(flags as unknown as JsonObject[]),
      evidence: json(evidence),
      ran_at: now,
      provider: finding.provider ?? null,
      // The run that asked for it, where an agent did. A job that checks has none.
      run_id: call.caller.kind === 'platform_agent' ? call.caller.runId : null,
      stale_reason: null,
      not_run_reason: isNotRun ? (finding.not_run_reason ?? 'The check could not run.') : null,
      // The sweep tries again at `retry_at` for an hour, and then queues a task in the group `unblock`.
      not_run_since: isNotRun ? (row.not_run_since ?? now) : null,
      retry_at: isNotRun ? new Date(now.getTime() + checkRetry.every_minutes * 60_000) : null,
      ...(isAccepted
        ? {}
        : { overridden_at: null, overridden_by: null, overridden_via_login_id: null, override_reason: null }),
    })
    .where('id', '=', row.id)
    .execute();
  if (row.result !== result) {
    await call.emit({
      name: isNotRun ? 'draft.check_not_run' : 'draft.check_done',
      record: { kind: 'guardrail_check', id: row.id },
      product_id: productId,
      state_before: row.result,
      state_after: result,
      params: { check: row.check, flags: [...new Set(flags.map(({ flag }) => flag))] },
    });
  }
  return { ...row, result, flags, evidence, not_run_since: isNotRun ? (row.not_run_since ?? now) : null };
}

/** Puts a check back to `pending`, with what its first pass by code found already. */
export async function writePending(
  call: Call,
  row: CheckRow,
  given: { found?: Finding; round?: string } = {},
): Promise<void> {
  const { found, round } = given;
  // Accepted flags are kept until the check has run again, so that the acceptance can be carried over.
  const accepted = row.flags.filter((flag) => flag.accepted !== undefined);
  const flags = found === undefined ? accepted : carriedOver(toStored(found.flags), row.flags);
  await call.trx
    .updateTable('guardrail_checks')
    .set({
      result: 'pending',
      stale_reason: null,
      flags: json([
        ...flags,
        ...accepted.filter((one) => !flags.some(({ id }) => id === one.id)),
      ] as unknown as JsonObject[]),
      evidence: json(plain({ ...found?.evidence, ...(round === undefined ? {} : { round }) })),
    })
    .where('id', '=', row.id)
    .execute();
}

/** An input changed: what the check said does not hold any more until it has run again. */
export async function markStale(call: Call, row: CheckRow, reason: string, productId: string): Promise<void> {
  // A failed check has nothing to go stale. It only runs again, since what was added may be what it missed.
  if (row.result === 'pending' || row.result === 'fail' || row.result === 'not_run') {
    await writePending(call, row);
    return;
  }
  await call.trx
    .updateTable('guardrail_checks')
    .set({ result: 'stale', stale_reason: reason, evidence: json({}) })
    .where('id', '=', row.id)
    .execute();
  if (row.result === 'stale') return;
  await call.emit({
    name: 'draft.check_stale',
    record: { kind: 'guardrail_check', id: row.id },
    product_id: productId,
    state_before: row.result,
    state_after: 'stale',
    params: { check: row.check },
  });
}
