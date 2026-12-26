/** What may still be spent. Chapter 23 section 16. Money is in millionths of a dollar. */
import { budgetNumbers, type budgetSubjects } from '@superseo/api-contract/manifest/guardrails';
import type { ModelTaskKey } from '@superseo/api-contract/manifest/model-tasks';

export type BudgetSubject = (typeof budgetSubjects)[number]['key'];

/** One budget with what was spent of it in the period that runs. */
export interface BudgetLeft {
  readonly subject: BudgetSubject;
  readonly period: 'day' | 'month';
  readonly amount_micros: number;
  readonly spent_micros: number;
}

const reserved: readonly string[] = budgetNumbers.reserved_model_tasks;

/** Whether a call is paid from the part kept back, so that replies are sorted and a text can be checked. */
export const isFromReserve = (task: ModelTaskKey): boolean => reserved.includes(task);

const name = ({ subject, period }: BudgetLeft): string => `${subject}, ${period}`;

/** What a call of this task may still take from one budget. */
export function leftFor(budget: BudgetLeft, task: ModelTaskKey): number {
  // The reserve is a part of the organization's day, and the day's other budgets do not hold it back.
  if (isFromReserve(task) && budget.subject !== 'organization') return Number.POSITIVE_INFINITY;
  const isDay = budget.subject === 'organization' && budget.period === 'day';
  const kept =
    isDay && !isFromReserve(task)
      ? Math.ceil((budget.amount_micros * budgetNumbers.reserve_percent) / 100)
      : 0;
  return Math.max(0, budget.amount_micros - kept - budget.spent_micros);
}

export type CallAnswer =
  { readonly ok: true } | { readonly ok: false; readonly stopped_by: string; readonly left_micros: number };

/** Asked before each model call with its estimated cost. A call that does not fit is not made. */
export function mayCall(
  call: { task: ModelTaskKey; cost_micros: number | null; run_left_micros: number | null },
  budgets: readonly BudgetLeft[],
): CallAnswer {
  // A model with no price has no route, so an unknown cost is a fault and never a free call.
  if (call.cost_micros === null) return { ok: false, stopped_by: 'no price', left_micros: 0 };
  if (call.run_left_micros !== null && call.cost_micros > call.run_left_micros)
    return { ok: false, stopped_by: 'run', left_micros: call.run_left_micros };
  for (const budget of budgets) {
    const left = leftFor(budget, call.task);
    if (call.cost_micros > left) return { ok: false, stopped_by: name(budget), left_micros: left };
  }
  return { ok: true };
}

export type BudgetState = 'open' | 'warned' | 'spent';

/** At 80% a notice goes out, once for a period. At 100% what runs under it stops. */
export function budgetState({ amount_micros, spent_micros }: BudgetLeft): BudgetState {
  if (spent_micros * 100 >= amount_micros * budgetNumbers.stop_at_percent) return 'spent';
  return spent_micros * 100 >= amount_micros * budgetNumbers.warn_at_percent ? 'warned' : 'open';
}

/** The budget of one run: the smallest of its type's default, what its parent passed, and what each level has left. */
export function runBudget(given: {
  type_default_micros: number;
  /** What the parent passes and has left. Null: the run has no parent. */
  parent_left_micros: number | null;
  asked_micros?: number | null;
  task: ModelTaskKey;
  budgets: readonly BudgetLeft[];
}): number {
  return Math.max(
    0,
    Math.min(
      given.type_default_micros,
      given.parent_left_micros ?? Number.POSITIVE_INFINITY,
      given.asked_micros ?? Number.POSITIVE_INFINITY,
      ...given.budgets.map((budget) => leftFor(budget, given.task)),
    ),
  );
}

/** Whether a standing approval has spent what it was given, which pauses it with the trip `budget`. */
export const standingBudgetSpent = (standing: {
  budget_cents: number;
  spent_cents: number;
  spent_part_micros: number;
}): boolean => standing.spent_cents * 10_000 + standing.spent_part_micros >= standing.budget_cents * 10_000;

/** A collector asks this before each paid read of a connection. */
export const mayReadPaid = (cost_micros: number, budget: BudgetLeft | null): CallAnswer => {
  // A paid source with no budget set reads nothing.
  if (budget === null)
    return { ok: false, stopped_by: 'no budget is set for this connection', left_micros: 0 };
  const left = Math.max(0, budget.amount_micros - budget.spent_micros);
  return cost_micros <= left ? { ok: true } : { ok: false, stopped_by: name(budget), left_micros: left };
};

/** A round opens only if all of it fits. An extra one also needs `confirm`, which says the cost first. */
export function mayOpenRound(
  round: { cost_micros: number; is_extra: boolean; confirmed: boolean },
  budgets: readonly BudgetLeft[],
): CallAnswer | { readonly ok: false; readonly needs_confirm: true; readonly cost_micros: number } {
  const fits = mayCall(
    { task: 'analyst.read_answer', cost_micros: round.cost_micros, run_left_micros: null },
    budgets,
  );
  if (!fits.ok) return fits;
  return round.is_extra && !round.confirmed
    ? { ok: false, needs_confirm: true, cost_micros: round.cost_micros }
    : fits;
}
