/** Shared types and label tables for AdminEvaluations. Chapter 18b section 5.10. */
import type { DataOf } from '@superseo/screens/define';
import type { State } from '@superseo/ui';

export type EvalList = DataOf<'admin', 'evaluation.list'>;
export type SuiteEntry = EvalList['suites'][number];
export type EvalSuite = DataOf<'admin', 'evaluation.get'>;
export type SuiteCase = EvalSuite['cases'][number];
export type EvalRunDetail = DataOf<'admin', 'evaluation.run_get'>;
export type ComparisonRef = EvalSuite['runs'][number];
export type ShadowRun = DataOf<'admin', 'model.shadow_get'>;
export type WatchHistory = DataOf<'admin', 'model.route_history'>;
export type WatchItem = WatchHistory['items'][number];
export type PlaybookType =
  'store_app' | 'browser_extension' | 'desktop_plugin' | 'open_source' | 'appliance' | 'business_platform';
export type CaseOrigin = 'by_hand' | 'own_run' | 'hostile' | 'defect';
export type GraderKind = 'code' | 'end_state' | 'judge' | 'person';

export const refreshEvals = ['evaluation.list', 'evaluation.get', 'evaluation.run_get'] as const;
export const refreshShadows = ['model.shadow_get', 'model.route_history', 'evaluation.list'] as const;

export const verdictWords = {
  won: 'adminEvaluations.verdict.won',
  tied: 'adminEvaluations.verdict.tied',
  lost: 'adminEvaluations.verdict.lost',
  too_few: 'adminEvaluations.verdict.too_few',
} as const satisfies Record<ShadowRun['comparison']['verdict'], string>;

export const verdictTone = {
  won: 'fair',
  tied: 'sea',
  lost: 'foul',
  too_few: 'watch',
} as const satisfies Record<ShadowRun['comparison']['verdict'], State>;

export const runStateWords = {
  running: 'adminEvaluations.run_state.running',
  done: 'adminEvaluations.run_state.done',
  failed: 'adminEvaluations.run_state.failed',
} as const satisfies Record<ComparisonRef['state'], string>;

export type RunChipWord =
  | 'adminEvaluations.run_state.running'
  | 'adminEvaluations.run_state.done'
  | 'adminEvaluations.run_state.failed'
  | 'adminEvaluations.run_state.passed'
  | 'adminEvaluations.run_state.failed_gate';

export const runChipOf = (
  state: ComparisonRef['state'],
  passed: boolean | null,
): { state: State; word: RunChipWord } => {
  if (state === 'running') return { state: 'sea', word: 'adminEvaluations.run_state.running' };
  if (state === 'failed') return { state: 'foul', word: 'adminEvaluations.run_state.failed' };
  if (passed === true) return { state: 'fair', word: 'adminEvaluations.run_state.passed' };
  if (passed === false) return { state: 'foul', word: 'adminEvaluations.run_state.failed_gate' };
  return { state: 'watch', word: 'adminEvaluations.run_state.done' };
};

export const candidateKindWords = {
  route: 'adminEvaluations.candidate_kind.route',
  instruction: 'adminEvaluations.candidate_kind.instruction',
  playbook: 'adminEvaluations.candidate_kind.playbook',
} as const satisfies Record<ShadowRun['candidate']['kind'], string>;

export const outcomeWords = {
  ok: 'adminEvaluations.outcome.ok',
  rate_limited: 'adminEvaluations.outcome.rate_limited',
  overloaded: 'adminEvaluations.outcome.overloaded',
  timeout: 'adminEvaluations.outcome.timeout',
  refused: 'adminEvaluations.outcome.refused',
  too_long: 'adminEvaluations.outcome.too_long',
  invalid_output: 'adminEvaluations.outcome.invalid_output',
  bad_request: 'adminEvaluations.outcome.bad_request',
  auth: 'adminEvaluations.outcome.auth',
} as const;

export const originWords = {
  by_hand: 'adminEvaluations.origin.by_hand',
  own_run: 'adminEvaluations.origin.own_run',
  hostile: 'adminEvaluations.origin.hostile',
  defect: 'adminEvaluations.origin.defect',
} as const satisfies Record<CaseOrigin, string>;

export const graderWords = {
  code: 'adminEvaluations.grader.code',
  end_state: 'adminEvaluations.grader.end_state',
  judge: 'adminEvaluations.grader.judge',
  person: 'adminEvaluations.grader.person',
} as const satisfies Record<GraderKind, string>;

export const playbookTypes: readonly PlaybookType[] = [
  'store_app',
  'browser_extension',
  'desktop_plugin',
  'open_source',
  'appliance',
  'business_platform',
];

export const playbookWords = {
  store_app: 'adminEvaluations.playbook.store_app',
  browser_extension: 'adminEvaluations.playbook.browser_extension',
  desktop_plugin: 'adminEvaluations.playbook.desktop_plugin',
  open_source: 'adminEvaluations.playbook.open_source',
  appliance: 'adminEvaluations.playbook.appliance',
  business_platform: 'adminEvaluations.playbook.business_platform',
} as const satisfies Record<PlaybookType, string>;

export const howEndedWords = {
  end_date: 'adminEvaluations.shadow.how_end_date',
  cost_ceiling: 'adminEvaluations.shadow.how_cost_ceiling',
  by_hand: 'adminEvaluations.shadow.how_by_hand',
} as const satisfies Record<NonNullable<ShadowRun['how_ended']>, string>;

export const betterWords = {
  candidate: 'adminEvaluations.shadow.better_candidate',
  live: 'adminEvaluations.shadow.better_live',
  same: 'adminEvaluations.shadow.better_same',
} as const satisfies Record<'candidate' | 'live' | 'same', string>;

export const compareResultWords = {
  win: 'adminEvaluations.result.cmp_win',
  loss: 'adminEvaluations.result.cmp_loss',
  tie: 'adminEvaluations.result.cmp_tie',
} as const satisfies Record<'win' | 'loss' | 'tie', string>;

export const caseOrigins: readonly CaseOrigin[] = ['by_hand', 'own_run', 'hostile', 'defect'];
