/** Five-step onboarding ladder for Onboard4Plan (18a §7.5). */
import { useWords } from '@superseo/screens/define';
import { Card, Way, type WayStep } from '@superseo/ui';

export function PlanSteps({ isPlanned, isFailed }: { isPlanned: boolean; isFailed: boolean }) {
  const { t } = useWords();
  const steps: WayStep[] = [
    {
      key: 'register',
      label: t('onboard4Plan.step.1.label'),
      note: t('onboard4Plan.step.1.note'),
      state: 'done',
    },
    {
      key: 'learn',
      label: t('onboard4Plan.step.2.label'),
      note: t('onboard4Plan.step.2.note'),
      state: 'done',
    },
    {
      key: 'profile',
      label: t('onboard4Plan.step.3.label'),
      note: t('onboard4Plan.step.3.note'),
      state: 'done',
    },
    {
      key: 'plan',
      label: t('onboard4Plan.step.4.label'),
      note: t('onboard4Plan.step.4.note'),
      state: isPlanned ? 'done' : isFailed ? 'failed' : 'now',
    },
    {
      key: 'connect',
      label: t('onboard4Plan.step.5.label'),
      note: t('onboard4Plan.step.5.note'),
      state: isPlanned ? 'now' : 'ahead',
    },
  ];
  return (
    <Card body="tight">
      <Way
        label={t('onboard4Plan.steps.label')}
        steps={steps}
        words={{
          done: t('onboard4Plan.steps.done'),
          now: t('onboard4Plan.steps.now'),
          ahead: t('onboard4Plan.steps.ahead'),
          failed: t('onboard4Plan.steps.failed'),
        }}
      />
    </Card>
  );
}
