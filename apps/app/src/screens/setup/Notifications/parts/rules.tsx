/** Urgency overview and per-event channel switches. Chapter 18b section 3.6. */
import { ActAnswer, Reading } from '@superseo/screens/answer';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { Card, Chip, Col, Note, Row, Stack, Switch, Table, Tag, Text, UrgencyChip } from '@superseo/ui';

const { useRead, useAct } = screenHooks('Notifications');

type SwitchRow = DataOf<'main', 'notification.pref_get'>['switches'][number];
type Channel = 'push' | 'email' | 'in_app';
type Sends = SwitchRow['channels']['push']['sends'];

const sendsWords = {
  at_once: 'notifications.rules.sends.at_once',
  at_once_outside_quiet_hours: 'notifications.rules.sends.at_once_outside_quiet_hours',
  at_once_if_ends_within_window: 'notifications.rules.sends.at_once_if_ends_within_window',
  in_digest: 'notifications.rules.sends.in_digest',
  never: 'notifications.rules.sends.never',
} as const satisfies Record<Sends, string>;

const channelWords = {
  push: 'notifications.rules.channel.push',
  email: 'notifications.rules.channel.email',
  in_app: 'notifications.rules.channel.in_app',
} as const satisfies Record<Channel, string>;

export function RulesSection() {
  const { t, format } = useWords();
  const rules = useRead('notification.rule_list', {}, { events: [] });
  const prefs = useRead('notification.pref_get', {}, { events: [] });
  const setPref = useAct('notification.pref_set', {
    refresh: ['notification.pref_get'],
  });

  return (
    <Card
      level={2}
      title={t('notifications.rules.title')}
      note={t('notifications.rules.sub')}
      anchor="rules-card"
      footer={
        <Text size="small" tone="dim">
          {t('notifications.rules.foot')}
        </Text>
      }
    >
      <Stack gap={16}>
        <ActAnswer act={setPref} label={t('notifications.rules.title')} />

        <Reading read={prefs}>
          {(prefData) => (
            <Stack gap={16}>
              {prefData.push_devices === 0 ? (
                <Note
                  state="watch"
                  title={t('notifications.rules.no_devices_note')}
                  anchor="no-push-devices"
                />
              ) : null}

              <Reading read={rules}>
                {(ruleData) => (
                  <Stack gap={20}>
                    {ruleData.urgencies.map((urgency) => {
                      const rows = prefData.switches.filter((row) => row.urgency === urgency.urgency);
                      return (
                        <Stack key={urgency.urgency} gap={8}>
                          <Row wrap gap={8} align="center" anchor={`urgency-${urgency.urgency}`}>
                            <UrgencyChip urgency={urgency.urgency}>{urgency.chip}</UrgencyChip>
                            <Text weight={600}>{urgency.when}</Text>
                            <Tag>{urgency.urgency}</Tag>
                            <Text size="tiny" tone="faint">
                              {urgency.held_by_quiet_hours
                                ? t('notifications.rules.quiet_held')
                                : t('notifications.rules.quiet_never')}
                            </Text>
                            {urgency.can_be_left ? (
                              <Text size="tiny" tone="faint">
                                {t('notifications.rules.can_leave')}
                              </Text>
                            ) : null}
                          </Row>

                          <Table
                            label={urgency.chip}
                            rows={rows}
                            keyOf={(row) => row.event}
                            anchorOf={(row) => `pref-row-${row.event}`}
                            columns={[
                              {
                                key: 'when',
                                head: t('notifications.rules.col.when'),
                                share: 2.2,
                                cell: (row) => {
                                  const rule = ruleData.rules.find((item) => item.event === row.event);
                                  return (
                                    <Col gap={2}>
                                      <Text size="small" face="mono" weight={600}>
                                        {row.event}
                                      </Text>
                                      {rule?.when === null || rule?.when === undefined ? null : (
                                        <Text size="tiny" tone="dim">
                                          {rule.when}
                                        </Text>
                                      )}
                                      {rule?.nudges.every_minutes !== null &&
                                      rule?.nudges.every_minutes !== undefined ? (
                                        <Text size="tiny" tone="faint">
                                          {t('notifications.rules.nudges.every', {
                                            minutes: format.number(rule.nudges.every_minutes),
                                          })}
                                        </Text>
                                      ) : rule?.nudges.before_end_minutes !== null &&
                                        rule?.nudges.before_end_minutes !== undefined ? (
                                        <Text size="tiny" tone="faint">
                                          {t('notifications.rules.nudges.before', {
                                            minutes: format.number(rule.nudges.before_end_minutes),
                                          })}
                                        </Text>
                                      ) : null}
                                    </Col>
                                  );
                                },
                              },
                              ...(['push', 'email', 'in_app'] as const).map((channel) => ({
                                key: channel,
                                head: t(channelWords[channel]),
                                share: 1,
                                cell: (row: SwitchRow) => {
                                  const sw = row.channels[channel];
                                  if (sw.sends === 'never') {
                                    return (
                                      <Text size="small" tone="faint">
                                        {t('notifications.rules.sends.never')}
                                      </Text>
                                    );
                                  }
                                  return (
                                    <Col gap={4}>
                                      <Switch
                                        label={t('notifications.rules.switch_label', {
                                          channel: t(channelWords[channel]),
                                          event: row.event,
                                        })}
                                        on={sw.is_on}
                                        disabled={sw.is_locked}
                                        anchor={`pref-${row.event}-${channel}`}
                                        call={{
                                          operation: 'notification.pref_set',
                                          input: { event: row.event, channel, is_on: !sw.is_on },
                                        }}
                                        onChange={(next) => {
                                          void setPref.act({
                                            event: row.event,
                                            channel,
                                            is_on: next,
                                          });
                                        }}
                                      />
                                      <Text size="tiny" tone="faint">
                                        {sw.is_locked && sw.why_locked !== null
                                          ? sw.why_locked
                                          : t(sendsWords[sw.sends])}
                                      </Text>
                                    </Col>
                                  );
                                },
                              })),
                              {
                                key: 'last',
                                head: t('notifications.rules.col.last'),
                                share: 1,
                                cell: (row) => (
                                  <Col gap={2}>
                                    <Text
                                      size="small"
                                      face="mono"
                                      tone={row.last_sent_at === null ? 'faint' : 'ink'}
                                    >
                                      {row.last_sent_at === null
                                        ? t('notifications.rules.never_sent')
                                        : format.dateTime(row.last_sent_at)}
                                    </Text>
                                    {row.last_7_days === 0 ? null : (
                                      <Chip state="plain">
                                        {t('notifications.rules.last_7', { count: row.last_7_days })}
                                      </Chip>
                                    )}
                                  </Col>
                                ),
                              },
                            ]}
                          />
                        </Stack>
                      );
                    })}
                  </Stack>
                )}
              </Reading>
            </Stack>
          )}
        </Reading>
      </Stack>
    </Card>
  );
}
