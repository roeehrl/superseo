/** Shared types, state maps and step flattening helpers for RunDetail. Chapter 18b section 2.3. */
import type { DataOf } from '@superseo/screens/define';
import type { State } from '@superseo/ui';

export type RunDetailData = DataOf<'main', 'run.get'>;
export type RunStep = RunDetailData['steps'][number];
export type RunSubStep = RunStep['steps'][number];
export type RunStepFull = DataOf<'main', 'run.step_get'>;
export type RunState = RunDetailData['state'];
export type RunStepState = RunStep['state'];
export type RunStepKind = RunStep['kind'];
export type RunWaitKind = NonNullable<RunDetailData['wait']>['for'];

export const runStateWords = {
  queued: 'runDetail.state.queued',
  running: 'runDetail.state.running',
  waiting: 'runDetail.state.waiting',
  done: 'runDetail.state.done',
  failed: 'runDetail.state.failed',
  stopped_budget: 'runDetail.state.stopped_budget',
  stopped: 'runDetail.state.stopped',
} as const satisfies Record<RunState, string>;

export const runChipState = {
  queued: 'plain',
  running: 'sea',
  waiting: 'magenta',
  done: 'fair',
  failed: 'foul',
  stopped_budget: 'watch',
  stopped: 'plain',
} as const satisfies Record<RunState, State>;

export const stepStateWords = {
  running: 'runDetail.step_state.running',
  done: 'runDetail.step_state.done',
  failed: 'runDetail.step_state.failed',
  waiting: 'runDetail.step_state.waiting',
} as const satisfies Record<RunStepState, string>;

export const stepTreeState = {
  running: 'sea',
  done: 'fair',
  failed: 'foul',
  waiting: 'magenta',
} as const satisfies Record<RunStepState, State>;

export const stepKindWords = {
  model_call: 'runDetail.step_kind.model_call',
  tool_call: 'runDetail.step_kind.tool_call',
  handoff: 'runDetail.step_kind.handoff',
  wait: 'runDetail.step_kind.wait',
} as const satisfies Record<RunStepKind, string>;

export const waitKindWords = {
  approval: 'runDetail.wait_kind.approval',
  handoff: 'runDetail.wait_kind.handoff',
  question: 'runDetail.wait_kind.question',
  post_by_hand: 'runDetail.wait_kind.post_by_hand',
  subagent: 'runDetail.wait_kind.subagent',
  no_model: 'runDetail.wait_kind.no_model',
  event: 'runDetail.wait_kind.event',
} as const satisfies Record<RunWaitKind, string>;

export const startedFromWords = {
  supervisor: 'runDetail.started_from.supervisor',
  page: 'runDetail.started_from.page',
  coding_agent: 'runDetail.started_from.coding_agent',
} as const;

export const pauseScopeWords = {
  platform: 'platform',
  organization: 'organization',
  product: 'product',
  agent: 'agent',
} as const;

export const shortId = (id: string): string => id.slice(0, 4);

export function flattenSteps(steps: readonly RunStep[]): RunSubStep[] {
  const out: RunSubStep[] = [];
  for (const step of steps) {
    const { steps: children, ...head } = step;
    out.push(head);
    for (const child of children) {
      out.push(child);
    }
  }
  return out;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function extractDraftId(run: RunDetailData): string | null {
  for (const item of run.serves) {
    if (item.kind === 'draft' || item.kind === 'drafts') return item.id;
  }
  for (const item of run.recorded) {
    if (isRecord(item) && (item.kind === 'draft' || item.kind === 'drafts') && typeof item.id === 'string') {
      return item.id;
    }
  }
  return null;
}
