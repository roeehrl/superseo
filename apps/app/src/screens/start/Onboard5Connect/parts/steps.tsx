/** Five-step onboarding ladder for Onboard5Connect (18a §7.6). */
import { useWords } from '@superseo/screens/define';
import { Card, Way, type WayStep } from '@superseo/ui';

export function ConnectSteps() {
  const { t } = useWords();
  const steps: WayStep[] = [
    {
      key: 'register',
      label: t('onboard5Connect.step.1.label'),
      note: t('onboard5Connect.step.1.note'),
      state: 'done',
    },
    {
      key: 'learn',
      label: t('onboard5Connect.step.2.label'),
      note: t('onboard5Connect.step.2.note'),
      state: 'done',
    },
    {
      key: 'profile',
      label: t('onboard5Connect.step.3.label'),
      note: t('onboard5Connect.step.3.note'),
      state: 'done',
    },
    {
      key: 'plan',
      label: t('onboard5Connect.step.4.label'),
      note: t('onboard5Connect.step.4.note'),
      state: 'done',
    },
    {
      key: 'connect',
      label: t('onboard5Connect.step.5.label'),
      note: t('onboard5Connect.step.5.note'),
      state: 'now',
    },
  ];
  return (
    <Card body="tight">
      <Way
        label={t('onboard5Connect.steps.label')}
        steps={steps}
        words={{
          done: t('onboard5Connect.steps.done'),
          now: t('onboard5Connect.steps.now'),
          ahead: t('onboard5Connect.steps.ahead'),
          failed: t('onboard5Connect.steps.failed'),
        }}
      />
    </Card>
  );
}
