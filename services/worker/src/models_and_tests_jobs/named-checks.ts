/** Named code checks registered for platform evaluation suites (`eval.run`). */
import type { CodeCheck, EvaluationCase, GradedAnswer } from '@superseo/llm';
import { z } from 'zod';
import { emailProblems, limitsFor } from '../../../../packages/agents/src/types/outreach/limits.ts';
import type { leadKindSchema } from '../../../../packages/agents/src/types/shared.ts';

type LeadKind = z.infer<typeof leadKindSchema>;

const limitsSchema = z.record(z.string(), z.number().nonnegative());
const leadRefSchema = z.looseObject({
  kind: z.string(),
  editor_type: z.string().nullable().optional(),
});
const emailSchema = z.looseObject({
  subject: z.string().nullable(),
  body: z.string(),
  opt_out_line: z.string(),
  follow_ups: z.array(z.looseObject({ body: z.string(), wait_days: z.number() })),
});

const valueAt = (value: unknown, path: string): unknown =>
  path
    .split('.')
    .filter((key) => key !== '')
    .reduce<unknown>(
      (inner, key) => (typeof inner === 'object' && inner !== null ? Reflect.get(inner, key) : undefined),
      value,
    );

/** Checks that every path listed in `expected.limits` is a string within its character limit. */
function checkLimits(answer: GradedAnswer, one: EvaluationCase): { passed: boolean; note: string } {
  const parsed = limitsSchema.safeParse(one.expected.limits);
  if (!parsed.success) return { passed: true, note: 'no limits' };
  const target = answer.output ?? answer.text;
  const problems = Object.entries(parsed.data).flatMap(([path, max]) => {
    const value = valueAt(target, path);
    if (typeof value !== 'string') return [`${path} is not a string`];
    const length = [...value].length;
    return length > max ? [`${path} is ${length} chars (max ${max})`] : [];
  });
  return {
    passed: problems.length === 0,
    note: problems.length === 0 ? 'within limits' : problems.join('; '),
  };
}

/** Runs Outreach's `emailProblems` check against `output.email` (or `output`) using the case's lead reference. */
function checkEmail(answer: GradedAnswer, one: EvaluationCase): { passed: boolean; note: string } {
  const raw =
    typeof answer.output === 'object' && answer.output !== null && 'email' in answer.output
      ? Reflect.get(answer.output, 'email')
      : answer.output;
  if (raw === null || raw === undefined) return { passed: true, note: 'no email written' };
  const email = emailSchema.safeParse(raw);
  if (!email.success) return { passed: false, note: 'email does not match expected shape' };
  const leadText = one.input.reference?.find(({ name }) => name === 'The lead')?.text;
  if (leadText === undefined) return { passed: false, note: 'missing The lead reference' };
  let parsedLead: unknown;
  try {
    parsedLead = JSON.parse(leadText);
  } catch {
    return { passed: false, note: 'invalid The lead reference' };
  }
  const lead = leadRefSchema.safeParse(parsedLead);
  if (!lead.success) return { passed: false, note: 'invalid The lead reference' };
  const isAnswer = one.input.reference?.some(({ name }) => name === 'The thread') === true;
  const held = isAnswer ? null : limitsFor(lead.data.kind as LeadKind, lead.data.editor_type ?? null);
  const problems = emailProblems(email.data, held);
  return {
    passed: problems.length === 0,
    note: problems.length === 0 ? 'email limits met' : problems.join(' '),
  };
}

export const namedChecks: Readonly<Record<string, CodeCheck>> = {
  limits: checkLimits,
  email: checkEmail,
};
