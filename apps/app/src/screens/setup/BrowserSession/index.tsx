/** BrowserSession: `/sessions/[session]`. Chapter 18b section 3.3. */
import { stateWord } from '@superseo/i18n';
import { ActAnswer, ActButton, Reading } from '@superseo/screens/answer';
import { defineScreen, screenHooks, useWords } from '@superseo/screens/define';
import { usePerson } from '@superseo/screens/session';
import { Button, Chip, Link, MainAside, Note, PageHead, Row, Stack, Text } from '@superseo/ui';
import { SessionAside } from './parts/aside.tsx';
import { LiveViewCard, SessionControlsCard } from './parts/live-view.tsx';
import { RecordingCard, StepsCard } from './parts/recording.tsx';
import {
  isLiveState,
  reasonWords,
  type SessionFull,
  sessionRefresh,
  sessionStateColor,
} from './parts/shared.ts';

const { useRead, useAct, useGo, useParams } = screenHooks('BrowserSession');

function SessionView({ session }: { session: SessionFull }) {
  const { t, format, locale } = useWords();
  const person = usePerson();
  const go = useGo();
  const close = useAct('browser.session_close', { refresh: sessionRefresh });
  const reopen = useAct('browser.session_open', { refresh: sessionRefresh });

  const live = isLiveState(session.state);
  const handoff = session.handoff;
  const site = session.allow_list[0] ?? session.account?.handle ?? session.goal;
  const myMembershipId = person.organizations.find((o) => o.org_id === person.org_id)?.membership_id ?? null;
  const takenByMe =
    handoff?.state === 'taken' && myMembershipId !== null && handoff.taken_by?.id === myMembershipId;
  const takenByOther = handoff?.state === 'taken' && !takenByMe;

  const title =
    session.state === 'handoff'
      ? takenByMe
        ? t('browserSession.title.handoff_taken')
        : takenByOther
          ? t('browserSession.title.handoff_taken_other')
          : t('browserSession.title.handoff', { site })
      : session.state === 'running'
        ? t('browserSession.title.running')
        : session.state === 'starting'
          ? t('browserSession.title.starting')
          : session.state === 'queued'
            ? t('browserSession.title.queued')
            : session.state === 'closing'
              ? t('browserSession.title.closing')
              : session.state === 'finished'
                ? t('browserSession.title.finished')
                : session.state === 'stopped'
                  ? t('browserSession.title.stopped')
                  : t('browserSession.title.failed');

  const eyebrow = [
    stateWord(locale, 'browser_sessions', session.state),
    ...(handoff === null
      ? []
      : [
          t('browserSession.eyebrow.try', { n: handoff.try_number, most: handoff.tries_most }),
          t('browserSession.eyebrow.until', { at: format.time(handoff.lapses_at) }),
        ]),
    ...(session.place === 'cloud' && session.runner_offline_since !== null
      ? [t('browserSession.eyebrow.runner_offline', { at: format.dateTime(session.runner_offline_since) })]
      : []),
    t('browserSession.eyebrow.cost', { cost: format.money(session.cost_micros) }),
  ].join(' · ');

  const reopened = reopen.now.state === 'ok' ? reopen.now.data : null;

  return (
    <Stack gap={24}>
      <PageHead
        eyebrow={eyebrow}
        title={title}
        sub={session.goal}
        actions={
          <Row wrap gap={8}>
            <Chip state={sessionStateColor[session.state]}>
              {stateWord(locale, 'browser_sessions', session.state)}
            </Chip>
            {live ? (
              <ActButton
                act={close}
                input={{ session_id: session.id }}
                label={t('browserSession.stop')}
                done={t('browserSession.stopped')}
                size="small"
                elsewhere
                anchor="stop-session"
              />
            ) : (
              <ActButton
                act={reopen}
                input={{
                  product_id: session.product_id,
                  task_id: session.task?.id ?? null,
                  account_id: session.account?.id ?? null,
                  goal: session.goal,
                }}
                label={t('browserSession.open_another')}
                done={t('browserSession.open_another_done')}
                size="small"
                kind="ink"
                elsewhere
                anchor="open-another-session"
              />
            )}
          </Row>
        }
      />
      <ActAnswer act={close} label={t('browserSession.stop')} done={t('browserSession.stopped')} />
      <ActAnswer
        act={reopen}
        label={t('browserSession.open_another')}
        done={t('browserSession.open_another_done')}
      />
      {reopened === null ? null : (
        <Link href={go.to('BrowserSession', { session: reopened.id })}>
          {t('browserSession.open_another')}
        </Link>
      )}
      {handoff !== null && session.state === 'handoff' ? (
        <Note state="magenta" title={t(reasonWords[handoff.reason])}>
          <Text size="small">{handoff.detail}</Text>
        </Note>
      ) : null}
      {session.place === 'cloud' &&
      session.account !== null &&
      session.state === 'handoff' &&
      handoff !== null &&
      (handoff.reason === 'passkey' ||
        handoff.reason === 'device_approval' ||
        handoff.reason === 'code_without_source' ||
        handoff.reason === 'sign_in') ? (
        <Note
          state="watch"
          title={t('browserSession.handoff.unattended_title')}
          actions={
            <Button
              label={t('browserSession.handoff.unattended_cta')}
              size="small"
              kind="ink"
              anchor="setup-unattended-2fa"
              href={go.to('Accounts', { account: session.account.id })}
            />
          }
        >
          <Text size="small">{t('browserSession.handoff.unattended_body')}</Text>
        </Note>
      ) : null}
      <MainAside width="wide" aside={<SessionAside session={session} />}>
        <Stack gap={16}>
          <LiveViewCard session={session} />
          <RecordingCard session={session} />
          <StepsCard session={session} />
          <SessionControlsCard session={session} />
        </Stack>
      </MainAside>
    </Stack>
  );
}

function BrowserSession() {
  const { t } = useWords();
  const [params] = useParams();
  const read = useRead(
    'browser.session_get',
    { session_id: params.session },
    { events: ['session.*', 'handoff.*', 'browser.code_entered'] },
  );
  if (read.state === 'refused' && read.refusal.reason === 'not_found') {
    return (
      <Stack gap={16}>
        <PageHead title={t('screen.BrowserSession')} />
        <Note title={t('browserSession.gone')} />
      </Stack>
    );
  }
  return <Reading read={read}>{(session) => <SessionView session={session} />}</Reading>;
}

export default defineScreen('BrowserSession', {
  Component: BrowserSession,
  title: (t) => t('screen.BrowserSession'),
});
