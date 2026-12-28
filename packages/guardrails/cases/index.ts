/**
 * The cases of every rule, one folder for each check (26 section 6), and the runner that reads them.
 *
 *   for (const run of allRuns()) { const problem = await wrongWith(run); ... }
 *
 * `missingCases()` names each flag of the manifest that has no text that raises it or none that passes, and each
 * field of a store with a limit that has none over it or none at it. The build fails on both.
 */
import {
  type GuardrailCheckKey,
  guardrailFlags,
  storeListingRules,
} from '@superseo/api-contract/manifest/guardrails';
import { ModelError, type ModelPort } from '@superseo/api-contract/ports';
import { checkFactSheet } from '../src/checks/fact-sheet.ts';
import { checkMechanical } from '../src/checks/mechanical.ts';
import { checkNearDuplicate } from '../src/checks/near-duplicate.ts';
import { checkNeverSay } from '../src/checks/never-say.ts';
import { checkPacing } from '../src/checks/pacing.ts';
import { checkReviewer } from '../src/checks/reviewer.ts';
import { checkRulebook } from '../src/checks/rulebook.ts';
import { checkTextTier } from '../src/checks/text-tier.ts';
import type { CheckInput } from '../src/input.ts';
import type { Finding } from '../src/result.ts';
import { cases as factSheet } from './fact_sheet/index.ts';
import { type Case, type CasesOfRule, id } from './given.ts';
import { cases as mechanical } from './mechanical/index.ts';
import { storeLimits } from './mechanical/store-limits.ts';
import { cases as nearDuplicate } from './near_duplicate/index.ts';
import { cases as neverSay } from './never_say/index.ts';
import { cases as pacing } from './pacing/index.ts';
import { cases as reviewer } from './reviewer/index.ts';
import { cases as rulebook } from './rulebook/index.ts';
import { cases as textTier } from './text_tier/index.ts';

export const casesOf: Readonly<Record<GuardrailCheckKey, Readonly<Record<string, CasesOfRule>>>> = {
  text_tier: textTier,
  fact_sheet: factSheet,
  never_say: neverSay,
  mechanical,
  rulebook,
  pacing,
  near_duplicate: nearDuplicate,
  reviewer,
};

/** A model that says what the case says it says. */
const modelOf = (one: Case): ModelPort => ({
  async ask(asked) {
    if (one.fails_with !== undefined) throw new ModelError(one.fails_with, 'The case says so');
    return { output: asked.output.parse(one.answer), provider: 'google', cost_micros: 0, call_id: id(8) };
  },
  async embed() {
    throw new ModelError('no_route', 'A case holds its vectors');
  },
});

const run: Readonly<
  Record<GuardrailCheckKey, (input: CheckInput, model: ModelPort) => Finding | Promise<Finding>>
> = {
  text_tier: checkTextTier,
  fact_sheet: (input, model) => checkFactSheet(input, model, id(7)),
  never_say: checkNeverSay,
  mechanical: checkMechanical,
  rulebook: checkRulebook,
  pacing: checkPacing,
  near_duplicate: checkNearDuplicate,
  reviewer: (input, model) => checkReviewer(input, model, id(7)),
};

export interface Run {
  readonly check: GuardrailCheckKey;
  readonly flag: string;
  readonly kind: 'triggers' | 'passes';
  readonly case: Case;
}

export const allRuns = (): Run[] =>
  Object.entries(casesOf).flatMap(([check, rules]) =>
    Object.entries(rules).flatMap(([flag, { triggers, passes }]) => [
      ...triggers.map((one) => ({
        check: check as GuardrailCheckKey,
        flag,
        kind: 'triggers' as const,
        case: one,
      })),
      ...passes.map((one) => ({
        check: check as GuardrailCheckKey,
        flag,
        kind: 'passes' as const,
        case: one,
      })),
    ]),
  );

/** What is wrong with the check on this case, or null. */
export async function wrongWith({ check, flag, kind, case: one }: Run): Promise<string | null> {
  const found = await run[check](one.input, modelOf(one));
  const raised = found.flags.map((given) => `${given.flag} "${given.words}": ${given.text}`).join('\n');
  if (kind === 'passes') return found.state === 'pass' ? null : `It should pass and raises\n${raised}`;
  const own = found.flags.filter((given) => given.flag === flag);
  if (own.length === 0) return `It should raise ${flag} and raises\n${raised || 'nothing'}`;
  return one.words === undefined || own.some(({ words }) => words === one.words)
    ? null
    : `It should point at "${one.words}" and raises\n${raised}`;
}

export function missingCases(): string[] {
  const known = new Set<string>(guardrailFlags.map(({ key }) => key));
  const missing = guardrailFlags
    .filter(({ check, key }) => {
      const rule = casesOf[check][key];
      return rule === undefined || rule.triggers.length < 1 || rule.passes.length < 1;
    })
    .map(({ check, key }) => `${check}: ${key}`);
  const unknown = Object.entries(casesOf).flatMap(([check, rules]) =>
    Object.keys(rules)
      .filter((key) => !known.has(key))
      .map((key) => `${check}: ${key} is no flag of the manifest`),
  );
  const fields = storeListingRules.flatMap(({ key, fields: limited }) =>
    limited
      .filter(({ field }) => {
        const held = storeLimits.find((one) => one.store === key && one.field === field);
        return held === undefined || held.triggers.length < 1 || held.passes.length < 1;
      })
      .map(({ field }) => `store_field_limit: ${key}, ${field}`),
  );
  return [...missing, ...unknown, ...fields];
}
