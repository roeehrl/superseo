/** Condition 2 of the release step: the eight checks of one draft version, as they stand. Chapter 23. */
import {
  type GuardrailCheckKey,
  guardrailCheck,
  guardrailChecks,
} from '@superseo/api-contract/manifest/guardrails';
import type { Trx } from '@superseo/db';

export type CheckStand = 'pass' | 'warn' | 'overridden' | 'fail' | 'not_run' | 'pending' | 'stale';

export interface HeldCheck {
  readonly check: GuardrailCheckKey;
  /** `pending` for a check with no row. */
  readonly stands: CheckStand;
}

export async function readChecks(trx: Trx, orgId: string, versionId: string): Promise<HeldCheck[]> {
  const rows = await trx
    .selectFrom('guardrail_checks')
    .select(['check_key', 'result'])
    .where('org_id', '=', orgId)
    .where('draft_version_id', '=', versionId)
    .execute();
  const results = new Map(rows.map((row) => [row.check_key, row.result as CheckStand]));
  return guardrailChecks.map(({ key }) => ({ check: key, stands: results.get(key) ?? 'pending' }));
}

/** The first check with which nobody may let the text out: it failed, or it has not said anything yet. */
export const stopping = (checks: readonly HeldCheck[]): HeldCheck | undefined =>
  checks.find(({ stands }) => stands === 'fail') ??
  checks.find(({ stands }) => stands === 'not_run' || stands === 'pending' || stands === 'stale');

/** The first check that needs a person's look: a warning that stands, or a flag that a person accepted. */
export const flagged = (checks: readonly HeldCheck[]): HeldCheck | undefined =>
  checks.find(({ stands }) => stands === 'warn' || stands === 'overridden');

export const allPass = (checks: readonly HeldCheck[]): boolean =>
  checks.every(({ stands }) => stands === 'pass');

export function whyStopped({ check, stands }: HeldCheck): string {
  const { name } = guardrailCheck(check);
  switch (stands) {
    case 'fail':
      return `The check ${name} failed. Change the text, or have a person accept the flag where it may be accepted.`;
    case 'not_run':
      return `The check ${name} could not run. It is tried again. Ask once it ran.`;
    default:
      return `The check ${name} has not run on this version yet. Ask once it ran.`;
  }
}
