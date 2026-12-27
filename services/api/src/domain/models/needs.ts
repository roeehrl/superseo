/** What a model task asks of a pair, and what a model offers, in the words of the API. 22 sections 16.1 and 16.3. */
import {
  type ModelNeed,
  type ModelTaskKey,
  type ModelTier,
  modelTask,
} from '@superseo/api-contract/manifest/model-tasks';
import type { OutputOf, Wire } from '@superseo/api-contract/ops';
import type contracts from '@superseo/api-contract/ops/admin/model';
import { type ModelCapabilities, missingNeeds } from '@superseo/llm';

export type ModelEntry = OutputOf<(typeof contracts.operations)['model.save']>;
/** An entry that a handler answers. */
export type ModelAnswer = Wire<ModelEntry> & { readonly id: string; readonly model: string };
export type Capabilities = ModelEntry['capabilities'];
export type NeedName = ModelEntry['used_by'][number]['missing'][number];

const names: Readonly<Record<ModelNeed, NeedName>> = {
  tools: 'tools',
  structuredOutput: 'structured_output',
  images: 'images',
  contextTokens: 'context_tokens',
  effortLevels: 'effort_levels',
  embeddings: 'embeddings',
};

export const needsOf = (task: ModelTaskKey): NeedName[] => modelTask(task).needs.map((need) => names[need]);

export const missingFor = (task: ModelTaskKey, can: ModelCapabilities): NeedName[] =>
  missingNeeds(task, can).map((need) => names[need]);

/** The column `models.capabilities`, whole. */
export const capabilitiesOf = (can: ModelCapabilities): Capabilities => ({
  tools: can.tools,
  strict_tools: can.strictTools,
  structured_output: can.structuredOutput,
  images: can.images,
  prompt_cache: can.promptCache,
  context_tokens: can.contextTokens,
  max_output_tokens: can.maxOutputTokens,
  effort_levels: [...can.effortLevels],
  embeddings: can.embeddings,
  batch: can.batch,
});

const tierOrder: readonly ModelTier[] = ['most_capable', 'balanced', 'fast', 'embedding'];
export const tierPlace = (tier: string): number => tierOrder.indexOf(tier as ModelTier);
