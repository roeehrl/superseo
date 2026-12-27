/** Five-step onboarding ladder for Onboard2Learning (18a §7.3). */
import { useWords } from '@superseo/screens/define';
import { Card, Way, type WayStep } from '@superseo/ui';

export function LearnSteps({
  factsCount,
  isDone,
  isFailed,
}: {
  factsCount: number | null;
  isDone: boolean;
  isFailed: boolean;
}) {
  const { t } = useWords();
  const steps: WayStep[] = [
    {
      key: 'register',
      label: t('onboard2Learning.step.1.label'),
      note: t('onboard2Learning.step.1.note'),
      state: 'done',
    },
    {
      key: 'learn',
      label: t('onboard2Learning.step.2.label'),
      note:
        isDone && factsCount !== null
          ? t('onboard2Learning.step.2.note_done', { count: factsCount })
          : t('onboard2Learning.step.2.note'),
      state: isDone ? 'done' : isFailed ? 'failed' : 'now',
    },
    {
      key: 'profile',
      label: t('onboard2Learning.step.3.label'),
      note: t('onboard2Learning.step.3.note'),
      state: isDone ? 'now' : 'ahead',
    },
    {
      key: 'plan',
      label: t('onboard2Learning.step.4.label'),
      note: t('onboard2Learning.step.4.note'),
      state: 'ahead',
    },
    {
      key: 'connect',
      label: t('onboard2Learning.step.5.label'),
      note: t('onboard2Learning.step.5.note'),
      state: 'ahead',
    },
  ];
  return (
    <Card body="tight">
      <Way
        label={t('onboard2Learning.steps.label')}
        steps={steps}
        words={{
          done: t('onboard2Learning.steps.done'),
          now: t('onboard2Learning.steps.now'),
          ahead: t('onboard2Learning.steps.ahead'),
          failed: t('onboard2Learning.steps.failed'),
        }}
      />
    </Card>
  );
}
