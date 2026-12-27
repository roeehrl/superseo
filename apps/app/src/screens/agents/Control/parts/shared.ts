/** Shared types and word maps for Control. Chapter 18b section 2.5. */
import type { DataOf } from '@superseo/screens/define';

export type RunwayData = DataOf<'main', 'queue.runway_get'>;
export type StandingListData = DataOf<'main', 'standing.list'>;
export type OrgData = DataOf<'main', 'org.get'>;
export type ProductRow = DataOf<'main', 'product.list'>['items'][number];
export type SettingsData = DataOf<'main', 'settings.get'>;
export type DecisionRow = DataOf<'main', 'decision.list'>['items'][number];
export type RunRow = DataOf<'main', 'run.list'>['items'][number];
export type AgentDetail = DataOf<'main', 'agent.get'>;
export type BudgetData = DataOf<'main', 'budget.get'>;
export type LedgerData = DataOf<'main', 'budget.ledger'>;
export type QuotaData = DataOf<'main', 'budget.quota_get'>;
export type PrefsData = DataOf<'main', 'gui.prefs_get'>;

export const autonomyValueWords = {
  default: 'control.autonomy.value.default',
  wait: 'control.autonomy.value.wait',
  auto: 'control.autonomy.value.auto',
} as const;

export const budgetSubjectWords = {
  organization: 'control.budgets.subject.org',
  product: 'control.budgets.subject.product',
  campaign: 'control.budgets.subject.campaign',
  agent: 'control.budgets.subject.agent',
  connection: 'control.budgets.subject.connection',
} as const;

export const budgetPeriodWords = {
  day: 'control.budgets.period.day',
  month: 'control.budgets.period.month',
} as const;

export const ledgerGroupValues = ['agent_type', 'product', 'run'] as const;
export type LedgerGroup = (typeof ledgerGroupValues)[number];

export const ledgerGroupWords = {
  agent_type: 'control.ledger.group.agent_type',
  product: 'control.ledger.group.product',
  run: 'control.ledger.group.run',
} as const;

export const showingOptions = ['off', 'result', 'checkpoints', 'steps'] as const;
export const showingWords = {
  off: 'control.showing.off',
  result: 'control.showing.result',
  checkpoints: 'control.showing.checkpoints',
  steps: 'control.showing.steps',
} as const;

export const parseUsdToMicros = (raw: string): number | null => {
  const num = Number.parseFloat(raw);
  if (!Number.isFinite(num) || num < 0) return null;
  return Math.round(num * 1_000_000);
};

export const runStateWords = {
  queued: 'control.stops.state.queued',
  running: 'control.stops.state.running',
  waiting: 'control.stops.state.waiting',
  done: 'control.stops.state.done',
  failed: 'control.stops.state.failed',
  stopped_budget: 'control.stops.state.stopped_budget',
  stopped: 'control.stops.state.stopped',
} as const;

export const breakpointWords = {
  new_person: 'control.breakpoints.label.new_person',
  new_venue: 'control.breakpoints.label.new_venue',
  new_account: 'control.breakpoints.label.new_account',
  pull_request: 'control.breakpoints.label.pull_request',
  browser_write: 'control.breakpoints.label.browser_write',
  paid_collection: 'control.breakpoints.label.paid_collection',
  spend_over: 'control.breakpoints.label.spend_over',
} as const;

export const directiveKindWords = {
  budget_share: 'control.directives.kind.budget_share',
  focus: 'control.directives.kind.focus',
  hold: 'control.directives.kind.hold',
  ask: 'control.directives.kind.ask',
} as const;

const isoDay = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

/** Parses `range` query param (e.g. `7d`, `24h`, `2027-01-01..2027-01-12`) into ledger `from`/`to` dates. */
export function parseLedgerRange(range: string | null, now: Date): { from?: string; to?: string } {
  if (!range) return {};
  const trimmed = range.trim();
  const spanMatch = /^(\d{4}-\d{2}-\d{2})\.\.(\d{4}-\d{2}-\d{2})$/.exec(trimmed);
  if (spanMatch) return { from: spanMatch[1], to: spanMatch[2] };
  const daysMatch = /^(\d+)d$/i.exec(trimmed);
  if (daysMatch) {
    const days = Math.max(1, Number.parseInt(daysMatch[1] ?? '28', 10));
    return { from: isoDay(now.getTime() - (days - 1) * 86_400_000), to: isoDay(now.getTime()) };
  }
  const hoursMatch = /^(\d+)h$/i.exec(trimmed);
  if (hoursMatch) {
    const hours = Math.max(1, Number.parseInt(hoursMatch[1] ?? '24', 10));
    return { from: isoDay(now.getTime() - hours * 3_600_000), to: isoDay(now.getTime()) };
  }
  return {};
}
