/** Urgency overview and per-event channel switches. Chapter 18b section 3.6. */
import { ActAnswer, Reading } from '@superseo/screens/answer';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { Card, Chip, Col, Note, Row, Stack, Switch, Table, Text, UrgencyChip } from '@superseo/ui';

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

const eventWords = {
  'standing.paused': 'notifications.rules.event.standing.paused',
  'mailbox.paused_itself': 'notifications.rules.event.mailbox.paused_itself',
  'sequence.paused_itself': 'notifications.rules.event.sequence.paused_itself',
  'handoff.opened': 'notifications.rules.event.handoff.opened',
  'handoff.lapsed': 'notifications.rules.event.handoff.lapsed',
  'connection.lost': 'notifications.rules.event.connection.lost',
  'mailbox.access_lost': 'notifications.rules.event.mailbox.access_lost',
  'pause.started': 'notifications.rules.event.pause.started',
  'runway.low': 'notifications.rules.event.runway.low',
  'webhook.paused_itself': 'notifications.rules.event.webhook.paused_itself',
  'approval.void': 'notifications.rules.event.approval.void',
  'task.send_refused': 'notifications.rules.event.task.send_refused',
  'approval.requested': 'notifications.rules.event.approval.requested',
  'standing.proposed': 'notifications.rules.event.standing.proposed',
  'standing.ending_soon': 'notifications.rules.event.standing.ending_soon',
  'thread.reply_sorted': 'notifications.rules.event.thread.reply_sorted',
  'thread.needs_reading': 'notifications.rules.event.thread.needs_reading',
  'product.profile_proposed': 'notifications.rules.event.product.profile_proposed',
  'plan_item.proposed': 'notifications.rules.event.plan_item.proposed',
  'campaign.proposed': 'notifications.rules.event.campaign.proposed',
  'revision.proposed': 'notifications.rules.event.revision.proposed',
  'lesson.proposed': 'notifications.rules.event.lesson.proposed',
  'standing.released': 'notifications.rules.event.standing.released',
  'decision.defaulted': 'notifications.rules.event.decision.defaulted',
  'task.needs_person': 'notifications.rules.event.task.needs_person',
  'task.due': 'notifications.rules.event.task.due',
  'placement.live': 'notifications.rules.event.placement.live',
  'insight.saved': 'notifications.rules.event.insight.saved',
  'experiment.read': 'notifications.rules.event.experiment.read',
  'budget.warned': 'notifications.rules.event.budget.warned',
  'mailbox.health_warned': 'notifications.rules.event.mailbox.health_warned',
  'linkedin.comments_check': 'notifications.rules.event.linkedin.comments_check',
} as const satisfies Record<SwitchRow['event'], string>;

const eventWhenWords: Partial<
  Record<
    SwitchRow['event'],
    | 'notifications.rules.when.standing.paused'
    | 'notifications.rules.when.mailbox.health_warned'
    | 'notifications.rules.when.linkedin.comments_check'
    | 'notifications.rules.when.handoff.lapsed'
    | 'notifications.rules.when.pause.started'
    | 'notifications.rules.when.thread.reply_sorted'
    | 'notifications.rules.when.task.needs_person'
    | 'notifications.rules.when.task.due'
  >
> = {
  'standing.paused': 'notifications.rules.when.standing.paused',
  'mailbox.health_warned': 'notifications.rules.when.mailbox.health_warned',
  'linkedin.comments_check': 'notifications.rules.when.linkedin.comments_check',
  'handoff.lapsed': 'notifications.rules.when.handoff.lapsed',
  'pause.started': 'notifications.rules.when.pause.started',
  'thread.reply_sorted': 'notifications.rules.when.thread.reply_sorted',
  'task.needs_person': 'notifications.rules.when.task.needs_person',
  'task.due': 'notifications.rules.when.task.due',
};

const formatAfterMinutes = (
  afterMinutes: readonly number[],
  t: ReturnType<typeof useWords>['t'],
  format: ReturnType<typeof useWords>['format'],
): string => {
  const parts = afterMinutes.map((minutes) =>
    minutes >= 60 && minutes % 60 === 0
      ? t('notifications.rules.nudges.hours', { count: minutes / 60 })
      : t('notifications.rules.nudges.minutes', { count: minutes }),
  );
  return t('notifications.rules.nudges.after', { when: format.list(parts) });
};

export function RulesSection() {
  const { t, format } = useWords();
  const rules = useRead('notification.rule_list', {}, { events: ['notification.*'] });
  const prefs = useRead('notification.pref_get', {}, { events: ['notification.*'] });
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
                                  const eventLabel = t(eventWords[row.event]);
                                  const whenKey = eventWhenWords[row.event];
                                  const whenText = whenKey !== undefined ? t(whenKey) : (rule?.when ?? null);
                                  return (
                                    <Col gap={2}>
                                      <Text size="small" weight={600}>
                                        {eventLabel}
                                      </Text>
                                      {whenText === null ? null : (
                                        <Text size="tiny" tone="dim">
                                          {whenText}
                                        </Text>
                                      )}
                                      {rule !== undefined && rule.nudges.after_minutes.length > 0 ? (
                                        <Text size="tiny" tone="faint">
                                          {formatAfterMinutes(rule.nudges.after_minutes, t, format)}
                                        </Text>
                                      ) : null}
                                      {rule?.nudges.every_minutes !== null &&
                                      rule?.nudges.every_minutes !== undefined ? (
                                        <Text size="tiny" tone="faint">
                                          {t('notifications.rules.nudges.every', {
                                            minutes: format.number(rule.nudges.every_minutes),
                                          })}
                                        </Text>
                                      ) : null}
                                      {rule?.nudges.before_end_minutes !== null &&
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
                                        bare
                                        label={t('notifications.rules.switch_label', {
                                          channel: t(channelWords[channel]),
                                          event: t(eventWords[row.event]),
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
