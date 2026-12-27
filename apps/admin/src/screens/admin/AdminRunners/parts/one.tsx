/** One runner drawer: heartbeats, sessions (counts and times only), channel switch, and refuse/lift refusal. */
import { ActButton, Reading } from '@superseo/screens/answer';
import { screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { Card, Chip, Col, Drawer, Facts, Field, Input, Link, Select, Stack, Table, Text } from '@superseo/ui';
import {
  channelWords,
  healthState,
  healthWords,
  type RunnerDetail,
  type RunnerRange,
  refreshRunners,
  sessionKindWords,
} from './runners.ts';

const { useRead, useForm, useGo } = screenHooks('AdminRunners');

const channels = ['stable', 'early', 'pinned'] as const;

function ChannelCard({ runner }: { runner: RunnerDetail }) {
  const { t } = useWords();
  const { words } = useEngine();
  const form = useForm('runner.channel_set', {
    initial: { org_id: runner.org_id, runner_id: runner.id, update_channel: runner.update_channel },
    source: runner,
    refresh: refreshRunners,
  });
  const channel = form.field('update_channel');

  return (
    <Card title={t('adminRunners.one.channel_title')} level={3} anchor="runner-channel">
      <Col gap={12}>
        <Select
          label={t('adminRunners.one.channel')}
          value={channel.value ?? runner.update_channel}
          onChange={(value) => channel.onChange(value)}
          options={channels.map((value) => ({ value, label: t(channelWords[value]) }))}
          closeLabel={words('answer.close')}
          anchor="channel-select"
        />
        <ActButton
          form={form}
          label={t('adminRunners.one.channel_save')}
          done={t('adminRunners.one.channel_done')}
          kind="ink"
          anchor="channel-save"
        />
      </Col>
    </Card>
  );
}

function RefuseCard({ runner }: { runner: RunnerDetail }) {
  const { t } = useWords();
  const isRefused = runner.refused !== null;
  const form = useForm('runner.refuse', {
    initial: { org_id: runner.org_id, runner_id: runner.id, refused: !isRefused, reason: '' },
    refresh: refreshRunners,
  });
  const reason = form.field('reason');
  const isEmpty = (reason.value ?? '').trim() === '';

  return (
    <Card
      title={t(isRefused ? 'adminRunners.one.lift_title' : 'adminRunners.one.refuse_title')}
      level={3}
      anchor="runner-refuse"
    >
      <Col gap={12}>
        <Text size="small" tone="dim">
          {t(isRefused ? 'adminRunners.one.lift_about' : 'adminRunners.one.refuse_about')}
        </Text>
        <Field
          label={t('adminRunners.one.refuse_reason')}
          hint={t('adminRunners.one.refuse_reason_hint')}
          error={reason.error}
        >
          <Input value={reason.value ?? ''} onChange={reason.onChange} anchor="refuse-reason" />
        </Field>
        <ActButton
          form={form}
          label={t(isRefused ? 'adminRunners.one.lift_submit' : 'adminRunners.one.refuse_submit')}
          done={t(isRefused ? 'adminRunners.one.lift_done' : 'adminRunners.one.refuse_done')}
          kind={isRefused ? 'ink' : 'danger'}
          anchor="refuse-submit"
          disabled={isEmpty}
          reason={isEmpty ? t('adminRunners.one.refuse_reason_first') : undefined}
        />
      </Col>
    </Card>
  );
}

export function OneRunner({ id, range, onClose }: { id: string; range: RunnerRange; onClose: () => void }) {
  const { t, format } = useWords();
  const { words } = useEngine();
  const go = useGo();
  const read = useRead('runner.get', { runner_id: id, range }, { events: [] });
  const isGone = read.state === 'refused' && read.refusal.reason === 'not_found';

  return (
    <Drawer
      open
      title={read.state === 'ready' ? read.data.label : t('screen.AdminRunners')}
      width="wide"
      closeLabel={words('answer.close')}
      onClose={onClose}
      anchor="one-runner"
    >
      {isGone ? (
        <Text>{t('adminRunners.one.gone')}</Text>
      ) : (
        <Reading read={read}>
          {(runner) => (
            <Stack gap={16}>
              <Facts
                items={[
                  {
                    key: 'org',
                    term: t('adminRunners.one.org'),
                    value: (
                      <Link href={go.to('AdminCustomers', { org: runner.org_id })}>{runner.org_name}</Link>
                    ),
                  },
                  {
                    key: 'health',
                    term: t('adminRunners.one.health'),
                    value: <Chip state={healthState[runner.health]}>{t(healthWords[runner.health])}</Chip>,
                  },
                  {
                    key: 'version',
                    term: t('adminRunners.one.version'),
                    value: (
                      <Text size="small" face="mono">
                        {runner.version ?? '—'}
                      </Text>
                    ),
                  },
                  {
                    key: 'channel',
                    term: t('adminRunners.one.channel'),
                    value: t(channelWords[runner.update_channel]),
                  },
                  {
                    key: 'online',
                    term: t('adminRunners.one.online_percent'),
                    value:
                      runner.heartbeats.online_percent === null
                        ? '—'
                        : `${format.number(runner.heartbeats.online_percent)}%`,
                  },
                  {
                    key: 'seen',
                    term: t('adminRunners.one.last_seen'),
                    value:
                      runner.last_seen_at === null
                        ? t('adminRunners.list.never')
                        : format.dateTime(runner.last_seen_at),
                  },
                  ...(runner.refused === null
                    ? []
                    : [
                        {
                          key: 'refused',
                          term: t('adminRunners.one.refused'),
                          value:
                            runner.refused.by === null
                              ? t('adminRunners.one.refused_at', {
                                  at: format.dateTime(runner.refused.at),
                                  reason: runner.refused.reason,
                                })
                              : t('adminRunners.one.refused_by', {
                                  at: format.dateTime(runner.refused.at),
                                  by: runner.refused.by,
                                  reason: runner.refused.reason,
                                }),
                        },
                      ]),
                ]}
              />
              <Card title={t('adminRunners.one.off_title')} level={3}>
                {runner.heartbeats.off.length === 0 ? (
                  <Text size="small" tone="dim">
                    {t('adminRunners.one.off_none')}
                  </Text>
                ) : (
                  <Col gap={4}>
                    {runner.heartbeats.off.map((period) => (
                      <Text key={period.from} size="small" face="mono">
                        {t('adminRunners.one.off_span', {
                          from: format.dateTime(period.from),
                          until: period.until === null ? '—' : format.dateTime(period.until),
                        })}
                      </Text>
                    ))}
                  </Col>
                )}
              </Card>
              <Card
                title={t('adminRunners.one.sessions_title', { count: runner.sessions_in_range.total })}
                note={t('adminRunners.one.sessions_note')}
                level={3}
                body="flush"
              >
                {runner.sessions.length === 0 ? (
                  <Col pad={16}>
                    <Text size="small" tone="dim">
                      {t('adminRunners.one.sessions_none')}
                    </Text>
                  </Col>
                ) : (
                  <Table
                    label={t('adminRunners.one.sessions_title', { count: runner.sessions_in_range.total })}
                    rows={runner.sessions}
                    keyOf={({ session_id }) => session_id}
                    minWidth={520}
                    columns={[
                      {
                        key: 'kind',
                        head: t('adminRunners.one.session_kind'),
                        cell: ({ kind }) => <Text size="small">{t(sessionKindWords[kind])}</Text>,
                      },
                      {
                        key: 'state',
                        head: t('adminRunners.one.session_state'),
                        cell: ({ state }) => <Chip>{state}</Chip>,
                      },
                      {
                        key: 'started',
                        head: t('adminRunners.one.session_started'),
                        cell: ({ started_at }) => (
                          <Text size="small" face="mono">
                            {format.dateTime(started_at)}
                          </Text>
                        ),
                      },
                      {
                        key: 'length',
                        head: t('adminRunners.one.session_length'),
                        cell: ({ length_seconds }) => (
                          <Text size="small" face="mono">
                            {`${format.number(length_seconds)} s`}
                          </Text>
                        ),
                      },
                      {
                        key: 'checks',
                        head: t('adminRunners.one.session_checks'),
                        cell: ({ bot_checks }) => (
                          <Text size="small" face="mono">
                            {format.number(bot_checks)}
                          </Text>
                        ),
                      },
                    ]}
                  />
                )}
              </Card>
              <ChannelCard key={`ch-${runner.update_channel}`} runner={runner} />
              <RefuseCard key={`rf-${runner.refused !== null}`} runner={runner} />
            </Stack>
          )}
        </Reading>
      )}
    </Drawer>
  );
}
