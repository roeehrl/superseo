/** Support: view as: `/support`. Chapter 18b section 5.4. */
import { defineScreen, screenHooks, useWords } from '@superseo/screens/define';
import { MainAside, PageHead, Stack } from '@superseo/ui';
import { HistoryCard, SessionDrawer } from './parts/history.tsx';
import { OpenSessionCard } from './parts/open.tsx';
import { RulesCard } from './parts/rules.tsx';
import { StartSessionCard } from './parts/start.tsx';
import { TeamCard } from './parts/team.tsx';

const { useReadPages, useParams } = screenHooks('AdminSupport');

function AdminSupport() {
  const { t } = useWords();
  const [params, setParams] = useParams();
  const list = useReadPages('support.view_as_list', { filter: params.filter, limit: 25 }, { events: [] });
  const openSessions = list.beside?.open ?? [];
  const title =
    list.state === 'loading' && list.beside == null
      ? t('screen.AdminSupport')
      : openSessions.length === 0
        ? t('adminSupport.title.none')
        : t('adminSupport.title.open', { count: openSessions.length });

  return (
    <Stack gap={24}>
      <PageHead eyebrow={t('adminSupport.eyebrow')} title={title} sub={t('adminSupport.sub')} />
      {openSessions.map((session) => (
        <OpenSessionCard key={session.id} session={session} />
      ))}
      <MainAside
        aside={
          <Stack>
            <StartSessionCard hasOpen={openSessions.length > 0} />
            <RulesCard />
          </Stack>
        }
      >
        <Stack>
          <HistoryCard
            list={list}
            filter={params.filter}
            onFilter={(filter) => setParams({ filter })}
            selected={params.session}
          />
          <TeamCard />
        </Stack>
      </MainAside>
      {params.session === null ? null : (
        <SessionDrawer id={params.session} onClose={() => setParams({ session: null })} />
      )}
    </Stack>
  );
}

export default defineScreen('AdminSupport', {
  Component: AdminSupport,
  title: (t) => t('screen.AdminSupport'),
});
