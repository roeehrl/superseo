/** Escalation ladder, backup person, devices, and approving-from-notification guide. Chapter 18b section 3.6. */
import { ActAnswer, ActButton, ListReading, Reading } from '@superseo/screens/answer';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { Button, Card, Chip, Col, Link, Row, Stack, Tag, Text, Timeline } from '@superseo/ui';

const { useRead, useReadPages, useAct, useGo } = screenHooks('Notifications');

type Device = DataOf<'main', 'notification.device_list'>['items'][number];

const deviceKindWords = {
  ios: 'notifications.devices.kind.ios',
  android: 'notifications.devices.kind.android',
  web: 'notifications.devices.kind.web',
} as const satisfies Record<Device['kind'], string>;

export function EscalationCard() {
  const { t } = useWords();
  const go = useGo();
  const settings = useRead('settings.get', {}, { events: ['settings.*'] });

  return (
    <Card
      level={2}
      title={t('notifications.escalation.title')}
      anchor="backup-person"
      footer={
        <Text size="small" tone="dim">
          {t('notifications.escalation.foot')}
        </Text>
      }
    >
      <Reading read={settings}>
        {(data) => (
          <Stack gap={12}>
            <Timeline
              label={t('notifications.escalation.title')}
              items={[
                {
                  key: 'now',
                  when: t('notifications.escalation.step.now'),
                  title: t('notifications.escalation.step.now_who'),
                  state: 'magenta',
                  stateLabel: t('notifications.escalation.step.now'),
                },
                {
                  key: 'h1',
                  when: t('notifications.escalation.step.h1'),
                  title: t('notifications.escalation.step.h1_who'),
                  state: 'plain',
                },
                {
                  key: 'h4',
                  when: t('notifications.escalation.step.h4'),
                  title:
                    data.backup_person === null
                      ? t('notifications.escalation.step.h4_skip')
                      : t('notifications.escalation.step.h4_who'),
                  ...(data.backup_person === null
                    ? { state: 'watch' as const, stateLabel: t('notifications.escalation.step.h4') }
                    : { state: 'plain' as const }),
                },
                {
                  key: 'h24',
                  when: t('notifications.escalation.step.h24'),
                  title: t('notifications.escalation.step.h24_who'),
                  state: 'plain',
                },
              ]}
            />
            <Row justify="spread" wrap gap={8}>
              <Text size="small" weight={600}>
                {data.backup_person === null
                  ? t('notifications.escalation.backup.none')
                  : t('notifications.escalation.backup.label', { name: data.backup_person.name })}
              </Text>
              <Button
                label={t('notifications.escalation.backup.change')}
                size="small"
                {...go.way('Settings', { section: 'organization' })}
              />
            </Row>
          </Stack>
        )}
      </Reading>
    </Card>
  );
}

export function DevicesCard() {
  const { t, format } = useWords();
  const list = useReadPages('notification.device_list', { limit: 20 }, { events: ['notification.*'] });
  const removeAct = useAct('notification.device_remove', {
    refresh: ['notification.device_list', 'notification.pref_get'],
  });

  return (
    <Card level={2} title={t('notifications.devices.title')} anchor="devices-card">
      <Stack gap={12}>
        <ActAnswer
          act={removeAct}
          label={t('notifications.devices.remove')}
          done={t('notifications.devices.removed')}
        />
        <ListReading
          read={list}
          empty={
            <Text size="small" tone="dim">
              {t('notifications.devices.empty')}
            </Text>
          }
        >
          {(items) => (
            <Stack gap={8}>
              {items.map((device) => (
                <Row key={device.id} justify="spread" wrap gap={8} anchor={`device-${device.id}`}>
                  <Col gap={2}>
                    <Row gap={8} wrap>
                      <Text size="small" weight={600}>
                        {device.name}
                      </Text>
                      <Tag>{t(deviceKindWords[device.kind])}</Tag>
                      {device.is_this_one ? <Tag>{t('notifications.devices.this_one')}</Tag> : null}
                      <Chip state={device.push_on ? 'fair' : 'foul'}>
                        {device.push_on
                          ? t('notifications.devices.push_on')
                          : t('notifications.devices.push_off')}
                      </Chip>
                    </Row>
                    <Text size="tiny" tone="faint">
                      {device.last_push_at === null
                        ? t('notifications.devices.never_push')
                        : t('notifications.devices.last_push', {
                            at: format.dateTime(device.last_push_at),
                          })}
                    </Text>
                  </Col>
                  <ActButton
                    act={removeAct}
                    input={{ device_id: device.id }}
                    label={t('notifications.devices.remove_one', { name: device.name })}
                    size="small"
                    kind="ghost"
                    anchor={`device-remove-${device.id}`}
                    elsewhere
                  />
                </Row>
              ))}
            </Stack>
          )}
        </ListReading>
      </Stack>
    </Card>
  );
}

export function PhoneApprovalGuide() {
  const { t } = useWords();
  const go = useGo();
  const steps = [
    {
      number: 1,
      title: t('notifications.phone.step1.title'),
      about: t('notifications.phone.step1.about'),
    },
    {
      number: 2,
      title: t('notifications.phone.step2.title'),
      about: t('notifications.phone.step2.about'),
    },
    {
      number: 3,
      title: t('notifications.phone.step3.title'),
      about: t('notifications.phone.step3.about'),
    },
    {
      number: 4,
      title: t('notifications.phone.step4.title'),
      about: t('notifications.phone.step4.about'),
    },
  ];
  return (
    <Card
      level={2}
      title={t('notifications.phone.title')}
      anchor="phone-approval-guide"
      footer={
        <Row justify="end">
          <Link href={go.to('StandingApprovals')}>{t('notifications.phone.standing_link')}</Link>
        </Row>
      }
    >
      <Stack gap={12}>
        {steps.map((step) => (
          <Col key={step.number} gap={2}>
            <Text size="small" weight={600}>
              {t('notifications.phone.step_label', { step: step.number, title: step.title })}
            </Text>
            <Text size="small" tone="dim">
              {step.about}
            </Text>
          </Col>
        ))}
      </Stack>
    </Card>
  );
}
