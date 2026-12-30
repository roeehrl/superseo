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

/** True when a step failed or returned a structured tool refusal/error envelope. */
export function isStepError(step: Pick<RunSubStep, 'state' | 'is_error' | 'summary'>): boolean {
  if (step.state === 'failed' || step.is_error === true) return true;
  return typeof step.summary === 'string' && step.summary.startsWith('Refused:');
}

export function stepVisualState(step: Pick<RunSubStep, 'state' | 'is_error' | 'summary'>): State {
  return isStepError(step) ? 'foul' : stepTreeState[step.state];
}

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
  platform: 'runDetail.scope.platform',
  organization: 'runDetail.scope.organization',
  product: 'runDetail.scope.product',
  agent: 'runDetail.scope.agent',
} as const satisfies Record<NonNullable<RunDetailData['paused_by']>, string>;

export const checkStateWords = {
  pending: 'runDetail.check_state.pending',
  pass: 'runDetail.check_state.pass',
  warn: 'runDetail.check_state.warn',
  fail: 'runDetail.check_state.fail',
  not_run: 'runDetail.check_state.not_run',
  overridden: 'runDetail.check_state.overridden',
  stale: 'runDetail.check_state.stale',
} as const;

export const factStateWords = {
  proposed: 'runDetail.fact_state.proposed',
  confirmed: 'runDetail.fact_state.confirmed',
  rejected: 'runDetail.fact_state.rejected',
  retired: 'runDetail.fact_state.retired',
} as const;

export const copyKindWords = {
  retry: 'runDetail.copy_kind.retry',
  replay: 'runDetail.copy_kind.replay',
  fork: 'runDetail.copy_kind.fork',
} as const satisfies Record<RunDetailData['copies'][number]['kind'], string>;

export const approvalStateWords = {
  pending: 'runDetail.approval_state.pending',
  approved: 'runDetail.approval_state.approved',
  used: 'runDetail.approval_state.used',
  sent_back: 'runDetail.approval_state.sent_back',
  expired: 'runDetail.approval_state.expired',
  cancelled: 'runDetail.approval_state.cancelled',
  void: 'runDetail.approval_state.void',
} as const;

export const agentTypeWords = {
  orchestrator: 'runDetail.agent_type.orchestrator',
  supervisor: 'runDetail.agent_type.supervisor',
  learner: 'runDetail.agent_type.learner',
  researcher: 'runDetail.agent_type.researcher',
  auditor: 'runDetail.agent_type.auditor',
  planner: 'runDetail.agent_type.planner',
  listener: 'runDetail.agent_type.listener',
  drafter: 'runDetail.agent_type.drafter',
  reviewer: 'runDetail.agent_type.reviewer',
  outreach: 'runDetail.agent_type.outreach',
  sorter: 'runDetail.agent_type.sorter',
  analyst: 'runDetail.agent_type.analyst',
  operator: 'runDetail.agent_type.operator',
  custom: 'runDetail.agent_type.custom',
} as const satisfies Record<RunDetailData['agent_type'], string>;

export const routeKindWords = {
  fixed: 'runDetail.step.used.route_kind_word.fixed',
  rule: 'runDetail.step.used.route_kind_word.rule',
  decision: 'runDetail.step.used.route_kind_word.decision',
} as const;

export const layerWords = {
  platform: 'runDetail.step.used.layer.platform',
  playbook: 'runDetail.step.used.layer.playbook',
  organization: 'runDetail.step.used.layer.organization',
  product: 'runDetail.step.used.layer.product',
  campaign: 'runDetail.step.used.layer.campaign',
  role: 'runDetail.step.used.layer.role',
} as const;

export const recordKindWords = {
  draft: 'runDetail.record_kind.draft',
  drafts: 'runDetail.record_kind.drafts',
  plan_item: 'runDetail.record_kind.plan_item',
  plan_items: 'runDetail.record_kind.plan_items',
  campaign: 'runDetail.record_kind.campaign',
  campaigns: 'runDetail.record_kind.campaigns',
  approval: 'runDetail.record_kind.approval',
  approvals: 'runDetail.record_kind.approvals',
  standing_approval: 'runDetail.record_kind.standing_approval',
  standing_approvals: 'runDetail.record_kind.standing_approvals',
  lead: 'runDetail.record_kind.lead',
  leads: 'runDetail.record_kind.leads',
  sequence: 'runDetail.record_kind.sequence',
  sequences: 'runDetail.record_kind.sequences',
  placement: 'runDetail.record_kind.placement',
  placements: 'runDetail.record_kind.placements',
  venue: 'runDetail.record_kind.venue',
  venues: 'runDetail.record_kind.venues',
  browser_session: 'runDetail.record_kind.browser_session',
  browser_sessions: 'runDetail.record_kind.browser_sessions',
  thread: 'runDetail.record_kind.thread',
  threads: 'runDetail.record_kind.threads',
  chat_thread: 'runDetail.record_kind.chat_thread',
  chat_threads: 'runDetail.record_kind.chat_threads',
  insight: 'runDetail.record_kind.insight',
  insights: 'runDetail.record_kind.insights',
  run: 'runDetail.record_kind.run',
  runs: 'runDetail.record_kind.runs',
  product: 'runDetail.record_kind.product',
  products: 'runDetail.record_kind.products',
} as const;

export const caughtByWords = {
  new_person: 'runDetail.caught_by.new_person',
  new_venue: 'runDetail.caught_by.new_venue',
  new_account: 'runDetail.caught_by.new_account',
  pull_request: 'runDetail.caught_by.pull_request',
  browser_write: 'runDetail.caught_by.browser_write',
  paid_collection: 'runDetail.caught_by.paid_collection',
  spend_over: 'runDetail.caught_by.spend_over',
  research_and_drafts: 'runDetail.caught_by.research_and_drafts',
  queue_found_conversation: 'runDetail.caught_by.queue_found_conversation',
  own_pull_request: 'runDetail.caught_by.own_pull_request',
  browser_write_open: 'runDetail.caught_by.browser_write_open',
  signed_in_read: 'runDetail.caught_by.signed_in_read',
  apply_lesson: 'runDetail.caught_by.apply_lesson',
  outbound_release: 'runDetail.caught_by.outbound_release',
} as const satisfies Record<NonNullable<RunDetailData['breakpoint_stop']>['caught_by'], string>;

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
