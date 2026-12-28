/** Shared types and word maps for Instructions. Chapter 18b section 2.4. */
import type { DataOf } from '@superseo/screens/define';

export type AgentTypeRow = DataOf<'main', 'agent.type_list'>['items'][number];
export type LayerRow = DataOf<'main', 'instruction.list'>['items'][number];
export type AssembledPrompt = DataOf<'main', 'instruction.get'>;
export type InstructionVersion = DataOf<'main', 'instruction.version_list'>['items'][number];
export type TestBenchInfo = DataOf<'main', 'instruction.version_list'>['test_bench'];
export type SavedCase = DataOf<'main', 'instruction.case_list'>['items'][number];
export type DraftSummary = DataOf<'main', 'draft.summary'>;
export type SettingsData = DataOf<'main', 'settings.get'>;
export type OwnLayer = 'organization' | 'product' | 'campaign' | 'role';

export const emptyWhyWords = {
  not_written: 'instructions.prompt.empty_why.not_written',
  comes_with_the_run: 'instructions.prompt.empty_why.comes_with_the_run',
  no_product: 'instructions.prompt.empty_why.no_product',
  no_campaign: 'instructions.prompt.empty_why.no_campaign',
  not_kept: 'instructions.prompt.empty_why.not_kept',
  hidden_by_level: 'instructions.prompt.empty_why.hidden_by_level',
} as const;

export const versionStateWords = {
  draft: 'instructions.versions.state.draft',
  current: 'instructions.versions.state.current',
  superseded: 'instructions.versions.state.superseded',
} as const;

export const versionStateTone = {
  draft: 'watch',
  current: 'sea',
  superseded: 'plain',
} as const;

export const testStateWords = {
  running: 'instructions.versions.test_state.running',
  done: 'instructions.versions.test_state.done',
  failed: 'instructions.versions.test_state.failed',
} as const;

export const authorKindWords = {
  person: 'instructions.versions.author.person',
  coding_agent: 'instructions.versions.author.coding_agent',
  lesson: 'instructions.versions.author.lesson',
  platform: 'instructions.versions.author.platform',
} as const;

export const judgePrefersWords = {
  version: 'instructions.versions.test_prefers.version',
  against: 'instructions.versions.test_prefers.against',
  neither: 'instructions.versions.test_prefers.neither',
} as const;

export const observabilitySubjectWords = {
  safety_layers: 'instructions.level.subject.safety_layers',
  run_trace: 'instructions.level.subject.run_trace',
  base_instructions: 'instructions.level.subject.base_instructions',
  playbooks: 'instructions.level.subject.playbooks',
  shared_knowledge: 'instructions.level.subject.shared_knowledge',
  platform_learning: 'instructions.level.subject.platform_learning',
  evaluations: 'instructions.level.subject.evaluations',
  model_routes: 'instructions.level.subject.model_routes',
} as const;

export const observabilityLevelWords = {
  outcomes: 'instructions.level.value.outcomes',
  summaries: 'instructions.level.value.summaries',
  read: 'instructions.level.value.read',
  full: 'instructions.level.value.full',
} as const;

export const isOwnLayer = (layer: LayerRow): OwnLayer | null => {
  if (layer.is_platform) return null;
  if (layer.layer === 4) return 'organization';
  if (layer.layer === 5) return 'product';
  if (layer.layer === 6) return 'campaign';
  if (layer.layer === 7) return 'role';
  return null;
};

export const ownLayerKey = (layer: number): OwnLayer | null => {
  if (layer === 4) return 'organization';
  if (layer === 5) return 'product';
  if (layer === 6) return 'campaign';
  if (layer === 7) return 'role';
  return null;
};
