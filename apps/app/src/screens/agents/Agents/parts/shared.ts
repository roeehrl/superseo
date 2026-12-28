/** Shared types, state maps and range helpers for Agents. Chapter 18b section 2.1. */
import type { DataOf } from '@superseo/screens/define';
import type { State } from '@superseo/ui';

export type AgentRow = DataOf<'main', 'agent.list'>['items'][number];
export type AgentWork = AgentRow['runs'][number];
export type AgentState = AgentRow['state'];
export type AgentDetail = DataOf<'main', 'agent.get'>;
export type AgentTypeShown = DataOf<'main', 'agent.type_list'>['items'][number];
export type AgentNote = DataOf<'main', 'agent.note_list'>['items'][number];
export type RunRow = DataOf<'main', 'run.list'>['items'][number];
export type RunState = RunRow['state'];
export type RunWaitKind = NonNullable<RunRow['wait']>['for'];
export type DecisionRow = DataOf<'main', 'decision.list'>['items'][number];
export type BudgetData = DataOf<'main', 'budget.get'>;
export type LedgerData = DataOf<'main', 'budget.ledger'>;
export type OrgData = DataOf<'main', 'org.get'>;

export const agentStateWords = {
  working: 'agents.agent_state.working',
  queued: 'agents.agent_state.queued',
  waiting: 'agents.agent_state.waiting',
  idle: 'agents.agent_state.idle',
  paused: 'agents.agent_state.paused',
} as const satisfies Record<AgentState, string>;

export const agentCardState = {
  working: 'live',
  queued: 'idle',
  waiting: 'needs',
  idle: 'idle',
  paused: 'stopped',
} as const satisfies Record<AgentState, 'idle' | 'live' | 'needs' | 'stopped'>;

export const runStateWords = {
  queued: 'agents.run_state.queued',
  running: 'agents.run_state.running',
  waiting: 'agents.run_state.waiting',
  done: 'agents.run_state.done',
  failed: 'agents.run_state.failed',
  stopped_budget: 'agents.run_state.stopped_budget',
  stopped: 'agents.run_state.stopped',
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

export const waitKindWords = {
  approval: 'agents.wait_kind.approval',
  handoff: 'agents.wait_kind.handoff',
  question: 'agents.wait_kind.question',
  post_by_hand: 'agents.wait_kind.post_by_hand',
  subagent: 'agents.wait_kind.subagent',
  no_model: 'agents.wait_kind.no_model',
  event: 'agents.wait_kind.event',
} as const satisfies Record<RunWaitKind, string>;

export const pauseScopeWords = {
  platform: 'agents.scope.platform',
  organization: 'agents.scope.organization',
  product: 'agents.scope.product',
  agent: 'agents.scope.agent',
} as const satisfies Record<NonNullable<AgentRow['paused_by']>, string>;

export const outsideTextWords = {
  no: 'agents.panel.safety.outside_text.no',
  quotes: 'agents.panel.safety.outside_text.quotes',
  yes: 'agents.panel.safety.outside_text.yes',
} as const satisfies Record<AgentTypeShown['safety']['outside_text'], string>;

export const privateDataWords = {
  no: 'agents.panel.safety.private_data.no',
  account_standing: 'agents.panel.safety.private_data.account_standing',
  one_lead: 'agents.panel.safety.private_data.one_lead',
  yes: 'agents.panel.safety.private_data.yes',
} as const satisfies Record<AgentTypeShown['safety']['private_data'], string>;

export const outwardReachWords = {
  no: 'agents.panel.safety.outward_reach.no',
  staging: 'agents.panel.safety.outward_reach.staging',
  own_hosts: 'agents.panel.safety.outward_reach.own_hosts',
  venue_reading: 'agents.panel.safety.outward_reach.venue_reading',
  yes: 'agents.panel.safety.outward_reach.yes',
} as const satisfies Record<AgentTypeShown['safety']['outward_reach'], string>;

export const routeKindWords = {
  fixed: 'agents.panel.route_kind.fixed',
  rule: 'agents.panel.route_kind.rule',
  decision: 'agents.panel.route_kind.decision',
} as const;

export const permissionSetWords = {
  learner: 'agents.types.permission_set.learner',
  researcher: 'agents.types.permission_set.researcher',
  auditor: 'agents.types.permission_set.auditor',
  planner: 'agents.types.permission_set.planner',
  listener: 'agents.types.permission_set.listener',
  drafter: 'agents.types.permission_set.drafter',
  reviewer: 'agents.types.permission_set.reviewer',
  outreach: 'agents.types.permission_set.outreach',
  sorter: 'agents.types.permission_set.sorter',
  analyst: 'agents.types.permission_set.analyst',
} as const;

export const agentKindWords = {
  orchestrator: 'agents.panel.kind.orchestrator',
  supervisor: 'agents.panel.kind.supervisor',
  subagent: 'agents.panel.kind.subagent',
  custom: 'agents.panel.kind.custom',
} as const satisfies Record<AgentDetail['kind'], string>;

export const noteSourceWords = {
  agent: 'agents.panel.notes.source.agent',
  chat: 'agents.panel.notes.source.chat',
  person: 'agents.panel.notes.source.person',
} as const satisfies Record<AgentNote['source'], string>;

export const rangeChoices = ['2h', '4h', '6h', '24h'] as const;
export type RangeChoice = (typeof rangeChoices)[number];

export const rangeWords = {
  '2h': 'agents.lanes.range.2h',
  '4h': 'agents.lanes.range.4h',
  '6h': 'agents.lanes.range.6h',
  '24h': 'agents.lanes.range.24h',
} as const satisfies Record<RangeChoice, string>;

export function parseRangeHours(raw: string | null): { choice: RangeChoice; hours: number } {
  switch (raw) {
    case '2h':
      return { choice: '2h', hours: 2 };
    case '6h':
      return { choice: '6h', hours: 6 };
    case '24h':
      return { choice: '24h', hours: 24 };
    default:
      return { choice: '4h', hours: 4 };
  }
}

export const shortId = (id: string): string => id.slice(0, 4);
