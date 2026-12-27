/**
 * The organization's own saved cases of the test bench: rows of `instruction_cases`, private to it. Chapter 16
 * sections 8 and 11.1.
 */
import { type ModelTaskKey, modelTaskSchema } from '@superseo/api-contract/manifest/model-tasks';
import { refuse, type Wire } from '@superseo/api-contract/ops';
import {
  type InstructionCase,
  instructionCaseCheckSchema,
  type instructionCaseExpectedSchema,
} from '@superseo/api-contract/ops/main/instruction';
import type { InstructionCases } from '@superseo/db';
import type { EvaluationCase } from '@superseo/llm';
import type { Selectable } from 'kysely';
import { z } from 'zod';
import { actorsOf } from '../../actors.ts';
import type { ReadContext } from '../../context.ts';

/** `instruction_cases.inputs`: what the agent was given, frozen, with the texts from outside whole. */
const storedInputsSchema = z.object({
  job: z.string().default(''),
  reference: z.array(z.object({ name: z.string(), text: z.string() })).default([]),
  outside: z.array(z.object({ source: z.string(), text: z.string() })).default([]),
});
export type StoredInputs = z.output<typeof storedInputsSchema>;

/** `instruction_cases.expected`. */
const storedExpectedSchema = z.object({
  answer: z.string().nullable().default(null),
  checks: z.array(instructionCaseCheckSchema).default([]),
  rubric: z.string().nullable().default(null),
}) satisfies z.ZodType<z.output<typeof instructionCaseExpectedSchema>>;

export interface CaseRow extends Omit<Selectable<InstructionCases>, 'inputs' | 'expected' | 'task'> {
  readonly task: ModelTaskKey;
  readonly inputs: StoredInputs;
  readonly expected: z.output<typeof storedExpectedSchema>;
}

export const readCase = (row: Selectable<InstructionCases>): CaseRow => ({
  ...row,
  task: modelTaskSchema.parse(row.task),
  inputs: storedInputsSchema.parse(row.inputs),
  expected: storedExpectedSchema.parse(row.expected),
});

/** The tasks that there are now. A case of one that the platform no longer has is left where it is. */
export const knownTasks: readonly ModelTaskKey[] = modelTaskSchema.options;

/** One case of the organization. `lock` holds it until the transaction ends. */
export async function findCase(ctx: ReadContext, id: string, lock = false): Promise<CaseRow> {
  const row = await ctx.trx
    .selectFrom('instruction_cases')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .where('task', 'in', knownTasks)
    .$if(lock, (query) => query.forUpdate())
    .executeTakeFirst();
  if (row === undefined) throw refuse.notFound('saved case');
  return readCase(row);
}

/** Cases as the answers have them. A text from outside goes beside the data and never into it. */
export async function showCases(
  ctx: ReadContext,
  rows: readonly CaseRow[],
): Promise<Wire<InstructionCase>[]> {
  const named = await actorsOf(
    ctx,
    rows.map((row) => ({ by: row.saved_by, via: row.saved_via_login_id })),
  );
  return rows.map((row) => {
    for (const [place, { source, text }] of row.inputs.outside.entries()) {
      ctx.outside({ from: `case ${row.id}, text ${place}`, source, read_at: row.created_at, text });
    }
    return {
      id: row.id,
      task: row.task,
      name: row.name,
      inputs: {
        job: row.inputs.job,
        reference: row.inputs.reference,
        outside: row.inputs.outside.map(({ source, text }) => ({ source, characters: text.length })),
      },
      expected: row.expected,
      saved_by: named({ by: row.saved_by, via: row.saved_via_login_id }),
      created_at: row.created_at,
      updated_at: row.updated_at,
    };
  });
}

/**
 * The case as the runner of the suites takes it, for the job `eval.run`: what code checks and what the judge looks
 * for are its graders. One that only has a good answer is read by the judge beside that answer.
 */
export function evaluationCaseOf(row: CaseRow): EvaluationCase {
  const { answer, checks, rubric } = row.expected;
  const judge = rubric === null ? { kind: 'judge' as const } : { kind: 'judge' as const, rubric };
  return {
    key: row.id,
    input: row.inputs,
    expected: answer === null ? {} : { answer },
    graders: [
      ...checks.map((check) => ({ kind: 'code' as const, ...check })),
      ...(rubric !== null || answer !== null ? [judge] : []),
    ],
    tags: [],
    product_type: null,
    came_from: '',
  };
}
