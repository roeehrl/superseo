/** What a check answers. Its rules, their versions and who may accept a flag come from the manifest. */
import {
  type CheckOutcome,
  type GuardrailCheckKey,
  type GuardrailFlagKey,
  guardrailFlag,
} from '@superseo/api-contract/manifest/guardrails';
import type { StoredFlag } from './shapes.ts';

/**
 * The version of the rules of this package. A result names the rule and its version (23 section 1), so that
 * a rule that changes shows which texts it was read against.
 */
export const rulesVersion = '1';

export interface Flag {
  readonly flag: GuardrailFlagKey;
  /** The words it points at, as they stand in the text. Empty where it points at no words. */
  readonly words: string;
  /** One sentence for the person: the rule, and what to do. */
  readonly text: string;
}

export interface Finding {
  readonly check: GuardrailCheckKey;
  readonly state: CheckOutcome;
  readonly flags: readonly Flag[];
  /** What it rested on: distances, counts, the other text, what could not be read. */
  readonly evidence: Readonly<Record<string, unknown>>;
  /** Whose model read the text. */
  readonly provider?: string | null;
  readonly not_run_reason?: string;
}

const order: readonly CheckOutcome[] = ['pass', 'warn', 'not_run', 'fail'];

/** The result a check ends as: the heaviest of its flags. The same flag on the same words counts once. */
export function finding(
  check: GuardrailCheckKey,
  flags: readonly Flag[],
  evidence: Readonly<Record<string, unknown>> = {},
): Finding {
  const once = flags.filter(
    (one, index) =>
      flags.findIndex((other) => other.flag === one.flag && other.words === one.words) === index,
  );
  const state = once.reduce<CheckOutcome>((heaviest, { flag }) => {
    const entry = guardrailFlag(flag);
    if (entry.check !== check) throw new Error(`${flag} is a flag of ${entry.check}`);
    return order.indexOf(entry.result) > order.indexOf(heaviest) ? entry.result : heaviest;
  }, 'pass');
  const reason = once.find(({ flag }) => guardrailFlag(flag).result === 'not_run');
  return {
    check,
    state,
    flags: once,
    evidence,
    ...(state === 'not_run' && reason ? { not_run_reason: reason.text } : {}),
  };
}

export const flag = (key: GuardrailFlagKey, words: string, text: string): Flag => ({
  flag: key,
  words,
  text,
});

/** The flags as `guardrail_checks.flags` holds them. */
export const toStored = (flags: readonly Flag[]): StoredFlag[] =>
  flags.map((one, index) => {
    const entry = guardrailFlag(one.flag);
    return {
      id: `${one.flag}:${index + 1}`,
      flag: one.flag,
      words: one.words,
      text: one.text,
      rule: { id: one.flag, version: rulesVersion },
      level: entry.result,
      can_override: entry.accepted_by === 'member',
    };
  });

/** "3 and 5" without a list's comma: a, b and c. */
export const listed = (words: readonly string[]): string =>
  words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;

const monthNames = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
export const dayWords = (date: Date): string => `${date.getUTCDate()} ${monthNames[date.getUTCMonth()]}`;

/** A check that a missing or unreadable record kept from running. It is never taken for a pass (23 section 21). */
export const couldNotRun = (check: GuardrailCheckKey, reason: string): Finding => ({
  check,
  state: 'not_run',
  flags: [],
  evidence: {},
  not_run_reason: reason,
});
