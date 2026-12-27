/** My profile and active sign-in sessions. Chapter 18b section 3.4. */
import { ActAnswer, ActButton, Reading } from '@superseo/screens/answer';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { usePerson } from '@superseo/screens/session';
import { Card, Col, Cols, Field, Input, Row, Stack, Tag, Text } from '@superseo/ui';
import { useState } from 'react';

const { useRead, useAct, useForm } = screenHooks('Settings');

type SessionRow = DataOf<'main', 'member.session_list'>['sessions'][number];

const sessionKindWords = {
  browser: 'settings.sessions.kind.browser',
  phone: 'settings.sessions.kind.phone',
} as const satisfies Record<SessionRow['kind'], string>;

export function AccountSection() {
  const { t, format } = useWords();
  const { person } = usePerson();
  const sessions = useRead('member.session_list', {}, { events: [] });
  const profileForm = useForm('member.profile_update', {
    initial: {
      name: person.name,
      locale: null as string | null,
      time_zone: null as string | null,
    },
    source: {
      name: person.name,
      locale: null as string | null,
      time_zone: null as string | null,
    },
  });
  const [endedNote, setEndedNote] = useState<string | undefined>(undefined);
  const endSession = useAct('member.session_end', {
    refresh: ['member.session_list'],
    onDone: (data) => {
      setEndedNote(
        data.was_current
          ? t('settings.sessions.ended_current')
          : t('settings.sessions.ended', { device: data.device_name }),
      );
    },
  });

  return (
    <Cols min={340}>
      <Card level={2} title={t('settings.account.title')} anchor="my-profile">
        <Stack gap={12}>
          <Field label={t('settings.account.name')} error={profileForm.field('name').error}>
            <Input
              value={profileForm.values.name ?? ''}
              onChange={(value) => profileForm.set({ name: value })}
              anchor="profile-name"
              maxLength={120}
            />
          </Field>
          <Field
            label={t('settings.account.locale')}
            hint={t('settings.account.locale_hint')}
            error={profileForm.field('locale').error}
          >
            <Input
              value={profileForm.values.locale ?? ''}
              onChange={(value) => profileForm.set({ locale: value.trim() === '' ? null : value })}
              anchor="profile-locale"
              maxLength={20}
            />
          </Field>
          <Field
            label={t('settings.account.timezone')}
            hint={t('settings.account.timezone_hint')}
            error={profileForm.field('time_zone').error}
          >
            <Input
              value={profileForm.values.time_zone ?? ''}
              onChange={(value) => profileForm.set({ time_zone: value.trim() === '' ? null : value })}
              anchor="profile-timezone"
              maxLength={100}
            />
          </Field>
          <Row>
            <ActButton
              form={profileForm}
              label={t('settings.account.save')}
              kind="ink"
              anchor="profile-save"
              done={t('settings.account.saved')}
            />
          </Row>
        </Stack>
      </Card>

      <Card level={2} title={t('settings.sessions.title')} anchor="my-sessions">
        <Stack gap={12}>
          <ActAnswer act={endSession} label={t('settings.sessions.end')} done={endedNote} />
          <Reading read={sessions}>
            {(data) =>
              data.sessions.length === 0 ? (
                <Text tone="dim">{t('settings.sessions.empty')}</Text>
              ) : (
                <Stack gap={8}>
                  {data.sessions.map((session) => (
                    <Row key={session.id} justify="spread" wrap gap={12} anchor={`session-${session.id}`}>
                      <Col gap={2}>
                        <Row gap={8} wrap>
                          <Text size="small" weight={600}>
                            {session.device_name}
                          </Text>
                          <Tag>{t(sessionKindWords[session.kind])}</Tag>
                          {session.is_current ? <Tag>{t('settings.sessions.current')}</Tag> : null}
                        </Row>
                        <Text size="tiny" tone="faint">
                          {t('settings.sessions.used', {
                            at: format.dateTime(session.last_used_at),
                            expires: format.date(session.expires_at),
                          })}
                        </Text>
                      </Col>
                      <ActButton
                        act={endSession}
                        input={{ session_id: session.id }}
                        label={t('settings.sessions.end_one', { device: session.device_name })}
                        size="small"
                        kind="ghost"
                        anchor={`session-end-${session.id}`}
                        elsewhere
                      />
                    </Row>
                  ))}
                </Stack>
              )
            }
          </Reading>
        </Stack>
      </Card>
    </Cols>
  );
}
