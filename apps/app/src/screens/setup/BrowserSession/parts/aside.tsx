/** Aside cards for BrowserSession: hands on keyboard, task, allow-list sites, session facts. */
import { Reading } from '@superseo/screens/answer';
import { screenHooks, useWords } from '@superseo/screens/define';
import { Card, Col, Facts, Link, Mono, Note, Row, Stack, Tag, Text } from '@superseo/ui';
import { codeSourceWords, endReasonWords, type SessionFull } from './shared.ts';

const { useRead, useGo } = screenHooks('BrowserSession');

export function SessionAside({ session }: { session: SessionFull }) {
  const { t, format } = useWords();
  const go = useGo();
  const taskRead = useRead('task.get', session.task === null ? null : { task_id: session.task.id }, {
    events: ['task.*'],
  });
  const handoff = session.handoff;
  const effectiveDeadline =
    handoff !== null && session.state === 'handoff'
      ? handoff.lapses_at
      : session.deadline_at === session.running_at && handoff !== null
        ? handoff.lapses_at
        : session.deadline_at;
  const effectiveCodeLabel =
    handoff?.reason === 'sms_code'
      ? t('browserSession.reason.sms_code')
      : session.code_source === null
        ? null
        : t(codeSourceWords[session.code_source]);
  const shortSessionId = session.id.length > 14 ? `bs-${session.id.slice(0, 8)}` : session.id;
  return (
    <Stack gap={16}>
      <Card title={t('browserSession.hands.title')} level={2}>
        <Col gap={8}>
          <Text weight={600}>
            {session.hands === 'person'
              ? t('browserSession.hands.person')
              : session.hands === 'agent'
                ? t('browserSession.hands.agent')
                : t('browserSession.hands.nobody')}
          </Text>
          {handoff?.taken_by != null ? (
            <Text size="small" tone="dim">
              {t('browserSession.hands.taken_by', { name: handoff.taken_by.name })}
            </Text>
          ) : handoff?.assigned_to != null ? (
            <Text size="small" tone="dim">
              {t('browserSession.hands.assigned_to', { name: handoff.assigned_to.name })}
            </Text>
          ) : null}
          <Text size="tiny" tone="faint">
            {t('browserSession.hands.lapses_note')}
          </Text>
        </Col>
      </Card>

      <Card title={t('browserSession.task.title')} level={2} anchor="task">
        {session.task === null ? (
          <Text size="small" tone="faint">
            {t('browserSession.task.none')}
          </Text>
        ) : (
          <Reading read={taskRead}>
            {(task) => (
              <Col gap={8}>
                <Text weight={600}>{task.title}</Text>
                <Text size="small" tone="dim">
                  {task.reason}
                </Text>
                <Row wrap gap={12}>
                  <Link size="small" href={go.to('Main')}>
                    {t('browserSession.task.open_today')}
                  </Link>
                  {session.run_id === null ? null : (
                    <Link size="small" href={go.to('RunDetail', { run: session.run_id })}>
                      {t('browserSession.task.open_run')}
                    </Link>
                  )}
                </Row>
              </Col>
            )}
          </Reading>
        )}
      </Card>

      <Card title={t('browserSession.sites.title')} level={2} anchor="sites">
        <Col gap={8}>
          <Text size="small" tone="dim">
            {t('browserSession.sites.about')}
          </Text>
          {session.allow_list.length === 0 ? (
            <Text size="small" tone="faint">
              {t('browserSession.sites.empty')}
            </Text>
          ) : (
            <Row wrap gap={8}>
              {session.allow_list.map((host) => (
                <Tag key={host}>{host}</Tag>
              ))}
            </Row>
          )}
        </Col>
      </Card>

      <Card title={t('browserSession.facts.title')} level={2}>
        <Col gap={12}>
          <Facts
            items={[
              {
                key: 'id',
                term: t('browserSession.facts.id'),
                value: <Mono size="tiny">{shortSessionId}</Mono>,
              },
              ...(session.account === null
                ? []
                : [
                    {
                      key: 'account',
                      term: t('browserSession.facts.account'),
                      value: (
                        <Link size="small" href={go.to('Accounts', { account: session.account.id })}>
                          {session.account.handle}
                        </Link>
                      ),
                    },
                  ]),
              {
                key: 'place',
                term: t('browserSession.facts.place'),
                value:
                  session.place === 'runner'
                    ? t('browserSession.facts.runner', { name: session.runner?.label ?? '' })
                    : t('browserSession.facts.cloud'),
              },
              ...(effectiveCodeLabel === null
                ? []
                : [
                    {
                      key: 'code_source',
                      term: t('browserSession.facts.code_source'),
                      value: effectiveCodeLabel,
                    },
                  ]),
              ...(session.running_at === null
                ? []
                : [
                    {
                      key: 'started',
                      term: t('browserSession.facts.started'),
                      value: format.dateTime(session.running_at),
                    },
                  ]),
              ...(effectiveDeadline === null
                ? []
                : [
                    {
                      key: 'deadline',
                      term: t('browserSession.facts.deadline'),
                      value: format.dateTime(effectiveDeadline),
                    },
                  ]),
              ...(session.ended_at === null
                ? []
                : [
                    {
                      key: 'ended',
                      term: t('browserSession.facts.ended'),
                      value: format.dateTime(session.ended_at),
                    },
                  ]),
              ...(session.end_reason === null
                ? []
                : [
                    {
                      key: 'reason',
                      term: t('browserSession.facts.reason'),
                      value: Object.hasOwn(endReasonWords, session.end_reason)
                        ? t(endReasonWords[session.end_reason as keyof typeof endReasonWords])
                        : session.end_reason,
                    },
                  ]),
              {
                key: 'blocked',
                term: t('browserSession.facts.blocked'),
                value: format.number(session.blocked_count),
              },
              {
                key: 'challenges',
                term: t('browserSession.facts.challenges'),
                value: format.number(session.challenge_count),
              },
              {
                key: 'codes',
                term: t('browserSession.facts.codes_entered'),
                value: format.number(
                  session.codes_entered.from_authenticator + session.codes_entered.from_mailbox,
                ),
              },
            ]}
          />
          {session.needs_fresh_sign_in ? (
            <Note state="watch" title={t('browserSession.facts.needs_fresh')} />
          ) : null}
          <Link size="small" href={go.to('Accounts')}>
            {t('browserSession.facts.back_accounts')}
          </Link>
        </Col>
      </Card>
    </Stack>
  );
}
