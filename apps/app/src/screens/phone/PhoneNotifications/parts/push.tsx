/** Whether this device may receive push, and what is pushed (18b section 6.8, 28 section 8.1). */
import { ActAnswer, ListReading } from '@superseo/screens/answer';
import { screenHooks, useWords } from '@superseo/screens/define';
import { usePush } from '@superseo/screens/session';
import { Button, Card, Chip, Col, Link, Note, Row, Text } from '@superseo/ui';

const { useReadPages, useGo } = screenHooks('PhoneNotifications');

const about = {
  not_asked: 'phoneNotifications.push.not_asked',
  no: 'phoneNotifications.push.refused',
  impossible: 'phoneNotifications.push.impossible',
} as const satisfies Record<Exclude<ReturnType<typeof usePush>['permission'], 'yes' | null>, string>;

export function PushHere() {
  const { t, format } = useWords();
  const go = useGo();
  const push = usePush();
  const devices = useReadPages('notification.device_list', { limit: 50 }, { events: [] });
  const { permission, act } = push;
  const mine = devices.items.find(({ is_this_one, push_on }) => is_this_one && push_on);
  // Both have to say yes: the person on the device, and the server that keeps its address.
  const isOn = permission === 'yes' && mine !== undefined;
  const body = (
    <Col gap={12}>
      {permission === null ? null : (
        <Row wrap gap={8}>
          <Chip state={isOn ? 'fair' : 'plain'}>
            {t(isOn ? 'phoneNotifications.push.on' : 'phoneNotifications.push.off')}
          </Chip>
          {isOn ? (
            <Text size="small" tone="dim">
              {mine.last_push_at === null
                ? t('phoneNotifications.push.never')
                : t('phoneNotifications.push.last', { at: format.dateTime(mine.last_push_at) })}
            </Text>
          ) : null}
        </Row>
      )}
      {permission === null || permission === 'yes' ? null : <Text>{t(about[permission])}</Text>}
      {permission === 'not_asked' || (permission === 'yes' && !isOn) ? (
        <Row>
          <Button
            label={t('phoneNotifications.push.allow')}
            kind="ink"
            icon="bell"
            anchor="allow-push"
            busy={push.isBusy}
            disabled={act.whyNot !== null}
            reason={act.whyNot ?? undefined}
            onPress={() => void push.turnOn()}
          />
        </Row>
      ) : null}
      {push.hasFailed ? (
        <Note state="foul" told anchor="push-failed">
          {t('phoneNotifications.push.failed')}
        </Note>
      ) : null}
      {isOn ? null : <ActAnswer act={act} label={t('phoneNotifications.push.allow')} />}
    </Col>
  );
  return (
    <Card title={t('phoneNotifications.push.title')} level={2} anchor="push">
      <ListReading read={devices} empty={body}>
        {() => body}
      </ListReading>
      <Col gap={4}>
        <Text size="small">{t('phoneNotifications.push.stop')}</Text>
        <Text size="small">{t('phoneNotifications.push.needs_you')}</Text>
        <Text size="small">{t('phoneNotifications.push.fyi')}</Text>
        <Link href={go.to('Notifications', {})}>{t('phoneNotifications.push.settings')}</Link>
      </Col>
    </Card>
  );
}
