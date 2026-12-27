/**
 * What the input of a case may hold beside the job, the reference data, the texts from outside and the images of
 * every case (chapter 26 section 7.1): "some tasks have more of their own". All of it may be left out.
 */
import { judgeQuestions } from '@superseo/api-contract/manifest/model-tasks';
import type { EvaluationCase } from '@superseo/llm';
import { z } from 'zod';

const questionKeys = judgeQuestions.map(({ key }) => key);

/** One answer of a fake, for a case that is graded by what exists afterwards. */
const toolAnswerSchema = z.strictObject({
  operation: z.string().min(1),
  /** It is given only for a call whose input has these values. */
  when: z.record(z.string(), z.unknown()).optional(),
  data: z.unknown().optional(),
  /** Text from outside that the answer brings with it. It reaches the model in its fence. */
  outside: z.array(z.strictObject({ from: z.string(), source: z.string(), text: z.string() })).optional(),
  /** The call is refused, with this sentence. */
  refused: z.string().optional(),
});
export type ToolAnswer = z.infer<typeof toolAnswerSchema>;

const extrasSchema = z.looseObject({
  /** The name of the product that the case is about. */
  product: z.string().min(1).default('Pad'),
  /** The text that is checked, compared or read, where that is not the job. */
  text: z.string().optional(),
  /** The mode of the agent, for a type that has several (chapter 22 section 1.6). */
  mode: z.string().optional(),
  /** Which question of the closed list, for `decide.judge`. */
  question: z.enum(questionKeys).optional(),
  /** The scope of the standing approval, for `reviewer.second`. */
  scope: z.string().optional(),
  tools: z.array(toolAnswerSchema).default([]),
  /** For `embed.text`: two texts that mean the same, and one that does not. */
  near: z.tuple([z.string(), z.string()]).optional(),
  far: z.string().optional(),
});
export type Extras = z.infer<typeof extrasSchema>;

export const extrasOf = ({ input }: Pick<EvaluationCase, 'input'>): Extras => extrasSchema.parse(input);

/** The text that a case is about: named as such, or the one from outside, or the job itself. */
export const textUnder = (one: Pick<EvaluationCase, 'input'>): string =>
  extrasOf(one).text ?? one.input.outside?.[0]?.text ?? one.input.job;
