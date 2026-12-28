/** Chapter 18a section 7.2: Register a product. Shared 5-step ladder part used within Onboard1Register. */
import { useWords } from '@superseo/screens/define';
import { Card, Way, type WayStep } from '@superseo/ui';

export function OnboardSteps({ current }: { current: 1 | 2 | 3 | 4 | 5 }) {
  const { t } = useWords();
  const stateOf = (step: number): WayStep['state'] =>
    step < current ? 'done' : step === current ? 'now' : 'ahead';
  const steps: WayStep[] = [
    {
      key: 'register',
      label: t('onboard1Register.step.1.label'),
      note: t('onboard1Register.step.1.note'),
      state: stateOf(1),
    },
    {
      key: 'learn',
      label: t('onboard1Register.step.2.label'),
      note: t('onboard1Register.step.2.note'),
      state: stateOf(2),
    },
    {
      key: 'profile',
      label: t('onboard1Register.step.3.label'),
      note: t('onboard1Register.step.3.note'),
      state: stateOf(3),
    },
    {
      key: 'plan',
      label: t('onboard1Register.step.4.label'),
      note: t('onboard1Register.step.4.note'),
      state: stateOf(4),
    },
    {
      key: 'connect',
      label: t('onboard1Register.step.5.label'),
      note: t('onboard1Register.step.5.note'),
      state: stateOf(5),
    },
  ];
  return (
    <Card body="tight">
      <Way
        label={t('onboard1Register.steps.label')}
        steps={steps}
        words={{
          done: t('onboard1Register.steps.done'),
          now: t('onboard1Register.steps.now'),
          ahead: t('onboard1Register.steps.ahead'),
          failed: t('onboard1Register.steps.failed'),
        }}
      />
    </Card>
  );
}
