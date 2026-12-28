/** Notifications: `/settings/notifications`. Chapter 18b section 3.6. */
import { ActAnswer, ActButton } from '@superseo/screens/answer';
import { defineScreen, screenHooks, useWords } from '@superseo/screens/define';
import { usePerson } from '@superseo/screens/session';
import { MainAside, PageHead, Stack } from '@superseo/ui';
import { DeliveriesCard, RecentNoticesCard } from './parts/activity.tsx';
import { DevicesCard, EscalationCard, PhoneApprovalGuide } from './parts/escalation.tsx';
import { RulesSection } from './parts/rules.tsx';
import { ScheduleSection } from './parts/schedule.tsx';

const { useAct, useParams } = screenHooks('Notifications');

function Notifications() {
  const { t } = useWords();
  const { person } = usePerson();
  const [params] = useParams();

  const testAct = useAct('notification.test_send');
  const resetAct = useAct('notification.pref_reset', {
    refresh: ['notification.pref_get'],
  });

  const testDone =
    testAct.now.state === 'ok'
      ? testAct.now.data.devices.length === 0
        ? t('notifications.test_none')
        : t('notifications.test_sent', { count: testAct.now.data.devices.length })
      : undefined;

  return (
    <Stack gap={24}>
      <PageHead
        eyebrow={t('notifications.eyebrow', { name: person.name })}
        title={t('notifications.title')}
        sub={t('notifications.sub')}
        actions={
          <>
            <ActButton
              act={testAct}
              input={{}}
              label={t('notifications.test_send')}
              icon="bell"
              anchor="test-send"
              elsewhere
            />
            <ActButton
              act={resetAct}
              input={{}}
              label={t('notifications.reset')}
              icon="refresh"
              anchor="pref-reset"
              elsewhere
            />
          </>
        }
      />

      <ActAnswer act={testAct} label={t('notifications.test_send')} done={testDone} />
      <ActAnswer act={resetAct} label={t('notifications.reset')} done={t('notifications.reset_done')} />

      <MainAside
        width="wide"
        aside={
          <Stack gap={16}>
            <RecentNoticesCard linkedNoticeId={params.notice} />
            <DeliveriesCard />
            <EscalationCard />
            <DevicesCard />
          </Stack>
        }
      >
        <Stack gap={24}>
          <RulesSection />
          <ScheduleSection />
        </Stack>
      </MainAside>

      <PhoneApprovalGuide />
    </Stack>
  );
}

export default defineScreen('Notifications', {
  Component: Notifications,
  title: (t) => t('screen.Notifications'),
});
