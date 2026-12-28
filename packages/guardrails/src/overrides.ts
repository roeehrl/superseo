/** What a person may accept, and how. Chapter 23 section 11. */
import {
  type GuardrailCheckKey,
  type GuardrailFlagKey,
  guardrailFlag,
  overrideRules,
} from '@superseo/api-contract/manifest/guardrails';
import type { StoredFlag } from './shapes.ts';

export interface AcceptingCaller {
  readonly kind: string;
  readonly role: string | null;
}

/** Checks whose result nobody in an organization accepts, whatever its flags say. */
export const neverOverridden: readonly GuardrailCheckKey[] = [
  'text_tier',
  'fact_sheet',
  'never_say',
  'pacing',
];

export const mayBeAccepted = (flag: GuardrailFlagKey): boolean => {
  const { accepted_by, check } = guardrailFlag(flag);
  return accepted_by === 'member' && !neverOverridden.includes(check);
};

/** Why this flag may not be accepted by this caller, or null when it may. */
export function acceptRefused(given: {
  flag: StoredFlag;
  caller: AcceptingCaller;
  reason: string;
}): string | null {
  const { caller, flag, reason } = given;
  // No platform agent holds the line, and a job accepts nothing.
  if (caller.kind !== 'person' && caller.kind !== 'person_agent')
    return 'Only a person accepts a flag, and never an agent of the platform.';
  if (!['member', 'admin', 'owner'].includes(caller.role ?? ''))
    return 'Accepting a flag needs the role Member.';
  if (reason.trim() === '') return 'Say why. The reason is shown to whoever approves.';
  if (flag.accepted !== undefined) return 'This flag was accepted already.';
  if (mayBeAccepted(flag.flag as GuardrailFlagKey)) return null;
  const { check } = guardrailFlag(flag.flag as GuardrailFlagKey);
  if (check === 'pacing')
    return 'Pacing is not a choice the approver makes. It goes out at the next free slot.';
  if (check === 'fact_sheet') return 'This is fixed in the text, or by adding the fact.';
  return 'This rule cannot be accepted. Fix the text.';
}

/** Whether every flag of a check was accepted, which is when its result becomes `overridden`. */
export const allAccepted = (flags: readonly StoredFlag[]): boolean =>
  flags.length > 0 && flags.every(({ accepted }) => accepted !== undefined);

/** A version with a flag that a person accepted never leaves under a standing approval (28 section 2.3). */
export const barsStandingRelease = (
  checks: readonly { result: string; flags: readonly StoredFlag[] }[],
): boolean =>
  overrideRules.bars_standing_release &&
  checks.some(
    ({ result, flags }) => result !== 'pass' || flags.some(({ accepted }) => accepted !== undefined),
  );

/** What an organization sets may only be stricter: a lower cap, a longer wait, a stricter tier. */
export function loosens(
  own: Readonly<Record<string, number | undefined>>,
  entry: Readonly<Record<string, number | undefined>>,
): string[] {
  const longerIsStricter = new Set(['minutes_after_last_post']);
  return Object.entries(own).flatMap(([key, value]) => {
    const held = entry[key];
    if (value === undefined || held === undefined) return [];
    return (longerIsStricter.has(key) ? value < held : value > held) ? [key] : [];
  });
}
