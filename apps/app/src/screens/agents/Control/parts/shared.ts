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
