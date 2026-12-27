/** Agent logins: `/settings/agent-logins`. Chapter 18b section 4.1. */
import { needsRole } from '@superseo/i18n';
import { ActAnswer, ListReading, Reading } from '@superseo/screens/answer';
import { useReaches } from '@superseo/screens/data';
import { defineScreen, screenHooks, useWords } from '@superseo/screens/define';
import { usePerson } from '@superseo/screens/session';
import { Button, MainAside, Note, PageHead, SectionHead, Stack, useAnchorRegistry } from '@superseo/ui';
import { LastCalls } from './parts/calls.tsx';
import { Connect, connectAnchor } from './parts/connect.tsx';
import { type Login, LoginCard, OtherLogins } from './parts/login.tsx';
import { PastLogins } from './parts/past.tsx';
import { Levels, NeverTable, useRegistry } from './parts/registry.tsx';
import { Showing } from './parts/showing.tsx';
import { Tokens } from './parts/tokens.tsx';

const { useRead, useReadPages, useAct, useParams, useGo } = screenHooks('AgentLogins');

function useTitle(logins: readonly Login[] | null, organization: string): string {
  const { t } = useWords();
  const { person } = usePerson();
  if (logins === null) return t('screen.AgentLogins');
  const count = logins.length;
  if (count === 0) return t('agentLogins.title.none', { organization });
  const isMine = logins.every((login) => login.person.identity_id === person.identity_id);
  return t(isMine ? 'agentLogins.title.mine' : 'agentLogins.title.all', { count, organization });
}

function AgentLogins() {
  const { t, locale } = useWords();
  const go = useGo();
  const anchors = useAnchorRegistry();
  const mayReadLog = useReaches('admin');
  const [params, setParams] = useParams();

  const me = useRead('mcp.whoami', {}, { events: [] });
  const active = useReadPages('mcp.login_list', { state: 'active' }, { events: ['login.*'] });
  const lines = useRegistry();
  const chosen =
    params.login === null ? active.items[0] : active.items.find((login) => login.id === params.login);
  const calls = useReadPages(
    'mcp.call_list',
    chosen === undefined ? null : { login_id: chosen.id, limit: 6 },
    { events: ['login.*'] },
  );
  const end = useAct('mcp.login_end', {
    refresh: ['mcp.login_list'],
    onDone: () => setParams({ login: null }),
  });

  const organization = me.state === 'ready' ? me.data.organization.name : null;
  const isKnown = active.state === 'ready' && organization !== null;
  const title = useTitle(isKnown ? active.items : null, organization ?? '');
  const isNone = isKnown && active.items.length === 0;
  const others = active.items.filter((login) => login !== chosen);

  return (
    <Stack gap={24}>
      <PageHead
        eyebrow={t('agentLogins.eyebrow')}
        title={title}
        sub={t(isNone ? 'agentLogins.sub.none' : 'agentLogins.sub')}
        actions={
          <>
            <Button
              label={t('screen.AccessLog')}
              icon="history"
              href={go.to('AccessLog')}
              disabled={!mayReadLog}
              reason={mayReadLog ? undefined : needsRole(locale, 'admin')}
            />
            <Button
              label={t('agentLogins.connect')}
              kind="ink"
              icon="plus"
              onPress={() => anchors?.byTestId(connectAnchor)?.focus()}
            />
          </>
        }
      />
      <ActAnswer act={end} label={t('agentLogins.login.end')} done={t('agentLogins.login.ended')} />
      <Reading read={me}>
        {({ organization: here }) => (
          <ListReading read={active} empty={null}>
            {() => (
              <Stack>
                {isNone ? null : chosen === undefined ? (
                  <Note title={t('agentLogins.login.not_here')} anchor="not-here" />
                ) : (
                  <MainAside
                    width="wide"
                    aside={
                      <Stack>
                        <LastCalls calls={calls} />
                        <Showing />
                      </Stack>
                    }
                  >
                    <LoginCard login={chosen} organization={here.name} calls={calls} end={end} />
                  </MainAside>
                )}
                <OtherLogins logins={others} end={end} />
              </Stack>
            )}
          </ListReading>
        )}
      </Reading>
      {isNone ? null : (
        <>
          <SectionHead index="01" title={t('agentLogins.levels.title')} />
          <Levels lines={lines} mine={chosen?.level ?? null} />
          <SectionHead index="02" title={t('agentLogins.never.title')} />
          <NeverTable lines={lines} />
          <SectionHead index="03" title={t('agentLogins.connect.section')} />
        </>
      )}
      <MainAside
        width="wide"
        aside={
          <Stack>
            <PastLogins />
            <Tokens />
          </Stack>
        }
      >
        <Connect />
      </MainAside>
    </Stack>
  );
}

export default defineScreen('AgentLogins', {
  Component: AgentLogins,
  title: (t) => t('screen.AgentLogins'),
});
