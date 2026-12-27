import { useWords } from '@superseo/screens/define';
import type { TermWords } from '../../StandingApprovals/parts/terms.tsx';

const minute = 60_000;

/** The words of the fields that a scope's terms are set in. What a form adds to them is its own. */
export function useTermWords(more: Partial<TermWords> = {}): TermWords {
  const { t, format } = useWords();
  return {
    per_day: t('standingApprovalDetail.caps.per_day'),
    per_week: t('standingApprovalDetail.caps.per_week'),
    budget: t('standingApprovalDetail.caps.budget'),
    budget_unit: t('standingApprovalDetail.caps.dollars'),
    ends: t('standingApprovalDetail.caps.ends'),
    hold: t('standingApprovalDetail.caps.hold'),
    hold_none: t('standingApprovalDetail.caps.hold_none'),
    holdOf: (minutes) => format.duration(minutes * minute),
    ...more,
  };
}
