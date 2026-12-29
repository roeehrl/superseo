/** My profile and active sign-in sessions. Chapter 18b section 3.4. */
import { ActAnswer, ActButton, Reading } from '@superseo/screens/answer';
import { type DataOf, screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { usePerson } from '@superseo/screens/session';
import { Card, Col, Cols, Field, Input, Row, Select, Stack, Tag, Text } from '@superseo/ui';
import { useMemo, useState } from 'react';
import { languageOptions, timeZoneOptions } from './locale-options.ts';

const { useRead, useAct, useForm } = screenHooks('Settings');

type SessionRow = DataOf<'main', 'member.session_list'>['sessions'][number];

const sessionKindWords = {
  browser: 'settings.sessions.kind.browser',
  phone: 'settings.sessions.kind.phone',
} as const satisfies Record<SessionRow['kind'], string>;

export function AccountSection() {
  const { t, format } = useWords();
  const { session } = useEngine();
  const { person } = usePerson();
  const sessions = useRead('member.session_list', {}, { events: ['member.*'] });
  // Leave locale and time_zone undefined until edited so saving only name never wipes saved preferences to null.
  const profileForm = useForm('member.profile_update', {
    initial: {
      name: person.name,
      locale: undefined as string | null | undefined,
      time_zone: undefined as string | null | undefined,
    },
    source: {
      name: person.name,
    },
  });
  const localeChoices = useMemo(
    () => [
      { value: '', label: t('settings.account.locale_device') },
      ...languageOptions(format.language, [profileForm.values.locale]),
    ],
    [format.language, profileForm.values.locale, t],
  );
  const zoneChoices = useMemo(
    () => [
      { value: '', label: t('settings.account.timezone_org') },
      ...timeZoneOptions(format.timeZone, [profileForm.values.time_zone]),
    ],
    [format.timeZone, profileForm.values.time_zone, t],
  );
  const [endedNote, setEndedNote] = useState<string | undefined>(undefined);
  const endSession = useAct('member.session_end', {
    refresh: ['member.session_list'],
    onDone: (data) => {
      if (data.was_current) {
        const message = t('settings.sessions.ended_current');
        setEndedNote(message);
        void session.ended(message);
        return;
      }
      setEndedNote(t('settings.sessions.ended', { device: data.device_name }));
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
            <Select
              label={t('settings.account.locale')}
              closeLabel={t('answer.close')}
              value={profileForm.values.locale ?? ''}
              options={localeChoices}
              onChange={(value) => profileForm.set({ locale: value === '' ? null : value })}
              anchor="profile-locale"
            />
          </Field>
          <Field
            label={t('settings.account.timezone')}
            hint={t('settings.account.timezone_hint')}
            error={profileForm.field('time_zone').error}
          >
            <Select
              label={t('settings.account.timezone')}
              closeLabel={t('answer.close')}
              value={profileForm.values.time_zone ?? ''}
              options={zoneChoices}
              onChange={(value) => profileForm.set({ time_zone: value === '' ? null : value })}
              anchor="profile-timezone"
            />
          </Field>
          <Row>
            <ActButton
              form={profileForm}
              label={t('settings.account.save')}
              kind="ink"
              anchor="profile-save"
              disabled={!profileForm.isDirty}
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
