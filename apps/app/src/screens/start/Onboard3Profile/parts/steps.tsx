/** Five-step onboarding ladder for Onboard3Profile (18a §7.4). */
import { useWords } from '@superseo/screens/define';
import { Card, Way, type WayStep } from '@superseo/ui';

export function ProfileSteps({ isConfirmed }: { isConfirmed: boolean }) {
  const { t } = useWords();
  const steps: WayStep[] = [
    {
      key: 'register',
      label: t('onboard3Profile.step.1.label'),
      note: t('onboard3Profile.step.1.note'),
      state: 'done',
    },
    {
      key: 'learn',
      label: t('onboard3Profile.step.2.label'),
      note: t('onboard3Profile.step.2.note'),
      state: 'done',
    },
    {
      key: 'profile',
      label: t('onboard3Profile.step.3.label'),
      note: t('onboard3Profile.step.3.note'),
      state: isConfirmed ? 'done' : 'now',
    },
    {
      key: 'plan',
      label: t('onboard3Profile.step.4.label'),
      note: t('onboard3Profile.step.4.note'),
      state: isConfirmed ? 'now' : 'ahead',
    },
    {
      key: 'connect',
      label: t('onboard3Profile.step.5.label'),
      note: t('onboard3Profile.step.5.note'),
      state: 'ahead',
    },
  ];
  return (
    <Card body="tight">
      <Way
        label={t('onboard3Profile.steps.label')}
        steps={steps}
        words={{
          done: t('onboard3Profile.steps.done'),
          now: t('onboard3Profile.steps.now'),
          ahead: t('onboard3Profile.steps.ahead'),
          failed: t('onboard3Profile.steps.failed'),
        }}
      />
    </Card>
  );
}
