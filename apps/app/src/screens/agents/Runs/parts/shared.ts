/** Shared types, state maps and range helpers for Runs. Chapter 18b section 2.2. */
import type { DataOf } from '@superseo/screens/define';
import type { State } from '@superseo/ui';

export type RunRow = DataOf<'main', 'run.list'>['items'][number];
export type RunState = RunRow['state'];
export type RunStarter = RunRow['started']['from'];
export type RunActivity = DataOf<'main', 'run.activity'>;
export type ActivityMark = RunActivity['marks'][number]['mark'];

export const runStates = [
  'queued',
  'running',
  'waiting',
  'done',
  'failed',
  'stopped_budget',
  'stopped',
] as const satisfies readonly RunState[];

export const runStateWords = {
  queued: 'runs.state.queued',
  running: 'runs.state.running',
  waiting: 'runs.state.waiting',
  done: 'runs.state.done',
  failed: 'runs.state.failed',
  stopped_budget: 'runs.state.stopped_budget',
  stopped: 'runs.state.stopped',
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

export const starterWords = {
  supervisor: 'runs.table.started_from.supervisor',
  page: 'runs.table.started_from.page',
  coding_agent: 'runs.table.started_from.coding_agent',
} as const satisfies Record<RunStarter, string>;

export const validStarters = ['supervisor', 'page', 'coding_agent'] as const satisfies readonly RunStarter[];

export const agentTypeWords = {
  orchestrator: 'runs.agent_type.orchestrator',
  supervisor: 'runs.agent_type.supervisor',
  learner: 'runs.agent_type.learner',
  researcher: 'runs.agent_type.researcher',
  auditor: 'runs.agent_type.auditor',
  planner: 'runs.agent_type.planner',
  listener: 'runs.agent_type.listener',
  drafter: 'runs.agent_type.drafter',
  reviewer: 'runs.agent_type.reviewer',
  outreach: 'runs.agent_type.outreach',
  sorter: 'runs.agent_type.sorter',
  analyst: 'runs.agent_type.analyst',
  operator: 'runs.agent_type.operator',
  custom: 'runs.agent_type.custom',
} as const satisfies Record<RunRow['agent_type'], string>;

export const markWords = {
  approval: 'runs.activity.mark.approval',
  handoff: 'runs.activity.mark.handoff',
  question: 'runs.activity.mark.question',
  post_by_hand: 'runs.activity.mark.post_by_hand',
  budget: 'runs.activity.mark.budget',
  failed: 'runs.activity.mark.failed',
} as const satisfies Record<ActivityMark, string>;

export const rangeChoices = ['2h', '6h', '24h', '7d'] as const;
export type RangeChoice = (typeof rangeChoices)[number];

export const rangeWords = {
  '2h': 'runs.activity.range.2h',
  '6h': 'runs.activity.range.6h',
  '24h': 'runs.activity.range.24h',
  '7d': 'runs.activity.range.7d',
} as const satisfies Record<RangeChoice, string>;

export function parseRange(raw: string | null): { choice: RangeChoice; ms: number } {
  switch (raw) {
    case '6h':
      return { choice: '6h', ms: 6 * 3_600_000 };
    case '24h':
      return { choice: '24h', ms: 24 * 3_600_000 };
    case '7d':
      return { choice: '7d', ms: 7 * 86_400_000 };
    default:
      return { choice: '2h', ms: 2 * 3_600_000 };
  }
}

export const shortId = (id: string): string => id.slice(0, 4);
